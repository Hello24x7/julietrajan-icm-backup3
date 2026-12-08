import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'IncidentManagement.Api');

function request(port, route, { localAddress = '127.0.0.1', method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: route, localAddress, method, headers }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        clearTimeout(timeout);
        resolve({ status: res.statusCode, headers: res.headers, body: data });
      });
    });
    const timeout = setTimeout(() => req.destroy(Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' })), 1000);
    req.on('error', error => { clearTimeout(timeout); reject(error); });
    req.end(body);
  });
}

test('API rate limits are shared per client, reject immediately, and replenish', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'incident-rate-limit-'));
  const server = spawn('dotnet', [path.join(api, 'bin/Release/net10.0/IncidentManagement.Api.dll'), '--urls', 'http://127.0.0.1:0'], {
    cwd: api,
    env: {
      ...process.env,
      ASPNETCORE_ENVIRONMENT: 'Development',
      Storage__FilePath: path.join(directory, 'incidents.json'),
      RateLimiting__PermitLimit: '3',
      RateLimiting__WindowSeconds: '3'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill();
      await once(server, 'exit');
    }
    await rm(directory, { recursive: true, force: true });
  });

  const port = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`Server did not start: ${output}`)), 15000);
    const onData = chunk => {
      output += chunk.toString();
      const match = output.match(/Now listening on: http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(Number(match[1]));
      }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.once('error', error => { clearTimeout(timeout); reject(error); });
    server.once('exit', code => { clearTimeout(timeout); reject(new Error(`Server exited (${code}): ${output}`)); });
  });

  assert.equal((await request(port, '/api/health')).status, 200);
  assert.equal((await request(port, '/api/incidents')).status, 200);
  assert.equal((await request(port, '/api/health')).status, 200);

  const rejected = await request(port, '/api/incidents', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.1' },
    body: JSON.stringify({ title: 'Test incident', description: 'Test description', priority: 'High', category: 'Other', reportedBy: 'Test' })
  });
  assert.equal(rejected.status, 429);
  assert.match(rejected.headers['retry-after'], /^[1-3]$/);
  assert.notEqual((await request(port, '/not-an-api-endpoint')).status, 429);

  await t.test('different client addresses have separate quotas', async t => {
    let otherClient;
    try {
      otherClient = await request(port, '/api/incidents', { localAddress: '127.0.0.2' });
    } catch (error) {
      if (!['ETIMEDOUT', 'EADDRNOTAVAIL', 'ENETUNREACH'].includes(error.code)) throw error;
      t.skip('An additional loopback address is not available');
      return;
    }
    assert.equal(otherClient.status, 200);
    assert.deepEqual(JSON.parse(otherClient.body), []);
  });

  await delay(4000);
  assert.equal((await request(port, '/api/health')).status, 200);
  const incidents = await request(port, '/api/incidents');
  assert.equal(incidents.status, 200);
  assert.deepEqual(JSON.parse(incidents.body), []);
});

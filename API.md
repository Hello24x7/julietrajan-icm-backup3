# API

IncidentDesk exposes a JSON HTTP API implemented by
[`Program.cs`](IncidentManagement.Api/Program.cs) and
[`IncidentsController.cs`](IncidentManagement.Api/Controllers/IncidentsController.cs).
The development base URL is `http://localhost:5051`. The browser accesses it
through relative `/api` URLs.

See [Architecture.md](Architecture.md) for persistence and deployment
constraints and [UI.md](UI.md) for the built-in client.

## Conventions

- Send JSON bodies with `Content-Type: application/json`.
- Property names are camel case. Enums use the strings listed below; integer
  enum values are rejected.
- `{id}` is an incident GUID, not its `INC-00001` display reference. Incident
  routes use ASP.NET Core's `guid` route constraint.
- Server-generated timestamps are UTC ISO 8601 date-time strings.
- There is no authentication, authorization, API version prefix, pagination,
  server-side filtering/search, or generated OpenAPI/Swagger endpoint.
- Text inputs are trimmed before request validation. Omitted/null optional
  `assignedTo` is normalized to an empty string.

## Endpoints

| Method | Path | Success | Behavior |
|---|---|---|---|
| GET | `/api/health` | 200 | Returns `{"status":"healthy"}`; does not check storage. |
| GET | `/api/incidents` | 200 | Returns an array of complete incidents, newest update first; empty store returns `[]`. |
| GET | `/api/incidents/{id}` | 200 | Returns one incident including notes; 404 if absent. |
| POST | `/api/incidents` | 201 | Creates an incident; returns it and a `Location` header for its detail route. |
| PUT | `/api/incidents/{id}` | 200 | Replaces editable fields using the current version; returns the updated incident. |
| POST | `/api/incidents/{id}/notes` | 200 | Appends a note; returns the complete updated incident, not just the note. |
| DELETE | `/api/incidents/{id}?version={version}` | 204 | Permanently removes the incident and notes; no response body. |

List responses include descriptions and notes, not just table summaries.
Query parameters for search, filters, sorting, or pagination are not implemented.

## Rate limiting

Incident and health endpoints share a fixed-window limit per client IP address:
100 requests per 60 seconds by default, with no queue. Requests over the limit
receive `429 Too Many Requests`, with a `Retry-After` header when the limiter
provides a retry interval. Static assets are not subject to this policy.
`RateLimiting:PermitLimit` and `RateLimiting:WindowSeconds` can be configured
using ASP.NET Core configuration; both must be positive integers.

The policy uses the connection's remote IP, not untrusted forwarding headers.
Clients behind the same proxy or NAT therefore share a limit unless the host
configures forwarded headers for trusted proxies. Counters are in memory and
per application instance, not shared across instances or restarts. IP-based
limits are not DDoS protection. Load test and tune the policy before production;
use a shared gateway if a deployment needs a limit across instances.

This follows Microsoft's [ASP.NET Core rate limiting middleware guidance](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0)
for fixed-window, partitioned policies, middleware ordering and 429 responses.

## Incident response schema

| Property | JSON type | Meaning |
|---|---|---|
| `id` | string (GUID) | Server-generated resource identifier |
| `number` | string | Server-generated display reference, minimum five-digit sequence |
| `title` | string | Incident summary |
| `description` | string | Full issue description |
| `status` | string | Incident status |
| `priority` | string | Priority |
| `category` | string | Category |
| `reportedBy` | string | Reporter name |
| `assignedTo` | string | Assignee name, or `""` when unassigned |
| `createdAt` | string (date-time) | Creation timestamp |
| `updatedAt` | string (date-time) | Most recent edit or note timestamp |
| `resolvedAt` | string (date-time) or null | Resolution/closure timestamp, cleared on reopening |
| `version` | integer | Starts at 1; increments on edits and note additions |
| `notes` | array of note objects | Appended notes, initially empty |

A note contains `id` (GUID string), `author` (string), `text` (string), and
`createdAt` (UTC date-time string).

### Enum values

| Field | Values |
|---|---|
| `status` | `New`, `InProgress`, `OnHold`, `Resolved`, `Closed` |
| `priority` | `Critical`, `High`, `Medium`, `Low` |
| `category` | `Application`, `Hardware`, `Network`, `Security`, `Access`, `Other` |

Use the wire values `InProgress` and `OnHold`, not the UI labels
`In progress` and `On hold`.

## Create an incident

`POST /api/incidents`

```json
{
  "title": "VPN connection unavailable",
  "description": "Remote clients cannot establish a VPN connection.",
  "priority": "High",
  "category": "Network",
  "reportedBy": "Demo reporter",
  "assignedTo": "Network team"
}
```

| Field | Requirement after trimming |
|---|---|
| `title` | Required; 3-160 characters |
| `description` | Required; 5-10,000 characters |
| `priority` | Required; valid priority string |
| `category` | Required; valid category string |
| `reportedBy` | Required; 1-100 characters |
| `assignedTo` | Optional; at most 100 characters |

The server controls identity, numbering, timestamps, version, notes, and initial
status (`New`). Creation is not an upsert and provides no idempotency key.

Illustrative response (`201 Created`):

```json
{
  "id": "b0d78f93-f23c-45cb-b8d4-fb53e4a95c13",
  "number": "INC-00001",
  "title": "VPN connection unavailable",
  "description": "Remote clients cannot establish a VPN connection.",
  "status": "New",
  "priority": "High",
  "category": "Network",
  "reportedBy": "Demo reporter",
  "assignedTo": "Network team",
  "createdAt": "2026-01-01T10:00:00+00:00",
  "updatedAt": "2026-01-01T10:00:00+00:00",
  "resolvedAt": null,
  "version": 1,
  "notes": []
}
```

The `Location` header identifies `/api/incidents/{id}`; exact URL formatting
depends on the request host.

## Update an incident

`PUT /api/incidents/{id}`

```json
{
  "title": "VPN connection unavailable",
  "description": "The network team is investigating connection failures.",
  "priority": "High",
  "category": "Network",
  "reportedBy": "Demo reporter",
  "assignedTo": "Network team",
  "status": "InProgress",
  "version": 1
}
```

Send the create fields plus required `status` and `version`. Version must be an
integer from 1 through 2,147,483,647. This is not a partial update:
required fields must be provided, and omitting `assignedTo` clears it.
There is no PATCH endpoint.

The server preserves identity, number, creation timestamp, and notes. Every
successful update increments `version` and sets `updatedAt`, even if editable
values have not changed.

Any valid status can be selected; the API does not enforce a transition graph.
Setting `Resolved` or `Closed` populates `resolvedAt` only if absent. Switching
between those statuses retains the existing timestamp. Setting `New`,
`InProgress`, or `OnHold` clears it.

## Add a note

`POST /api/incidents/{id}/notes`

```json
{
  "author": "Demo responder",
  "text": "Investigation started; checking the VPN gateway."
}
```

`author` is required and limited to 100 characters; `text` is required and
limited to 4,000 characters. Both are trimmed. The server assigns the note's GUID
and creation timestamp, appends it, and increments the incident's version and
`updatedAt`. It does not change `resolvedAt`.

No input version is required. Notes may be added to any status, including
resolved/closed incidents. There are no endpoints to edit or delete individual
notes.

## Delete an incident

`DELETE /api/incidents/{id}?version=2`

Supply the incident's current positive integer version as a query parameter.
Missing, zero, or negative versions are rejected with 400; invalid integer
binding also fails validation. Success is `204 No Content`.
The incident and its notes are permanently removed. Its display number is not
returned to the sequence.

## Optimistic concurrency

```mermaid
sequenceDiagram
    participant A as Client A
    participant API as API and store
    participant B as Client B
    A->>API: GET incident
    API-->>A: version 1
    B->>API: POST note
    API-->>B: Updated incident, version 2
    A->>API: PUT or DELETE with version 1
    API-->>A: 409 Conflict
    A->>API: GET incident
    API-->>A: Latest incident, version 2
    Note over A: Review and reconcile before retrying
```

Only updates and deletes require a matching version. Note appends are serialized
against the latest stored incident and can make another client's version stale.
Versions are request fields/query values, not ETags; `If-Match` is not used.
Do not blindly retry a failed write with a newer version without reviewing it.

## Error responses

| Status | Typical cause |
|---|---|
| 400 Bad Request | Missing/invalid fields, malformed JSON, invalid enum, invalid version |
| 404 Not Found | Valid GUID route identifies no incident |
| 409 Conflict | Update/delete version differs from the stored version |
| 415 Unsupported Media Type | Unsupported request-body content type |
| 429 Too Many Requests | Client exceeded the shared API rate limit |
| 500 Internal Server Error | Unhandled storage/access/serialization failure |

Request validation uses ASP.NET Core validation Problem Details, typically
including an `errors` object keyed by field. Explicit conflicts use Problem
Details with this `detail`:

```text
This incident has changed. Refresh it before saving or deleting.
```

The explicit delete-version check reports:

```text
A positive incident version is required.
```

Do not assume every error has the same body: controller `NotFound()` does not
define a custom incident-specific payload, and framework/environment handling
may affect the final response. Unhandled exceptions use the host's configured
exception handler and Problem Details support; storage exception details are
not a stable client contract.

The built-in [API client](client/src/services/incidentService.js) selects an error
message in this order: flattened validation errors, `detail`, `title`, then
`Request failed ({status}).` It parses error bodies only when their content type
contains `json`, and treats 204 as `null`.

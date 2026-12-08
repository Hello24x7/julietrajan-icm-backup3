# Contributing to IncidentDesk

Thanks for helping improve IncidentDesk. This guide covers how to set up the project, the code and test expectations, and how changes are reviewed and merged. For what the app does and how to use it, see the [README](README.md).

## Getting started

### Prerequisites

- **.NET 10 SDK** (not just the runtime), for the ASP.NET Core API in `IncidentManagement.Api`.
- **Node.js 22.12 or later in the 22.x series**, or another Vite 7-compatible version. npm comes with Node and installs the frontend packages.
- Optional: **Visual Studio Code**, which includes the tasks in `.vscode/tasks.json`.

Check your tools before starting:

```bash
dotnet --version   # 10.x
node --version
npm --version
```

### Clone and install

```bash
git clone https://github.com/julietrajan/icm.git
cd icm
dotnet build IncidentManagement.sln
npm --prefix client install
```

Run these from the project root, the folder that contains `IncidentManagement.sln`. The README uses Windows PowerShell paths such as `.\client`; the commands above work in any shell.

### Run locally

Use two terminals, both in the project root:

```bash
# Terminal 1: API on http://localhost:5051
dotnet run --project IncidentManagement.Api --launch-profile http

# Terminal 2: UI on http://127.0.0.1:5173
npm --prefix client run dev
```

Open http://127.0.0.1:5173. Vite forwards `/api` requests to the backend, so no CORS setup is needed. The full walkthrough is in [Run locally](README.md#run-locally).

### Common issues

The [Troubleshooting](README.md#troubleshooting) table in the README covers missing tools, blocked PowerShell scripts, and ports already in use. Contributor-specific notes:

- **Port 5173 or 5051 is busy.** Stop the other process. The frontend requires port 5173 (`strictPort` is set in `client/vite.config.js`).
- **The UI loads but shows no incidents.** The API is not running, or it is not on port 5051.
- **Your manual testing changed `IncidentManagement.Api/Data/incidents.json`.** Use the [separate data file](README.md#use-a-separate-data-file-optional) option when experimenting, and do not commit data changes unless they are intended.
- **The data file is suspected to be corrupt.** Run `pwsh .github/hooks/check-data.ps1` to confirm it is valid JSON. Back up the file before editing it by hand. Do not delete it to clear an error.

## Code style

No linter, formatter, or `.editorconfig` is configured yet. Match the style of the code around your change. The conventions below are what the current code follows.

### C#

- Use file-scoped namespaces, for example `namespace IncidentManagement.Api.Services;`.
- Mark concrete service and controller classes `sealed` when they are not meant to be inherited.
- Use constructor injection. Primary constructors are used in controllers, for example `IncidentsController(IIncidentService service)`.
- Name async methods with the `Async` suffix, and pass `CancellationToken cancellationToken` as the last parameter.
- Keep nullable reference types enabled. Use `?` only where null is a valid result, such as `Task<Incident?> GetAsync(...)`.
- Use `PascalCase` for types and public members, and `camelCase` for locals, parameters, and private instance fields without an underscore prefix (for example `private readonly ILogger<JsonIncidentService> logger;`). Private static readonly fields use `PascalCase`, as in `JsonOptions` in `IncidentManagement.Api/Services/JsonIncidentService.cs`.
- Return HTTP results from controllers with `ActionResult<T>`, `Ok`, `NotFound`, `CreatedAtAction`, and `Problem`, as in `IncidentManagement.Api/Controllers/IncidentsController.cs`.

### JavaScript and React

- Use ES modules (`import` / `export`). Include file extensions in relative imports, for example `'./models/incident.js'` and `'./components/Modal.jsx'`.
- Use single quotes, semicolons, and 2-space indentation.
- Name React components in `PascalCase` in `.jsx` files under `client/src/components/`. Name utility and model modules in `camelCase`, for example `incidentService.js`.
- Export helpers as named exports (`export const isOverdue = ...`), and group API calls in the `incidentService` object in `client/src/services/incidentService.js`.
- Use `camelCase` for variables and functions.

## Testing

### Run the tests

Run the backend build first, then the frontend tests:

```bash
dotnet build IncidentManagement.sln
node --test tests/incidentModel.test.mjs
```

The frontend tests use Node's built-in test runner (`node:test`) with `node:assert/strict`. They run without starting the API. Name test cases as plain-language sentences that state the expected behavior, as in `tests/incidentModel.test.mjs`.

Also run the production build when you change frontend code:

```bash
npm --prefix client run build
```

### Requirements before opening a PR

- Every change must build (`dotnet build IncidentManagement.sln` and `npm --prefix client run build`).
- New behavior needs a test that fails without the change. Bug fixes need a regression test.
- Existing tests must pass. Do not remove or weaken a test to make a change pass.

### Coverage targets

The targets below come from the project's test plan. They are **not yet enforced**: no coverage tool is configured in this repository, so reviewers check them by judgment until one is added.

| Layer | Target |
|---|---|
| Backend unit tests (`IncidentManagement.Api`) | more than 90% |
| Frontend component tests (`client/src`) | more than 80% |
| Integration tests | key workflows: create, read, update, note, delete, persistence across restarts |
| End-to-end tests | critical user paths, such as creating and editing an incident and exporting CSV |

Current state: the repository has a single test file, `tests/incidentModel.test.mjs`, which covers the frontend model helpers. There is no backend test project, no React component test setup, and no E2E setup yet. The README's Build and test section lists test files (`api.test.mjs`, `incidentCsv.test.mjs`, `incidentService.test.mjs`, `theme.test.mjs`) that are not in `tests/` yet. Add the missing test or update that README section when you add those tests.

## Git workflow

### Branch names

Create a branch from the default branch for each change, using one of these prefixes:

- `feature/<short-description>` for new functionality
- `fix/<short-description>` for bug fixes
- `docs/<short-description>` for documentation only

Use lowercase words separated by hyphens, for example `fix/csv-export-empty-rows`.

### Commit messages

- Write a short subject line in the imperative mood, for example `Add notes to incident detail view`. Keep it under about 72 characters.
- Add a body when the reason for the change is not obvious. Explain what changed and why.
- Keep each commit to one logical change. Do not commit build output (`bin/`, `obj/`, `node_modules/`, `client/dist/`), generated `wwwroot` files, or temporary files under `tests/.tmp/`. These are already listed in `.gitignore`.
- Do not commit secrets, API keys, or real incident data.

## Pull requests

### PR description

Describe three things:

- **What** changed.
- **Why** it is needed, with a link to the related issue (for example `Closes #19`).
- **How** you tested it, including the exact commands you ran and any manual steps.

For UI changes, attach a screenshot or short recording.

### Review checklist

Before requesting review, check that:

- [ ] Both builds succeed and the test commands above pass.
- [ ] New or changed behavior has tests, and bug fixes have a regression test.
- [ ] The change follows the code style in this guide and matches the surrounding code.
- [ ] The README, the API reference, or this guide is updated when setup, commands, endpoints, or behavior change.
- [ ] No secrets, tokens, or personal data are in the diff.
- [ ] `IncidentManagement.Api/Data/incidents.json` is unchanged unless the PR is meant to change it, and the change has been checked with `.github/hooks/check-data.ps1`.
- [ ] Changes to the API keep the optimistic-concurrency behavior: edits and deletes send the current `version`.
- [ ] Changes to CSV export keep the UTF-8 BOM, CRLF line endings, and spreadsheet formula protection.
- [ ] The PR is focused. Unrelated refactoring is in a separate PR.

Reviewers check the same items and also look for unclear names, missing error handling, and changes that affect data stored on disk.

### Merge process

Pull requests are merged into the default branch after review. The repository history shows merges created from pull requests, for example `Merge pull request #3 from julietrajan/add-about-page`. A maintainer makes the final merge decision. Squash-or-merge policy and the required number of approvals are **to be defined by maintainers**.

## Maintainers

| GitHub user | Role |
|---|---|
| [@julietrajan](https://github.com/julietrajan) | Repository owner and maintainer |

This list comes from the repository's commit history. Add other maintainers here when they are added.

To contact maintainers, open an issue or comment on the relevant pull request on GitHub. Avoid sharing sensitive data in public issues.

- **Expected response time:** to be defined by maintainers.
- **Decision-making process:** to be defined by maintainers. Until then, the maintainer makes decisions on pull requests and project direction.

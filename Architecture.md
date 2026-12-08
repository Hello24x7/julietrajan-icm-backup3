# Architecture

IncidentDesk is a local incident-management application with a React browser UI,
an ASP.NET Core HTTP API, and JSON-file persistence. It requires no database or
external service. This document describes the implementation in this checkout,
not a proposed production architecture.

See [API.md](API.md) for HTTP contracts, [UI.md](UI.md) for browser behavior, and
[README.md](README.md) for detailed local setup.

## System overview

```mermaid
flowchart LR
    User[User] --> Browser["Browser: React 19"]
    Browser -->|Development: /api requests| Vite["Vite 7: 127.0.0.1:5173"]
    Vite -->|Proxy /api| API["ASP.NET Core: localhost:5051"]
    Browser -.->|Optional: same-origin built UI and API| API
    API --> Controller[IncidentsController]
    Controller --> Contract[IIncidentService]
    Contract --> Store[JsonIncidentService singleton]
    Store --> Gate[In-process SemaphoreSlim]
    Gate --> File["Data/incidents.json"]
    Browser -->|Client-side export| CSV[Downloaded CSV]
```

In development, Vite serves the frontend and proxies `/api` to the backend.
The browser uses relative API URLs, so this arrangement does not require CORS.
Alternatively, the backend serves built frontend assets when a `wwwroot`
directory exists at startup; it enables default files, static files, and an
`index.html` fallback. Building the frontend does not copy it into `wwwroot`
automatically.

## Components and source map

| Area | Responsibility | Entry points |
|---|---|---|
| Backend host | Dependency injection, JSON enum serialization, exception handling, health, optional static hosting | [`Program.cs`](IncidentManagement.Api/Program.cs) |
| HTTP controller | CRUD/note routes, response codes, conflict mapping | [`IncidentsController.cs`](IncidentManagement.Api/Controllers/IncidentsController.cs) |
| Request models | Trimming and DataAnnotations validation | [`Requests.cs`](IncidentManagement.Api/Models/Requests.cs) |
| Domain/file models | Incident, note, enums, store envelope | [`Incident.cs`](IncidentManagement.Api/Models/Incident.cs) |
| Service boundary | Async operations and conflict exception | [`IIncidentService.cs`](IncidentManagement.Api/Services/IIncidentService.cs) |
| Persistence service | Serialized access, numbering, timestamps, version checks, disk replacement | [`JsonIncidentService.cs`](IncidentManagement.Api/Services/JsonIncidentService.cs) |
| UI entry | React StrictMode mount and styles | [`main.jsx`](client/src/main.jsx) |
| Application | Dashboard, local state, filtering, mutations, modal orchestration, About page | [`App.jsx`](client/src/App.jsx) |
| UI components | Create/edit form, incident details/notes, native dialog | [`components/`](client/src/components/) |
| Browser services | Fetch/error handling and CSV generation/download | [`services/`](client/src/services/) |
| UI model | Enum choices, labels, defaults, active/overdue rules, date formatting | [`incident.js`](client/src/models/incident.js) |

The backend targets .NET 10 and uses the ASP.NET Core shared framework without
additional package references. The frontend uses React 19, React DOM, Vite 7,
and the Vite React plugin. There is no client routing library, global state
library, ORM, or separate worker.

## Domain and persistence model

```mermaid
erDiagram
    IncidentStore ||--o{ Incident : contains
    Incident ||--o{ IncidentNote : contains
    IncidentStore {
        int schemaVersion
        long nextIncidentNumber
    }
    Incident {
        guid id
        string number
        string title
        string description
        enum status
        enum priority
        enum category
        string reportedBy
        string assignedTo
        datetime createdAt
        datetime updatedAt
        datetime resolvedAt "nullable"
        int version
    }
    IncidentNote {
        guid id
        string author
        string text
        datetime createdAt
    }
```

These are nested JSON objects, not relational tables. Both HTTP and file JSON
use camel-case property names and string enums; integer enum values are rejected.

- New incidents receive a GUID, a display reference such as `INC-00001`,
  status `New`, version `1`, and UTC creation/update timestamps.
- The persisted next-number counter advances on creation; deletion does not
  decrement it. Five digits are a minimum width, not a maximum.
- Updates preserve identity, reference, creation time, and notes, but increment
  the version and replace editable fields.
- `Resolved` and `Closed` are inactive. Entering either sets `resolvedAt` if it
  is absent; moving between them preserves it. Returning to an active status
  clears it. There are no enforced transition restrictions between statuses.
- Adding a note appends to the note list and increments the parent incident's
  version and update timestamp. Notes have no edit/delete endpoint.
- Deleting an incident also removes its nested notes.

## Request and write lifecycle

```mermaid
sequenceDiagram
    participant UI as React UI
    participant API as IncidentsController
    participant Service as JsonIncidentService
    participant Disk as JSON file
    UI->>API: PUT incident with current version
    Note over API: Bind JSON and validate request
    API->>Service: UpdateAsync
    Service->>Service: Acquire process-local gate
    Service->>Disk: Read and deserialize current store
    Disk-->>Service: Store
    alt Incident missing
        Service-->>API: null
        API-->>UI: 404 Not Found
    else Version differs
        Service-->>API: IncidentConflictException
        API-->>UI: 409 Problem Details
    else Version matches
        Service->>Service: Update fields, timestamps, version
        Service->>Disk: Serialize to unique sibling temporary file
        Service->>Disk: Flush to disk and move over destination
        Service-->>API: Updated incident
        API-->>UI: 200 JSON
    end
    Note over Service: Gate released in finally, including on failure
```

The singleton service guards reads and writes with one `SemaphoreSlim`. Each
operation rereads the complete store; there is no long-lived incident cache.
Lists are sorted by descending `updatedAt` on the server.

The storage path is `Data/incidents.json` relative to the API content root by
default. Set `Storage:FilePath` through configuration, or `Storage__FilePath`
as an environment variable, to override it. Relative overrides also resolve
against the content root.

A missing file represents a new empty store; the first successful mutation
creates its directory/file. Existing files must deserialize and contain the
required `schemaVersion`, `nextIncidentNumber`, and `incidents` properties.
The service accepts schema version `1`, a positive next number, and a non-null
incident list. This is envelope validation, not a full integrity check of
every persisted incident or counter/reference relationship.

Writes serialize the whole store to a uniquely named temporary sibling file,
flush it, and replace the destination with `File.Move(..., overwrite: true)`.
Temporary files are cleaned up in `finally`. Recognized Windows lock/access
errors receive four logged retries with delays of 50, 100, 200, and 400 ms.
Other errors, or exhausted retries, propagate to the API exception handler.
Invalid/incompatible data is not silently replaced with an empty store.

## Concurrency and errors

Updates and deletes compare a supplied incident version against the version
just read under the gate. Stale requests receive HTTP 409. Notes deliberately
do not require an input version: serialized appends use the latest record, but
invalidate previously loaded edit/delete versions.

ASP.NET Core performs request validation before controller actions execute.
The controller maps missing records to 404 and conflicts to Problem Details
responses. Unhandled storage failures reach the configured exception handler
and Problem Details support. The UI displays API errors and offers explicit
reload/retry controls rather than automatically retrying stale writes.

## Running and packaging

From the repository root:

```sh
dotnet run --project IncidentManagement.Api --launch-profile http
npm --prefix client install
npm --prefix client run dev
```

Run the backend and frontend commands in separate terminals. The HTTP launch
profile listens on `http://localhost:5051`; Vite uses
`http://127.0.0.1:5173` with a strict port. An additional backend launch profile
configures HTTPS on port 7177 and HTTP on 5051.

For a build:

```sh
dotnet build IncidentManagement.sln
npm --prefix client run build
```

Vite writes `client/dist`. To use backend static hosting, copy its contents
into `IncidentManagement.Api/wwwroot` before starting the API, following the
instructions in the README. There is no automated frontend packaging step
in the backend project.

## Operational boundaries and review notes

| Constraint | Consequence |
|---|---|
| One process-local lock | Only one API process may safely use a given store; it does not coordinate machines/processes. |
| Whole-file reads/writes and full-list responses | Storage and browser work grow with the incident/note collection; there is no pagination or database indexing. |
| No authentication or authorization | Reporter, assignee, and note-author names are user-entered text, not verified identities. Keep the application local. |
| No HTTPS redirection middleware | The HTTPS profile is available, but the normal development path is HTTP. |
| No background jobs or live subscription | Clients refresh manually; overdue marking is a browser calculation, not an SLA service. |
| Health is process-only | `/api/health` does not access or validate storage. |
| No migration or backup subsystem | Back up the JSON file and do not manually edit it while the API is running. Avoid shared/network-synchronized stores. |

The current checkout contains only
[`tests/incidentModel.test.mjs`](tests/incidentModel.test.mjs), which checks the
24-hour overdue boundary, inactive statuses, and invalid timestamps with Node's
built-in test runner (`node --test tests/incidentModel.test.mjs`).
The README also describes API, CSV, API-client, and theme test files that are
not present in this checkout; those descriptions are not evidence of current
test coverage. The PowerShell helper
[`.github/hooks/check-data.ps1`](.github/hooks/check-data.ps1) checks JSON
parseability only, not the application's store schema.

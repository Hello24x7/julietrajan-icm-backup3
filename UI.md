# UI

IncidentDesk is a React 19 incident-management workspace. It uses local React
state, native form controls, and a native modal dialog, with no component
framework or client routing library.

See [Architecture.md](Architecture.md) for the system design,
[API.md](API.md) for request contracts, and [README.md](README.md) for setup.

## Pages and layout

| Location | Content |
|---|---|
| `/` | Incident dashboard, views, filters, table, and modal workflows |
| `/about` | "GitHub Copilot Demo" heading and the browser's current local date |

[`App.jsx`](client/src/App.jsx) checks `window.location.pathname` directly after
removing trailing slashes. `/about/` therefore also selects About. Other paths,
if served the app shell, show the dashboard. About and brand links navigate
normally; incident views and dialogs are state changes, not separate URLs.
There are no incident deep links or URL-persisted filters.

```mermaid
flowchart TD
    App[App shell] --> Sidebar[Sidebar]
    App --> Main[Main shell]
    Sidebar --> Navigation[All / Active / Resolved / About]
    Sidebar --> Storage[Local storage information]
    Main --> Header[Brand and theme toggle]
    Main --> Page{Path is /about?}
    Page -->|Yes| About[Demo heading and local date]
    Page -->|No| Dashboard[Dashboard]
    Dashboard --> Heading[New incident action]
    Dashboard --> Feedback[Success and error messages]
    Dashboard --> Stats[Four overview cards]
    Dashboard --> Panel[Incident panel]
    Panel --> Tools[Search / status / priority / sort]
    Panel --> Actions[Export CSV / Refresh]
    Panel --> Results[Loading / empty state / table]
    Main --> Footer[Application footer]
    App --> Dialog[Conditional incident dialog]
```

The document title is `Incident Desk | Incident Management` on the dashboard
and `GitHub Copilot Demo` on About. About does not fetch incidents.

## Dashboard behavior

The dashboard fetches all incidents on mount. Its cards summarize the complete
loaded collection, independently of table filters:

| Card/view | Definition |
|---|---|
| Total incidents / All incidents | Every loaded incident |
| Active incidents | Status is neither `Resolved` nor `Closed` |
| Critical incidents | Active incidents with `Critical` priority |
| Resolved & closed / Resolved | Status is `Resolved` or `Closed` |

Sidebar view changes clear search, status, and priority filters, but retain the
chosen sort order. Counts in the sidebar also use the complete loaded collection.

### Search, filters, and sorting

All filtering and sorting happen in the browser, without an API request.

- Search is trimmed, case-insensitive substring matching across reference,
  title, description, assignee, reporter, and category. Notes are not searched.
- View, status, priority, and search conditions combine; an incompatible view
  and status combination can produce no matches.
- Sort options are **Recently updated** (descending `updatedAt`, default),
  **Newest first** (descending `createdAt`), and **Highest priority**
  (`Critical`, `High`, `Medium`, `Low`, then descending `updatedAt`).

The panel displays the filtered count and a footer showing filtered versus
total loaded incidents. There is no pagination.

### Incident table and overdue marking

Columns are Incident (reference, category, title), Status, Priority, Assigned to,
Updated, and a detail action. An empty assignee displays **Unassigned**.
Both the title button and the row's arrow button open incident details from the
loaded record; opening details does not perform a fresh GET.

An incident is **Overdue** when it is active and its valid `updatedAt` timestamp
is strictly more than 24 hours before the browser's current time. Exactly
24 hours is not overdue; resolved/closed incidents and invalid timestamps are
never marked overdue. The Updated cell uses danger styling and an Overdue badge.

This is a presentation rule, not a persisted field or server-side SLA.
It is evaluated during rendering; no timer schedules a rerender at the
24-hour boundary. An edit or added note advances `updatedAt` and resets the
inactivity interval.

## Incident workflows

```mermaid
stateDiagram-v2
    [*] --> Dashboard
    Dashboard --> Create: New incident
    Dashboard --> Detail: Open loaded incident
    Create --> Detail: Create succeeds
    Create --> Dashboard: Cancel or close
    Detail --> Edit: Edit incident
    Edit --> Detail: Save succeeds
    Edit --> Dashboard: Cancel or close
    Detail --> Detail: Add note succeeds
    Detail --> DeleteConfirm: Delete incident
    DeleteConfirm --> Detail: Cancel
    DeleteConfirm --> Dashboard: Delete succeeds
    Detail --> Dashboard: Close
    DeleteConfirm --> Dashboard: Close
```

Failed mutations leave the current dialog open with an error. While a mutation
is pending, relevant forms/actions and dialog closing are disabled. The workflow
uses the native dialog for all create, detail, edit, and delete-confirmation
content.

### Create and edit

[`IncidentForm.jsx`](client/src/components/IncidentForm.jsx) owns the form state.
New incidents start with blank title/description/reporter/assignee, priority
`Medium`, category `Application`, and status `New`. Status selection appears
only when editing.

| Input | Browser constraints |
|---|---|
| Incident title | Required; 3-160 characters; autofocus |
| Description | Required; 5-10,000 characters |
| Priority | Critical, High, Medium, Low |
| Category | Application, Hardware, Network, Security, Access, Other |
| Reported by | Required; maximum 100 characters |
| Assigned to | Optional; maximum 100 characters |
| Status, edit only | New, In progress, On hold, Resolved, Closed |

Text values are trimmed on submission; the API remains authoritative for
validation, including whitespace-only inputs. Edits carry the loaded incident's
version. Successful create/edit operations update the local collection and open
the returned incident in detail view.

**Cancel in the edit form closes the dialog**, rather than returning to details.
There is no unsaved-changes confirmation or draft persistence.

### Details and notes

[`IncidentDetail.jsx`](client/src/components/IncidentDetail.jsx) shows priority,
status, category, description, reporter, assignee, creation/update timestamps,
and the resolution timestamp when present. Dates use the browser's locale and
local time. Description and note text preserve line breaks.

The notes section shows the note count and notes in stored append order, followed
by author and text inputs. Author is required with a 100-character maximum;
text is required with a 4,000-character maximum. **Add note** is disabled for
blank trimmed inputs or while busy.

After a successful addition, the text is cleared while the author remains in the
mounted detail component. The returned incident replaces the local record,
including its new version and update timestamp. Notes are append-only in the UI;
there is no individual note edit/delete operation.

### Delete

Deletion requires a separate confirmation naming the incident reference and
warning that the incident and notes cannot be recovered. **Cancel** returns to
details. Confirming sends the selected version; success removes the record from
local state and closes the dialog.

## Loading, refresh, and feedback

| State | Visible behavior |
|---|---|
| Initial load or refresh | Loading workspace message; card counts show `--`; Refresh and Export are disabled |
| Empty collection | First-incident explanation and create action |
| No filter matches | No-matches explanation and Clear filters action |
| Mutation in progress | Saving/Deleting button text; relevant controls disabled |
| Successful mutation | Status notice, automatically cleared after five seconds |
| Error outside a dialog | Alert with Retry, which reloads the full list |
| Error inside a dialog | Alert; selected incidents also offer Reload incident |

Refresh replaces the full local collection and reconciles the selected incident
against it. Successful mutations instead update local state directly without a
full list reload. There is no polling, push subscription, or cross-tab
synchronization.

On a stale edit/delete, the API reports a conflict. **Reload incident** fetches
the latest detail, updates the local record, and returns to detail view so the
user can review it before editing again. It does not merge an unsaved form.
If loading fails, previously loaded incidents are retained and an error is shown;
the interface does not silently substitute an empty store.

## CSV export

Export is implemented entirely in
[`incidentCsv.js`](client/src/services/incidentCsv.js). It downloads the current
filtered collection in its displayed sort order, without refreshing or changing
records. The action is disabled while loading/busy or when no incidents match.

| Property | Behavior |
|---|---|
| Filename | `incidents-YYYY-MM-DD.csv`, using the current UTC date |
| Columns | Reference, Title, Status, Priority, Category, Reporter, Assignee, Created At, Updated At, Resolved At |
| Timestamps | ISO 8601 UTC, unlike the UI's local display |
| Empty optional values | Blank assignee/resolution cells |
| Encoding/format | UTF-8 BOM, quoted fields, doubled embedded quotes, CRLF separators |
| Spreadsheet handling | Formula-like values, including leading whitespace/control variants, receive an apostrophe prefix |
| Excluded content | Descriptions and notes |

The browser downloads a Blob through a temporary object URL, which is revoked
afterward. Export errors appear through the application's error message.
Formula protection reduces risk when opening directly in a spreadsheet; later
file transformations can change that protection.

## Theme and responsive layout

[`index.html`](client/index.html) selects the initial theme before React mounts.
`?scoutTheme=light` or `?scoutTheme=dark` overrides the system color preference.
The header toggles the root `data-theme` between light and dark. There is no
local-storage persistence, and button toggles do not update the query parameter.

[`styles.css`](client/src/styles.css) defines blue-accented palettes through
`--cp-*` custom properties, with semantic success/warning/danger colors and
text labels for status and priority.

| Viewport | Layout |
|---|---|
| Above 1150 px | Sticky 248 px sidebar, four-column summary, inline toolbar |
| 801-1150 px | Narrower 216 px sidebar, reduced padding, wrapping toolbar |
| 800 px and below | Top navigation instead of sticky sidebar, two-column summary, stacked heading and single-column forms/details |
| 1600 px and above | Additional main-content top padding; main content remains capped at 1600 px |

The incident table scrolls horizontally when necessary rather than hiding
columns. At mobile widths, the sidebar storage card, sidebar footer, navigation
label/icons, and secondary panel-footer text are hidden.

## Accessibility implementation

- Semantic navigation, header/main/footer landmarks, table headings, and labels
  identify controls and content.
- Errors use `role="alert"`; success notices and loading content use
  `role="status"`.
- Native `<dialog>.showModal()` supplies modal browser behavior. The dialog has
  a labelled title, a labelled close button, Escape handling, and explicit
  restoration of the previously focused element on unmount.
- Escape and close are blocked while a mutation is busy.
- Native required/length constraints and disabled fieldsets support form
  interaction; CSS supplies visible focus styles.
- Priority/status text accompanies color, and the overdue indicator has a text
  badge and accessible label.

These are implementation features, not a claim of a completed accessibility
audit or browser compatibility certification.

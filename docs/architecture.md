# Architecture

plane-dsh-plugin is distributed as one DSH bundle with two runtime faces:

- A Node.js Cordis host plugin that owns tools, lifecycle hooks, SQLite, Plane synchronization, and the Typert gateway.
- A browser client plugin that mounts a root-scoped floating panel through `shell.overlay`.

## Data flow

```mermaid
flowchart TD
  S[DSH session lifecycle] --> H[Host event adapters]
  H --> I[Injected project context]
  H --> T[Capture and binding tools]
  T --> DB[(SQLite)]
  DB --> O[Outbox worker]
  O --> P[Plane SDK]
  P --> API[Plane API]
  DB --> R[Typert remote gateway]
  P --> R
  R --> UI[Browser floating panel]
```

## Workspace packages

| Package | Responsibility |
| --- | --- |
| `packages/core` | Event schemas, project-context rules, prompt fragments, lifecycle types, and pure helpers. |
| `packages/storage` | SQLite schema, bindings, cache, outbox, leases, audit state, and workspace identity. |
| `packages/plane` | Plane SDK adapter, fake adapter, and synchronization coordinator. |
| `packages/plugin` | Cordis assembly, tools, lifecycle hooks, worker, credentials, and Typert host gateway. |
| `packages/client` | DSH client registration, floating panel, project switcher, and UI state isolation. |

The root package assembles internal builds into the single public `plane-dsh-plugin` bundle. Internal workspace packages remain private implementation details.

## Reliability model

1. Meaningful events are validated before persistence.
2. SQLite accepts the batch before any Plane request is attempted.
3. `(project_context_id, session_id, turn_id)` provides batch idempotency.
4. The worker claims rows with versioned leases and renews ownership during synchronization.
5. Source markers provide Plane-side projection idempotency.
6. Failed batches remain locally retryable.

## Context injection

Session start and first-step lifecycle hooks resolve the working directory's stored binding. The plugin injects a compact project view and capture rules. Active work items are snapshotted per session, so unchanged items are not repeated on every turn.

## Panel isolation

The floating panel is root-scoped and therefore cannot infer the active DSH conversation. It refreshes all bound project contexts when opened and uses an explicit manual selector when more than one exists.

Every summary and mutation carries a stable `projectContextId`. Client request identities, project checks, and per-item mutation sequences prevent old asynchronous responses from overwriting the newly selected project or a newer status change.

## Security boundaries

- Plane credentials are resolved through `ctx.credentials` for each operation.
- Credentials are never persisted by the plugin.
- Source code, terminal output, and full transcripts are outside the storage schema.
- The browser receives only the project summary required by the panel.

## Architecture decisions

- [0001 — Floating panel slot](decisions/0001-panel-slot.md)
- [0002 — External client bundle integration](decisions/0002-client-bundle-integration.md)
- [0003 — Manual panel project resolution](decisions/0003-panel-project-resolution.md)

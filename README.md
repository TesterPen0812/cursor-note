# Cursor Note

Cursor Note is a local-first macOS notes workspace with an agent that works in the open. Notes stay at the center of the screen; the agent lives in a compact activity panel that shows what it read, what it changed, and which provider handled the request.

![Cursor Note workspace](docs/assets/cursor-note-workspace.png)

The repository contains a browser demo and an Electron desktop app built from the same React interface. The browser demo uses an explicitly labelled offline provider and in-memory storage. The desktop build persists notes to SQLite and can use the Codex CLI through an existing Sign in with ChatGPT session.

## What works today

- Create, select, rename, edit, and delete notes.
- Autosave desktop notes through the renderer bridge into local SQLite storage.
- Start with a usable local workspace on first launch instead of an empty shell.
- Ask the agent to update the active note and follow its activity in the floating panel.
- Use the bundled Codex CLI route in the desktop app, with schema-constrained responses and conflict-safe writes.
- Deliberately use the deterministic offline provider with `CURSORNOTE_AGENT_PROVIDER=mock`.
- See clear loading, empty, saving, provider, and error states.
- Use the workspace at desktop and narrow widths without horizontal overflow.

![Cursor Note agent interaction](docs/assets/cursor-note-agent.png)

## Architecture

| Area | Package | Responsibility |
| --- | --- | --- |
| Shared interface | `lib/session-ui` | React workspace, note editing, onboarding, and visible agent activity |
| Session engine | `lib/session-core` | Session and artifact types, agent turn normalization, conflict checks, and deterministic mock behavior |
| Desktop shell | `desktop` | Electron main/preload processes, IPC, SQLite persistence, permissions, tray/hotkey behavior, and the Codex provider |
| Browser demo | `artifacts/mac-session-agent` | Vite entry point backed by an in-memory bridge and the labelled offline demo provider |

The renderer only talks to a `DesktopBridge`. In the browser that bridge is an in-memory preview; in Electron it crosses IPC into the main process, where SQLite and the agent provider live. This keeps credentials and filesystem access out of the renderer while allowing both targets to share the same UI and core behavior.

## Setup

Cursor Note is developed with Node.js, pnpm, TypeScript, React, Vite, and Electron. The desktop target requires macOS.

```bash
pnpm install
pnpm --filter @workspace/session-agent-desktop rebuild:native
```

Run the browser demo at `http://localhost:4174`:

```bash
pnpm --filter @workspace/mac-session-agent dev
```

Run the desktop app with the live Codex route:

```bash
pnpm --dir desktop exec codex login
pnpm --dir desktop exec codex login status
pnpm --filter @workspace/session-agent-desktop dev
```

Run the desktop app with the offline deterministic provider:

```bash
CURSORNOTE_AGENT_PROVIDER=mock pnpm --filter @workspace/session-agent-desktop dev
```

The native rebuild compiles `better-sqlite3` for the pinned Electron runtime; rerun it after changing Electron or wiping `node_modules`. The desktop package also supports a production build followed by `pnpm --filter @workspace/session-agent-desktop start`. It is not yet packaged, signed, or notarized as a distributable `.app` or `.dmg`.

## Verification

```bash
pnpm run typecheck
pnpm test:session-core
pnpm --filter @workspace/mac-session-agent run build
pnpm --filter @workspace/session-agent-desktop run build
```

The focused suite covers agent request normalization, write conflict behavior, Codex response validation and fallback rules, and SQLite persistence across a close/reopen cycle. A live Codex smoke test is opt-in because it requires a local login and network access; deterministic tests run without credentials.

## Privacy and security

- Desktop notes and sessions are stored in a SQLite database under Electron's `userData` directory. There is no cloud sync.
- The browser demo is in-memory and resets when the page reloads.
- Live agent requests leave the machine only when the Codex route is selected. The offline provider does not make model requests.
- The Codex request contains bounded note/session context, omits local image and filesystem paths, treats captured content as untrusted input, disables tools, and requires a versioned JSON schema.
- Writes include the expected artifact version, so a stale agent response cannot silently overwrite a newer edit.
- Authentication and CLI availability failures can fall back to the visibly labelled offline provider. Policy, schema, and timeout failures remain visible instead of being hidden by a fallback.
- Do not commit Electron user data, credentials, exported sessions, or private design archives.

## Honest limitations

- Raw screen, transcript, and cursor capture currently use the mock provider seam. ScreenCaptureKit, Speech.framework, and Accessibility/CGEventTap adapters are planned, not implemented.
- Live Codex use requires macOS, a working local Codex installation, network access, and Sign in with ChatGPT.
- The editor is a focused plain-text/Markdown surface rather than a rich-text editor.
- There is no sync, collaboration, account system, import/export workflow, or mobile app.
- Desktop packaging, code signing, hardened-runtime entitlements, and notarization remain future work.

## Project status

This is a credible portfolio MVP: the note lifecycle, durable desktop storage, shared bridge architecture, offline demo, bounded live provider route, focused tests, and responsive workspace are implemented. Native capture and distribution work are intentionally left on the roadmap rather than represented as finished features.

## License

[MIT](LICENSE)

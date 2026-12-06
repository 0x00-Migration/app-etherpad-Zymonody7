# Etherpad for Dopame OS

Real-time collaborative rich-text pad editor migrated from upstream [Etherpad](https://github.com/ether/etherpad) (`v3.3.22`, commit `f9310fc`) into a Dopame OS desktop application.

- **License**: Apache-2.0 (see [`LICENSE`](./LICENSE) preserved in repository root).
- **Upstream Credit**: Based on [ether/etherpad](https://github.com/ether/etherpad) `v3.3.22` (`f9310fc`).

## Architectural Adaptations for Dopame OS

1. **In-DOM Ace Editor Host (`src/static/js/ace_dom.ts`, `ace.ts`, `ace2_inner.ts`, `scroll.ts`, `caretPosition.ts`, `pad_editor.ts`, `pad_editbar.ts`, `skin_variants.ts`)**:
   - Dopame OS's `libacde` webview isolates `<iframe>` sub-documents (`iframe.contentDocument === null`).
   - When `contentDocument` is unavailable, Etherpad's nested `ace_outer` -> `ace_inner` iframes are transparently hosted as in-DOM elements (`#ace_outer_host`, `#ace_inner_host`, `#innerdocbody[contenteditable="true"]`) backed by lightweight `Document`/`Window` proxies so caret tracking, typing, bold/list formatting, line numbers, and Socket.IO OT sync work natively.
2. **Timeslider History Playback (`src/node/hooks/express/specialpages.ts`, `src/static/js/pad_mode.ts`, `src/static/js/timeslider.ts`)**:
   - Because `libacde` does not navigate HTTP URLs inside nested `<iframe>` elements, clicking **Timeslider** in Dopame navigates cleanly to `/p/:padId/timeslider` (removing the forced redirect on non-embed visits), with **Return to live** / **Return to pad** returning directly to `/p/:padId`. Direct `postMessage` bridging is also implemented in `pad_mode.ts` + `timeslider.ts` for environments that load embed iframes.
3. **Persistence in `ACDE_APP_DATA` (`src/node/utils/Settings.ts`, `AbsolutePaths.ts`, `APIKeyHandler.ts`, `updater/index.ts`, `src/node/db/LocalUeberDB.ts`)**:
   - All mutable runtime state (`dirty.db`, `settings.json`, `credentials.json`, `SESSIONKEY.txt`, `APIKEY.txt`, `update-state.json`) defaults into `process.env.ACDE_APP_DATA` so pads, revision history, chat logs, and user preferences survive full quit and reopen.
   - `LocalUeberDB` replaces `ueberdb2`'s 12 dynamic optional SQL/NoSQL driver requires with a pure-JS `dirty-ts` + in-memory backend that bundles cleanly with `Bun.build` and runs without native addons on Linux `x86_64`.
4. **Prebuilt Frontend Assets (Zero Runtime `esbuild`) (`scripts/prebuild-frontend.ts`, `src/node/utils/Minify.ts`, `specialpages.ts`)**:
   - Frontend bundles (`padbootstrap.min.js`, `timesliderbootstrap.min.js`, `indexbootstrap.min.js`) and 45 CSS / 6 JS files under `src/static/prebuilt/` are built ahead of time at migration/build time. `esbuild` is only in `devDependencies` and never invoked at runtime.
5. **Networking, Multi-Window & In-Page Dialogs (`src/node/coreModules.ts`, `PadMessageHandler.ts`, `acdeApi.ts`, `src/static/js/acde_dialogs.ts`, `public/acde-bridge.js`)**:
   - `trustProxy` is enabled and `socketIo.allowedOrigins` includes `http://acde.local`.
   - `PadMessageHandler.ts` checks `acde-window` handshake headers so concurrent Dopame windows sharing cookies on the same pad are not disconnected as duplicate tabs (`userdup`).
   - All native `alert()` / `confirm()` / `prompt()` calls in frontend code were replaced with accessible in-page modals (`role="dialog"`, `aria-modal="true"`).
   - Express backend endpoints under `/_acde/*` and `public/acde-bridge.js` provide `acde:actions`, `acde:open`, and `acde:window` (`open-pad` request) integration.

## Services & Storage Shipped

- **Backend**: Express + Socket.IO server (`server.ts` -> `src/node/server.ts`), bound via Dopame `acde-listen` unix socket (`port: 9001` in `acde.config.jsonc`).
- **Database**: Embedded pure-JS `dirty-ts` file store (`$ACDE_APP_DATA/dirty.db`), no external DB daemon required.
- **Static & Core Runtime Assets**: `src/` and `var/` shipped via `backend.files`, plus `public/acde-bridge.js` served locally by Dopame so `acde:*` runtime modules load properly.

## Core Feature Verification Checklist

1. **Create a pad, type and format text (bold, lists)**:
   - Open `/` -> enter pad name (or click **New Pad**), type text in `#innerdocbody`, select text and click **Bold** (`<b>`), click **Unordered List** (`<ul>`) and **Ordered List** (`<ol>`).
2. **Two windows on the same pad live sync**:
   - Click **+ Window** (`#acde-btn-newwindow`) in a Dopame desktop session to open a second window on the same pad via `acde:open`. Typing in either window propagates live over Socket.IO (`USER_CHANGES` -> `NEW_CHANGES`).
3. **Timeslider plays back history**:
   - Click **Timeslider** in the top-right toolbar -> `#ui-slider-bar` and `#revision_label` appear -> click step backward (`#leftstep`) and **Play/Pause** (`#playpause_button_icon`) to replay revisions -> click **Return to pad** to resume editing.
4. **Export as HTML and Plain Text**:
   - Click **Import/Export** -> click **HTML** (`#exporthtmla`) or **Plain text** (`#exportplaina`) -> downloads formatted HTML (`/p/:pad/export/html`) and plain text (`/p/:pad/export/txt`).
5. **Chat across windows**:
   - Click **Chat** (`#chaticon`), type a message in `#chatinput`, press `Enter` -> message is persisted and broadcast live over Socket.IO (`CHAT_MESSAGE`) to other connected clients/windows.

## New Features (+4)

1. **Pad Directory & Search Sidebar/Drawer**:
   - Accessible from both the home screen (`Saved Pads Directory`) and the pad toolbar (**Pads** button `#acde-btn-directory`). Lists all pads saved in `ACDE_APP_DATA` with word count, revision count, text snippet, live search filter, quick open, open in new window, and in-page confirmed deletion.
2. **Live Word, Character & Reading-Time Statistics Bar**:
   - Bottom status bar (`#acde-stats-bar`, `role="status"`) tracking live words, characters, lines, and estimated reading time (`200 WPM`) as the user types or receives remote Socket.IO updates.
3. **One-Click Pad Templates**:
   - **Templates** toolbar menu (`#acde-btn-templates`) inserts structured **Meeting Notes**, **Technical Spec**, or **Checklist** templates directly through Ace OT (`callWithAce`) so edits are undoable and synced to peers.
4. **Pad Duplicate & Markdown Export**:
   - **Duplicate** button (`#acde-btn-duplicate`) opens an in-page prompt modal and clones the active pad (preserving revisions, formatting, and chat via `pad.copy()`) to a new pad ID.
   - **Markdown (`.md`)** export is available both as a one-click toolbar button (`#acde-btn-export-md`) and inside the **Import/Export** popup (`#exportmarkdowna`), converting Etherpad HTML to clean Markdown via `/_acde/pads/:padId/export-md`.

## Manager AI Operability & Callable Actions

- **Accessible UI**: Core formatting buttons, list toggles, Timeslider controls, Import/Export links, Chat toggle/input, and all new workspace buttons expose explicit `aria-label` attributes, semantic roles (`toolbar`, `dialog`, `status`, `textbox`, `menu`), and visible status labels.
- **Declared `acde:actions` (6 actions in `acde.config.jsonc`)**:
  - `list_pads`: List all pads in `ACDE_APP_DATA` with metadata (`revCount`, `wordCount`, `charCount`, `snippet`).
  - `create_pad`: Create or open a pad (`padId`, optional `text`).
  - `get_pad_text`: Read current plain text and revision count of a pad.
  - `set_pad_text`: Update a pad's plain text and push live Socket.IO updates to open windows.
  - `export_pad`: Export pad contents in `html`, `txt`, or `markdown`.
  - `send_chat_message`: Persist and broadcast a chat message (`padId`, `text`, optional `authorName`) to open pad windows.

## Verification Commands

```sh
bun install --frozen-lockfile
acdev check
acdev check --platform linux
acdev build
acdev test
```

## AI Tools Used

- **Claude Code / Gemini / Antigravity**: Used for Dopame runtime diagnostics, in-DOM Ace host adaptation, Timeslider/Socket.IO integration, UI/action implementation, and Playwright/`acdev test` E2E authoring.

## Known Limitations

- **Multi-window `+ Window` in single-app dev/test sessions**: `acde:open` requires a Dopame Desktop session; when running standalone in single-app `acdev dev` / `acdev test`, clicking **+ Window** displays an in-page notice instead of launching a second OS window. Bidirectional multi-client sync and chat are verified in single-app `acdev test` via a second live Socket.IO client session.
- **LibreOffice conversions**: `.doc` and `.odt` export remain disabled unless `soffice` is configured in `settings.json`; HTML, Plain Text, Markdown, PDF, and `.etherpad` exports work natively.
- **Plugins**: Default migration ships `ep_etherpad-lite` core without external npm plugins (`var/installed_plugins.json` is `[]`).

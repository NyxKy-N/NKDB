# NKDB · Database Design Toolkit

> Local 5.0 development branch. Use isolated data and the [migration guide](docs/5.0/implementation.md). See the [migration matrix](docs/5.0/matrix.md), [animation timing](docs/5.0/motion.md) and [validation report](docs/5.0/validation.md) for known gaps. The public links below still describe 4.5.0.


> Author: **NyxKy** · AI helpers: **DeepSeek, GPT and Gemini** · Web: <https://nkdbweb.vercel.app/#/>

A local-first database design and modelling toolkit inspired by [designerdb.io](https://designerdb.io/#tools):
ER modelling, NoSQL document modelling, relational-algebra expressions and an ER → relational-schema translator.
The interface is available in **English, 中文 and Italiano**, with light, dark and high-contrast palettes.

## License

Copyright © 2026 NyxKy

NKDB's original code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).
You can study, modify and share it for permitted purposes, including personal study
and classroom use. The license also covers the organizations listed in its
“Noncommercial Organizations” section. For commercial use outside those grants,
obtain separate permission from the rights holders.

When sharing copies or modifications, include the license or its URL and retain
any required notices. The license does not claim ownership of your own diagrams
or project data. Third-party components, fonts and other externally owned assets
retain their own terms. See [Third-party notices and source links](THIRD_PARTY_NOTICES.txt).

## NKDB 4.0

Open the [web app](https://nkdbweb.vercel.app/#/) or [download the 4.5.0 release](https://github.com/NyxKy-N/NKDB/releases/tag/v4.5.0). Export your projects in 3.x first. Keep your original data until you have verified the imported workspace, history and attachments. Use the same browser profile and site address for a web upgrade. Close 3.x before opening the new desktop app. Install 4.0 manually. The older Electron updater does not install Tauri packages.

The web client uses Vue 3, TypeScript and Vite. Run the following in the repository root with Node 22.12+ and serve `next/dist`. The root HTML and assets are inputs for the build. The [3.x maintenance branch](https://github.com/NyxKy-N/NKDB/tree/backup/3.x) preserves the previous release.

```sh
npm ci --prefix tools/collab --ignore-scripts
npm ci --prefix desktop --ignore-scripts
npm ci --prefix next
npm --prefix next run build
```

The web client stores drafts and history in localStorage and IndexedDB. Desktop workspaces are local. Optional Google and GitHub sign-in uses Supabase for identity and device coordination. See [account and device sync](docs/account-device-sync.md) for storage and connectivity limits. Joining a room, sharing previews or using private backups sends data over the network. The first visit shows a multilingual migration guide. Reopen it under [Changelog](https://nkdbweb.vercel.app/#/changelog/4.0.0).

## Home

The 4.0 landing page introduces the tools through an animated gallery, a draggable ER example and a simulated collaboration demo. Scrolling to the end leads into Projects. Old `#/classic` bookmarks open the current landing page. If the gallery cannot load, NKDB opens Projects directly.

## Editorial interface

The Alt Shift–inspired language is applied to **every page**, not just the landing page (`assets/css/editorial-ui.css`, loaded after `style.css`):

- **Navigation** — floating pill links, an active pill, a rounded Settings pill and a **Menu** pill; the header floats over the content with a frosted-glass bar.
- **Menu pill** — the header keeps only the brand and a single Menu pill. Hover or click it to unfold designER, translatER, noER, designQT, **Settings** and **About** inside the same pill; click Menu again (or press `Esc`) to fold it back. Phones open the same list as a full-height drawer.
- **Buttons & controls** — every button is a pill with a translucent, backdrop-blurred surface; primary actions use the electric blue accent, destructive actions red; inputs, selects and segmented controls follow the same glass treatment.
- **Panels, cards, tables, canvas** — translucent frosted panels with hairline borders and generous radii; the ER/RA/noER canvases sit inside an inset rounded frame.
- **Menus, modals & toasts** — node menus, chip menus, the settings modal and toasts all use heavy gaussian blur (`backdrop-filter`) over the page.
- **Typography** — Space Grotesk for UI, SF Mono for labels and counters (small uppercase, wide tracking), Anton reserved for display type. The semantic palette lives in assets/css/theme.css.
- **About page** (`index.html#/about`) — editorial hero with an `ABOUT` display title, cards for **the author (NyxKy)** and **the helper (Deepseek)** with avatars and links, followed by a project fact table (what it is, tools, stack, inspiration, source, licence).

All new interface strings are translated into Chinese and Italian; the English build has no CJK leaks. Layouts are verified at 1440 / 1024 / 390 px with no horizontal overflow.

---

## Quick start

1. Open the hosted site or run the web build above.
2. For local testing, serve `next/dist` with `python -m http.server 8080 --bind 127.0.0.1 --directory next/dist` and open <http://127.0.0.1:8080/>.
3. Pick a tool from the navigation bar, or deep-link directly:

| Page | URL |
| --- | --- |
| Home | `index.html#/` |
| designER | `index.html#/tools/er` |
| translatER | `index.html#/tools/translater` |
| noER | `index.html#/tools/noer` |
| designQT basic | `index.html#/tools/ra` |

The language defaults to **English**; open the header **Menu** pill → **Settings** → Language.
Choose a theme and one of seven accent colours that retint buttons, links, canvas edges and highlights.

---

## The four tools

### 1. designER — relational model design

- Infinite canvas: draw **entities**, **attributes** (small circles attached around the entity), **relationships** (flat wide diamonds) and **ISA generalizations**;
- Attributes: single / multi-valued (`(0,N)`), composite (pill shape with sub-attributes fanned around it), primary keys (black circle; **white circles + a chain line with a dot = composite key**), plus a "plain attribute" option with no cardinality badge;
- **Foreign keys**: in the entity's *Foreign key* section choose the primary key of the entity on the other end of a relationship (`+ Add foreign key`); it is stored on the entity and shown inside the entity box as a `FK Entity.attribute` chip next to the composite-key chip, and removed automatically when the referenced key, entity or relationship disappears;
- Every element is editable: double-click to rename, click to open its menu (Rename / Link / Delete), drag to move, click a cardinality `(0,1)` chip to change it, click a `(t,e)` ISA label to pick one of the four generalization kinds (Total/Partial × Exclusive/Overlapping);
- **Automatic checks** (errors / warnings / notes, each points at the element), then refactor into a **logical schema** (keys, foreign keys, unique constraints) shown in *Logical schema*;
- **Auto layout** arranges entities by ISA hierarchy, keeps relationships near their participants, avoids overlaps and routes connection lines around other elements;
- Save / open models in the browser; export JSON, or import a saved deepDB JSON **and designerdb.io-style `.er` files** (entities, relationships, participations and attributes are converted automatically);
- Generalizations: select an entity and press **Link entity (create ISA)**, then click another entity ? the selected one becomes its **child**; an entity can have many children but only one parent, chains are allowed, cycles are rejected, and the connector is always drawn from the centre line of both entities.

### 2. translatER — ER → relational schema (hand-written)

- The left pane shows the source ER model: entities (with PK-marked attributes), relationships (participants + cardinality) and relationship attributes;
- Load a model with **Sample ER / Open saved ER / Import JSON** (`.json` or designerdb.io `.er`) and press **Translate** for a one-click conversion, or press **New** and type the schema yourself;
- Type a table name: it is matched **case-insensitively** against entity/relationship names, upper-cased, and the opening parenthesis is added for you;
- Type attribute names separated by `,` (or press Enter) to add them as chips;
- Click a chip to toggle **PK** / **FK** / delete — **an attribute can be both PK and FK at the same time**;
- Attribute order is automatic: PKs first (in the order you set them), then FKs, then the rest;
- **PK** is drawn as one continuous underline (multiple PKs share a single line); **FK** is appended as `(FK)`; copy/download prints `NAME (a(PK), b(FK))`;
- **Done** validates the schema and lists problems below it: unnamed/duplicate tables, no attributes, duplicate attributes, no PK, tables that do not exist in the ER model, **and a column-by-column comparison with the ER model** — extra columns are errors, missing model columns are errors, but **FK columns are exempt from the name comparison** (FKs may be renamed).

### 3. noER — NoSQL document model design

- Design collections as cards: fields with types (`string / number / boolean / date / objectId / object / array / ref / mixed`), nested objects, arrays of objects, references between collections;
- Automatic checks for naming, references and nesting; reference lines drawn between cards;
- Save / open, export / import JSON.

### 4. designQT basic — relational algebra

- Build an expression tree with σ (select), π (project), ρ (rename), ⋈ (join), × (product), ∪, ∩, − and γ (aggregate);
- Drag nodes or whole subtrees; click a dashed placeholder then an operator to fill it; selecting an existing node wraps it into a new operator;
- Output fields are inferred live; the standard expression text can be copied or downloaded; checks report missing parameters.

---

### Design workflow in the development build

- **designER** supports alternate keys, custom cardinalities, derived fields and a preview for extracting a multivalued attribute.
- **translatER** offers classic and tabular views of the same fields. It can bind foreign keys to target columns and check their order and types. In Standard, use Dependencies on a field for functional dependencies (up to 16 attributes). DDL import previews a subset of SQL and never executes input. Review unsupported constraints before export.
- **noER** supports nested fields. Standard can infer a collection from JSON samples and export JSON Schema or a MongoDB validator.
- **designQT** can read available relational tables. The expression editor accepts a subset of relational algebra and exports ASCII, LaTeX and MathML.

In Standard, open a project card’s management menu and select **Dictionary & checks**. Search and export the filtered list as CSV or Markdown. Review linked field names before applying a change. Domain bounds and example values are design metadata. They do not automatically become database constraints.

**Italiano** · Progetti → Gestisci → Dizionario e controlli. Verifica i collegamenti prima di rinominare i campi. Le espressioni libere non vengono riscritte.

**中文** · 项目 → 管理 → 数据字典与检查。改名前核对关联字段，自由表达式不会自动改写。先保留原始文件，再导入旧项目。

## Interface details

- **Settings** (gear): language and accent colour; the panel grows out of the button and shrinks back into it;
- Accent changes repaint buttons, links, canvas edges and highlight rings;
- Toasts, modals, menus and drawers animate in and out with a matching reverse animation (all 250–420 ms, respecting `prefers-reduced-motion`);
- Side panels collapse with the `‹` `›` buttons on the canvas edge; on tablets they become slide-in drawers (one at a time), on phones they become bottom sheets;
- On tablets/phones a quick-action bar (add entity / relationship / attribute, etc.) sits at the bottom of the canvas;
- The left panel can be resized by dragging its right edge (desktop, minimum = default width);
- Footer: project author, avatar, GitHub link and shortcuts.

## Responsive

- **Phone sheets**: panels slide up from the bottom with a grip bar - drag the bar down to close them (they cannot be expanded further). The circular sidebar buttons sit at the bottom corners and show **↓** when the panel is closed (tap to open) and **↑** when it is open (tap to close).

- **Desktop** (> 1024 px): three columns — tools, canvas, properties; both side panels collapsible;
- **Tablet** (641–1024 px): full-width canvas, side panels are exclusive drawers, left-panel groups become accordions, bottom quick-action bar;
- **Phone** (≤ 640 px): panels become bottom sheets, the quick-action bar spans the bottom, the canvas auto-fits the model (down to 20 % zoom so nothing is clipped), navigation scrolls horizontally.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `Delete` | Delete the selected element (or attribute) |
| `Esc` | Cancel selection / linking / close menus |
| Double-click | Rename inline |
| Mouse wheel | Zoom the canvas |
| Drag empty canvas | Pan |

## Autosave

Every tool keeps a **draft** in `localStorage`, so refreshing the page does not lose work:

- `designerdb:v1:draft:er` — ER model + viewport
- `designerdb:v1:draft:noer` — document model + viewport
- `designerdb:v1:draft:ra` — expression tree + viewport
- `designerdb:v1:lang`, `designerdb:v1:accent`, `designerdb:v1:panels`, `designerdb:v1:lbw` — preferences
- `designerdb:v1:store:<kind>:<name>` — named saves created with Save

Exported / saved file names use English defaults (`untitled-er-model.json`, `.noer.json`, `.ra.json`, `schema.txt`).

## Project structure

- `next/` contains the Vue 3 and TypeScript workspace, the editor controllers and the Vite packaging pipeline.
- `next/src-tauri/` provides the Rust desktop host, SQLite storage and legacy imports.
- `tools/collab/` contains collaboration and transport code.
- `preview-motion/` supplies the homepage scene. The build copies the required assets.
- `assets/` contains shared runtime resources and legacy inputs.
- `docker/` provides private storage and the web server.

Read the detailed [3.x to 4.0 changelog](CHANGELOG.md) in English, Chinese or Italian.

## Exported files on Windows

Browsers normally write exported files through the **Save dialog** (File System Access API), and those files open
normally. If you ever get an *"Windows cannot open this file because of security settings"* or *"This file came from
another computer"* message, the file carries the "downloaded from the internet" mark:

1. Right-click the file → **Properties** → tick **Unblock** → **OK**; or
2. Open it with a text editor (Notepad / VS Code) and save a copy under a new name; or
3. Use **Copy** in the app and paste the content into your own file.

## Notes

- The site is a teaching implementation inspired by [designerdb.io](https://designerdb.io/#tools); it is not affiliated with the official project.
- No tracking, no network requests, no build step — everything (icons, illustrations and animations included) is plain HTML/CSS/JS.
- Local drafts live in your browser; use **Export / Download** to keep a copy.


### Multiplayer editing in the source build

Click **P2P** in any of the four editors and copy the invitation. Anyone with the link can edit all four diagrams, so share it only with trusted people. All editors need the same protocol. Finish sessions on v2.3.4, export the project, then start a new room in this build. See [hosting, recovery and testing](docs/collaboration-v6.md).

**★** marks the current host. Choose **P2P → Leave room** to leave without interrupting the other editors. The earliest remaining synchronized editor takes over automatically. An abrupt disconnect normally takes about 11–14 seconds to detect. If two people join simultaneously their session IDs break the tie. Reopen the original invitation or click **P2P** after leaving to rejoin and load the current shared model. A returning participant does not preempt the new host.

Each editor keeps a separate local draft. IndexedDB stores an encrypted recovery checkpoint for the room. Keep your invitation private and export a copy before leaving. A new device needs another participant or a private backup. Network partitions can temporarily produce different hosts. Reconnected editors exchange state vectors and merge changes through Yjs. Text edits merge by character. Simultaneous changes to a single scalar converge on one value. Each tool has session-local undo and redo.

The invitation secret stays in the URL fragment. WebRTC (PeerJS signaling) and a public WebSocket relay (HiveMQ, port 8884) start in parallel. Updates use AES-GCM on both paths. Services may observe connection metadata. Sharing requires at least one reachable path and a secure context. Public services have no availability guarantee. Local editing needs no network.

### Docker (Linux amd64)

Build from source with `docker compose up --build -d`. To import a local Linux AMD64 build, run the commands below. Keep the existing Compose project name and volume when upgrading. See [migration and rollback](docs/migration.md).

```sh
docker load -i NKDB-4.5.0-docker-linux-amd64.tar.gz
docker run --rm -p 127.0.0.1:8080:8080 nkdb:4.5.0
```

Open http://localhost:8080/ or build from source with `docker build -t nkdb:local .`. For remote guests, expose the app through a reachable HTTPS reverse proxy and create the invitation from that public URL. A localhost URL points to each guest's own computer. Docker serves the editor, while drafts stay in the browser.

Rebuild the optional collaboration bundle with `cd tools/collab && npm ci && npm run build`. With Python Playwright and Chromium installed, run `TEST_URL=http://localhost:8080/ python tools/collab/test_sync.py` from the repository root. This test uses the external signaling and relay services with temporary sample data.

Use the same test environment with `tools/collab/test_handoff.py` to test succession, return and abrupt disconnects. Set `CHANNEL=direct` or `CHANNEL=relay` to exercise each transport alone.

## NKDB 4.5.0

| Download | Package |
| --- | --- |
| [Windows x64 Standard](https://github.com/NyxKy-N/NKDB/releases/download/v4.5.0/NKDB-4.5.0-windows-x64-setup.exe) | Setup |
| [Windows x64 Exam](https://github.com/NyxKy-N/NKDB/releases/download/v4.5.0/NKDB-Exam-4.5.0-windows-x64-setup.exe) | Setup |
| [macOS Universal](https://github.com/NyxKy-N/NKDB/releases/download/v4.5.0/NKDB-4.5.0-macOS-Universal.zip) | Intel and Apple Silicon, both editions, one DMG and English, Chinese and Italian PDF guides |
| [Docker Linux amd64](https://github.com/NyxKy-N/NKDB/releases/download/v4.5.0/NKDB-4.5.0-docker-linux-amd64.tar.gz) | Docker image archive |

macOS 14 or later. Open the ZIP and use the included DMG to drag either or both apps into Applications. Apps are ad-hoc signed, without Developer ID or Apple notarization. Verify your source before following [Apple’s opening instructions](https://support.apple.com/en-us/102445). Update manually by replacing the apps after exporting backups. See the [Mac release process](.github/workflows/mac4.yml).

**Shared versions.** Once connected to two-way WebDAV or a private workspace, new manual and automatic checkpoints are queued for upload by default. Previous history and recovery points stay local unless shared explicitly. In Projects → Save history → Shared versions, turn off automatic sharing, check the index, or restore a checkpoint as a separate project. The queue survives a reload with the same binding. Disconnecting cancels outstanding uploads and keeps local copies. Browser closure ends private server sessions. An index holds up to 100 versions. Clear individual snapshots or automatic versions separately on this device or across devices. A shared deletion removes the corresponding file for everyone. Local copies and the workspace head are unaffected. Size totals cover serialized snapshots, not provider backups or trash. Legacy sizes may be unknown. Back up the entire storage folder. Use server and client 4.5.0 together for cleanup. WebDAV needs strong ETags, conditional writes and DELETE permission, including CORS for direct connections. Interrupted deletion can be retried. Interrupted uploads may leave unlisted files if the original queued snapshot is discarded.

**Project versions.** Choose ER changes on a saved version to see added, removed and modified nodes. Use the text comparison for field details. Open a second project with Manage / New tab. Use Ctrl+K to search for projects, tools and ER elements.

**Room versions.** Update all members before using shared history. Save for everyone records the four tools in the encrypted room. The history targets ten versions within a 3 MB budget, with a 2.4 MB single-version limit and a transport size guard. Larger rooms still request local checkpoints. Only the current host can initiate a restore in the app. A recovery point is written first. Session activity shows the latest 100 observed changes and can group edits or attribute forwarded changes to the forwarding peer. It is not an audit log. Admins can ask the host to disconnect editors. Roles reset on host changes. Editor links grant full shared editing capability. Use a separate read-only link for observers.

**Private server sync.** Upgrade the NKDB server and client together. In Projects, use Connect to download an isolated workspace or Create on server to publish under an unused name. Only the active linked workspace syncs. Local edits are queued after 1.5 seconds and remote changes checked about every 5 seconds. Offline changes are retried on reconnect. Compare conflicting edits before replacing a version. Disconnect removes this tab’s session authorization and keeps local and remote data. Use HTTPS on a trusted device. Session storage is accessible to scripts on this origin. Cross-origin servers must expose ETag and X-NKDB-Sync via CORS and support conditional requests. Use one sync service per workspace.

**Two-way WebDAV.** In Projects / Add cloud, connect to a trusted server and list files. Select **Auto-sync** to initialize from the local project or **Start from cloud** to initialize from an existing .nkdb file. Back up both before confirming. The first transfer replaces the selected destination. The active project checks for updates about every 20 seconds and on focus or reconnection. Remote changes restore the model and database in place with a local recovery point. Project names, view preferences and local recovery history are managed separately. Incoming replacements wait during collaboration. After a common snapshot is available, independent fields and additions with distinct stable IDs merge automatically. Competing edits, ambiguous ordering and delete/edit conflicts pause the transfer. Review the cloud copy, download a backup and explicitly choose which copy to keep. The toolbar shows sync state. Projects lists authorizations for this device. Use separate app passwords to revoke remote devices at the provider. Trash retains projects until manually purged after 30 days. Removing a local project leaves cloud files intact.

Use HTTPS on a private browser profile. The app stores the authorization encrypted with a non-exportable Web Crypto key in IndexedDB and reconnects on the same origin and profile. Other scripts with access to this origin may still use the key. Choose **Stop sync** to forget access. Clearing site data, private browsing, a revoked password or a change of origin may require reconnection. Without Web Crypto, access lasts for this tab only. Use strong ETags, allow GET, PUT, PROPFIND and the Authorization, Depth, Content-Type, If-Match and If-None-Match headers in CORS, and expose ETag.

**Reports and offline use.** Add a title and school, then export Word, HTML or print. DOCX includes a static contents list and footer page fields. Browser print pagination depends on print support. Install from Projects or add to the home screen. Load online once over HTTPS or localhost to cache the editor. Network services still need a connection.

To rebuild the Word exporter, run `npm ci` and `npm run build` in tools/word. See assets/vendor/word-notices.txt for dependencies.

Expand **Save history** on a project card to compare a version with the current project or restore it in place. Restoring keeps a recovery point. Up to 30 entries are kept, with priority for manual versions. Leave collaboration before restoring. Room guests save encrypted checkpoints separately from their personal drafts.

From Projects or Report, choose **Import ER diagram** to open an ER JSON, .er or .nkdb model as a separate project. Use the report language and print controls for PDF output, or export HTML. In an active room, **Save for everyone** requests local encrypted checkpoints and counts acknowledgements from online peers. Keep the invitation to reopen checkpoints on the same device.

Docker also supports [server-side WebDAV](docs/docker-webdav.md) for private networks. The standard local volume remains the default.

[Download NKDB 4.5.0](https://github.com/NyxKy-N/NKDB/releases/tag/v4.5.0). Windows builds target x64 Setup only. Standard and Exam use separate profiles. Export before switching. The Exam edition is a teaching editor, not a locked-down browser.

Open **Projects** to import an existing project or upload a new copy to a trusted WebDAV server with CORS enabled. Prefer HTTPS. HTTP transmits credentials and data in clear text and may be blocked on HTTPS pages. Use Docker server-side WebDAV for private HTTP endpoints. Replace an existing .nkdb file only when the server provides a strong ETag. Use **Settings → Storage and recovery** for a checked backup of the current project. Keep the optional password separately. Passwords cannot be recovered. Backups and WebDAV exports are different operations. WebDAV uploads contain plain project JSON.

## Workspace

Projects and Report share the workspace. Open Settings for display options, identity and shortcuts. Previous project data is retained. Releases support Windows x64, macOS Universal and Docker Linux amd64.

Live editing includes the designER diagram, translatER tables and columns, noER collections and fields, and the designQT tree. Switch tools in the room bar. The translatER source tracks the shared ER diagram while manual tables remain editable. Reports and other workspace pages stay local. Conflicting replacements of the same tree slot can supersede each other. Choose either a designER preview or a read-only summary of all four tools while the publisher stays connected. Host controls depend on cooperating clients. To exclude old link holders, start a new room and share its invitation privately.

For optional shared storage on a trusted Docker instance, set NKDB_TOKEN to a random secret of at least 24 characters in your environment. Start with:

    docker run --rm -p 127.0.0.1:8080:8080 -v deepdb_data:/data -e NKDB_TOKEN nkdb:4.5.0

Use HTTPS for remote access. The token grants shared access, without per-user accounts. Private workspace files are plain JSON on the server. Configure room storage before creating a room to save encrypted snapshots. Keep the original invitation and server token for recovery. Only successfully uploaded changes can be recovered.

Rebuild Studio dependencies with `cd tools/studio && npm ci && npm run build`. Run tools/studio/test_studio.py and tools/collab/test_five.py with the Playwright environment above. For full recovery coverage set DEEPDB_TEST_TOKEN to the test server token.

Run tools/collab/test_workspace.py with TEST_URL and Python Playwright for multi-editor sync, late joins, refresh, takeover and return.

# NKDB 4.0 build and development

Install dependencies with npm ci in tools/collab, desktop and next, then npm run dev for the standard preview or npm run dev:exam for Exam. Development servers serve snapshots. Rebuild after source edits. Use npm run tauri -- dev for the native shell. Use npm run tauri -- dev --config src-tauri/tauri.exam.conf.json for the isolated Exam shell.

## Collaboration build

The previews use the checked-in browser bundle. When editing collaboration code, first run `npm ci` in both `next` and `tools/collab`. From the repository root run `npm --prefix next run check:collab`, `npm --prefix tools/collab run build` and then rebuild each preview. The strict check covers the session, the PeerJS adapter, model readers and the UI contract. Browser tests use the resulting bundle.

## Architecture

stage.mjs builds a native bootstrap and one shared Vue runtime for the editor and workspace routes. The home route stays outside Vue. screens.ts uses KeepAlive for workspace pages, including all four collaborative editors. projects.ts renders cards and tabs. panels.ts owns outlines, checks, validation output and collaborative navigation. nodes.ts renders entities, relationships, attributes, document collections, algebra cards and translation tables. controllers.mjs compiles four editor layouts into Vue components after edition filtering. inspector.ts and inspect-er.ts render the editor forms. Workspace navigation, project controls and shared dialog frames use workspace.ts. commands.ts dispatches actions for the four editors. menus.ts renders contextual menus and handles placement. export.ts and schema-export.ts handle diagram exports and schema serialization. router.ts provides typed lazy loading and retry. studio.ts registers project-page.ts and report.ts, with standard-only report-extras.ts and the Vue preferences panel. The studio entry retains a Docker capability marker. workspace-controller.ts coordinates local services. The staged scripts still provide parts of model mutations, application dialogs and editor lifecycle. Changes to their function names and signatures need corresponding updates in controllers.mjs. The collaboration entry point is `tools/collab/session.ts`. Model decoding and snapshot reuse live in `model-read.ts`, with field updates in `model-patch.ts` and text merging in `text-merge.ts`. From the repository root, run `npm --prefix tools/collab run build` after changing collaboration sources, then rebuild the preview to pick up `assets/js/sync.min.js`.

edges.ts rasterizes the ER, document and algebra edge layers with OffscreenCanvas in a dedicated Worker. The SVG stays available for interaction, export, unsupported browsers and frames awaiting a new bitmap. node-canvas.ts draws visible ER entities, relationships, selected states and weak entities on a viewport-sized canvas. hits.ts indexes visible node boxes, attribute markers, ISA paths and key circles in world coordinates. isa.ts builds the shared geometry used by the Worker and SVG export. board-pointer.ts handles marquee selection, group drag, pan, label offsets and keyboard shortcuts. Native inputs and semantic hit targets remain for text editing, keyboard navigation and fallback. Vue DOM remains available for interaction, rich states, accessibility and fallback. attribute-canvas.ts and card-canvas.ts draw plain attribute markers, collection cards and algebra cards. Interactive states, complex labels and rich decorations can fall back to DOM. schema.ts renders the standard edition logical schema panel.

## Editor regression checks

Run the scripts from the repository root with TEST_URL pointing to the built preview including its trailing slash. test_commands.py exercises ISA hit testing through the canvas and checks downloaded JSON, SVG and PNG files. test_board.py covers cancellation of multi-selection drags and attribute menus. test_serializers.py compares Standard output with the static distribution. Use separate isolated browser profiles and run test_clean.py against the Exam preview only. Avoid changing the served build during collaboration tests.

## Desktop data

The Tauri build uses workspace.sqlite3 in the application local data directory. Standard and Exam use different app identifiers. The first run copies supported project keys, named saves, drafts, project databases and history from the same WebView profile in one transaction. It retains the original browser data and an initial migration table. disk.ts verifies the copy before the router starts. Later launches rebuild an isolated working cache from SQLite. A short debounce groups draft writes. Checkpoints wait for the corresponding SQLite commit. A stale write fails its revision check and rolls back the batch. If a save fails, export the open project before closing the window.

The projects-v4 directory retains the latest deepDB/2 snapshot per project. Local backups opens a separate copy. These snapshots exclude history and remain independent of the trash. Neither the database nor these files are encrypted. Preserve the entire app directory, including SQLite journal files, when taking a filesystem backup with the app closed.

Install desktop dependencies with npm ci in desktop before building Tauri. The preview includes that platform's Electron runtime for migration, increasing bundle size. Close the previous app and back up the profile before upgrading. The first successful Electron import checks NKDB and deepDB for Standard or NKDB Exam and deepDB Clean for Exam. It uses temporary copies and intercepted loopback pages on ports 17872–17892 for Standard and 17972–17992 for Exam. Each edition reads only its own range. Supported project data, named saves, databases and histories merge into the local catalog in one transaction. Conflicting workspaces receive new IDs and distinct names. A completion marker prevents reimport. A locked profile or unreadable source may stop startup. Close the older app and retry. For subsequent changes or other profiles export backups and import them in Projects. Import password-protected backups from Settings. Check names, diagrams and history before removing any older installation. Reconnect external services in the new profile.

## Checks

On macOS, install the dependencies in desktop and next on the Mac itself. Run
`node next/smoke-macos.mjs` in a graphical desktop session. It builds both web
editions and runs hidden Tauri windows with unique identifiers and synthetic
Electron data. The reader checks the older profiles in Library/Application
Support. A SingletonLock symlink stops migration even if its target is absent.
Close the old application before migration. This test does not sign, publish,
or validate the installed app bundle.

From the repository root set TEST_URL to the served preview with a trailing slash. Run next/test_large.py, next/test_edit.py and next/test_vectors.py with Python for the editor and renderer. Run next/bench_large.py for synchronous insertion timing excluding background work. next/test_bridge.py exercises a simulated browser bridge and migration. Run cargo test --lib in next/src-tauri for filesystem and SQLite checks. On Windows run next/smoke.ps1 after building next/dist for a hidden WebView check with a fresh identifier. Run tools/studio and tools/collab integration suites against the corresponding builds with local test services.

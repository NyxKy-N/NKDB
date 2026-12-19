# NKDB 4.0 development preview

Run npm ci in next, then npm run dev for the standard preview or npm run dev:exam for Exam. Development servers serve snapshots. Rebuild after source edits. Use npm run tauri -- dev for the native shell. Use npm run tauri -- dev --config src-tauri/tauri.exam.conf.json for the isolated Exam shell.

## Architecture

stage.mjs builds a native bootstrap and one shared Vue runtime for the editor and workspace routes. The home route stays outside Vue. screens.ts uses KeepAlive for workspace pages, including all four collaborative editors. projects.ts renders cards and tabs. panels.ts owns outlines, checks, validation output and collaborative navigation. nodes.ts renders entities, relationships, attributes, document collections, algebra cards and translation tables. Existing editor actions, inspectors, history and sync protocols remain in the compatibility layer. Rebuild tools/collab with npm run build in that directory after editing session.js or snapshot.ts.

edges.ts rasterizes the ER, document and algebra edge layers with OffscreenCanvas in a dedicated Worker. The SVG stays available for interaction, export, unsupported browsers and frames awaiting a new bitmap. Text and form controls stay in the DOM.

## Desktop data

The Tauri build uses workspace.sqlite3 in the application local data directory. Standard and Exam use different app identifiers. The first run copies supported project keys, named saves, drafts, project databases and history from the same WebView profile in one transaction. It retains the original browser data and an initial migration table. disk.ts verifies the copy before the router starts. Later launches rebuild an isolated working cache from SQLite. A short debounce groups draft writes. Checkpoints wait for the corresponding SQLite commit. A stale write fails its revision check and rolls back the batch. If a save fails, export the open project before closing the window.

The projects-v4 directory retains the latest deepDB/2 snapshot per project. Local backups opens a separate copy. These snapshots exclude history and remain independent of the trash. Neither the database nor these files are encrypted. Preserve the entire app directory, including SQLite journal files, when taking a filesystem backup with the app closed.

Browser, Electron and Tauri profiles are separate. The application does not open another installation's private profile. Export projects or backups from the older app and import them in Projects. Import password-protected backups from Settings. Check names, diagrams and history before removing any older installation. Reconnect external services in the new profile.

## Checks

From the repository root set TEST_URL to the served preview with a trailing slash. Run next/test_large.py, next/test_edit.py and next/test_vectors.py with Python for the editor and renderer. Run next/bench_large.py for synchronous insertion timing excluding background work. next/test_bridge.py exercises a simulated browser bridge and migration. Run cargo test --lib in next/src-tauri for filesystem and SQLite checks. On Windows run next/smoke.ps1 after building next/dist for a hidden WebView check with a fresh identifier. Run tools/studio and tools/collab integration suites against the corresponding builds with local test services.

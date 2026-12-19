# NKDB 4.0 preview

Run npm ci in next, then npm run dev for the standard preview or npm run dev:exam for Exam. The preview serves a snapshot. Rebuild after source edits. Use npm run tauri -- dev for the native shell. Use npm run tauri -- dev --config src-tauri/tauri.exam.conf.json for the isolated Exam shell.

The site remains the compatibility layer. stage.mjs copies the existing shell, applies the shared Exam transformation when requested, and bundles the Vue controls into the lazy ER entry. Rebuild tools/collab with npm run build in that directory after editing session.js.

Use TEST_URL pointing to the served preview with a trailing slash and run python next/test_large.py from the repository root. Profiles and ports have separate browser storage. Test with exported copies of existing projects.

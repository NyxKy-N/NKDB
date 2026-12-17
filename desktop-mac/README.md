# NKDB for macOS

Use the single Universal ZIP from [NKDB releases](https://github.com/NyxKy-N/NKDB/releases/latest). Open one of the three guides before installation. The app bundles are ad-hoc signed without Apple notarization. Use an official copy and follow [Apple Support](https://support.apple.com/en-us/102445). Keep Gatekeeper enabled.

The supported build uses the common desktop sources in ../desktop and ../desktop/build/mac.sh on GitHub Actions. Earlier deepDB scripts in this legacy directory are retired. Do not distribute their output.

## Release procedure

1. Set the version in desktop/package.json and the root package lock entries. Regenerate the multilingual changelog. Tag the release commit and create the corresponding draft.
2. Run Package draft release for the tag. Leave refresh off. The macOS workflow is called automatically. It derives filenames, app versions, guide text and the DMG label from the release version.
3. Inspect native verification and the six asset digests before publishing the draft. The Mac ZIP is the only macOS download. Windows uses the two installers, blockmap and latest.yml. Docker uses one image archive.
4. To retest macOS alone, run macOS Universal on a Mac runner. Its artifact stays in Actions. To intentionally rebuild the latest public release at the same version, run Package draft release on main with refresh enabled. The original source tag stays intact. Include the exact build commit in the release notes.

The Mac build reuses the Windows site preparation and Exam filtering. Both bundles have system window frames, separate user profiles and stable loopback origins. Standard uses app.nkdb.desktop on 17872 and Exam uses app.nkdb.exam on 17972. Back up projects before replacing apps.

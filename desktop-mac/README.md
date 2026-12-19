# NKDB for macOS

Use the single Universal ZIP from [NKDB releases](https://github.com/NyxKy-N/NKDB/releases/latest). Open one of the three guides before installation. The app bundles are ad-hoc signed without Apple notarization. Use an official copy and follow [Apple Support](https://support.apple.com/en-us/102445). Keep Gatekeeper enabled.

The supported build uses the common desktop sources in ../desktop and ../desktop/build/mac.sh on GitHub Actions. Earlier deepDB scripts in this legacy directory are retired. Do not distribute their output.

## Release procedure

1. Set the version in desktop/package.json and the root package lock entries. Regenerate the multilingual changelog. Tag the release commit and create the corresponding draft.
2. Run Package draft release for the tag. Leave refresh off. The macOS workflow is called automatically. It derives filenames, app versions, guide text and the DMG label from the release version.
3. Inspect native verification and the five asset digests before publishing the draft. The Mac ZIP is the only macOS download. Windows uses the two installers and latest.yml only. Docker uses one image archive.
4. To retest macOS alone, run macOS Universal on a Mac runner. Its artifact stays in Actions. To intentionally rebuild the latest public release at the same version, run Package draft release on main with refresh enabled. The original source tag stays intact. Include the exact build commit in the release notes.

The Mac build reuses the Windows site preparation and Exam filtering. Both bundles have system window frames, separate user profiles and stable loopback origins. Standard uses app.nkdb.desktop on 17872 and Exam uses app.nkdb.exam on 17972. Back up projects before replacing apps.

## Developer ID signing for direct distribution

Use the [Apple Developer Program](https://developer.apple.com/programs/enroll/) and an authorized Account Holder to issue a [Developer ID Application certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates). Export the identity with its private key from Keychain Access as a password-protected P12. For notarization, use an authorized App Store Connect team API key with issuer ID.

Configure the **macos-release** environment in GitHub Settings → Environments. Restrict it to protected release refs and require a reviewer. Before approval check both the workflow and the exact code in the selected tag. Never approve signing of unreviewed sources. Set these environment secrets only in GitHub.

| Secret | Value |
|---|---|
| MAC_P12 | Base64 of the P12 file |
| MAC_PASSWORD | P12 export password |
| MAC_IDENTITY | Certificate name after the Developer ID Application prefix, including team ID |
| MAC_KEY | Base64 of the API key P8 file |
| MAC_KEY_ID | API key ID |
| MAC_ISSUER | Team API issuer UUID |

When all six are absent, releases use ad hoc signing. Partial configuration fails closed. With credentials, electron-builder signs both apps with hardened runtime. The workflow notarizes and staples each app and the DMG, verifies the applications and updates guide wording. Confirm the results on the runner before changing public signing claims. Never commit key material or attach it to issues or release assets.

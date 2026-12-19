# Docker Private Server with Nextcloud

Use NKDB 3.0.1 or later. The original 3.0.0 release image predates the driver. To use the release archive run `docker load -i NKDB-3.0.8-docker-linux-amd64.tar.gz`. Alternatively run `docker build -t nkdb:3.0.8 .`.

## Example deployment

Create an untracked Compose file outside the repository. Set NKDB_TOKEN to a random secret of at least 24 characters and WEBDAV_TOKEN to a separate Nextcloud app password in your deployment environment. Do not commit credentials. Container administrators can inspect environment variables.

```yaml
services:
  nkdb:
    image: nkdb:3.0.8
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      NKDB_TOKEN: ${NKDB_TOKEN:?Set NKDB_TOKEN}
      NKDB_STORAGE_DRIVER: webdav
      WEBDAV_URL: http://nextcloud:80/remote.php/dav/files/username/
      WEBDAV_USER: username
      WEBDAV_TOKEN: ${WEBDAV_TOKEN:?Set WEBDAV_TOKEN}
      WEBDAV_FOLDER: /NKDB
```

Run `docker compose up -d`. Replace username in both places. Use the actual Nextcloud DAV base URL, including any deployment prefix. For Docker DNS put both containers on the same user-defined network and allow the hostname in Nextcloud trusted domains. For a mesh VPN, use an address reachable from the container. To serve other devices replace the loopback binding with the host's private interface address and restrict access by firewall. HTTP transmits credentials and data in cleartext on each unencrypted hop. Prefer HTTPS or a protected tunnel. Redirects are rejected and HTTPS certificates must be trusted by the container. Browser CORS configuration is unnecessary.

## Usage and storage

In Projects open Private Server, keep `/api/projects/`, and enter NKDB_TOKEN. List workspaces and Connect to an existing one, or enter an unused ID and choose Create on server. An active linked workspace automatically uploads edits and checks remote changes every five seconds. Disconnect clears session access without deleting either copy. A strong ETag and support for conditional writes are required. All token holders share one folder. Use a dedicated account and directory. No Nextcloud volume mount is required.

The supplied repository compose.yaml also passes these environment variables to the existing deepdb service. Use `docker compose up -d --build` with that file. Preserve existing volumes. Empty settings keep local backups. A complete URL/user/token trio selects WebDAV automatically. Partial credentials or an invalid driver stop startup. Explicit `NKDB_STORAGE_DRIVER=local` overrides WebDAV settings. Switching drivers does not migrate files. Export before switching and upload the desired copies afterward. Recreate the container when settings change.

WEBDAV_FOLDER defaults to /NKDB relative to the DAV base. Use raw folder names without percent escapes. Missing subfolders are created on listing or writing when the server reports 404 or 409. The base must exist. Allow PROPFIND, MKCOL, GET and PUT. Local retention of 20 snapshots does not apply to WebDAV. Configure versioning and backups in Nextcloud.

## API

Send Authorization Bearer with the NKDB token. GET /api/projects/ returns a sorted JSON array of immediate filenames such as ["local.json"]. IDs consist of 1–120 ASCII letters, digits, underscores or hyphens. GET /api/projects/{id} returns a project. POST or PUT to the same endpoint accepts the existing application/json backup format up to 32 MiB and writes {id}.json unchanged. Conditional headers are forwarded. Use If-None-Match: * to create only or If-Match with the current ETag for conditional updates when supported. NKDB 3.0.8 advertises X-NKDB-Sync: 1 and uses conditional writes. HTTP 412 triggers a three-way merge or pauses for review.

A 401 indicates an NKDB token mismatch, 412 a conflicting write, 502 an upstream failure including authentication errors or invalid data, and 504 a timeout after 30 seconds. No automatic local fallback occurs. Verify the remote file before retrying an interrupted upload.

## Tests

Run `npm ci --prefix docker --ignore-scripts`, then `node docker/test-webdav.cjs`. With Playwright and Chrome installed, run `python docker/test-browser.py`. Both use a temporary local DAV fixture. The browser test maps nkdb.test to loopback to exercise non-secure HTTP.

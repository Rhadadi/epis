# Epis study service

Optional server support for the installed app. The static English and Persian site remains on GitHub Pages. Production API: `https://booksumm.duckdns.org/epis-api/v1`; Caddy strips `/epis-api` and forwards to a container bound to `127.0.0.1:9031` on the configured `lenovo` home server. Other Booksumm requests keep their original route.

The service provides passkey registration and discoverable sign-in, per-account study-data merging, opt-in daily Web Push reminders and account deletion. SimpleWebAuthn verifies credentials, origin, RP ID, challenge and user verification. Face ID is one possible device verification method; the website receives no biometric data. Web Push uses the established `web-push` package. There are no custom cryptographic protocols.

SQLite and the persistent VAPID keys live in the Docker named volume `epis-study_epis-study-data`, outside the public site and Git repository. A deployment does not regenerate these keys or erase accounts. Back up that volume privately; losing it loses the accounts and invalidates existing push subscriptions. Stop the service before a file-level backup, or use SQLite's online-backup API. Never commit database backups or `vapid.json`.

The production allowlist is only `https://epis.duckdns.org`. Cross-origin requests use an expiring bearer session rather than third-party cookies, which Safari may block. Server session tokens are stored hashed; the browser retains its token locally and excludes it from study backups and both sync services. Sessions expire after 30 days. Mutation requests require an allowed Origin. Challenges expire after three minutes and are consumed once. Request sizes, request rates and push-provider destinations are bounded.

Only notes, progress, review records and reading preferences are synced. AI keys/chats, device photos/audio/location and reading-path questionnaire answers are excluded. Notes preserve deletion markers; progress preserves the furthest read position and the latest position record. Google Drive sync remains separate. The app prevents simultaneous passkey and Google sync on a device: while a reader is signed in with Google there, the passkey account is used only for reminders and no study data is sent to this service.

Reminders check the reader's chosen time zone once per minute and send at most once per subscription per local day in the chosen hour. Push subscriptions are opt-in. The server removes expired subscriptions reported by a provider. Device settings, Focus, connectivity and push-provider availability affect delivery; this is not an alarm-clock guarantee.

## Run and test

Requires Node 24 or newer.

```sh
npm ci --ignore-scripts
npm test
```

For a localhost browser preview, from this directory:

```sh
EPIS_DATA=/tmp/epis-preview EPIS_RP_ID=localhost EPIS_ORIGINS=http://localhost:8765 node server.mjs
```

In a second terminal at the repository root:

```sh
python3 tools/pwa/serve.py
```

Open `http://localhost:8765/app/`. The service tests use temporary generated WebAuthn credentials and exercise the real verifier, account isolation, concurrent merging, expiry and reminder scheduling. They do not exercise iPhone Face ID hardware or Apple's push delivery.

## Deploy and recover

The frontend uses `assets/pwa-config.js`; no secret belongs in it. The static build copies the shared merge code and requires the vendored browser client in `assets/vendor/`. To update that client, install this package's locked dependencies, copy `node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js` to `assets/vendor/simplewebauthn.js` and preserve its license.

Copy the service files to `C:\sites\epis-api` and run `docker compose -p epis-study up -d --build`. The repeatable first-deployment script is `tools/pwa/deploy-server.ps1`; it validates and backs up Caddy before changing its one route. It deliberately never changes the Epis DNS record or replaces GitHub Pages hosting.

Docker Desktop's registry credential helper may be inaccessible from a Windows SSH session. In that case, build `epis-study:1.0.0` on the Linux home server, run the tests in that image, export it with `docker save`, and import it on Windows with `docker load`. Then run `deploy-server.ps1 -UseLoadedImage`. The compose configuration uses the loaded image without a registry pull. This leaves the Windows user's registry credentials and Docker settings unchanged.

For rollback, rebuild the previous service source with the same compose project and volume. Restore the saved `Caddyfile.bak-epis-pwa-*` if removing the API route, validate it and reload Caddy. Keep the volume for recovery; `docker compose down -v` would permanently remove account data and keys.

## Platform references

- [WebKit: Web Push for Home Screen apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- [WebKit: storage persistence and eviction](https://webkit.org/blog/14403/updates-to-storage-policy/)
- [SimpleWebAuthn server documentation](https://simplewebauthn.dev/docs/packages/server)
- [SimpleWebAuthn browser documentation](https://simplewebauthn.dev/docs/packages/browser)

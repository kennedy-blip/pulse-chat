# Pulse Chat

A local-first team messaging workspace built with SvelteKit, JavaScript and a
Python deterministic-engine layer. The app supports local channels, messages,
threads, reactions, tasks, saved items, search, extractive catch-up, themes and
validated workspace backup/restore. IndexedDB remains the offline source of
truth, with a localStorage fallback.

## Collaboration foundation

An optional Supabase integration adds account sign-in, durable workspace tables,
row-level security, Realtime change events, private file storage and WebRTC
voice-huddle signaling. Configure `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` in Vercel and apply the SQL migration before enabling
these features. Signed-in users sync channel metadata, their own messages and
board tasks. The app keeps local demo conversations separate from real
authenticated members.

- **Cross-device data:** Supabase Postgres + authenticated REST upserts and
  Realtime database events.
- **File sharing:** private Storage bucket, MIME allowlist, 25 MB limit and
  seven-day signed download URLs.
- **Huddles:** audio-only WebRTC peer mesh, Supabase Realtime signaling and a
  four-participant cap. Production deployments should configure a TURN relay.
- **Notifications:** background-tab message alerts through the service worker.
  The push-subscription schema and Push API event handler are present, but a
  server-side VAPID/FCM sender is still required for remote push when the app is
  closed.
- **Android:** native WebView wrapper with microphone and file chooser support.
  GitHub Actions builds a debug APK from a supplied HTTPS Vercel URL; signed
  releases require repository keystore secrets. The wrapper loads the deployed
  web app and does not bundle offline web assets.

The collaboration implementation is an integration foundation, not yet a
fully audited production messaging service. Workspace invitations and
multi-workspace selection, reaction authorization for other members' messages,
concurrent edit conflict resolution, remote push delivery, native FCM, TURN
configuration, and production load/security testing remain outstanding.

See [Cloud and Android setup](docs/CLOUD_ANDROID_SETUP.md) for the Supabase
migration, Vercel variables, file/huddle limitations, notification boundary and
APK build instructions.

## Python engine API

The Vercel function at `api/pulse_chat.py` exposes stateless deterministic
endpoints:

- `GET /api/health`
- `POST /api/search`
- `POST /api/summarize`
- `POST /api/crdt/merge`
- `POST /api/sync`

The Python `/api/sync` endpoint remains stateless and is not the durable
collaboration backend. Durable workspace data uses the Supabase client and SQL
schema. The deterministic JavaScript/Python engine modules provide CRDT
operation-log merge, BM25 ranking, extractive TextRank/MMR summaries and UTC
digest bucketing. They are covered by parity reference vectors, not production
performance guarantees.

## Verification

```bash
npm ci
npm test
python -m unittest discover -s tests -p 'test_*.py' -v
npm run build
```

GitHub Actions runs the JavaScript tests, cloud adapter and Realtime protocol
tests, Python API tests, the zero-TypeScript guard and SvelteKit production
build. The Android APK workflow is manually dispatched after a Vercel URL is
available.

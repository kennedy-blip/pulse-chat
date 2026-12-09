# Pulse Chat cloud and Android setup

The repository now contains a Supabase-backed collaboration path. The web app
continues to store a local IndexedDB copy first; when a member signs in and the
cloud environment is configured, channels, authored messages, and board tasks
are synchronized to the member's shared workspace.

## 1. Create the Supabase project

1. Create a Supabase project.
2. Open **SQL Editor** and run
   `supabase/migrations/20261209000100_pulse_chat_cloud.sql`.
3. In **Project Settings → API**, copy the Project URL and the public anon/publishable key.
   Never put a service-role key in browser code or a `VITE_*` variable.
4. In **Authentication → URL Configuration**, add the deployed Vercel URL to the
   allowed redirect URLs. Configure email confirmation according to your needs.
5. Ensure Realtime is enabled for the project. The migration adds channels,
   messages and tasks to the `supabase_realtime` publication.

The migration creates profile and workspace membership tables, channels,
messages, tasks, push-subscription records, a private `workspace-files` bucket,
and row-level security policies. Workspace membership is checked for database
reads/writes and Storage object paths.

## 2. Configure Vercel

Add these environment variables to the Vercel project and redeploy:

- `VITE_SUPABASE_URL` — the Supabase Project URL.
- `VITE_SUPABASE_ANON_KEY` — the public anon/publishable key.

The anon key is intended for browser use; security depends on the migration's
RLS policies. Do not add `SUPABASE_SERVICE_ROLE_KEY` to the frontend.

After deployment, open **Settings → Cloud workspace**, create an account or sign
in. The first signed-in user creates a workspace automatically. The current
client selects the first workspace available to that account; a workspace
switcher and invitation/member-management UI are not included yet.

### Current cloud sync behavior

- Local IndexedDB remains the offline source of truth.
- Signed-in sessions sync channel metadata, messages authored by the signed-in
  member, and board tasks to Supabase.
- Realtime database events refresh the local view across open devices.
- Sample conversations are not uploaded as if they were real team members.
- Message authorship is enforced by RLS. Reactions on other members' messages,
  robust tombstone compaction, conflict resolution for concurrent edits, and
  multi-workspace selection still need further work.

## 3. File sharing

File uploads require a signed-in user and an active Supabase workspace. The
client accepts a limited MIME allowlist and files up to 25 MB. Files are stored
in a private bucket under a workspace/user path and shared using a signed URL
that expires after seven days. Do not treat signed URLs as permanent links.

## 4. Voice huddles

Huddles use WebRTC audio and Supabase Realtime broadcast messages for offer,
answer, ICE-candidate and leave signaling. Microphone access requires HTTPS and
a user permission prompt. The current implementation is an audio-only peer mesh
limited to four participants and uses a public STUN server. Some networks require
a TURN relay; configure and test a TURN service before relying on calls in
production. This implementation has not yet been load-tested or security-audited.

## 5. Notifications

The service worker displays background message notifications. For remote Web
Push delivery, the repository includes `api/push.js`: it verifies the signed-in
Supabase user, checks workspace membership and message authorship, sends to
registered workspace-member subscriptions, and removes expired endpoints.

Generate a VAPID key pair with `npx web-push generate-vapid-keys`. Configure
these Vercel environment variables:

- `VITE_WEB_PUSH_PUBLIC_KEY` — public VAPID key exposed to the browser.
- `WEB_PUSH_PUBLIC_KEY` — same public key, server-side.
- `WEB_PUSH_PRIVATE_KEY` — private VAPID key, server-side only.
- `WEB_PUSH_SUBJECT` — a contact URI such as `mailto:admin@example.com`.
- `SUPABASE_URL` — Supabase project URL for the serverless function.
- `SUPABASE_ANON_KEY` — public Supabase key used to validate the user's session.
- `SUPABASE_SERVICE_ROLE_KEY` — server-only key used by the sender to read workspace members and subscriptions.
- `PULSE_CHAT_ALLOWED_ORIGIN` — optional exact web origin allowed for cross-origin API calls.

Also set `VITE_WEB_PUSH_PUBLIC_KEY` in the web build environment, then redeploy.
Never expose the VAPID private key or Supabase service-role key in browser code
or any `VITE_*` variable. Members must sign in and enable notifications on each
device to register its subscription. The sender currently notifies all other
workspace members (up to 250 recipients per message); per-channel mute rules
and user notification preferences are not included.

The Android WebView wrapper does not yet integrate native Firebase Cloud
Messaging (FCM), so remote push behavior inside the APK needs a separate native
notification integration and device testing.

## 6. Android APK

The Android project is a native WebView wrapper around the deployed web app; it
does not bundle the web assets. It requires network access and a real HTTPS
deployment URL.

1. Deploy the web app to Vercel.
2. In GitHub, open **Actions → Pulse Chat Android APK → Run workflow**.
3. Enter the deployed HTTPS URL as `web_url`.
4. Download the `pulse-chat-debug-apk` artifact from the completed run.

The workflow can also create a signed release APK and GitHub Release if you
provide all of these repository Actions secrets and enter a `release_tag`:

- `PULSE_CHAT_KEYSTORE_BASE64`
- `PULSE_CHAT_KEYSTORE_PASSWORD`
- `PULSE_CHAT_KEY_ALIAS`
- `PULSE_CHAT_KEY_PASSWORD`

Keep the keystore private and backed up. A debug APK is not a Play Store release.
The wrapper grants microphone access only to the configured app origin and
supports the Android file chooser. Native FCM push delivery and a fully bundled
offline Android experience are not part of this wrapper yet.

## 7. Local verification

```bash
npm ci
npm test
python -m unittest discover -s tests -p 'test_*.py' -v
npm run build
```

The Android build is run by the dedicated workflow. The Supabase migration must
be applied to a real project before cloud behavior can be integration-tested.

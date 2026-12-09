# Pulse Chat

A SvelteKit local-workspace prototype for a calmer team chat. Run `npm install`,
then `npm run dev`. Run `npm run build` and `npm test` to verify the build and
cross-language engine reference vectors.

The app supports local channels and device-local direct conversations with the
sample contacts, sending/editing/deleting messages, reactions, thread replies,
message-to-task boards, saved messages, search across messages and tasks, local
extractive catch-up, light/dark themes and workspace backup/restore. Versioned
JSON backups include channels, messages, tasks, bookmarks and theme; imports
validate IDs and references before replacing the local workspace. Saved messages
are persisted with the rest of the local workspace and can be reopened from Saved items. Data is stored in IndexedDB on this device, with a localStorage fallback; clearing site data removes it. Existing localStorage workspaces are migrated on first load. A service worker caches the production app shell after an initial online visit for offline reloads. The initial people and
conversations are examples, not live members. It is not a production messaging
service: authentication, server collaboration, cross-device sync, file sharing,
huddles, notifications, and an Android APK are not yet
implemented. The UI explicitly identifies unavailable features.

The JavaScript and Python foundation modules implement operation-log merge,
BM25 exact-token ranking, extractive TextRank/MMR summaries, and UTC digest
bucketing. The parity test exercises both implementations on the same vectors;
BM25 floating-point scores are compared within 1e-12, not bit-for-bit. These
engines are not yet wired to a sync backend. Search scans rather than indexing
and does not support filters, prefix or fuzzy matching. Tokenization is ASCII-only.
CRDT callers must persist Lamport clocks, supply unique operation/message IDs, and
ensure causal operations have increasing clocks; the log does not authenticate
authors or enforce permissions. Digest windows use UTC minutes after midnight and
an empty schedule produces no buckets. Summaries run synchronously, not in a
worker. No production security or performance guarantees should be inferred
from the reference vectors.


## Optional Python engine API

The Vercel function at `api/pulse_chat.py` exposes stateless engine endpoints:

- `GET /api/health` — reports the capabilities actually enabled by this deployment.
- `POST /api/search` — BM25 search over a supplied document array.
- `POST /api/summarize` — deterministic extractive summaries over supplied messages.
- `POST /api/crdt/merge` — idempotently merges supplied CRDT operation replicas.
- `POST /api/sync` — merges supplied local and remote operations for the caller.

The API is intentionally stateless. `/api/sync` returns a merge result; it does not persist workspace data, authenticate users, or synchronize devices by itself. WebRTC signaling is not configured. The browser's IndexedDB workspace remains the local source of truth.

Example search request:

```json
{
  "query": "launch Friday",
  "documents": [
    {"id": "msg-1", "text": "We decided to launch Friday."}
  ]
}
```

## Verification

GitHub Actions runs `npm ci`, the JavaScript/Python parity suite, the Python API unit tests, the SvelteKit production build, and a guard that rejects TypeScript files. Run the same checks locally:

```bash
npm ci
npm test
python -m unittest discover -s tests -p 'test_*.py' -v
npm run build
```

## Current release boundary

This repository is still an evolving local-first prototype, not a production multi-user messaging service. Real authentication and authorization, durable cross-device sync, WebRTC signaling/media, file uploads, push notifications, and a signed/installable Android APK remain separate implementation and verification work. The current sample workspace conversations are demonstration content, not live users.

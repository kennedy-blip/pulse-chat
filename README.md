# Pulse Chat

A SvelteKit local-workspace prototype for a calmer team chat. Run `npm install`,
then `npm run dev`. Run `npm run build` and `npm test` to verify the build and
cross-language engine reference vectors.

The app supports local channels, sending/editing/deleting messages, reactions,
thread replies, message-to-task boards, search across messages and tasks, local
extractive catch-up, light/dark themes and JSON export. Data is stored in IndexedDB on this device, with a localStorage fallback; clearing site data removes it. Existing localStorage workspaces are migrated on first load. A service worker caches the production app shell after an initial online visit for offline reloads. The initial people and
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

// Immutable operations, ordered by Lamport clock, site, then operation ID.
// A site must persist its clock and use globally unique operation IDs.
const cmp = (a, b) => a.lamport - b.lamport || compare(a.siteId, b.siteId) || compare(a.opId, b.opId);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export function merge(...replicas) {
  const ops = new Map();
  for (const op of replicas.flat()) {
    if (!op || !['post', 'edit', 'delete'].includes(op.type) || !Number.isSafeInteger(op.lamport) || op.lamport < 0 || !op.siteId || !op.opId || !op.msgId || !op.channelId) throw new Error('Invalid CRDT operation');
    const previous = ops.get(op.opId);
    // Reject equivocation rather than silently diverging on duplicate IDs.
    if (previous && canonical(previous) !== canonical(op)) throw new Error('Conflicting operation ID');
    ops.set(op.opId, op);
  }
  return [...ops.values()].sort(cmp);
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export function materialize(operations, channelId) {
  const messages = new Map();
  for (const op of merge(operations)) {
    if (op.type === 'post') {
      if (!messages.has(op.msgId)) messages.set(op.msgId, { ...op, text: op.text || '', edited: false, deleted: false });
    } else {
      const msg = messages.get(op.msgId);
      if (!msg || msg.channelId !== op.channelId || msg.deleted) continue;
      if (op.type === 'delete') msg.deleted = true;
      else { msg.text = op.text || ''; msg.edited = true; }
    }
  }
  return [...messages.values()].filter(m => !m.deleted && (!channelId || m.channelId === channelId));
}

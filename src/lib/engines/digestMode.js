// Events with mentions or direct messages break through; other events wait for a window.
export function scheduleDigest(events, windows, now) {
  const times = [...new Set(windows)].sort((a, b) => a - b);
  if (times.some(t => !Number.isInteger(t) || t < 0 || t >= 1440)) throw new Error('Invalid digest window');
  const urgent = [], buckets = {};
  for (const event of events) {
    if (event.mention || event.direct) { urgent.push(event); continue; }
    if (!times.length) continue;
    const start = Math.max(now, event.createdAt), date = new Date(start);
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    let delivery = times.map(t => midnight + t * 60000).find(t => t > start);
    if (delivery === undefined) delivery = midnight + 86400000 + times[0] * 60000;
    (buckets[delivery] ||= []).push(event);
  }
  for (const bucket of Object.values(buckets)) bucket.sort((a, b) => Number(!!b.threadReply) - Number(!!a.threadReply) || a.createdAt - b.createdAt);
  return { urgent, buckets };
}

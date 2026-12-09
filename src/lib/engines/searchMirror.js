// ASCII tokenization is intentional and shared with the Python implementation.
export const tokens = text => (String(text || '').toLowerCase().match(/[a-z0-9]+/g) || []);
export function search(documents, query) {
  const terms = [...new Set(tokens(query))];
  if (!terms.length || !documents.length) return [];
  const docs = documents.map(d => tokens([d.text, d.name, d.snippet].filter(Boolean).join(' ')));
  const avg = docs.reduce((sum, d) => sum + d.length, 0) / docs.length || 1;
  const df = Object.fromEntries(terms.map(t => [t, docs.filter(d => d.includes(t)).length]));
  return documents.map((document, i) => {
    let score = 0;
    for (const term of terms) {
      const freq = docs[i].filter(t => t === term).length;
      if (freq) score += Math.log(1 + (docs.length - df[term] + 0.5) / (df[term] + 0.5)) * freq * 2.5 / (freq + 1.5 * (0.25 + 0.75 * docs[i].length / avg));
    }
    return { document, score };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score || (String(a.document.id) < String(b.document.id) ? -1 : String(a.document.id) > String(b.document.id) ? 1 : 0));
}
const similarity = (a, b) => {
  const x = new Set(tokens(a)), y = new Set(tokens(b));
  if (!x.size || !y.size) return 0;
  let common = 0; for (const t of x) if (y.has(t)) common++;
  return common / Math.sqrt(x.size * y.size);
};
export function summarize(messages, count = 3) {
  const sentences = [];
  for (const m of messages) for (const s of String(m.text || '').match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []) {
    const text = s.trim(); if (text) sentences.push({ text, messageId: m.id });
  }
  if (!sentences.length) return [];
  const n = sentences.length, weights = sentences.map((a, i) => sentences.map((b, j) => i === j ? 0 : similarity(a.text, b.text)));
  let ranks = Array(n).fill(1 / n);
  for (let step = 0; step < 30; step++) {
    const next = Array(n).fill(0.15 / n);
    for (let j = 0; j < n; j++) {
      const total = weights[j].reduce((a, b) => a + b, 0);
      if (!total) { for (let i = 0; i < n; i++) next[i] += 0.85 * ranks[j] / n; }
      else for (let i = 0; i < n; i++) next[i] += 0.85 * ranks[j] * weights[j][i] / total;
    }
    ranks = next;
  }
  const selected = [], remaining = new Set(sentences.map((_, i) => i));
  while (remaining.size && selected.length < Math.max(0, count)) {
    let best = -1, bestScore = -Infinity;
    for (const i of remaining) {
      const relevance = ranks[i] + 0.1 / (i + 1) + (/\b(decided|decision|will|todo)\b/i.test(sentences[i].text) ? 0.1 : 0);
      const redundancy = selected.length ? Math.max(...selected.map(j => weights[i][j])) : 0;
      const score = 0.7 * relevance - 0.3 * redundancy;
      if (score > bestScore) { best = i; bestScore = score; }
    }
    selected.push(best); remaining.delete(best);
  }
  return selected.sort((a, b) => a - b).map(i => sentences[i]);
}

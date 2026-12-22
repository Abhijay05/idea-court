// Finds past records that resemble a pitch. Plain TF-IDF: no AI, no network.
const STOP = new Set(('a an and are as at be by for from in into is it its of on or our so that the their them they this to ' +
  'we with will can let lets new add build project app tool feature system support use using make').split(' '));

const stem = (w) => w.replace(/(ations?|ings?|ments?|ers?|ies|es|s)$/, '') || w;

export function tokens(text) {
  return (text || '').toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w)).map(stem).filter((w) => w.length > 2);
}

const textOf = (r) => `${r.title} ${r.title} ${r.text || ''}`;

export function buildIndex(records) {
  const df = new Map();
  const docs = records.map((record) => {
    const tf = new Map();
    for (const t of tokens(textOf(record))) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    return { record, tf };
  });
  return { docs, idf: (t) => Math.log((1 + docs.length) / (1 + (df.get(t) || 0))) + 1 };
}

const norm = (tf, idf) => Math.sqrt([...tf].reduce((s, [t, n]) => s + (n * idf(t)) ** 2, 0)) || 1;

// Returns [{ record, score, shared }] sorted best first. `shared` explains the match.
export function findSimilar(index, query, { type, min = 0.2 } = {}) {
  const q = new Map();
  for (const t of tokens(textOf(query))) q.set(t, (q.get(t) || 0) + 1);
  const qn = norm(q, index.idf);
  return index.docs
    .filter((d) => !type || d.record.type === type)
    .map((d) => {
      const shared = [...q.keys()].filter((t) => d.tf.has(t));
      const dot = shared.reduce((s, t) => s + q.get(t) * d.tf.get(t) * index.idf(t) ** 2, 0);
      return { record: d.record, score: dot / (qn * norm(d.tf, index.idf)), shared };
    })
    .filter((m) => m.score >= min && m.shared.length >= 2)
    .sort((a, b) => b.score - a.score);
}

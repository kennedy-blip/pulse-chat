"""Offline-compatible BM25 and deterministic extractive summarization."""
import math
import re


def tokens(text):
    return re.findall(r'[a-z0-9]+', str(text or '').lower())


def search(documents, query):
    terms = list(dict.fromkeys(tokens(query)))
    if not terms or not documents:
        return []
    docs = [tokens(' '.join(str(d[k]) for k in ('text', 'name', 'snippet') if d.get(k))) for d in documents]
    avg = sum(map(len, docs)) / len(docs) or 1
    df = {t: sum(t in d for d in docs) for t in terms}
    result = []
    for document, doc in zip(documents, docs):
        score = 0
        for term in terms:
            freq = doc.count(term)
            if freq:
                score += math.log(1 + (len(docs) - df[term] + .5) / (df[term] + .5)) * freq * 2.5 / (freq + 1.5 * (.25 + .75 * len(doc) / avg))
        if score > 0:
            result.append({'document': document, 'score': score})
    return sorted(result, key=lambda r: (-r['score'], str(r['document']['id'])))


def similarity(a, b):
    x, y = set(tokens(a)), set(tokens(b))
    return len(x & y) / math.sqrt(len(x) * len(y)) if x and y else 0


def summarize(messages, count=3):
    sentences = []
    for m in messages:
        for s in re.findall(r'[^.!?]+[.!?]+|[^.!?]+$', str(m.get('text') or '')):
            if s.strip():
                sentences.append({'text': s.strip(), 'messageId': m.get('id')})
    n = len(sentences)
    if not n:
        return []
    weights = [[similarity(a['text'], b['text']) if i != j else 0 for j, b in enumerate(sentences)] for i, a in enumerate(sentences)]
    ranks = [1 / n] * n
    for _ in range(30):
        nxt = [.15 / n] * n
        for j in range(n):
            total = sum(weights[j])
            for i in range(n):
                nxt[i] += .85 * ranks[j] * weights[j][i] / total if total else .85 * ranks[j] / n
        ranks = nxt
    selected, remaining = [], set(range(n))
    while remaining and len(selected) < max(0, count):
        best, best_score = -1, -math.inf
        for i in sorted(remaining):
            relevance = ranks[i] + .1 / (i + 1) + (.1 if re.search(r'\b(decided|decision|will|todo)\b', sentences[i]['text'], re.I) else 0)
            redundancy = max((weights[i][j] for j in selected), default=0)
            score = .7 * relevance - .3 * redundancy
            if score > best_score:
                best, best_score = i, score
        selected.append(best)
        remaining.remove(best)
    return [sentences[i] for i in sorted(selected)]


def schedule_digest(events, windows, now):
    times = sorted(set(windows))
    if any(type(t) is not int or t < 0 or t >= 1440 for t in times):
        raise ValueError('Invalid digest window')
    urgent, buckets = [], {}
    for event in events:
        if event.get('mention') or event.get('direct'):
            urgent.append(event)
            continue
        if not times:
            continue
        start = max(now, event['createdAt'])
        midnight = start // 86400000 * 86400000
        delivery = next((midnight + t * 60000 for t in times if midnight + t * 60000 > start), midnight + 86400000 + times[0] * 60000)
        buckets.setdefault(str(delivery), []).append(event)
    for bucket in buckets.values():
        bucket.sort(key=lambda e: (-int(bool(e.get('threadReply'))), e['createdAt']))
    return {'urgent': urgent, 'buckets': buckets}

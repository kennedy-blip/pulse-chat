"""Deterministic immutable message operation log."""
import json


def merge(*replicas):
    ops = {}
    for replica in replicas:
        for op in replica:
            if (not isinstance(op, dict) or op.get('type') not in ('post', 'edit', 'delete')
                or type(op.get('lamport')) is not int or not 0 <= op['lamport'] <= 9007199254740991
                or not all(op.get(k) for k in ('siteId', 'opId', 'msgId', 'channelId'))):
                raise ValueError('Invalid CRDT operation')
            if op['opId'] in ops and json.dumps(ops[op['opId']], sort_keys=True, ensure_ascii=False, separators=(',', ':')) != json.dumps(op, sort_keys=True, ensure_ascii=False, separators=(',', ':')):
                raise ValueError('Conflicting operation ID')
            ops[op['opId']] = op
    return sorted(ops.values(), key=lambda o: (o['lamport'], o['siteId'], o['opId']))


def materialize(operations, channel_id=None):
    messages = {}
    for op in merge(operations):
        if op['type'] == 'post':
            if op['msgId'] not in messages:
                messages[op['msgId']] = {**op, 'text': op.get('text') or '', 'edited': False, 'deleted': False}
        else:
            msg = messages.get(op['msgId'])
            if not msg or msg['channelId'] != op['channelId'] or msg['deleted']:
                continue
            if op['type'] == 'delete':
                msg['deleted'] = True
            else:
                msg['text'] = op.get('text') or ''
                msg['edited'] = True
    return [m for m in messages.values() if not m['deleted'] and (not channel_id or m['channelId'] == channel_id)]

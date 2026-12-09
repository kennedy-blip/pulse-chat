import json
import sys
from python_pulse.crdt_messages import merge, materialize
from python_pulse.search_summary import search, summarize, schedule_digest
x = json.load(sys.stdin)
print(json.dumps({'ops': merge(*x['replicas']), 'messages': materialize(merge(*x['replicas'])), 'search': search(x['docs'], x['query']), 'summary': summarize(x['thread']), 'digest': schedule_digest(x['events'], x['windows'], x['now'])}))

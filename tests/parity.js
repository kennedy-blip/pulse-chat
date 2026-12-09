import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { merge, materialize } from '../src/lib/engines/crdtMirror.js';
import { search, summarize } from '../src/lib/engines/searchMirror.js';
import { scheduleDigest } from '../src/lib/engines/digestMode.js';
const post = (site, id, clock, text) => ({type:'post',siteId:site,opId:id,msgId:id,channelId:'general',lamport:clock,text});
const a = post('a','a1',1,'The launch is Friday.');
const b = post('b','b1',1,'We decided to launch Friday.');
const edit = {type:'edit',siteId:'a',opId:'a2',msgId:'a1',channelId:'general',lamport:2,text:'Launch is Friday.'};
const x = {replicas:[[a,edit],[b,a]],docs:[{id:'1',text:'launch launch Friday'},{id:'2',name:'notes.txt',text:'meeting notes'}],query:'launch',thread:Array.from({length:40},(_,i)=>({id:String(i),text:i===20?'We decided to launch Friday.':`Update number ${i} about the project.`})),events:[{id:'1',createdAt:1000},{id:'2',createdAt:2000,threadReply:true},{id:'3',createdAt:3000,mention:true}],windows:[540,780,1020],now:0};
const ops = merge(...x.replicas);
assert.deepEqual(ops, merge(...x.replicas.slice().reverse()));
assert.equal(ops.length,3);
assert.equal(materialize(ops)[0].text,'Launch is Friday.');
assert.throws(()=>merge([a,{...a,text:'conflict'}]));
assert.equal(search(x.docs,x.query)[0].document.id,'1');
assert(summarize(x.thread).some(s=>s.text.includes('decided')));
const actual = {ops,messages:materialize(ops),search:search(x.docs,x.query),summary:summarize(x.thread),digest:scheduleDigest(x.events,x.windows,x.now)};
const result = spawnSync('python3',['-m','tests.reference'],{input:JSON.stringify(x),encoding:'utf8'});
assert.equal(result.status,0,result.stderr);
const expected=JSON.parse(result.stdout);
// Floating-point math libraries can differ by a last bit; compare BM25 numerically.
for (let i=0;i<actual.search.length;i++) { assert(Math.abs(actual.search[i].score-expected.search[i].score)<1e-12); actual.search[i].score=expected.search[i].score; }
assert.deepEqual(actual,expected);
console.log('CRDT, BM25, summary and digest reference vectors passed');

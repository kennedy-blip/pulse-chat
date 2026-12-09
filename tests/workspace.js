import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { loadWorkspace, saveWorkspace } from '../src/lib/db/workspace.js';

assert.equal(await loadWorkspace(), null);
const first = {channels:[{id:'general'}],messages:[{id:'one',text:'offline'}],tasks:[],savedMessageIds:['one'],theme:'dark'};
const second = {...first,messages:[...first.messages,{id:'two',text:'newer'}],savedMessageIds:['one','two'],theme:'light'};
await Promise.all([saveWorkspace(first),saveWorkspace(second)]);
assert.deepEqual(await loadWorkspace(), second);

const mutable = {...second,messages:[...second.messages,{id:'three',text:'captured snapshot'}]};
const queuedSave = saveWorkspace(mutable);
mutable.messages[2].text = 'mutated after save was requested';
await queuedSave;
assert.equal((await loadWorkspace()).messages[2].text, 'captured snapshot');

await saveWorkspace({...second,savedMessageIds:undefined});
assert.deepEqual((await loadWorkspace()).savedMessageIds, []);
console.log('IndexedDB workspace persistence, ordered writes and snapshot isolation passed');

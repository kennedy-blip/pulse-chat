import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { loadWorkspace, saveWorkspace } from '../src/lib/db/workspace.js';
assert.equal(await loadWorkspace(), null);
const first = {channels:[{id:'general'}],messages:[{id:'one',text:'offline'}],tasks:[],theme:'dark'};
const second = {...first,messages:[...first.messages,{id:'two',text:'newer'}],theme:'light'};
await Promise.all([saveWorkspace(first),saveWorkspace(second)]);
assert.deepEqual(await loadWorkspace(), second);
console.log('IndexedDB workspace persistence and ordered saves passed');

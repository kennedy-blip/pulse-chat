import assert from 'node:assert/strict';
import { createWorkspaceBackup, parseWorkspaceBackup } from '../src/lib/db/backup.js';

const snapshot = {
  channels: [{id:'general',name:'general',description:'Team chat'}],
  messages: [
    {id:'m1',channel:'general',author:'You',text:'Keep this message'},
    {id:'m2',channel:'general',author:'You',text:'A reply',parent:'m1'}
  ],
  tasks: [{id:'t1',channel:'general',text:'Follow up',status:'To do'}],
  savedMessageIds: ['m1','missing','m1'],
  theme: 'light'
};
const backup = createWorkspaceBackup(snapshot, '2026-12-09T00:00:00.000Z');
assert.equal(backup.format, 'pulse-chat-workspace');
assert.equal(backup.schemaVersion, 1);
assert.deepEqual(parseWorkspaceBackup(JSON.stringify(backup)), {
  ...snapshot,
  savedMessageIds: ['m1']
});
assert.deepEqual(parseWorkspaceBackup(JSON.stringify(snapshot)), {
  ...snapshot,
  savedMessageIds: ['m1']
});
assert.throws(() => parseWorkspaceBackup('{broken'), /valid JSON/);
assert.throws(() => parseWorkspaceBackup(JSON.stringify({...backup,schemaVersion:99})), /not supported/);
assert.throws(() => parseWorkspaceBackup(JSON.stringify({...backup,workspace:{...backup.workspace,channels:[]}})), /at least one channel/);
assert.throws(() => parseWorkspaceBackup(JSON.stringify({...backup,workspace:{...backup.workspace,messages:[...snapshot.messages,{...snapshot.messages[0]}]}})), /duplicate message IDs/);
assert.throws(() => parseWorkspaceBackup(JSON.stringify({...backup,workspace:{...backup.workspace,messages:[{id:'orphan',channel:'missing',text:'No channel'}]}})), /channel that does not exist/);
assert.throws(() => parseWorkspaceBackup('x'.repeat(5 * 1024 * 1024 + 1)), /too large/);
console.log('Workspace backup round-trip, legacy import and validation passed');

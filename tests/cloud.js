import assert from 'node:assert/strict';
import { createPulseCloud } from '../src/lib/cloud/supabase.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key,value) { this.values.set(key,String(value)); }
  removeItem(key) { this.values.delete(key); }
}

const tables = {workspaces:[],channels:[],messages:[],tasks:[],push_subscriptions:[]};
const calls = [];
const fetchImpl = async (url,options={}) => {
  calls.push({url,options});
  const path = new URL(url).pathname;
  const method = options.method || 'GET';
  const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
  let data = {};
  if (path.endsWith('/auth/v1/token')) {
    data = {access_token:'access-token',refresh_token:'refresh-token',expires_at:Date.now()/1000+3600,user:{id:'user-1',email:'member@example.com',user_metadata:{display_name:'Test Member'}}};
  } else if (path.endsWith('/auth/v1/logout')) {
    data = {};
  } else if (path.endsWith('/storage/v1/object/workspace-files/workspace-1/')) {
    data = {};
  } else if (path.endsWith('/storage/v1/object/sign/workspace-files/workspace-1/user-1/attachment.png')) {
    data = {signedURL:'/object/sign/workspace-files/test-token'};
  } else if (path.endsWith('/rest/v1/workspaces') && method==='GET') {
    data = tables.workspaces;
  } else if (path.endsWith('/rest/v1/workspaces') && method==='POST') {
    tables.workspaces=[{id:'workspace-1',name:body.name}];data=tables.workspaces;
  } else if (path.includes('/rest/v1/')) {
    const table=path.split('/').pop();
    if (method==='POST') {
      const rows=Array.isArray(body)?body:[body];
      for (const row of rows) {
        const existing=tables[table].findIndex(item=>item.id===row.id || (table==='push_subscriptions'&&item.endpoint===row.endpoint));
        if (existing>=0)tables[table][existing]={...tables[table][existing],...row};else tables[table].push(row);
      }
      data=[];
    } else data=tables[table] || [];
  } else if (path.includes('/storage/v1/object/sign/')) data={signedURL:'/object/sign/workspace-files/test-token'};
  return {ok:true,status:200,statusText:'OK',text:async()=>JSON.stringify(data)};
};

const storage=new MemoryStorage();
const cloud=createPulseCloud({url:'https://project.supabase.co',anonKey:'anon-key',fetchImpl,storage});
assert.equal(cloud.configured(),true);
const session=await cloud.signIn('member@example.com','correct-password');
assert.equal(session.user.id,'user-1');
assert.equal((await cloud.getSession()).access_token,'access-token');

const merged=await cloud.syncWorkspace({
  channels:[{id:'general',name:'general',description:'Team chat'}],
  messages:[
    {id:'demo',channel:'general',author:'Maya',text:'Sample only'},
    {id:'mine',channel:'general',author:'You',text:'A real message',reactions:[]}
  ],
  tasks:[{id:'task-1',channel:'general',text:'Follow up',status:'To do'}]
});
assert.equal(merged.workspaceId,'workspace-1');
assert.equal(tables.messages.length,1,'sample/demo messages must not be uploaded as authenticated user content');
assert.equal(tables.messages[0].author_id,'user-1');
assert.equal(merged.messages.find(m=>m.id==='mine').text,'A real message');
assert.equal(tables.tasks[0].title,'Follow up');
assert.equal(storage.getItem('pulse-chat-cloud-workspace-v1'),'workspace-1');

const missingConfig=createPulseCloud({fetchImpl,storage:new MemoryStorage()});
await assert.rejects(()=>missingConfig.signIn('a@b.com','password'),/not configured/);
await cloud.signOut();
assert.equal(cloud.session,null);
assert.equal(storage.getItem('pulse-chat-cloud-session-v1'),null);
console.log('Supabase auth, workspace persistence mapping and local demo isolation passed');

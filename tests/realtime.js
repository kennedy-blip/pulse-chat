import assert from 'node:assert/strict';
import { createRealtimeConnection } from '../src/lib/cloud/realtime.js';

class FakeWebSocket {
  static OPEN = 1;
  static instances = [];
  readyState = 0;
  listeners = new Map();
  sent = [];
  constructor(url) { this.url=url;FakeWebSocket.instances.push(this); }
  addEventListener(name,fn) { const list=this.listeners.get(name)||[];list.push(fn);this.listeners.set(name,list); }
  emit(name,event={}) { for(const fn of this.listeners.get(name)||[])fn(event); }
  send(raw) {
    const message=JSON.parse(raw);this.sent.push(message);
    if(message.event==='phx_join')queueMicrotask(()=>this.emit('message',{data:JSON.stringify({event:'phx_reply',payload:{status:'ok'},ref:message.ref})}));
  }
  close() { this.readyState=3;this.emit('close'); }
}

const statuses=[];
const connection=createRealtimeConnection({
  url:'https://project.supabase.co',anonKey:'public-key',accessToken:'user-token',
  workspaceId:'workspace-id',userId:'user-id',WebSocketImpl:FakeWebSocket,onStatus:status=>statuses.push(status)
});
const socket=FakeWebSocket.instances[0];
socket.readyState=FakeWebSocket.OPEN;
socket.emit('open');
await new Promise(resolve=>setImmediate(resolve));
assert.equal(connection.connected,true);
assert.ok(socket.sent.some(message=>message.event==='phx_join'));
assert.ok(socket.sent.some(message=>message.event==='presence'));
let received=null;
const unsubscribe=connection.subscribe(event=>received=event);
assert.equal(connection.updateAccessToken('refreshed-token'),true);
assert.equal(socket.sent.find(message=>message.event==='access_token').payload.access_token,'refreshed-token');
assert.equal(connection.sendBroadcast('test-event',{value:42}),true);
const broadcast=socket.sent.find(message=>message.event==='broadcast');
assert.equal(broadcast.payload.event,'test-event');
socket.emit('message',{data:JSON.stringify({event:'broadcast',payload:{event:'test-event',payload:{value:42}}})});
assert.deepEqual(received,{type:'broadcast',event:'test-event',payload:{value:42}});
socket.emit('message',{data:JSON.stringify({event:'postgres_changes',payload:{data:{table:'messages',record:{id:'m1'}}}})});
assert.equal(received.type,'database');
unsubscribe();
connection.close();
assert.equal(connection.connected,false);
assert.ok(statuses.includes('connected'));
assert.throws(()=>createRealtimeConnection({}),/requires a configured Supabase session/);
console.log('Supabase Realtime join, presence, broadcast and database event handling passed');

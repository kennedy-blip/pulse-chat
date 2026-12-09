import assert from 'node:assert/strict';
import { createPushHandler } from '../api/push.js';

function makeResponse(){
  return {
    statusCode:200,headers:{},body:null,
    setHeader(name,value){this.headers[name]=value},
    status(code){this.statusCode=code;return this},
    json(body){this.body=body;return this},
    end(body){this.body=body;return this}
  };
}
const env={
  SUPABASE_URL:'https://project.supabase.co',
  SUPABASE_ANON_KEY:'anon',
  SUPABASE_SERVICE_ROLE_KEY:'service-role',
  WEB_PUSH_PUBLIC_KEY:'public-vapid',
  WEB_PUSH_PRIVATE_KEY:'private-vapid',
  WEB_PUSH_SUBJECT:'mailto:team@example.com'
};
const sent=[];
const vapid=[];
const webPushImpl={
  setVapidDetails(...args){vapid.push(args)},
  async sendNotification(subscription,payload,options){
    sent.push({subscription,payload:JSON.parse(payload),options});
    if(subscription.endpoint==='https://push.invalid/expired')throw {statusCode:410};
  }
};
const fetchImpl=async(url,options={})=>{
  const parsed=new URL(url);
  if(parsed.pathname==='/auth/v1/user')return{ok:true,json:async()=>({id:'user-1',email:'member@example.com'})};
  if(parsed.pathname==='/rest/v1/workspace_members'){
    if(parsed.searchParams.get('user_id')==='eq.user-1')return{ok:true,text:async()=>JSON.stringify([{user_id:'user-1'}])};
    return{ok:true,text:async()=>JSON.stringify([{user_id:'user-2'}])};
  }
  if(parsed.pathname==='/rest/v1/messages')return{ok:true,text:async()=>JSON.stringify([{
    id:'message-1',workspace_id:'workspace-1',channel_id:'general',author_id:'user-1',
    author_name:'Test Member',body:'A new team update',deleted_at:null
  }])};
  if(parsed.pathname==='/rest/v1/push_subscriptions'&&options.method==='DELETE')return{ok:true,text:async()=>''};
  if(parsed.pathname==='/rest/v1/push_subscriptions')return{ok:true,text:async()=>JSON.stringify([
    {id:'sub-1',user_id:'user-2',endpoint:'https://push.invalid/expired',p256dh:'p1',auth_secret:'a1'},
    {id:'sub-2',user_id:'user-2',endpoint:'https://push.invalid/valid',p256dh:'p2',auth_secret:'a2'}
  ])};
  throw new Error('Unexpected request '+url);
};
const handler=createPushHandler({fetchImpl,webPushImpl,env});
const res=makeResponse();
await handler({method:'POST',headers:{authorization:'Bearer valid-token'},body:{messageId:'message-1',workspaceId:'workspace-1',channelId:'general'}},res);
assert.equal(res.statusCode,200);
assert.deepEqual(res.body,{sent:1,removed:1,failed:0});
assert.equal(vapid.length,1);
assert.equal(sent.length,2);
assert.equal(sent[0].payload.body,'A new team update');

const unauthorized=makeResponse();
await handler({method:'POST',headers:{},body:{}},unauthorized);
assert.equal(unauthorized.statusCode,401);

const unconfigured=makeResponse();
await createPushHandler({fetchImpl,webPushImpl,env:{}})({method:'POST',headers:{authorization:'Bearer token'},body:{}},unconfigured);
assert.equal(unconfigured.statusCode,503);
console.log('Web Push sender authorization, recipient fan-out and expired endpoint cleanup passed');

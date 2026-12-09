import webPush from 'web-push';

const MAX_BODY_BYTES=8192;
const MAX_RECIPIENTS=250;

function send(res,status,body){
  if(typeof res.status==='function')return res.status(status).json(body);
  res.statusCode=status;
  res.setHeader?.('Content-Type','application/json; charset=utf-8');
  res.end?.(JSON.stringify(body));
}
function queryPath(table,values){
  const params=new URLSearchParams(values);
  return '/rest/v1/'+table+'?'+params.toString();
}
function parseBody(body){
  if(typeof body==='string')return JSON.parse(body);
  if(body&&typeof body==='object')return body;
  return {};
}

export function createPushHandler({fetchImpl=globalThis.fetch,webPushImpl=webPush,env=process.env}={}){
  return async function pushHandler(req,res){
    res.setHeader?.('Cache-Control','no-store');
    const origin=req.headers?.origin;
    if(env.PULSE_CHAT_ALLOWED_ORIGIN&&origin===env.PULSE_CHAT_ALLOWED_ORIGIN){
      res.setHeader?.('Access-Control-Allow-Origin',origin);
      res.setHeader?.('Vary','Origin');
    }
    res.setHeader?.('Access-Control-Allow-Headers','Authorization, Content-Type');
    res.setHeader?.('Access-Control-Allow-Methods','POST, OPTIONS');
    if(req.method==='OPTIONS'){if(typeof res.status==='function')return res.status(204).end();res.statusCode=204;return res.end?.();}
    if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});

    const supabaseUrl=String(env.SUPABASE_URL||'').replace(/\/$/,'');
    const anonKey=env.SUPABASE_ANON_KEY||'';
    const serviceKey=env.SUPABASE_SERVICE_ROLE_KEY||'';
    const publicKey=env.WEB_PUSH_PUBLIC_KEY||'';
    const privateKey=env.WEB_PUSH_PRIVATE_KEY||'';
    const subject=env.WEB_PUSH_SUBJECT||'mailto:admin@example.com';
    if(!supabaseUrl||!anonKey||!serviceKey||!publicKey||!privateKey){
      return send(res,503,{error:'Push delivery is not configured on this deployment.'});
    }

    const token=String(req.headers?.authorization||'').match(/^Bearer\s+(.+)$/i)?.[1];
    if(!token)return send(res,401,{error:'Authentication required.'});
    let body;
    try{
      const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body||{});
      if(new TextEncoder().encode(raw).byteLength>MAX_BODY_BYTES)return send(res,413,{error:'Request body is too large.'});
      body=parseBody(req.body);
    }catch{return send(res,400,{error:'Invalid JSON request.'});}
    const {messageId,workspaceId,channelId}=body||{};
    if(![messageId,workspaceId,channelId].every(value=>typeof value==='string'&&value.length>0&&value.length<=160)){
      return send(res,400,{error:'messageId, workspaceId and channelId are required.'});
    }

    const authResponse=await fetchImpl(supabaseUrl+'/auth/v1/user',{
      headers:{apikey:anonKey,Authorization:'Bearer '+token}
    });
    if(!authResponse.ok)return send(res,401,{error:'The supplied session is not valid.'});
    const user=await authResponse.json();
    if(!user?.id)return send(res,401,{error:'The supplied session is not valid.'});

    const adminHeaders={apikey:serviceKey,Authorization:'Bearer '+serviceKey};
    const requestAdmin=async(path,options={})=>{
      const response=await fetchImpl(supabaseUrl+path,{...options,headers:{...adminHeaders,...options.headers}});
      const text=await response.text();
      let data=[];if(text){try{data=JSON.parse(text)}catch{data=[]}}
      if(!response.ok)throw new Error('Supabase data request failed ('+response.status+').');
      return data;
    };

    try{
      const membership=await requestAdmin(queryPath('workspace_members',{
        select:'user_id',workspace_id:'eq.'+workspaceId,user_id:'eq.'+user.id,limit:'1'
      }));
      if(!membership.length)return send(res,403,{error:'You are not a member of this workspace.'});

      const rows=await requestAdmin(queryPath('messages',{
        select:'id,workspace_id,channel_id,author_id,author_name,body,deleted_at',
        id:'eq.'+messageId,workspace_id:'eq.'+workspaceId,channel_id:'eq.'+channelId,limit:'1'
      }));
      const message=rows[0];
      if(!message||message.author_id!==user.id||message.deleted_at){
        return send(res,403,{error:'Only the author of an active workspace message can notify its members.'});
      }

      const members=await requestAdmin(queryPath('workspace_members',{
        select:'user_id',workspace_id:'eq.'+workspaceId,user_id:'neq.'+user.id,limit:String(MAX_RECIPIENTS)
      }));
      const recipientIds=[...new Set(members.map(member=>member.user_id).filter(Boolean))].slice(0,MAX_RECIPIENTS);
      if(!recipientIds.length)return send(res,200,{sent:0,removed:0,failed:0});
      const subscriptions=await requestAdmin(queryPath('push_subscriptions',{
        select:'id,user_id,endpoint,p256dh,auth_secret',
        user_id:'in.('+recipientIds.join(',')+')'
      }));
      if(!subscriptions.length)return send(res,200,{sent:0,removed:0,failed:0});

      webPushImpl.setVapidDetails(subject,publicKey,privateKey);
      const payload=JSON.stringify({
        title:message.author_name||'Pulse Chat',
        body:String(message.body||'New message').slice(0,180),
        tag:'pulse-'+message.id,
        url:'/'
      });
      let sent=0,removed=0,failed=0;
      await Promise.all(subscriptions.map(async subscription=>{
        try{
          await webPushImpl.sendNotification({
            endpoint:subscription.endpoint,
            keys:{p256dh:subscription.p256dh,auth:subscription.auth_secret}
          },payload,{TTL:120});
          sent++;
        }catch(error){
          const status=error?.statusCode;
          if(status===404||status===410){
            await requestAdmin('/rest/v1/push_subscriptions?id=eq.'+encodeURIComponent(subscription.id),{method:'DELETE'});
            removed++;
          }else failed++;
        }
      }));
      return send(res,200,{sent,removed,failed});
    }catch(error){
      return send(res,500,{error:'Push delivery failed.',detail:error.message});
    }
  };
}

export default createPushHandler();

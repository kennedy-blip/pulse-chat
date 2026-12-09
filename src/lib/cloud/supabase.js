const STORAGE_KEY='pulse-chat-cloud-session-v1',WORKSPACE_KEY='pulse-chat-cloud-workspace-v1',MAX_FILE_BYTES=25*1024*1024;
const ALLOWED_FILES=new Set(['image/jpeg','image/png','image/gif','image/webp','application/pdf','text/plain','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const safeStorage=s=>s||(typeof localStorage!=='undefined'?localStorage:null);
const readJSON=(s,k)=>{try{return JSON.parse(s?.getItem(k)||'null')}catch{return null}};
const encodePath=p=>p.split('/').map(encodeURIComponent).join('/');
const initials=n=>String(n||'Pulse member').split(/\s+/).slice(0,2).map(p=>p[0]||'').join('').toUpperCase();

export function createPulseCloud({url=import.meta.env?.VITE_SUPABASE_URL||'',anonKey=import.meta.env?.VITE_SUPABASE_ANON_KEY||'',fetchImpl=globalThis.fetch,storage=safeStorage()}={}){
 const base=String(url).replace(/\/$/,'');const signedUrlCache=new Map();let session=readJSON(storage,STORAGE_KEY),workspaceId=storage?.getItem(WORKSPACE_KEY)||'',refreshPromise;
 const configured=()=>Boolean(base&&anonKey);
 function requireConfig(){if(!configured())throw new Error('Cloud sync is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel.')}
 function saveSession(next){session=next||null;try{if(session)storage?.setItem(STORAGE_KEY,JSON.stringify(session));else storage?.removeItem(STORAGE_KEY)}catch{}}
 function saveWorkspaceId(id){workspaceId=id||'';try{if(workspaceId)storage?.setItem(WORKSPACE_KEY,workspaceId);else storage?.removeItem(WORKSPACE_KEY)}catch{}}
 async function request(path,{method='GET',body,token,headers={},raw=false}={}){
  requireConfig();const response=await fetchImpl(base+path,{method,headers:{apikey:anonKey,Authorization:'Bearer '+(token||session?.access_token||anonKey),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:raw?body:JSON.stringify(body)})});
  const text=await response.text();let data=null;if(text){try{data=JSON.parse(text)}catch{data=text}}
  if(!response.ok){const message=data?.msg||data?.message||data?.error_description||data?.error||data?.hint||response.statusText;throw new Error(String(message||'Cloud request failed')+' ('+response.status+')')}return data;
 }
 async function auth(path,body){const data=await request('/auth/v1/'+path,{method:'POST',body,token:anonKey});if(data?.access_token)saveSession(data);return data}
 async function refreshSession(){if(!session?.refresh_token)return null;if(!refreshPromise){refreshPromise=auth('token?grant_type=refresh_token',{refresh_token:session.refresh_token}).catch(error=>{saveSession(null);throw error}).finally(()=>refreshPromise=null)}return refreshPromise}
 async function getSession(){if(!session?.access_token)return null;const expiry=Number(session.expires_at||0);if(expiry&&expiry*1000<Date.now()+60000){try{await refreshSession()}catch{return null}}return session}
 async function rest(table,query='',options={}){const active=await getSession();if(!active?.access_token)throw new Error('Sign in to use cloud workspace features.');return request('/rest/v1/'+table+(query?'?'+query:''),{...options,token:active.access_token})}
 async function ensureWorkspace(){
  if(workspaceId){const found=await rest('workspaces','select=id&id=eq.'+encodeURIComponent(workspaceId)+'&limit=1');if(found?.[0])return workspaceId;saveWorkspaceId('')}
  const list=await rest('workspaces','select=id,name&order=created_at.asc&limit=1');if(list?.[0]?.id){saveWorkspaceId(list[0].id);return workspaceId}
  const created=await rest('workspaces','select=id',{method:'POST',body:{name:'My Pulse Workspace',created_by:session.user.id},headers:{Prefer:'return=representation'}});if(!created?.[0]?.id)throw new Error('Workspace creation did not return an ID.');saveWorkspaceId(created[0].id);return workspaceId;
 }
 async function upsert(table,rows,conflict='workspace_id,id'){if(rows.length)await rest(table,'on_conflict='+encodeURIComponent(conflict),{method:'POST',body:rows,headers:{Prefer:'resolution=merge-duplicates,return=minimal'}})}
 async function syncWorkspace(snapshot){
  const active=await getSession();if(!active?.user?.id)throw new Error('Sign in before syncing this workspace.');const id=await ensureWorkspace(),now=new Date().toISOString();
  await upsert('channels',(snapshot.channels||[]).map(c=>({workspace_id:id,id:String(c.id),name:String(c.name||c.id),description:String(c.description||''),created_by:active.user.id})));
  const knownMessageIds=new Set((snapshot.messages||[]).filter(m=>m.author==='You'||m.cloud===true||m.author_id===active.user.id).map(m=>String(m.id)));
  const messageRows=(snapshot.messages||[]).filter(m=>m.author==='You'||m.author_id===active.user.id).map(m=>({workspace_id:id,channel_id:String(m.channel),id:String(m.id),author_id:active.user.id,author_name:m.author==='You'?(active.user.user_metadata?.display_name||active.user.email?.split('@')[0]||'You'):String(m.author_name||m.author||'Pulse member'),body:String(m.text||''),parent_id:m.parent&&knownMessageIds.has(String(m.parent))?String(m.parent):null,reactions:m.reactions||[],attachments:m.attachments||[],deleted_at:m.deleted?(m.deleted_at||now):null,created_at:m.created_at||now,updated_at:now}));
  await upsert('messages',messageRows,'workspace_id,channel_id,id');
  const remoteTaskVersions=await rest('tasks','select=id,updated_at&workspace_id=eq.'+encodeURIComponent(id));
  const remoteTaskMap=new Map((remoteTaskVersions||[]).map(task=>[task.id,task]));
  for(const task of (snapshot.tasks||[]).filter(t=>t.cloud&&t.updated_at&&remoteTaskMap.has(t.id)&&Date.parse(t.updated_at)>Date.parse(remoteTaskMap.get(t.id).updated_at||''))){
   await rest('tasks','workspace_id=eq.'+encodeURIComponent(id)+'&id=eq.'+encodeURIComponent(task.id),{method:'PATCH',body:{status:['To do','Doing','Done'].includes(task.status)?task.status:'To do',deleted_at:task.deleted?(task.deleted_at||now):null,updated_at:now}});
  }
  await upsert('tasks',(snapshot.tasks||[]).filter(t=>!t.cloud).map(t=>({workspace_id:id,id:String(t.id),channel_id:String(t.channel),source_message_id:t.source||null,title:String(t.text||''),status:['To do','Doing','Done'].includes(t.status)?t.status:'To do',deleted_at:t.deleted?(t.deleted_at||now):null,created_by:active.user.id,updated_at:now})));
  return readWorkspace(snapshot,active,id);
 }
 async function signedFileUrl(path){
  const cached=signedUrlCache.get(path);if(cached&&cached.expiresAt>Date.now()+60*60*1000)return cached.url;
  const active=await getSession();if(!active?.access_token)throw new Error('Sign in to access shared files.');
  const signed=await request('/storage/v1/object/sign/workspace-files/'+encodePath(path),{method:'POST',body:{expiresIn:604800},token:active.access_token});
  const signedPath=signed?.signedURL||signed?.signedUrl;if(!signedPath)throw new Error('Could not refresh the shared file link.');
  const fileUrl=signedPath.startsWith('http')?signedPath:base+'/storage/v1'+(signedPath.startsWith('/')?signedPath:'/'+signedPath);
  signedUrlCache.set(path,{url:fileUrl,expiresAt:Date.now()+6*24*60*60*1000});return fileUrl;
 }
 async function readWorkspace(snapshot,active,id){
  const q='&workspace_id=eq.'+encodeURIComponent(id);
  const [rc,rm,rt]=await Promise.all([rest('channels','select=id,name,description'+q+'&order=created_at.asc'),rest('messages','select=id,channel_id,author_id,author_name,body,parent_id,reactions,attachments,deleted_at,created_at,updated_at'+q+'&order=created_at.asc'),rest('tasks','select=id,channel_id,source_message_id,title,status,created_by,updated_at,deleted_at'+q+'&order=created_at.asc')]);
  const channels=new Map((snapshot.channels||[]).map(c=>[c.id,c]));for(const c of rc||[])channels.set(c.id,{...channels.get(c.id),id:c.id,name:c.name,description:c.description,icon:'hash'});
  const messages=new Map((snapshot.messages||[]).map(m=>[m.id,m]));
  for(const m of rm||[]){
   const files=await Promise.all((m.attachments||[]).map(async file=>file?.path?{...file,url:await signedFileUrl(file.path).catch(()=>file.url)}:file));
   messages.set(m.id,{id:m.id,channel:m.channel_id,author_id:m.author_id,author:m.author_id===active.user.id?'You':m.author_name,author_name:m.author_name,avatar:initials(m.author_name),color:m.author_id===active.user.id?'green':'purple',time:new Date(m.created_at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}),created_at:m.created_at,updated_at:m.updated_at,text:m.body,parent:m.parent_id||undefined,reactions:m.reactions||[],attachments:files,deleted:Boolean(m.deleted_at),deleted_at:m.deleted_at,cloud:true});
  }
  const tasks=new Map((snapshot.tasks||[]).map(t=>[t.id,t]));for(const t of rt||[])tasks.set(t.id,{id:t.id,channel:t.channel_id,source:t.source_message_id,text:t.title,status:t.status,created_by:t.created_by,updated_at:t.updated_at,deleted:Boolean(t.deleted_at),deleted_at:t.deleted_at,cloud:true});
  return{workspaceId:id,channels:[...channels.values()],messages:[...messages.values()],tasks:[...tasks.values()]};
 }
 async function pullWorkspace(snapshot){
  const active=await getSession();if(!active?.user?.id)throw new Error('Sign in before loading the cloud workspace.');
  const id=await ensureWorkspace();return readWorkspace(snapshot,active,id);
 }

 async function uploadFile(file,channelId){
  const active=await getSession();if(!active?.user?.id)throw new Error('Sign in before uploading files.');if(!(file instanceof Blob))throw new Error('Choose a valid file.');if(file.size>MAX_FILE_BYTES)throw new Error('Files must be 25 MB or smaller.');if(!ALLOWED_FILES.has(file.type))throw new Error('This file type is not allowed.');
  const id=await ensureWorkspace(),name=String(file.name||'attachment').normalize('NFKC').replace(/[^a-zA-Z0-9._-]+/g,'_').slice(0,100)||'attachment',path=id+'/'+active.user.id+'/'+crypto.randomUUID()+'-'+name;
  await request('/storage/v1/object/workspace-files/'+encodePath(path),{method:'POST',body:file,raw:true,token:active.access_token,headers:{'Content-Type':file.type,'x-upsert':'false'}});
  const signed=await request('/storage/v1/object/sign/workspace-files/'+encodePath(path),{method:'POST',body:{expiresIn:604800},token:active.access_token});
  const signedPath=signed?.signedURL||signed?.signedUrl;if(!signedPath)throw new Error('File uploaded but a download link could not be created.');
  const fileUrl=signedPath.startsWith('http')?signedPath:base+'/storage/v1'+(signedPath.startsWith('/')?signedPath:'/'+signedPath);
  signedUrlCache.set(path,{url:fileUrl,expiresAt:Date.now()+6*24*60*60*1000});
  return{name:file.name,size:file.size,type:file.type,path,channelId,url:fileUrl};
 }
 async function notifyMessage(messageId,channelId){
  const active=await getSession();if(!active?.access_token)throw new Error('Sign in before sending push notifications.');
  if(!workspaceId)throw new Error('Sync the workspace before sending push notifications.');
  const response=await fetchImpl('/api/push',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+active.access_token},body:JSON.stringify({messageId,channelId,workspaceId})});
  let data={};try{data=await response.json()}catch{}
  if(!response.ok)throw new Error(data.error||'Push notification request failed ('+response.status+').');
  return data;
 }
 async function savePushSubscription(subscription){
  const active=await getSession();if(!active?.user?.id)throw new Error('Sign in before enabling notifications.');const value=subscription?.toJSON?subscription.toJSON():subscription;
  if(!value?.endpoint||!value?.keys?.p256dh||!value?.keys?.auth)throw new Error('The browser returned an incomplete push subscription.');
  await rest('push_subscriptions','on_conflict=endpoint',{method:'POST',body:{user_id:active.user.id,endpoint:value.endpoint,p256dh:value.keys.p256dh,auth_secret:value.keys.auth,updated_at:new Date().toISOString()},headers:{Prefer:'resolution=merge-duplicates,return=minimal'}});return true;
 }
 return{configured,get session(){return session},get workspaceId(){return workspaceId},signUp:(email,password,displayName='Pulse member')=>auth('signup',{email,password,data:{display_name:displayName}}),signIn:(email,password)=>auth('token?grant_type=password',{email,password}),signOut:async()=>{try{if(session?.access_token)await request('/auth/v1/logout',{method:'POST',token:session.access_token})}finally{saveSession(null);saveWorkspaceId('')}},getSession,refreshSession,syncWorkspace,pullWorkspace,uploadFile,savePushSubscription,notifyMessage,setWorkspaceId:saveWorkspaceId};
}

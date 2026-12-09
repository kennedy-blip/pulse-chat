const HEARTBEAT_MS=25000;
const RECONNECT_MS=2500;
export function createRealtimeConnection({url,anonKey,accessToken,workspaceId,userId,displayName='Pulse member',getAccessToken,WebSocketImpl=globalThis.WebSocket,onStatus=()=>{}}={}){
 if(!url||!anonKey||!accessToken||!workspaceId||!userId)throw new Error('Realtime requires a configured Supabase session and workspace.');
 if(!WebSocketImpl)throw new Error('This browser does not support realtime WebSockets.');
 const endpoint=String(url).replace(/^http/,'ws').replace(/\/$/,'')+'/realtime/v1/websocket?apikey='+encodeURIComponent(anonKey)+'&vsn=1.0.0';
 const topic='realtime:workspace:'+workspaceId;
 const listeners=new Set();
 let socket=null,heartbeat=null,reconnect=null,closed=false,ref=0,joinRef=null,joined=false,currentToken=accessToken;
 const nextRef=()=>String(++ref);
 function send(event,payload={},target=topic){
  if(socket?.readyState!==WebSocketImpl.OPEN)return false;
  socket.send(JSON.stringify({topic:target,event,payload,ref:nextRef(),join_ref:joinRef}));return true;
 }
 function join(){
  joined=false;
  const payload={config:{
   broadcast:{ack:false,self:false},
   presence:{key:userId},
   postgres_changes:[
    {event:'*',schema:'public',table:'channels',filter:'workspace_id=eq.'+workspaceId},
    {event:'*',schema:'public',table:'messages',filter:'workspace_id=eq.'+workspaceId},
    {event:'*',schema:'public',table:'tasks',filter:'workspace_id=eq.'+workspaceId}
   ]
  },access_token:currentToken};
  joinRef=nextRef();
  socket.send(JSON.stringify({topic,event:'phx_join',payload,ref:joinRef,join_ref:joinRef}));
 }
 function connect(){
  if(closed)return;
  onStatus('connecting');
  try{socket=new WebSocketImpl(endpoint)}catch{scheduleReconnect();return}
  socket.addEventListener('open',()=>{
   join();
   clearInterval(heartbeat);
   heartbeat=setInterval(async()=>{
    try{const fresh=await getAccessToken?.();if(fresh&&fresh!==currentToken){currentToken=fresh;if(joined)send('access_token',{access_token:currentToken})}}catch{}
    if(socket?.readyState===WebSocketImpl.OPEN)socket.send(JSON.stringify({topic:'phoenix',event:'heartbeat',payload:{},ref:nextRef()}));
   },HEARTBEAT_MS);
  });
  socket.addEventListener('message',event=>{
   let message;try{message=JSON.parse(event.data)}catch{return}
   if(message.event==='phx_reply'&&message.payload?.status==='ok'){
    joined=true;onStatus('connected');send('presence',{event:'track',payload:{user_id:userId,display_name:displayName}});
   }else if(message.event==='phx_reply'&&message.payload?.status==='error'){
    onStatus('error');
   }else if(message.event==='postgres_changes'){
    const data=message.payload?.data||message.payload;
    for(const listener of listeners)listener({type:'database',data});
   }else if(message.event==='broadcast'){
    const data=message.payload?.payload||message.payload;
    for(const listener of listeners)listener({type:'broadcast',event:message.payload?.event||data?.event,payload:data});
   }else if(message.event==='presence_state'||message.event==='presence_diff'){
    for(const listener of listeners)listener({type:message.event,payload:message.payload});
   }
  });
  socket.addEventListener('close',()=>{clearInterval(heartbeat);joined=false;if(!closed){onStatus('offline');scheduleReconnect()}});
  socket.addEventListener('error',()=>onStatus('offline'));
 }
 function scheduleReconnect(){if(closed||reconnect)return;reconnect=setTimeout(()=>{reconnect=null;connect()},RECONNECT_MS)}
 connect();
 return{
  subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener)},
  sendBroadcast(event,payload){if(!joined)return false;return send('broadcast',{type:'broadcast',event,payload})},
  updateAccessToken(token){if(!token||token===currentToken)return false;currentToken=token;return joined?send('access_token',{access_token:token}):true},
  trackPresence(payload){return joined&&send('presence',{event:'track',payload:{user_id:userId,display_name,...payload}})},
  get connected(){return joined},
  close(){closed=true;clearInterval(heartbeat);clearTimeout(reconnect);listeners.clear();socket?.close(1000,'Pulse Chat closed')}
 };
}

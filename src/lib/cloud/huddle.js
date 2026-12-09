const ICE_SERVERS=[{urls:'stun:stun.l.google.com:19302'}];
export async function createVoiceHuddle({realtime,userId,channelId,displayName='Pulse member',onState=()=>{},onRemoteStream=()=>{},mediaDevices=globalThis.navigator?.mediaDevices,PeerConnection=globalThis.RTCPeerConnection}={}){
 if(!realtime?.connected)throw new Error('Connect to the workspace realtime channel before starting a huddle.');
 if(!channelId)throw new Error('Choose a channel before starting a huddle.');
 if(!mediaDevices?.getUserMedia)throw new Error('Microphone access is unavailable in this browser or device.');
 if(!PeerConnection)throw new Error('This browser does not support WebRTC voice calls.');
 const localStream=await mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 const peers=new Map(),remoteAudio=new Map(),pendingCandidates=new Map();let muted=false,closed=false;
 const state=()=>onState({active:!closed,muted,participants:peers.size+1});
 const signal=(to,kind,data={})=>realtime.sendBroadcast('huddle-signal',{channelId,from:userId,to,kind,...data});
 function removePeer(peerId){
  const peer=peers.get(peerId);if(peer){peer.close();peers.delete(peerId)}
  pendingCandidates.delete(peerId);
  const audio=remoteAudio.get(peerId);if(audio){audio.pause();audio.srcObject=null;remoteAudio.delete(peerId)}
  state();
 }
 async function flushCandidates(peerId,peer){
  const queued=pendingCandidates.get(peerId)||[];pendingCandidates.delete(peerId);
  for(const candidate of queued){try{await peer.addIceCandidate(candidate)}catch{}}
 }
 async function queueCandidate(peerId,candidate){
  const peer=peers.get(peerId);
  if(peer?.remoteDescription){await peer.addIceCandidate(candidate);return}
  const queued=pendingCandidates.get(peerId)||[];queued.push(candidate);pendingCandidates.set(peerId,queued);
 }
 async function createPeer(peerId){
  if(closed||peerId===userId)return null;
  if(peers.has(peerId))return peers.get(peerId);
  if(peers.size>=3){onState({active:true,muted,participants:4,warning:'Huddles currently support up to four people.'});return null}
  const peer=new PeerConnection({iceServers:ICE_SERVERS});peers.set(peerId,peer);
  for(const track of localStream.getAudioTracks())peer.addTrack(track,localStream);
  peer.onicecandidate=event=>{if(event.candidate)signal(peerId,'ice',{candidate:event.candidate.toJSON?.()||event.candidate})};
  peer.ontrack=event=>{
   const stream=event.streams?.[0];if(!stream)return;
   let audio=remoteAudio.get(peerId);
   if(!audio){audio=new Audio();audio.autoplay=true;audio.playsInline=true;remoteAudio.set(peerId,audio)}
   audio.srcObject=stream;audio.play().catch(()=>onState({active:true,muted,participants:peers.size+1,warning:'Tap the page once to enable remote audio.'}));
   onRemoteStream(peerId,stream);
  };
  peer.onconnectionstatechange=()=>{if(['failed','closed','disconnected'].includes(peer.connectionState))removePeer(peerId)};
  state();return peer;
 }
 const unsubscribe=realtime.subscribe(async event=>{
  if(closed||event.type!=='broadcast')return;
  if(event.event==='huddle-join'){
   if(event.payload?.channelId!==channelId)return;
   const peerId=event.payload?.userId;if(!peerId||peerId===userId||peers.has(peerId))return;
   const peer=await createPeer(peerId);if(!peer)return;
   try{const offer=await peer.createOffer();await peer.setLocalDescription(offer);signal(peerId,'offer',{description:peer.localDescription})}catch{removePeer(peerId)}
  }
  if(event.event==='huddle-leave'){if(event.payload?.channelId!==channelId)return;const peerId=event.payload?.userId;if(peerId)removePeer(peerId)}
  if(event.event!=='huddle-signal')return;
  const data=event.payload||{};if(data.channelId!==channelId||data.to!==userId||!data.from||data.from===userId)return;
  try{
   if(data.kind==='offer'){
    const peer=await createPeer(data.from);if(!peer)return;
    await peer.setRemoteDescription(data.description);
    await flushCandidates(data.from,peer);
    const answer=await peer.createAnswer();await peer.setLocalDescription(answer);
    signal(data.from,'answer',{description:peer.localDescription});
   }else if(data.kind==='answer'){
    const peer=peers.get(data.from);if(peer){await peer.setRemoteDescription(data.description);await flushCandidates(data.from,peer)}
   }else if(data.kind==='ice'){
    if(data.candidate)await queueCandidate(data.from,data.candidate);
   }
  }catch(error){onState({active:true,muted,participants:peers.size+1,warning:'A participant could not be connected: '+error.message})}
 });
 realtime.trackPresence({huddle:true,display_name:displayName});
 realtime.sendBroadcast('huddle-join',{userId,displayName});
 state();
 return{
  get muted(){return muted},
  toggleMute(){muted=!muted;for(const track of localStream.getAudioTracks())track.enabled=!muted;state();return muted},
  leave(){
   if(closed)return;closed=true;realtime.sendBroadcast('huddle-leave',{userId,channelId});unsubscribe();
   for(const id of [...peers.keys()])removePeer(id);
   for(const track of localStream.getTracks())track.stop();
   for(const audio of remoteAudio.values()){audio.pause();audio.srcObject=null}
   remoteAudio.clear();state();
  }
 };
}

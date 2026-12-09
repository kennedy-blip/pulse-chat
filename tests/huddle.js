import assert from 'node:assert/strict';
import { createVoiceHuddle } from '../src/lib/cloud/huddle.js';

await assert.rejects(
  () => createVoiceHuddle({}),
  /Connect to the workspace realtime channel/
);
await assert.rejects(
  () => createVoiceHuddle({realtime:{connected:true},channelId:'general'}),
  /Microphone access is unavailable/
);

const tracks=[{enabled:true,stopped:false,stop(){this.stopped=true}}];
const stream={getAudioTracks:()=>tracks,getTracks:()=>tracks};
const peers=[];
class FakePeer {
  constructor(){this.candidates=[];this.remoteDescription=null;this.localDescription=null;this.connectionState='new';peers.push(this)}
  addTrack(){}
  async createOffer(){return{type:'offer',sdp:'local-offer'}}
  async createAnswer(){return{type:'answer',sdp:'local-answer'}}
  async setLocalDescription(value){this.localDescription=value}
  async setRemoteDescription(value){this.remoteDescription=value}
  async addIceCandidate(value){this.candidates.push(value)}
  close(){this.connectionState='closed'}
}
const sent=[];
let receive;
const realtime={
  connected:true,
  subscribe(handler){receive=handler;return()=>{}},
  sendBroadcast(event,payload){sent.push({event,payload});return true},
  trackPresence(){}
};
const states=[];
const huddle=await createVoiceHuddle({
  realtime,userId:'member-a',channelId:'general',displayName:'Member A',
  mediaDevices:{getUserMedia:async()=>stream},PeerConnection:FakePeer,
  onState:value=>states.push(value)
});
assert.equal(sent[0].event,'huddle-join');

await receive({type:'broadcast',event:'huddle-join',payload:{userId:'other-room-user',channelId:'random'}});
assert.equal(peers.length,0,'a join in another channel must not start a peer connection');

await receive({type:'broadcast',event:'huddle-signal',payload:{
  channelId:'general',from:'member-b',to:'member-a',kind:'ice',candidate:{candidate:'early-ice'}
}});
assert.equal(peers.length,0,'early ICE should wait until the peer offer arrives');

await receive({type:'broadcast',event:'huddle-signal',payload:{
  channelId:'general',from:'member-b',to:'member-a',kind:'offer',description:{type:'offer',sdp:'remote-offer'}
}});
assert.equal(peers.length,1);
assert.deepEqual(peers[0].candidates,[{candidate:'early-ice'}],'queued ICE must be applied after remote description');
assert.ok(sent.some(item=>item.event==='huddle-signal'&&item.payload.kind==='answer'));

await receive({type:'broadcast',event:'huddle-signal',payload:{
  channelId:'random',from:'member-c',to:'member-a',kind:'offer',description:{type:'offer',sdp:'wrong-room'}
}});
assert.equal(peers.length,1,'signaling from another channel must be ignored');

assert.equal(huddle.toggleMute(),true);
assert.equal(tracks[0].enabled,false);
huddle.leave();
assert.equal(tracks[0].stopped,true);
assert.ok(sent.some(item=>item.event==='huddle-leave'));
console.log('Voice huddle prerequisites, channel isolation, ICE buffering and cleanup passed');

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
console.log('Voice huddle refuses to start without authenticated realtime and microphone support');

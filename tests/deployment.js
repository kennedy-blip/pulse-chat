import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const vercel=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
const rewrites=vercel.rewrites||[];
assert.ok(rewrites.some(route=>route.source==='/api/health'&&route.destination.includes('/api/pulse_chat.py?path=health')));
assert.ok(rewrites.some(route=>route.source==='/api/sync'&&route.destination.includes('/api/pulse_chat.py?path=sync')));
assert.equal(rewrites.some(route=>route.source==='/api/:path*'),false,'Python catch-all must not swallow Node API functions');
assert.ok(existsSync(new URL('../api/push.js',import.meta.url)),'the Web Push Node function must exist');
assert.ok(existsSync(new URL('../android/app/src/main/AndroidManifest.xml',import.meta.url)));
assert.ok(existsSync(new URL('../.github/workflows/android-apk.yml',import.meta.url)));
console.log('Vercel API routing and Android APK pipeline files are present');

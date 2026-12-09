export async function requestNotificationPermission(){
 if(!('Notification' in globalThis))throw new Error('Notifications are not supported in this browser.');
 const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
 if(permission!=='granted')throw new Error('Notification permission was not granted.');
 return permission;
}
export async function notifyIncomingMessage({title='Pulse Chat',body='You have a new message.',tag='pulse-chat-message'}={}){
 if(!('Notification' in globalThis)||Notification.permission!=='granted'||document.visibilityState!=='hidden')return false;
 const options={body,tag,icon:'/favicon.png',badge:'/favicon.png',renotify:false};
 try{
  if('serviceWorker' in navigator){
   const registration=await navigator.serviceWorker.ready;
   if(registration.active){registration.active.postMessage({type:'PULSE_LOCAL_NOTIFICATION',title,options});return true}
  }
  if(document.visibilityState==='hidden')new Notification(title,options);
  return true;
 }catch{return false}
}
export async function enableWebPush(cloud,publicKey){
 if(!publicKey)throw new Error('Set VITE_WEB_PUSH_PUBLIC_KEY before enabling remote push subscriptions.');
 await requestNotificationPermission();
 if(!('serviceWorker' in navigator)||!('PushManager' in globalThis))throw new Error('Web Push is not supported by this browser.');
 const registration=await navigator.serviceWorker.ready;
 const normalized=publicKey.replace(/-/g,'+').replace(/_/g,'/');
 const padded=normalized+'='.repeat((4-normalized.length%4)%4);
 const key=Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
 const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 await cloud.savePushSubscription(subscription);
 return subscription;
}

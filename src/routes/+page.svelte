<script>
  import { onMount, tick } from 'svelte';
  import { Search, Plus, ChevronDown, ChevronRight, Hash, Bell, Headphones, PanelRight, MoreHorizontal, Sparkles, ArrowUpRight, Smile, Paperclip, Bold, Italic, Code, List, Send, AtSign, MessageSquare, Bookmark, Pin, Check, CircleHelp, Settings, LayoutGrid, Menu, X, ArrowRight, Clock, Lock, Video, LogOut, Download, Trash2, Pencil, CheckCircle2, Radio, WifiOff } from '@lucide/svelte';
  import { summarize, search as searchDocs } from '#lib/engines/searchMirror.js';
  import { loadWorkspace, saveWorkspace } from '#lib/db/workspace.js';
  import { createWorkspaceBackup, parseWorkspaceBackup } from '#lib/db/backup.js';
  import { createPulseCloud } from '#lib/cloud/supabase.js';
  import { createRealtimeConnection } from '#lib/cloud/realtime.js';
  import { createVoiceHuddle } from '#lib/cloud/huddle.js';
  import { enableWebPush, requestNotificationPermission, notifyIncomingMessage } from '#lib/cloud/notifications.js';

  const initialChannels = [
    {id:'general', name:'general', description:'A little bit of everything, all in one place.', icon:'hash'},
    {id:'announcements', name:'announcements', description:'The important things, in one place.', icon:'hash'},
    {id:'design-studio', name:'design-studio', description:'A space for ideas, feedback, and everything in between.', icon:'hash'},
    {id:'product', name:'product', description:'Building what comes next, together.', icon:'hash'},
    {id:'random', name:'random', description:'The watercooler of the internet.', icon:'hash'}
  ];
  const seed = [
    {id:'m1', channel:'general', author:'Maya Chen', avatar:'MC', color:'peach', time:'9:14 AM', text:'Good morning, team! ☀️ Hope everyone had a restful weekend. Excited to kick off another great week together!', reactions:[{emoji:'☀️',count:4},{emoji:'🙌',count:3}], replies:2},
    {id:'m2', channel:'general', author:'Alex Rivera', avatar:'AR', color:'purple', time:'9:28 AM', text:'Morning everyone! Just a quick reminder that our weekly sync is at 10:30. Bring your updates and anything you need a hand with.', reactions:[{emoji:'👍',count:5},{emoji:'💜',count:2}]},
    {id:'m3', channel:'general', author:'Jordan Lee', avatar:'JL', color:'yellow', time:'10:02 AM', text:'I’ve been working on a little something for the new project. Dropping a sneak peek here — would love to hear your thoughts! 👀', attachment:true, reactions:[{emoji:'🔥',count:6},{emoji:'✨',count:4}], replies:3},
    {id:'m4', channel:'general', author:'Sam Taylor', avatar:'ST', color:'blue', time:'10:16 AM', text:'This is looking so good, Jordan! The colors are 🤌 Can’t wait to see where this goes.', reactions:[{emoji:'💯',count:2}]},
    {id:'m5', channel:'design-studio', author:'Maya Chen', avatar:'MC', color:'peach', time:'Yesterday', text:'Welcome to the design studio! Share your work in progress and let’s make something great together. ✨', reactions:[{emoji:'💜',count:3}]}
  ];
  let channels = $state(initialChannels), messages = $state(seed), tasks = $state([]), savedMessageIds = $state([]), channelId = $state('general');
  let draft = $state(''), searchQuery = $state(''), overlay = $state(''), threadId = $state(null), threadDraft = $state(''), showSidebar = $state(false), theme = $state('dark'), toast = $state(''), isOnline = $state(true), searchOpen = $state(false), newChannel = $state(''), editId = $state(null), editText = $state(''), showEmoji = $state(false), composerEl, messagesEl;
  let loaded = $state(false), storageMode = $state('loading'), toastTimer;
  const cloud = createPulseCloud();
  let cloudSession = $state(null), cloudStatus = $state(cloud.configured() ? 'not-signed-in' : 'not-configured');
  let authEmail = $state(''), authPassword = $state(''), displayName = $state(''), authMode = $state('signin');
  let realtime, huddle, cloudSyncTimer, lastCloudFingerprint = '', attachments = $state([]), huddleState = $state({active:false,muted:false,participants:1});
  let channel = $derived(channels.find(c=>c.id===channelId) || channels[0]);
  let channelMessages = $derived(messages.filter(m=>m.channel===channelId && !m.parent && !m.deleted));
  let thread = $derived(messages.find(m=>m.id===threadId));
  let threadReplies = $derived(messages.filter(m=>m.parent===threadId && !m.deleted));
  let results = $derived(searchQuery.trim() ? searchDocs([...messages.filter(m=>!m.deleted).map(m=>({id:m.id,text:m.text,kind:'Message',channel:m.channel})), ...tasks.filter(t=>!t.deleted).map(t=>({id:t.id,text:t.text,kind:'Task',channel:t.channel}))], searchQuery) : []);
  onMount(()=>{
    let active = true;
    (async () => {
      try {
        let saved = await loadWorkspace();
        if (!saved) { try { saved = JSON.parse(localStorage.getItem('pulse-chat-v1') || 'null'); } catch {} }
        if (!active) return;
        if (saved) { channels=saved.channels || channels; messages=saved.messages || messages; tasks=saved.tasks || []; savedMessageIds=saved.savedMessageIds || []; theme=saved.theme || 'dark'; }
        storageMode='indexeddb';
      } catch (error) {
        console.error('IndexedDB unavailable', error);
        try { const saved=JSON.parse(localStorage.getItem('pulse-chat-v1') || 'null'); if(saved){channels=saved.channels || channels;messages=saved.messages || messages;tasks=saved.tasks || [];savedMessageIds=saved.savedMessageIds || [];theme=saved.theme || 'dark'} storageMode='localstorage'; }
        catch { storageMode='unavailable'; }
      }
      loaded=true;
      try {
        cloudSession = await cloud.getSession();
        if (cloudSession?.access_token) await connectCloud();
      } catch (error) { cloudStatus='error'; notify('Cloud connection: '+error.message); }
    })();
    isOnline=navigator.onLine;
    const update=()=>isOnline=navigator.onLine; window.addEventListener('online',update); window.addEventListener('offline',update);
    const key=(e)=>{ if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();searchOpen=true;} if(e.key==='Escape'){searchOpen=false;overlay='';threadId=null;showSidebar=false;} };
    window.addEventListener('keydown',key); return ()=>{active=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);window.removeEventListener('keydown',key)};
  });
  $effect(()=>{
    if (!loaded) return;
    // JSON produces a plain, immutable snapshot from Svelte's reactive proxies.
    const snapshot=JSON.parse(JSON.stringify({channels,messages,tasks,savedMessageIds,theme}));
    if (storageMode==='indexeddb') saveWorkspace(snapshot).catch(error=>{console.error('Workspace save failed',error);storageMode='unavailable';notify('Save failed. Export your workspace to avoid losing changes.');});
    else if (storageMode==='localstorage') { try {localStorage.setItem('pulse-chat-v1',JSON.stringify(snapshot))} catch(error){storageMode='unavailable';notify('Save failed. Export your workspace to avoid losing changes.')} }
    if (cloudSession?.access_token && cloud.configured()) {
      const fingerprint=JSON.stringify({channels,messages,tasks});
      if (fingerprint!==lastCloudFingerprint) {
        clearTimeout(cloudSyncTimer);
        cloudSyncTimer=setTimeout(async()=>{
          try {
            cloudStatus='syncing';
            const result=await cloud.syncWorkspace(snapshot);
            channels=result.channels;messages=result.messages;tasks=result.tasks;
            lastCloudFingerprint=JSON.stringify({channels:result.channels,messages:result.messages,tasks:result.tasks});
            cloudStatus='connected';
          } catch(error) { cloudStatus='offline'; console.error('Cloud sync failed',error); }
        },900);
      }
    }
  });
  function notify(text){toast=text; clearTimeout(toastTimer); toastTimer=setTimeout(()=>toast='',3000)}
  async function connectCloud(){
    if (!cloudSession?.access_token) return;
    cloudStatus='syncing';
    const snapshot={channels,messages,tasks};
    const result=await cloud.syncWorkspace(snapshot);
    channels=result.channels;messages=result.messages;tasks=result.tasks;cloudSession=cloud.session;
    lastCloudFingerprint=JSON.stringify({channels:result.channels,messages:result.messages,tasks:result.tasks});
    cloudStatus='connected';
    realtime?.close();
    realtime=createRealtimeConnection({
      url:import.meta.env.VITE_SUPABASE_URL,anonKey:import.meta.env.VITE_SUPABASE_ANON_KEY,
      accessToken:cloudSession.access_token,workspaceId:result.workspaceId,userId:cloudSession.user.id,
      displayName:cloudSession.user.user_metadata?.display_name || cloudSession.user.email,
      getAccessToken:async()=> (await cloud.getSession())?.access_token,
      onStatus:status=>{if(status==='connected')cloudStatus='connected';else if(status==='offline')cloudStatus='offline';}
    });
    realtime.subscribe(event=>{
      if(event.type==='database'){
        const record=event.data?.record || event.data?.new;
        if(record?.author_id!==cloudSession.user.id && record?.body) notifyIncomingMessage({body:record.body,title:record.author_name || 'New Pulse message',tag:'pulse-'+record.id});
        refreshCloud();
      }
    });
  }
  async function refreshCloud(){
    if(!cloudSession?.access_token)return;
    try{const result=await cloud.pullWorkspace({channels,messages,tasks});channels=result.channels;messages=result.messages;tasks=result.tasks;cloudSession=cloud.session;realtime?.updateAccessToken(cloudSession?.access_token);lastCloudFingerprint=JSON.stringify({channels:result.channels,messages:result.messages,tasks:result.tasks});cloudStatus='connected'}catch(error){cloudStatus='offline';console.error(error)}
  }
  async function authenticate(){
    if(!authEmail.trim()||!authPassword){notify('Enter your email and password');return}
    try{
      cloudStatus='authenticating';
      const result=authMode==='signup'
        ? await cloud.signUp(authEmail.trim(),authPassword,displayName.trim()||'Pulse member')
        : await cloud.signIn(authEmail.trim(),authPassword);
      cloudSession=await cloud.getSession();
      if(cloudSession?.access_token){await connectCloud();overlay='';notify('Cloud workspace connected')}
      else{cloudStatus='check-email';notify('Check your email to confirm the new account, then sign in.')}
    }catch(error){cloudStatus='error';notify('Sign-in failed: '+error.message)}
  }
  async function signOutCloud(){
    try{huddle?.leave();huddle=null;realtime?.close();realtime=null;await cloud.signOut();cloudSession=null;cloudStatus='not-signed-in';lastCloudFingerprint='';notify('Signed out of cloud workspace')}catch(error){notify(error.message)}
  }
  async function startHuddle(){
    if(huddle){overlay='huddle';return}
    if(!cloudSession?.access_token||!realtime?.connected){notify('Sign in and wait for realtime to connect before starting a huddle');return}
    try{huddle=await createVoiceHuddle({realtime,userId:cloudSession.user.id,channelId,displayName:cloudSession.user.user_metadata?.display_name||cloudSession.user.email,onState:value=>huddleState=value});overlay='huddle';notify('Voice huddle started')}
    catch(error){notify('Could not start huddle: '+error.message)}
  }
  function leaveHuddle(){huddle?.leave();huddle=null;huddleState={active:false,muted:false,participants:1};}
  async function enableNotifications(){
    try{
      const publicKey=import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY;
      if(publicKey){
        if(!cloudSession?.access_token)throw new Error('Sign in before registering remote push notifications.');
        await enableWebPush(cloud,publicKey);
        notify('Remote push notifications registered on this device');
      }else{
        await requestNotificationPermission();
        notify('Local background alerts enabled. Add the Web Push public key and server secrets to enable remote delivery.');
      }
    }catch(error){notify(error.message)}
  }
  async function uploadAttachment(event){
    const input=event.currentTarget,file=input.files?.[0];if(!file)return;
    try{if(!cloudSession?.access_token)throw new Error('Sign in to upload and share files.');const uploaded=await cloud.uploadFile(file,channelId);attachments=[...attachments,uploaded];notify('File uploaded securely')}
    catch(error){notify('Upload failed: '+error.message)}
    finally{input.value='';}
  }
  const uid=()=>globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  const timeNow=()=>new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  async function publishMessage(message){
    if(!cloudSession?.access_token)return;
    const snapshot={channels,messages,tasks};
    lastCloudFingerprint=JSON.stringify(snapshot);
    clearTimeout(cloudSyncTimer);
    try{
      cloudStatus='syncing';
      const result=await cloud.syncWorkspace(snapshot);
      channels=result.channels;messages=result.messages;tasks=result.tasks;cloudSession=cloud.session;realtime?.updateAccessToken(cloudSession?.access_token);
      lastCloudFingerprint=JSON.stringify({channels:result.channels,messages:result.messages,tasks:result.tasks});
      cloudStatus='connected';
    }catch(error){cloudStatus='offline';notify('Message saved locally. Cloud sync will retry when connectivity returns.');console.warn(error);return}
    try{
      const delivery=await cloud.notifyMessage(message.id,message.channel);
      if(delivery.failed)notify('Message synced; some push alerts could not be delivered.');
    }catch(error){
      if(/not configured/i.test(error.message))notify('Message synced. Remote push delivery still needs server configuration.');
      else console.warn('Push delivery failed',error);
    }
  }
  async function send(){let text=draft.trim(); if(!text&&!attachments.length)return; if(text==='/shrug') text='¯\\_(ツ)_/¯'; const outgoing={id:uid(),channel:channelId,author:'You',avatar:'YO',color:'green',time:timeNow(),created_at:new Date().toISOString(),text,reactions:[],attachments:[...attachments]};messages=[...messages,outgoing];draft='';attachments=[];await tick();messagesEl?.scrollTo({top:messagesEl.scrollHeight,behavior:'smooth'});composerEl?.focus();void publishMessage(outgoing)}
  async function sendReply(){if(!threadDraft.trim())return;const outgoing={id:uid(),channel:thread.channel,parent:threadId,author:'You',avatar:'YO',color:'green',time:timeNow(),created_at:new Date().toISOString(),text:threadDraft.trim(),reactions:[]};messages=[...messages,outgoing];threadDraft='';void publishMessage(outgoing)}
  function react(id,emoji){ messages=messages.map(m=>{if(m.id!==id)return m;let reactions=[...(m.reactions||[])];let i=reactions.findIndex(r=>r.emoji===emoji); if(i<0)reactions.push({emoji,count:1,mine:true}); else if(reactions[i].mine){reactions[i]={...reactions[i],count:reactions[i].count-1,mine:false};reactions=reactions.filter(r=>r.count>0)} else reactions[i]={...reactions[i],count:reactions[i].count+1,mine:true};return {...m,reactions}}) }
  function addTask(m){if(tasks.some(t=>t.source===m.id)){notify('Already on your board');return} tasks=[...tasks,{id:uid(),source:m.id,channel:m.channel,text:m.text,status:'To do'}];notify('Added to Pulse Board')}
  function toggleSaved(id){const wasSaved=savedMessageIds.includes(id);savedMessageIds=wasSaved?savedMessageIds.filter(savedId=>savedId!==id):[...savedMessageIds,id];notify(wasSaved?'Removed from saved items':'Saved for later')}
  function addChannel(){const name=newChannel.trim().toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-|-$/g,'');if(!name)return;if(channels.some(c=>c.id===name)){notify('Channel already exists');return}channels=[...channels,{id:name,name,description:'A new space for your team.',icon:'hash'}];channelId=name;newChannel='';overlay='';notify('Channel created locally')}
  function exportData(){const snapshot={channels,messages,tasks,savedMessageIds,theme};const blob=new Blob([JSON.stringify(createWorkspaceBackup(snapshot),null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='pulse-chat-workspace.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  async function importData(event){const input=event.currentTarget;const file=input.files?.[0];if(!file)return;try{if(file.size>5*1024*1024)throw new Error('Choose a backup smaller than 5 MB.');const data=parseWorkspaceBackup(await file.text());if(!window.confirm('Replace this device workspace with the imported backup? Export your current workspace first if you want to keep a copy.'))return;channels=data.channels;messages=data.messages;tasks=data.tasks;savedMessageIds=data.savedMessageIds;theme=data.theme;if(!channels.some(c=>c.id===channelId))channelId=channels[0].id;threadId=null;notify('Workspace backup imported');overlay='';}catch(error){notify('Import failed: '+error.message);}finally{input.value='';}}
  function selectChannel(id){channelId=id;threadId=null;showSidebar=false;overlay='';}
  function openDM(id,name){const dmId='dm-'+id;if(!channels.some(c=>c.id===dmId))channels=[...channels,{id:dmId,name,description:'A private conversation with '+name+'.',icon:'user'}];selectChannel(dmId);}
  function saveEdit(id){messages=messages.map(m=>m.id===id?{...m,text:editText,edited:true}:m);editId=null}
</script>

<svelte:head><title>Pulse — your space to connect</title><meta name="description" content="A calmer place for your team to connect." /></svelte:head>
<div class:light={theme==='light'} class="app-shell">
  <aside class:show={showSidebar} class="sidebar">
    <div class="workspace"><div class="workspace-logo"><span>✳</span></div><div class="workspace-name"><strong>Acme Studio</strong><small>{cloudSession ? 'Shared cloud workspace' : 'Local demo workspace'}</small></div><button class="icon-btn workspace-chevron" aria-label="Workspace options" onclick={()=>overlay='workspace'}><ChevronDown size={16}/></button></div>
    <button class="sidebar-search" onclick={()=>searchOpen=true}><Search size={16}/><span>Search anything</span><kbd>⌘ K</kbd></button>
    <div class="sidebar-scroll">
      <div class="sidebar-label"><span>WORKSPACE</span></div>
      <button class="nav-item" onclick={()=>overlay='activity'}><span class="nav-icon"><LayoutGrid size={17}/></span> Overview <span class="nav-badge">✦</span></button>
      <button class="nav-item" onclick={()=>overlay='boards'}><span class="nav-icon"><CheckCircle2 size={17}/></span> Pulse Board</button>
      <button class="nav-item" onclick={()=>overlay='saved'}><span class="nav-icon"><Bookmark size={17}/></span> Saved items</button>
      <div class="section-title"><span><ChevronDown size={13}/> CHANNELS</span><button aria-label="Add channel" onclick={()=>overlay='new-channel'}><Plus size={16}/></button></div>
      {#each channels as c}
        <button class:active={channelId===c.id} class="channel-link" onclick={()=>selectChannel(c.id)}><Hash size={17}/><span>{c.name}</span>{#if c.id==='general'}<span class="channel-dot"></span>{/if}</button>
      {/each}
      <button class="add-channel" onclick={()=>overlay='new-channel'}><Plus size={16}/> Add channels</button>
      <div class="section-title direct-title"><span><ChevronDown size={13}/> DIRECT MESSAGES</span><button aria-label="About direct messages" onclick={()=>notify('Direct messaging is not connected yet')}><Plus size={16}/></button></div>
      <button class="person" onclick={()=>openDM('maya-chen','Maya Chen')}><span class="avatar tiny peach">MC<i></i></span><span>Maya Chen</span></button>
      <button class="person" onclick={()=>openDM('alex-rivera','Alex Rivera')}><span class="avatar tiny purple">AR<i></i></span><span>Alex Rivera</span></button>
      <button class="person" onclick={()=>openDM('jordan-lee','Jordan Lee')}><span class="avatar tiny yellow">JL<i></i></span><span>Jordan Lee</span></button>
      <button class="person" onclick={()=>openDM('sam-taylor','Sam Taylor')}><span class="avatar tiny blue">ST<i></i></span><span>Sam Taylor</span></button>
      <div class="invite-card"><div class="invite-art">✳</div><strong>Better together.</strong><p>Great conversations start with great people.</p><button onclick={()=>{navigator.clipboard?.writeText(location.href);notify('Page link copied')}}>Invite your team <ArrowRight size={13}/></button></div>
    </div>
    <button class="profile" onclick={()=>overlay='settings'}><span class="avatar green">YO<i></i></span><span class="profile-name"><strong>You</strong><small>In your workspace</small></span><MoreHorizontal size={18}/></button>
  </aside>
  <main class="main">
    <header class="topbar"><button class="icon-btn mobile-menu" aria-label="Open sidebar" onclick={()=>showSidebar=!showSidebar}><Menu size={20}/></button><div class="header-title"><span class="header-hash">#</span><div><strong>{channel.name}</strong><small>{channel.description}</small></div><ChevronDown size={15}/></div><div class="header-actions"><button class="icon-btn" title="Search" onclick={()=>searchOpen=true}><Search size={19}/></button><button class="icon-btn" title="Notifications" onclick={()=>overlay='activity'}><Bell size={19}/></button><span class="header-divider"></span><button class="huddle-btn" onclick={()=>huddle?overlay='huddle':cloudSession?startHuddle():overlay='huddle'}><Headphones size={16}/><span>Huddle</span></button><button class="icon-btn more-top" title="Channel options" onclick={()=>overlay='channel-options'}><MoreHorizontal size={20}/></button></div></header>
    <div class="content-row"><section class="conversation">
      <div class="chat-scroll" bind:this={messagesEl}>
        <div class="channel-intro"><div class="intro-icon"><Hash size={27}/></div><h1>Welcome to <span>#{channel.name}</span></h1><p>{channel.description} This is the beginning of your channel. Example conversations are shown below.</p><button onclick={()=>overlay='channel-options'}>View channel details <ArrowUpRight size={14}/></button></div>
        <div class="date-divider"><span></span><strong>Today</strong><span></span></div>
        {#if channelMessages.length===0}<div class="empty-chat">It's quiet in here. Start the conversation ✨</div>{/if}
        {#each channelMessages as m (m.id)}
          <article class="message"><span class="avatar {m.color}">{m.avatar}</span><div class="message-body"><div class="message-meta"><strong>{m.author}</strong><time>{m.time}</time>{#if m.edited}<small>(edited)</small>{/if}</div>
          {#if editId===m.id}<div class="edit-row"><input bind:value={editText} onkeydown={(e)=>{if(e.key==='Enter')saveEdit(m.id)}}/><button onclick={()=>saveEdit(m.id)}>Save</button><button onclick={()=>editId=null}>Cancel</button></div>{:else}<p>{m.text}</p>{/if}
          {#each m.attachments || [] as file}<a class="shared-file" href={file.url} target="_blank" rel="noopener noreferrer"><Paperclip size={15}/><span><strong>{file.name}</strong><small>{Math.round(file.size/1024)} KB · Shared file</small></span><ArrowUpRight size={14}/></a>{/each}{#if m.attachment}<div class="preview-card"><div class="preview-art"><div class="preview-orb"></div><div class="preview-word">a little<br/>more <em>human.</em></div><div class="preview-label">A SPACE FOR WHAT'S NEXT&nbsp; ↗</div></div><div class="preview-caption"><span class="file-icon">▧</span><span><strong>brand-direction-v1.png</strong><small>2.4 MB · Preview illustration</small></span><ArrowUpRight size={15}/></div></div>{/if}
          <div class="message-bottom">{#each m.reactions || [] as r}<button class:mine={r.mine} class="reaction" onclick={()=>react(m.id,r.emoji)}>{r.emoji} <span>{r.count}</span></button>{/each}<button class="add-reaction" title="Add reaction" onclick={()=>react(m.id,'✨')}><Smile size={15}/><Plus size={9}/></button>{#if m.replies || messages.some(x=>x.parent===m.id)}<button class="reply-link" onclick={()=>threadId=m.id}><span class="reply-avatars"><b class="peach">M</b><b class="purple">A</b></span>{(m.replies||0)+messages.filter(x=>x.parent===m.id).length} replies <ChevronRight size={13}/></button>{/if}</div></div>
          <div class="message-actions"><button title="React" onclick={()=>react(m.id,'💜')}><Smile size={15}/></button><button title="Reply in thread" onclick={()=>threadId=m.id}><MessageSquare size={15}/></button><button title="Create task" onclick={()=>addTask(m)}><CheckCircle2 size={15}/></button><button title={savedMessageIds.includes(m.id)?'Remove saved item':'Save message'} aria-label={savedMessageIds.includes(m.id)?'Remove saved item':'Save message'} onclick={()=>toggleSaved(m.id)}><Bookmark size={15} fill={savedMessageIds.includes(m.id)?'currentColor':'none'}/></button>{#if m.author==='You'}<button title="Edit" onclick={()=>{editId=m.id;editText=m.text}}><Pencil size={14}/></button><button title="Delete" onclick={()=>messages=messages.map(x=>x.id===m.id||x.parent===m.id?{...x,deleted:true,deleted_at:new Date().toISOString()}:x)}><Trash2 size={14}/></button>{/if}</div></article>
        {/each}
      </div>
      <div class="composer-wrap"><div class="composer"><textarea bind:this={composerEl} bind:value={draft} placeholder="Message #{channel.name}" rows="2" onkeydown={(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}}></textarea><div class="composer-toolbar"><div><button title="Attach files" onclick={()=>document.getElementById('message-attachment')?.click()}><Paperclip size={17}/></button><input id="message-attachment" class="file-input" type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain,application/zip" onchange={uploadAttachment}/><span class="tool-divider"></span><button title="Bold" onclick={()=>draft+='**bold**'}><Bold size={16}/></button><button title="Italic" onclick={()=>draft+='_italic_'}><Italic size={16}/></button><button title="Code" onclick={()=>draft+='`code`'}><Code size={17}/></button><button title="List" onclick={()=>draft+='\n- '}><List size={17}/></button></div><div><button title="Emoji" onclick={()=>showEmoji=!showEmoji}><Smile size={18}/></button><button title="Mention" onclick={()=>draft+='@'}><AtSign size={18}/></button><button class="send-btn" title="Send message" onclick={send}><Send size={16}/></button></div></div>{#if attachments.length}<div class="attachment-pending">{#each attachments as file}<span>{file.name} <button aria-label="Remove attachment" onclick={()=>attachments=attachments.filter(item=>item.path!==file.path)}>×</button></span>{/each}</div>{/if}{#if showEmoji}<div class="emoji-pop">{#each ['😊','✨','💜','🙌','🔥','👍','🎉','👀'] as emoji}<button onclick={()=>{draft+=emoji;showEmoji=false}}>{emoji}</button>{/each}</div>{/if}</div><div class="composer-hint"><span><strong>Enter</strong> to send · <strong>Shift + Enter</strong> for a new line</span><span class="local-status"><span></span> {!loaded?'Loading workspace':cloudStatus==='connected'?'Synced across devices':cloudStatus==='syncing'?'Syncing…':cloudStatus==='offline'?'Cloud offline · local copy saved':storageMode==='unavailable'?'Storage unavailable · export your work':isOnline?'Stored on this device':'Offline · stored on this device'}</span></div></div>
    </section>
    {#if threadId && thread}<aside class="thread-panel"><div class="panel-head"><div><strong>Thread</strong><small>#{thread.channel}</small></div><button class="icon-btn" onclick={()=>threadId=null}><X size={19}/></button></div><div class="thread-content"><div class="thread-original"><span class="avatar {thread.color}">{thread.avatar}</span><div><strong>{thread.author}</strong><small>{thread.time}</small><p>{thread.text}</p></div></div><div class="date-divider"><span></span><strong>{threadReplies.length} replies</strong><span></span></div>{#each threadReplies as reply}<div class="thread-original"><span class="avatar green">YO</span><div><strong>{reply.author}</strong><small>{reply.time}</small><p>{reply.text}</p></div></div>{/each}</div><div class="thread-compose"><textarea bind:value={threadDraft} placeholder="Reply to thread..." onkeydown={(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendReply()}}}></textarea><button onclick={sendReply}>Reply <Send size={14}/></button></div></aside>{:else}<aside class="right-panel"><div class="right-heading"><div><span class="eyebrow">YOUR WORKSPACE</span><h2>A little more<br/><em>in the loop.</em></h2><p>All the good stuff happening around your team.</p></div><div class="sparkle">✳</div></div><div class="right-section"><div class="right-title"><span>✦</span><strong>YOUR DAILY PULSE</strong><button title="About daily pulse" onclick={()=>overlay='activity'}><MoreHorizontal size={17}/></button></div><div class="pulse-card"><div class="pulse-icon"><Sparkles size={16}/></div><div><strong>A fresh start</strong><p>Your space to catch up on what matters. Make yourself at home.</p><button onclick={()=>overlay='activity'}>Catch me up <ArrowRight size={13}/></button></div></div></div><div class="right-section"><div class="right-title"><span>◷</span><strong>QUICK ACCESS</strong></div><button class="quick-link" onclick={()=>overlay='boards'}><span class="quick-icon lavender"><CheckCircle2 size={16}/></span><span><strong>Pulse Board</strong><small>Keep the little things moving</small></span><ChevronRight size={16}/></button><button class="quick-link" onclick={()=>searchOpen=true}><span class="quick-icon amber"><Search size={16}/></span><span><strong>Search your space</strong><small>Find what you're looking for</small></span><ChevronRight size={16}/></button><button class="quick-link" onclick={()=>overlay='huddle'}><span class="quick-icon mint"><Headphones size={16}/></span><span><strong>Start a huddle</strong><small>Make room for a quick chat</small></span><ChevronRight size={16}/></button></div><div class="right-bottom"><div class="quote-mark">“</div><p>Good things happen when we make space to connect.</p><span>MADE FOR THE MOMENTS IN BETWEEN ✳</span></div></aside>{/if}</div>
  </main>
  {#if searchOpen}<div class="backdrop" role="presentation" onclick={()=>searchOpen=false}><div class="modal search-modal" role="dialog" aria-label="Search" onclick={(e)=>e.stopPropagation()}><div class="search-input"><Search size={20}/><input autofocus bind:value={searchQuery} placeholder="Search messages and tasks..."/><kbd>ESC</kbd></div><div class="search-results"><div class="modal-kicker">{searchQuery?'SEARCH RESULTS':'SEARCH YOUR WORKSPACE'}</div>{#if !searchQuery}<p>Find messages and tasks across your local workspace.</p>{:else if !results.length}<p>No results for “{searchQuery}”.</p>{:else}{#each results as result}<button class="result" onclick={()=>{selectChannel(result.document.channel);searchOpen=false;searchQuery=''}}><span class="quick-icon lavender"><Search size={15}/></span><span><strong>{result.document.text}</strong><small>{result.document.kind} · #{result.document.channel}</small></span><ArrowRight size={16}/></button>{/each}{/if}</div></div></div>{/if}
  {#if overlay}<div class="backdrop" role="presentation" onclick={()=>overlay=''}><div class="modal" role="dialog" aria-label={overlay} onclick={(e)=>e.stopPropagation()}><div class="modal-header"><div><span class="modal-kicker">PULSE WORKSPACE</span><h2>{overlay==='new-channel'?'Create a channel':overlay==='boards'?'Pulse Board':overlay==='settings'?'Your settings':overlay==='huddle'?'Make space to connect':overlay==='activity'?'Your daily pulse':overlay==='channel-options'?'Channel details':overlay==='saved'?'Saved items':'Your workspace'}</h2></div><button class="icon-btn" onclick={()=>overlay=''}><X size={20}/></button></div>
    {#if overlay==='new-channel'}<p>Channels bring your conversations together. Give your new space a name.</p><label>Channel name<input bind:value={newChannel} placeholder="e.g. creative-projects" onkeydown={(e)=>{if(e.key==='Enter')addChannel()}}/></label><button class="primary" onclick={addChannel}>Create channel <ArrowRight size={16}/></button>
    {:else if overlay==='boards'}<p>Small steps, big things. Tasks you create from messages live here.</p><div class="board-tabs">{#each ['To do','Doing','Done'] as status}<div><h4>{status} <span>{tasks.filter(t=>t.status===status&&!t.deleted).length}</span></h4>{#each tasks.filter(t=>t.status===status&&!t.deleted) as task}<div class="task-card"><p>{task.text}</p><small>#{task.channel}</small><div><button onclick={()=>tasks=tasks.map(t=>t.id===task.id?{...t,status:status==='To do'?'Doing':status==='Doing'?'Done':'To do',updated_at:new Date().toISOString()}:t)}>Move →</button><button onclick={()=>tasks=tasks.map(t=>t.id===task.id?{...t,deleted:true,deleted_at:new Date().toISOString(),updated_at:new Date().toISOString()}:t)} aria-label="Delete task"><Trash2 size={14}/></button></div></div>{/each}</div>{/each}</div>
    {:else if overlay==='settings'}<p>Make this space feel like yours.</p>
      <div class="cloud-auth">
        <div class="cloud-auth-head"><strong>Cloud workspace</strong><small>{cloudStatus==='connected'?'Connected · changes sync across signed-in devices':cloudStatus==='not-configured'?'Add Supabase environment variables to enable cloud sync':cloudStatus}</small></div>
        {#if cloudSession}<div class="setting-row"><span><strong>{cloudSession.user.email}</strong><small>Signed in to your shared workspace</small></span><button class="outline-btn" onclick={signOutCloud}><LogOut size={14}/> Sign out</button></div>
        {:else}<div class="auth-tabs"><button class:active={authMode==='signin'} onclick={()=>authMode='signin'}>Sign in</button><button class:active={authMode==='signup'} onclick={()=>authMode='signup'}>Create account</button></div>{#if authMode==='signup'}<label>Display name<input bind:value={displayName} placeholder="Your name"/></label>{/if}<label>Email<input type="email" bind:value={authEmail} autocomplete="email" placeholder="you@example.com"/></label><label>Password<input type="password" bind:value={authPassword} autocomplete={authMode==='signup'?'new-password':'current-password'} placeholder="At least 8 characters"/></label><button class="primary" disabled={!cloud.configured()} onclick={authenticate}>{authMode==='signup'?'Create account':'Sign in'} <ArrowRight size={16}/></button>{/if}
      </div>
      <div class="setting-row"><span><strong>Notifications</strong><small>Show incoming message alerts while Pulse is in the background</small></span><button class="outline-btn" onclick={enableNotifications}><Bell size={14}/> Enable</button></div>
      <div class="setting-row"><span><strong>Appearance</strong><small>Choose your preferred theme</small></span><button class="outline-btn" onclick={()=>theme=theme==='dark'?'light':'dark'}>{theme==='dark'?'☀ Daylight':'☾ Dark'}</button></div><div class="setting-row"><span><strong>Export workspace</strong><small>Download a versioned JSON backup</small></span><button class="outline-btn" onclick={exportData}><Download size={15}/> Export</button></div><div class="setting-row"><span><strong>Import workspace</strong><small>Restore a Pulse Chat JSON backup (up to 5 MB)</small></span><button class="outline-btn" onclick={()=>document.getElementById('workspace-import')?.click()}><Download size={15}/> Import</button><input id="workspace-import" class="file-input" type="file" accept="application/json,.json" onchange={importData}/></div><div class="notice">Local storage remains available offline. Sign in to sync messages, channels and tasks across devices. File uploads require a signed-in workspace.</div>
    {:else if overlay==='huddle'}<div class="huddle-illustration"><Headphones size={32}/></div>{#if huddleState.active}<p>Voice huddle is active · {huddleState.participants} participant{huddleState.participants===1?'':'s'} connected. Keep this window open while you talk.</p><div class="setting-row"><span><strong>Microphone</strong><small>{huddleState.muted?'Muted':'Live'}</small></span><button class="outline-btn" onclick={()=>{const muted=huddle?.toggleMute();huddleState={...huddleState,muted}}}>{huddleState.muted?'Unmute':'Mute'}</button></div><button class="primary danger" onclick={()=>{leaveHuddle();overlay=''}}>Leave huddle</button>{:else}<p>Start an audio huddle in this channel. Sign in first, then allow microphone access when your browser asks.</p><button class="primary" disabled={!cloudSession||cloudStatus!=='connected'} onclick={startHuddle}>Start voice huddle <Headphones size={16}/></button>{/if}
    {:else if overlay==='activity'}<p>A little breathing room for your team's latest conversations.</p><div class="summary-box"><Sparkles size={19}/><div><strong>On-device catch-up</strong><p>{summarize(channelMessages.map(m=>({id:m.id,text:m.text})),3).map(s=>s.text).join(' ') || 'Nothing to catch up on yet. Start a conversation!'}</p><small>Extractive summary · runs on this device</small></div></div>
    {:else if overlay==='channel-options'}<p>#{channel.name} · {channel.description}</p><div class="notice">Messages in this demo workspace are stored on this device only. Seeded people and conversations are examples, not live members.</div><button class="outline-btn" onclick={exportData}><Download size={15}/> Export workspace</button>
    {:else if overlay==='saved'}<p>Messages you bookmark stay in this workspace on this device.</p>{#if !savedMessageIds.length}<div class="notice">No saved messages yet. Use the bookmark icon on a message to keep it here.</div>{:else}{#each messages.filter(m=>savedMessageIds.includes(m.id)) as savedMessage}<button class="result" onclick={()=>{selectChannel(savedMessage.channel);overlay=''}}><span class="quick-icon lavender"><Bookmark size={15}/></span><span><strong>{savedMessage.text}</strong><small>{savedMessage.author} · #{savedMessage.channel}</small></span><ArrowRight size={16}/></button>{/each}{/if}
    {:else}<p>A calmer place for your team to connect. This workspace is local to your device.</p><button class="outline-btn" onclick={()=>overlay='settings'}><Settings size={16}/> Settings</button>{/if}
  </div></div>{/if}
  {#if !loaded}<div class="loading-screen" role="status">Opening your workspace…</div>{/if}
  {#if toast}<div class="toast"><Check size={15}/>{toast}</div>{/if}
</div>

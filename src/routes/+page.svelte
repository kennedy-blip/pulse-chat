<script>
  import { onMount, tick } from 'svelte';
  import { Search, Plus, ChevronDown, ChevronRight, Hash, Bell, Headphones, PanelRight, MoreHorizontal, Sparkles, ArrowUpRight, Smile, Paperclip, Bold, Italic, Code, List, Send, AtSign, MessageSquare, Bookmark, Pin, Check, CircleHelp, Settings, LayoutGrid, Menu, X, ArrowRight, Clock, Lock, Video, LogOut, Download, Trash2, Pencil, CheckCircle2, Radio, WifiOff } from 'lucide-svelte';
  import { summarize, search as searchDocs } from '$lib/engines/searchMirror.js';
  import { loadWorkspace, saveWorkspace } from '$lib/db/workspace.js';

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
  let channel = $derived(channels.find(c=>c.id===channelId) || channels[0]);
  let channelMessages = $derived(messages.filter(m=>m.channel===channelId && !m.parent));
  let thread = $derived(messages.find(m=>m.id===threadId));
  let threadReplies = $derived(messages.filter(m=>m.parent===threadId));
  let results = $derived(searchQuery.trim() ? searchDocs([...messages.map(m=>({id:m.id,text:m.text,kind:'Message',channel:m.channel})), ...tasks.map(t=>({id:t.id,text:t.text,kind:'Task',channel:t.channel}))], searchQuery) : []);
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
  });
  function notify(text){toast=text; clearTimeout(toastTimer); toastTimer=setTimeout(()=>toast='',3000)}
  const uid=()=>globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  const timeNow=()=>new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  async function send(){let text=draft.trim(); if(!text)return; if(text==='/shrug') text='¯\\_(ツ)_/¯'; messages=[...messages,{id:uid(),channel:channelId,author:'You',avatar:'YO',color:'green',time:timeNow(),text,reactions:[]}];draft='';await tick();messagesEl?.scrollTo({top:messagesEl.scrollHeight,behavior:'smooth'});composerEl?.focus()}
  function sendReply(){if(!threadDraft.trim())return;messages=[...messages,{id:uid(),channel:thread.channel,parent:threadId,author:'You',avatar:'YO',color:'green',time:timeNow(),text:threadDraft.trim(),reactions:[]}];threadDraft=''}
  function react(id,emoji){ messages=messages.map(m=>{if(m.id!==id)return m;let reactions=[...(m.reactions||[])];let i=reactions.findIndex(r=>r.emoji===emoji); if(i<0)reactions.push({emoji,count:1,mine:true}); else if(reactions[i].mine){reactions[i]={...reactions[i],count:reactions[i].count-1,mine:false};reactions=reactions.filter(r=>r.count>0)} else reactions[i]={...reactions[i],count:reactions[i].count+1,mine:true};return {...m,reactions}}) }
  function addTask(m){if(tasks.some(t=>t.source===m.id)){notify('Already on your board');return} tasks=[...tasks,{id:uid(),source:m.id,channel:m.channel,text:m.text,status:'To do'}];notify('Added to Pulse Board')}
  function toggleSaved(id){const wasSaved=savedMessageIds.includes(id);savedMessageIds=wasSaved?savedMessageIds.filter(savedId=>savedId!==id):[...savedMessageIds,id];notify(wasSaved?'Removed from saved items':'Saved for later')}
  function addChannel(){const name=newChannel.trim().toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-|-$/g,'');if(!name)return;if(channels.some(c=>c.id===name)){notify('Channel already exists');return}channels=[...channels,{id:name,name,description:'A new space for your team.',icon:'hash'}];channelId=name;newChannel='';overlay='';notify('Channel created locally')}
  function exportData(){const blob=new Blob([JSON.stringify({channels,messages,tasks},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='pulse-workspace.json';a.click();URL.revokeObjectURL(url)}
  function selectChannel(id){channelId=id;threadId=null;showSidebar=false;overlay='';}
  function saveEdit(id){messages=messages.map(m=>m.id===id?{...m,text:editText,edited:true}:m);editId=null}
</script>

<svelte:head><title>Pulse — your space to connect</title><meta name="description" content="A calmer place for your team to connect." /></svelte:head>
<div class:light={theme==='light'} class="app-shell">
  <aside class:show={showSidebar} class="sidebar">
    <div class="workspace"><div class="workspace-logo"><span>✳</span></div><div class="workspace-name"><strong>Acme Studio</strong><small>Local demo workspace</small></div><button class="icon-btn workspace-chevron" aria-label="Workspace options" onclick={()=>overlay='workspace'}><ChevronDown size={16}/></button></div>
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
      <div class="person"><span class="avatar tiny peach">MC<i></i></span><span>Maya Chen</span></div>
      <div class="person"><span class="avatar tiny purple">AR<i></i></span><span>Alex Rivera</span></div>
      <div class="person"><span class="avatar tiny yellow">JL<i></i></span><span>Jordan Lee</span></div>
      <div class="person"><span class="avatar tiny blue">ST<i></i></span><span>Sam Taylor</span></div>
      <div class="invite-card"><div class="invite-art">✳</div><strong>Better together.</strong><p>Great conversations start with great people.</p><button onclick={()=>{navigator.clipboard?.writeText(location.href);notify('Page link copied')}}>Invite your team <ArrowRight size={13}/></button></div>
    </div>
    <button class="profile" onclick={()=>overlay='settings'}><span class="avatar green">YO<i></i></span><span class="profile-name"><strong>You</strong><small>In your workspace</small></span><MoreHorizontal size={18}/></button>
  </aside>
  <main class="main">
    <header class="topbar"><button class="icon-btn mobile-menu" aria-label="Open sidebar" onclick={()=>showSidebar=!showSidebar}><Menu size={20}/></button><div class="header-title"><span class="header-hash">#</span><div><strong>{channel.name}</strong><small>{channel.description}</small></div><ChevronDown size={15}/></div><div class="header-actions"><button class="icon-btn" title="Search" onclick={()=>searchOpen=true}><Search size={19}/></button><button class="icon-btn" title="Notifications" onclick={()=>overlay='activity'}><Bell size={19}/></button><span class="header-divider"></span><button class="huddle-btn" onclick={()=>overlay='huddle'}><Headphones size={16}/><span>Huddle</span></button><button class="icon-btn more-top" title="Channel options" onclick={()=>overlay='channel-options'}><MoreHorizontal size={20}/></button></div></header>
    <div class="content-row"><section class="conversation">
      <div class="chat-scroll" bind:this={messagesEl}>
        <div class="channel-intro"><div class="intro-icon"><Hash size={27}/></div><h1>Welcome to <span>#{channel.name}</span></h1><p>{channel.description} This is the beginning of your channel. Example conversations are shown below.</p><button onclick={()=>overlay='channel-options'}>View channel details <ArrowUpRight size={14}/></button></div>
        <div class="date-divider"><span></span><strong>Today</strong><span></span></div>
        {#if channelMessages.length===0}<div class="empty-chat">It's quiet in here. Start the conversation ✨</div>{/if}
        {#each channelMessages as m (m.id)}
          <article class="message"><span class="avatar {m.color}">{m.avatar}</span><div class="message-body"><div class="message-meta"><strong>{m.author}</strong><time>{m.time}</time>{#if m.edited}<small>(edited)</small>{/if}</div>
          {#if editId===m.id}<div class="edit-row"><input bind:value={editText} onkeydown={(e)=>{if(e.key==='Enter')saveEdit(m.id)}}/><button onclick={()=>saveEdit(m.id)}>Save</button><button onclick={()=>editId=null}>Cancel</button></div>{:else}<p>{m.text}</p>{/if}
          {#if m.attachment}<div class="preview-card"><div class="preview-art"><div class="preview-orb"></div><div class="preview-word">a little<br/>more <em>human.</em></div><div class="preview-label">A SPACE FOR WHAT'S NEXT&nbsp; ↗</div></div><div class="preview-caption"><span class="file-icon">▧</span><span><strong>brand-direction-v1.png</strong><small>2.4 MB · Preview illustration</small></span><ArrowUpRight size={15}/></div></div>{/if}
          <div class="message-bottom">{#each m.reactions || [] as r}<button class:mine={r.mine} class="reaction" onclick={()=>react(m.id,r.emoji)}>{r.emoji} <span>{r.count}</span></button>{/each}<button class="add-reaction" title="Add reaction" onclick={()=>react(m.id,'✨')}><Smile size={15}/><Plus size={9}/></button>{#if m.replies || messages.some(x=>x.parent===m.id)}<button class="reply-link" onclick={()=>threadId=m.id}><span class="reply-avatars"><b class="peach">M</b><b class="purple">A</b></span>{(m.replies||0)+messages.filter(x=>x.parent===m.id).length} replies <ChevronRight size={13}/></button>{/if}</div></div>
          <div class="message-actions"><button title="React" onclick={()=>react(m.id,'💜')}><Smile size={15}/></button><button title="Reply in thread" onclick={()=>threadId=m.id}><MessageSquare size={15}/></button><button title="Create task" onclick={()=>addTask(m)}><CheckCircle2 size={15}/></button><button title={savedMessageIds.includes(m.id)?'Remove saved item':'Save message'} aria-label={savedMessageIds.includes(m.id)?'Remove saved item':'Save message'} onclick={()=>toggleSaved(m.id)}><Bookmark size={15} fill={savedMessageIds.includes(m.id)?'currentColor':'none'}/></button>{#if m.author==='You'}<button title="Edit" onclick={()=>{editId=m.id;editText=m.text}}><Pencil size={14}/></button><button title="Delete" onclick={()=>messages=messages.filter(x=>x.id!==m.id && x.parent!==m.id)}><Trash2 size={14}/></button>{/if}</div></article>
        {/each}
      </div>
      <div class="composer-wrap"><div class="composer"><textarea bind:this={composerEl} bind:value={draft} placeholder="Message #{channel.name}" rows="2" onkeydown={(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}}></textarea><div class="composer-toolbar"><div><button title="Attach files" onclick={()=>notify('File sharing is not available yet')}><Paperclip size={17}/></button><span class="tool-divider"></span><button title="Bold" onclick={()=>draft+='**bold**'}><Bold size={16}/></button><button title="Italic" onclick={()=>draft+='_italic_'}><Italic size={16}/></button><button title="Code" onclick={()=>draft+='`code`'}><Code size={17}/></button><button title="List" onclick={()=>draft+='\n- '}><List size={17}/></button></div><div><button title="Emoji" onclick={()=>showEmoji=!showEmoji}><Smile size={18}/></button><button title="Mention" onclick={()=>draft+='@'}><AtSign size={18}/></button><button class="send-btn" title="Send message" onclick={send}><Send size={16}/></button></div></div>{#if showEmoji}<div class="emoji-pop">{#each ['😊','✨','💜','🙌','🔥','👍','🎉','👀'] as emoji}<button onclick={()=>{draft+=emoji;showEmoji=false}}>{emoji}</button>{/each}</div>{/if}</div><div class="composer-hint"><span><strong>Enter</strong> to send · <strong>Shift + Enter</strong> for a new line</span><span class="local-status"><span></span> {!loaded?'Loading workspace':storageMode==='unavailable'?'Storage unavailable · export your work':isOnline?'Stored on this device':'Offline · stored on this device'}</span></div></div>
    </section>
    {#if threadId && thread}<aside class="thread-panel"><div class="panel-head"><div><strong>Thread</strong><small>#{thread.channel}</small></div><button class="icon-btn" onclick={()=>threadId=null}><X size={19}/></button></div><div class="thread-content"><div class="thread-original"><span class="avatar {thread.color}">{thread.avatar}</span><div><strong>{thread.author}</strong><small>{thread.time}</small><p>{thread.text}</p></div></div><div class="date-divider"><span></span><strong>{threadReplies.length} replies</strong><span></span></div>{#each threadReplies as reply}<div class="thread-original"><span class="avatar green">YO</span><div><strong>{reply.author}</strong><small>{reply.time}</small><p>{reply.text}</p></div></div>{/each}</div><div class="thread-compose"><textarea bind:value={threadDraft} placeholder="Reply to thread..." onkeydown={(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendReply()}}}></textarea><button onclick={sendReply}>Reply <Send size={14}/></button></div></aside>{:else}<aside class="right-panel"><div class="right-heading"><div><span class="eyebrow">YOUR WORKSPACE</span><h2>A little more<br/><em>in the loop.</em></h2><p>All the good stuff happening around your team.</p></div><div class="sparkle">✳</div></div><div class="right-section"><div class="right-title"><span>✦</span><strong>YOUR DAILY PULSE</strong><button title="About daily pulse" onclick={()=>overlay='activity'}><MoreHorizontal size={17}/></button></div><div class="pulse-card"><div class="pulse-icon"><Sparkles size={16}/></div><div><strong>A fresh start</strong><p>Your space to catch up on what matters. Make yourself at home.</p><button onclick={()=>overlay='activity'}>Catch me up <ArrowRight size={13}/></button></div></div></div><div class="right-section"><div class="right-title"><span>◷</span><strong>QUICK ACCESS</strong></div><button class="quick-link" onclick={()=>overlay='boards'}><span class="quick-icon lavender"><CheckCircle2 size={16}/></span><span><strong>Pulse Board</strong><small>Keep the little things moving</small></span><ChevronRight size={16}/></button><button class="quick-link" onclick={()=>searchOpen=true}><span class="quick-icon amber"><Search size={16}/></span><span><strong>Search your space</strong><small>Find what you're looking for</small></span><ChevronRight size={16}/></button><button class="quick-link" onclick={()=>overlay='huddle'}><span class="quick-icon mint"><Headphones size={16}/></span><span><strong>Start a huddle</strong><small>Make room for a quick chat</small></span><ChevronRight size={16}/></button></div><div class="right-bottom"><div class="quote-mark">“</div><p>Good things happen when we make space to connect.</p><span>MADE FOR THE MOMENTS IN BETWEEN ✳</span></div></aside>{/if}</div>
  </main>
  {#if searchOpen}<div class="backdrop" role="presentation" onclick={()=>searchOpen=false}><div class="modal search-modal" role="dialog" aria-label="Search" onclick={(e)=>e.stopPropagation()}><div class="search-input"><Search size={20}/><input autofocus bind:value={searchQuery} placeholder="Search messages and tasks..."/><kbd>ESC</kbd></div><div class="search-results"><div class="modal-kicker">{searchQuery?'SEARCH RESULTS':'SEARCH YOUR WORKSPACE'}</div>{#if !searchQuery}<p>Find messages and tasks across your local workspace.</p>{:else if !results.length}<p>No results for “{searchQuery}”.</p>{:else}{#each results as result}<button class="result" onclick={()=>{selectChannel(result.document.channel);searchOpen=false;searchQuery=''}}><span class="quick-icon lavender"><Search size={15}/></span><span><strong>{result.document.text}</strong><small>{result.document.kind} · #{result.document.channel}</small></span><ArrowRight size={16}/></button>{/each}{/if}</div></div></div>{/if}
  {#if overlay}<div class="backdrop" role="presentation" onclick={()=>overlay=''}><div class="modal" role="dialog" aria-label={overlay} onclick={(e)=>e.stopPropagation()}><div class="modal-header"><div><span class="modal-kicker">PULSE WORKSPACE</span><h2>{overlay==='new-channel'?'Create a channel':overlay==='boards'?'Pulse Board':overlay==='settings'?'Your settings':overlay==='huddle'?'Make space to connect':overlay==='activity'?'Your daily pulse':overlay==='channel-options'?'Channel details':overlay==='saved'?'Saved items':'Your workspace'}</h2></div><button class="icon-btn" onclick={()=>overlay=''}><X size={20}/></button></div>
    {#if overlay==='new-channel'}<p>Channels bring your conversations together. Give your new space a name.</p><label>Channel name<input bind:value={newChannel} placeholder="e.g. creative-projects" onkeydown={(e)=>{if(e.key==='Enter')addChannel()}}/></label><button class="primary" onclick={addChannel}>Create channel <ArrowRight size={16}/></button>
    {:else if overlay==='boards'}<p>Small steps, big things. Tasks you create from messages live here.</p><div class="board-tabs">{#each ['To do','Doing','Done'] as status}<div><h4>{status} <span>{tasks.filter(t=>t.status===status).length}</span></h4>{#each tasks.filter(t=>t.status===status) as task}<div class="task-card"><p>{task.text}</p><small>#{task.channel}</small><div><button onclick={()=>tasks=tasks.map(t=>t.id===task.id?{...t,status:status==='To do'?'Doing':status==='Doing'?'Done':'To do'}:t)}>Move →</button><button onclick={()=>tasks=tasks.filter(t=>t.id!==task.id)} aria-label="Delete task"><Trash2 size={14}/></button></div></div>{/each}</div>{/each}</div>
    {:else if overlay==='settings'}<p>Make this space feel like yours.</p><div class="setting-row"><span><strong>Appearance</strong><small>Choose your preferred theme</small></span><button class="outline-btn" onclick={()=>theme=theme==='dark'?'light':'dark'}>{theme==='dark'?'☀ Daylight':'☾ Dark'}</button></div><div class="setting-row"><span><strong>Export workspace</strong><small>Download a JSON backup of this device</small></span><button class="outline-btn" onclick={exportData}><Download size={15}/> Export</button></div><div class="notice">Your workspace is stored on this device using {storageMode}. Collaboration and sync are not connected.</div>
    {:else if overlay==='huddle'}<div class="huddle-illustration"><Headphones size={32}/></div><p>Huddles are a lovely idea, but live calling and signaling aren't connected in this local workspace yet. Your messages are still available offline.</p><button class="primary" onclick={()=>overlay=''}>Back to conversation</button>
    {:else if overlay==='activity'}<p>A little breathing room for your team's latest conversations.</p><div class="summary-box"><Sparkles size={19}/><div><strong>On-device catch-up</strong><p>{summarize(channelMessages.map(m=>({id:m.id,text:m.text})),3).map(s=>s.text).join(' ') || 'Nothing to catch up on yet. Start a conversation!'}</p><small>Extractive summary · runs on this device</small></div></div>
    {:else if overlay==='channel-options'}<p>#{channel.name} · {channel.description}</p><div class="notice">Messages in this demo workspace are stored on this device only. Seeded people and conversations are examples, not live members.</div><button class="outline-btn" onclick={exportData}><Download size={15}/> Export workspace</button>
    {:else if overlay==='saved'}<p>Messages you bookmark stay in this workspace on this device.</p>{#if !savedMessageIds.length}<div class="notice">No saved messages yet. Use the bookmark icon on a message to keep it here.</div>{:else}{#each messages.filter(m=>savedMessageIds.includes(m.id)) as savedMessage}<button class="result" onclick={()=>{selectChannel(savedMessage.channel);overlay=''}}><span class="quick-icon lavender"><Bookmark size={15}/></span><span><strong>{savedMessage.text}</strong><small>{savedMessage.author} · #{savedMessage.channel}</small></span><ArrowRight size={16}/></button>{/each}{/if}
    {:else}<p>A calmer place for your team to connect. This workspace is local to your device.</p><button class="outline-btn" onclick={()=>overlay='settings'}><Settings size={16}/> Settings</button>{/if}
  </div></div>{/if}
  {#if !loaded}<div class="loading-screen" role="status">Opening your workspace…</div>{/if}
  {#if toast}<div class="toast"><Check size={15}/>{toast}</div>{/if}
</div>

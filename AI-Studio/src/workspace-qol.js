import './workspace-qol.css';
const STORAGE_KEY='pocketpc.workspace.last-section.v1';
const sections=[
 ['pocketpcWorkspace','Bilgisayar çalışma alanı'],
 ['aiTeam','AI Team'],
 ['agents','Ajanlar'],
 ['models','Modeller'],
 ['plugins','Plugin Market'],
 ['aiStudioPlugin','Sohbet']
];
let restored=false;
let toolbar;
function safeRead(){try{return localStorage.getItem(STORAGE_KEY)||'';}catch{return '';}}
function safeWrite(value){try{localStorage.setItem(STORAGE_KEY,value);}catch{}}
function notify(message,tone='info'){
 let toast=document.getElementById('workspaceQolToast');
 if(!toast){toast=document.createElement('div');toast.id='workspaceQolToast';toast.className='workspace-qol-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');document.body.appendChild(toast);}
 toast.textContent=message;toast.dataset.tone=tone;toast.classList.add('visible');
 clearTimeout(notify.timer);notify.timer=setTimeout(()=>toast.classList.remove('visible'),2800);
}
function focusChat(){
 const input=document.getElementById('chatInput');
 if(!input){notify('Sohbet alanı bu ekranda bulunamadı.','warning');return;}
 window.dispatchEvent(new CustomEvent('aistudio:navigate-request',{detail:{id:'aiStudioPlugin'}}));
 setTimeout(()=>{input.focus({preventScroll:false});input.scrollIntoView({behavior:'smooth',block:'center'});},80);
}
function openPalette(){
 let dialog=document.getElementById('workspaceQolPalette');
 if(!dialog){
  dialog=document.createElement('dialog');dialog.id='workspaceQolPalette';dialog.className='workspace-qol-palette';
  dialog.innerHTML='<form method="dialog"><div class="workspace-qol-palette-head"><strong>Hızlı işlemler</strong><button aria-label="Kapat" value="close">×</button></div><div class="workspace-qol-actions"></div><p>Ctrl/⌘ + Shift + P · Esc ile kapat</p></form>';
  document.body.appendChild(dialog);
  const actions=dialog.querySelector('.workspace-qol-actions');
  sections.forEach(([id,label])=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>{dialog.close();window.dispatchEvent(new CustomEvent('aistudio:navigate-request',{detail:{id}}));});actions.appendChild(b);});
  const chat=document.createElement('button');chat.type='button';chat.textContent='Sohbete geç · Ctrl/⌘ + K';chat.addEventListener('click',()=>{dialog.close();focusChat();});actions.appendChild(chat);
  const computer=document.createElement('button');computer.type='button';computer.textContent='Bilgisayar ekranına dön';computer.addEventListener('click',()=>{dialog.close();window.dispatchEvent(new CustomEvent('aistudio:navigate-request',{detail:{id:'pocketpcWorkspace'}}));});actions.appendChild(computer);
 }
 if(!dialog.open)dialog.showModal();
}
function mountToolbar(){
 const nav=document.getElementById('workspaceNav');
 if(!nav||document.getElementById('workspaceQolToolbar'))return;
 toolbar=document.createElement('div');toolbar.id='workspaceQolToolbar';toolbar.className='workspace-qol-toolbar';
 toolbar.innerHTML='<div class="workspace-qol-indicators"><div class="workspace-qol-status" id="workspaceQolStatus"><span></span><strong>Uygulama hazır</strong></div><div class="workspace-qol-status" id="workspaceQolDevice"><span></span><strong>Bilgisayar: durum bekleniyor</strong></div><div class="workspace-qol-status" id="workspaceQolPermission"><span></span><strong>İzinler: kontrol ediliyor</strong></div><div class="workspace-qol-status" id="workspaceQolAgent"><span></span><strong>Ajan ekibi hazır</strong></div></div><div class="workspace-qol-tools"><button type="button" id="workspaceQolLayout" title="Panel düzenini değiştir">Panel düzeni</button><button type="button" id="workspaceQolChat" title="Sohbete geç (Ctrl/⌘+K)">Sohbet <kbd>Ctrl K</kbd></button><button type="button" id="workspaceQolOpen" title="Hızlı işlemler (Ctrl/⌘+Shift+P)">Hızlı işlemler <kbd>Ctrl ⇧ P</kbd></button></div>';
 nav.insertAdjacentElement('afterend',toolbar);
 document.getElementById('workspaceQolChat').addEventListener('click',focusChat);
 const layoutButton=document.getElementById('workspaceQolLayout');
 const layoutKey='pocketpc.workspace.layout.v1';
 let stacked=false;try{stacked=localStorage.getItem(layoutKey)==='stacked';}catch{}
 const applyLayout=()=>{document.body.classList.toggle('pocketpc-qol-stacked',stacked);layoutButton.textContent=stacked?'Panel düzeni: Alt alta':'Panel düzeni: Yan yana';};
 layoutButton.addEventListener('click',()=>{stacked=!stacked;try{localStorage.setItem(layoutKey,stacked?'stacked':'split');}catch{}applyLayout();});applyLayout();
 const observeText=(sourceId,targetId,prefix,attribute)=>{const source=document.getElementById(sourceId),target=document.getElementById(targetId);if(!source||!target)return;const update=()=>{const connected=attribute==='connected'?source.dataset.connected==='true':null;target.querySelector('strong').textContent=prefix+(attribute==='connected'?(connected?'Bağlı':'Bağlı değil'):(source.textContent.trim()||'Durum bilinmiyor'));target.dataset.tone=attribute==='connected'?(connected?'ok':'warning'):'info';};new MutationObserver(update).observe(source,{attributes:true,childList:true,characterData:true,subtree:true});update();};
 observeText('pcConnection','workspaceQolDevice','Bilgisayar: ','connected');
 observeText('pcPermissionStatus','workspaceQolPermission','İzinler: ','text');
 document.getElementById('workspaceQolOpen').addEventListener('click',openPalette);
 const online=()=>setStatus(navigator.onLine?'İnternet bağlantısı var':'İnternet bağlantısı yok',navigator.onLine?'ok':'warning');
 window.addEventListener('online',online);window.addEventListener('offline',online);online();
}
function setStatus(label,tone='ok'){
 const el=document.getElementById('workspaceQolStatus');if(!el)return;
 el.querySelector('strong').textContent=label;el.dataset.tone=tone;
}
window.addEventListener('aistudio:navigated',event=>{
 const id=event.detail?.id;if(!id)return;
 const previous=!restored?safeRead():'';
 safeWrite(id);
 mountToolbar();
 if(!restored){restored=true;if(previous&&sections.some(([key])=>key===previous)&&previous!==id){setTimeout(()=>window.dispatchEvent(new CustomEvent('aistudio:navigate-request',{detail:{id:previous}})),0);notify('Son çalışma alanın geri yüklendi.');}}
});
window.addEventListener('keydown',event=>{
 const key=event.key.toLowerCase();const mod=event.ctrlKey||event.metaKey;
 if(mod&&key==='k'){event.preventDefault();focusChat();return;}
 if(mod&&event.shiftKey&&key==='p'){event.preventDefault();openPalette();return;}
 if(event.key==='Escape'){const d=document.getElementById('workspaceQolPalette');if(d?.open)d.close();}
});
window.addEventListener('unhandledrejection',event=>{
 const reason=event.reason;const message=typeof reason==='string'?reason:reason?.message;
 notify(message?('İşlem tamamlanamadı: '+String(message).slice(0,150)):'Bir işlem tamamlanamadı. Ayrıntılar için konsolu kontrol et.','warning');
});
window.addEventListener('error',event=>{
 if(event.message)notify('Uygulama hatası: '+event.message.slice(0,150),'warning');
});

let agentActive=0,agentCompleted=0;
window.addEventListener('pocketpc:agent-progress',event=>{const data=event.detail||{};const target=document.getElementById('workspaceQolAgent');if(!target)return;const label=target.querySelector('strong');if(data.type==='swarm_started'){agentActive=0;agentCompleted=0;label.textContent='Ajan ekibi planlama yapıyor';target.dataset.tone='info';return;}if(data.type==='agent_started'){agentActive++;label.textContent=agentActive+' ajan çalışıyor · '+agentCompleted+' tamamlandı';target.dataset.tone='ok';return;}if(data.type==='agent_completed'){agentActive=Math.max(0,agentActive-1);agentCompleted++;label.textContent=agentActive?agentActive+' ajan çalışıyor · '+agentCompleted+' tamamlandı':agentCompleted+' ajan adımı tamamlandı';target.dataset.tone= data.status==='failed'?'warning':'ok';return;}if(data.type==='swarm_completed'){label.textContent='Ajan ekibi '+(data.status==='completed'?'tamamlandı':'kısmi sonuç verdi');target.dataset.tone=data.status==='completed'?'ok':'warning';}});

import './workspace-qol.js';
import './workspace-ui.css';
import './ui-refresh.css';
import './pocketpc-shell.css';
const sections=[
 ['pocketpcWorkspace','PocketPC','▣',true],['aiTeam','AI Team','✳',true],['agents','Ajanlar','◈'],
 ['models','Modeller','◎',true],['plugins','Plugin Market','▦'],['socialStudio','Social Media','◉'],['aiStudioPlugin','AI Studio','✳',true]
];
const pages={
 agents:['AI WORKFORCE','Agent Orchestrator','Görevi analiz et, alt görevlere böl, hazır uzman rolleri ve dinamik ajanlarla ekibi kur; dağılımı elle düzenle.',[
 ['◈','Görev orkestrasyonu','Görevleri alt adımlara ayır ve uygun ajanları seç.','tools','agentSystemsPanel','Ajan ayarlarını aç'],
 ['✳','AI Team','Hazır uzman rolleri kullan, gerektiğinde göreve özel ajanlar ekle ve görev dağılımını kendin değiştir.','aiTeam','','Görev dağılımını aç'],
 ['↳','Sıralı ajan zinciri','Planlama, üretim ve inceleme aşamalarını sırala.','chat','pipelineRun','Zinciri aç'],
 ['✳','Skills kütüphanesi','Ajanların görevlerine uygun becerileri seç.','tools','skillLibraryPanel','Skills yönetimi'],
 ['◷','Ajan geçmişi','Çalışma kayıtlarını ve sonuçları incele.','tools','agentActivityPanel','Geçmişi görüntüle']]],
 plugins:['EXTENSIONS','Plugin Market','AI Studio eklentilerini tek bir merkezden keşfet, etkinleştir ve yönet.',[
 ['▦','Eklenti kataloğu','Depo tabanlı eklentileri ve mevcut kataloğu görüntüle.','plugins','pluginMarketplacePanel','Kataloğu aç'],
 ['✦','Social Media Studio','PocketPC içine hazır gelen sosyal içerik çalışma alanını aç.','social','', 'Social Media Studio’yu aç'],
 ['⟳','Automation Center','Zamanlanmış görevler ve otomatik iş akışları. Yalnızca kullanıcı kurduğunda etkinleşecek.','plugins','pluginMarketplacePanel','Plugin Market'],
 ['✧','Prompt eklentileri','Kendi prompt eklentilerini düzenle ve sakla.','plugins','promptPluginPanel','Eklentilerim'],
 ['⛓','Bağlantılar','Eklentilerin ihtiyaç duyduğu bağlantıları yönet.','models','','Model bağlantıları']]],
 coding:['DEVELOPMENT WORKSPACE','Coding Studio','Projelerini, kod dosyalarını ve yerel kodlama araçlarını ayrı bir çalışma alanında kullan.',[
 ['⌘','Kod dosyaları','Dosyaları düzenle ve cihazda sakla.','tools','codeWorkspacePanel','Editörü aç'],
 ['⚡','Local Coder','Yerel model ve kodlama iş akışlarını yönet.','tools','localCoderPanel','Local Coder'],
 ['◇','Kaynak kataloğu','Yeniden kullanılabilir kod ve proje kaynakları.','tools','reuseCatalogPanel','Kataloğu aç'],
 ['▤','Snippet kasası','Kod parçalarını kaydet ve tekrar kullan.','tools','snippetVaultPanel','Kasayı aç']]],
 memory:['PROJECT CONTEXT','Memory Center','Proje kararlarını ve bağlamı kontrollü biçimde sakla. Model paylaşımı varsayılan olarak kapalı kalır.',[
 ['◉','Proje hafızası','Kayıt ekleme, etiketleme ve etkin projeye göre bağlam.','tools','agentSystemsPanel','Hafızayı yönet'],
 ['🔐','Cihaz kasası','Şifreli yedek ve cihaz kasası alanlarını aç.','tools','nativeVaultPanel','Cihaz kasası'],
 ['⇄','Paylaşılan kasa','Paylaşılan bağlam ve erişim ayarları.','tools','sharedVaultPanel','Paylaşılan kasa']]],
 socialStudio:['CREATOR WORKSPACE','Social Media Studio','Sosyal medya içeriklerini üret, düzenle ve yayın akışını yönet. Bu modül PocketPC ile birlikte hazır gelir.',[
 ['◉','İçerik stüdyosu','Sosyal medya üretim araçlarını ve mevcut çalışma alanını aç.','social','','Social Media Studio’yu aç'],
 ['✳','AI destekli üretim','Seçili ücretsiz veya yerel AI motoruyla içerik taslakları hazırla.','social','','Üretime başla']]],
 shield:['SAFETY & POLICY','AgentShield','Ajan içeriklerini ve görevlerini uygulama içi güvenlik ön kontrolünden geçir.',[
 ['⬡','Güvenlik ön kontrolü','Mevcut AgentShield anahtarını ve ajan güvenlik ayarlarını yönet.','tools','agentSystemsPanel','Güvenlik ayarları'],
 ['✓','Görev öncesi tarama','Ajan sistemlerinde ön kontrolü etkin tut.','tools','agentSystemsPanel','Kontrolleri görüntüle'],
 ['◷','Güvenlik kayıtları','Ajan etkinlik geçmişinden yapılan işlemleri incele.','tools','agentActivityPanel','Kayıtları aç']]]
};
function makePage(id,p){
 const el=document.createElement('section');el.className='screen workspace-page';el.id=id;
 const cards=p[3].map((c,i)=>
  '<article class="workspace-card workspace-window" data-workspace-card="'+i+'">'+
   '<div class="workspace-window-bar"><span class="workspace-window-led" aria-hidden="true"></span><strong>'+c[1]+'</strong><small>PocketPC</small></div>'+
   '<div class="workspace-window-body">'+
    '<div class="workspace-window-kicker">'+p[0]+' / '+String(i+1).padStart(2,'0')+'</div>'+
    '<div class="workspace-window-title-row"><span class="workspace-card-icon" aria-hidden="true">'+c[0]+'</span><h2>'+c[1]+'</h2></div>'+
    '<p>'+c[2]+'</p>'+
    '<div class="workspace-window-meta"><span><i aria-hidden="true"></i> Çalışma alanı</span><span>Hazır</span></div>'+
    '<button type="button" class="workspace-action" data-open-screen="'+c[3]+'" '+(c[4]?'data-open-target="'+c[4]+'"':'')+'>'+c[5]+' <span>↗</span></button>'+
   '</div>'+
  '</article>'
 ).join('');
 el.innerHTML=
  '<div class="workspace-breadcrumb"><span>PocketPC</span><i>/</i><strong>Workshop</strong></div>'+
  '<div class="workspace-page-head"><div class="workspace-eyebrow">'+p[0]+'</div><h1>'+p[1]+'</h1><p>'+p[2]+'</p></div>'+
  '<section class="workspace-board" aria-label="'+p[1]+' çalışma panosu">'+
   '<div class="workspace-board-topline"><div><span class="workspace-board-live" aria-hidden="true"></span><strong>App</strong></div><span>'+p[1]+'</span></div>'+
   '<div class="workspace-card-grid">'+cards+'</div>'+
  '</section>';
 return el;
}
function activate(id){
 const targetId=id==='pocketpcWorkspace'?'computerControl':(id==='aiStudioPlugin'?'chat':(id==='socialStudio'?'social':id));
 const target=document.getElementById(targetId);if(!target||!target.classList.contains('screen'))return;
 window.dispatchEvent(new CustomEvent('aistudio:navigate-request',{detail:{id}}));
}
window.addEventListener('aistudio:navigated',event=>{
 const id=event.detail?.id;if(!id)return;
 document.querySelectorAll('[data-workspace-nav]').forEach(button=>{
  const active=button.dataset.workspaceNav===id;button.classList.toggle('active',active);
  if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
 });
});
function openTarget(screenId,targetId){
 activate(screenId);if(!targetId)return;
 if(targetId==='pluginMarketplacePanel'||targetId==='promptPluginPanel'){
  window.dispatchEvent(new CustomEvent('aistudio:open-plugin-store',{detail:{tab:targetId==='promptPluginPanel'?'saved':'store'}}));return;
 }
 if(targetId==='pipelineRun'){setTimeout(()=>document.getElementById(targetId)?.click(),100);return;}
 setTimeout(()=>{
  let target=document.getElementById(targetId);
  if(targetId==='nativeVaultPanel'&&(!target||target.hidden||target.classList.contains('hidden')))target=document.getElementById('sharedVaultPanel');
  if(targetId==='sharedVaultPanel'&&(!target||target.hidden||target.classList.contains('hidden')))target=document.getElementById('nativeVaultPanel');
  if(!target)return;
  target.scrollIntoView({behavior:'smooth',block:'center'});target.classList.add('workspace-focus');
  setTimeout(()=>target.classList.remove('workspace-focus'),1200);
  if(target.matches('input,textarea,select,button'))target.focus({preventScroll:true});
 },100);
}
function mount(){
 const app=document.getElementById('app'),main=app&&app.querySelector('main'),topbar=app&&app.querySelector('.topbar');
 if(!app||!main||!topbar||document.getElementById('workspaceNav'))return;
 const sidebar=document.getElementById('appSidebar');
 const syncSidebarMode=()=>{const desktop=window.matchMedia('(min-width:900px)').matches;if(sidebar){sidebar.setAttribute('aria-hidden',String(!desktop&&!sidebar.classList.contains('open')));if(desktop)sidebar.classList.remove('open');}const scrim=document.getElementById('sidebarScrim');if(desktop)scrim?.classList.add('hidden');};
 syncSidebarMode();window.matchMedia('(min-width:900px)').addEventListener?.('change',syncSidebarMode);
 Object.keys(pages).forEach(id=>main.appendChild(makePage(id,pages[id])));
 const nav=document.createElement('nav');nav.id='workspaceNav';nav.className='workspace-nav';nav.setAttribute('aria-label','PocketPC bölümleri');
 nav.innerHTML=sections.map(s=>'<button type="button" data-workspace-nav="'+s[0]+'" class="'+(s[0]==='pocketpcWorkspace'?'active':'')+'" aria-label="'+s[1]+'" '+(s[0]==='pocketpcWorkspace'?'aria-current="page"':'')+'><span class="workspace-nav-icon">'+s[2]+'</span><span>'+s[1]+'</span></button>').join('');
 topbar.insertAdjacentElement('afterend',nav);
 nav.addEventListener('click',e=>{let b=e.target.closest('[data-workspace-nav]');if(b)activate(b.dataset.workspaceNav);});
 document.body.addEventListener('click',e=>{let b=e.target.closest('[data-open-screen]');if(b)openTarget(b.dataset.openScreen,b.dataset.openTarget||'');});
 document.body.classList.add('pocketpc-shell');app.classList.add('pocketpc-app');
 window.dispatchEvent(new CustomEvent('aistudio:navigate-request',{detail:{id:'pocketpcWorkspace'}}));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();

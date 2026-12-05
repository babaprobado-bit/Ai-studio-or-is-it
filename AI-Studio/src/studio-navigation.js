const MAIN_ITEMS=[
 ['pocketpcWorkspace','PocketPC','Canlı bilgisayar görünümü ve yanındaki sohbet','▣'],
 ['aiTeam','AI Team','Uzman ajanlar aynı görev üzerinde birlikte çalışır','✳'],
 ['agents','Agent Orchestrator','Görevleri böl, uzmanları eşleştir ve sonucu birleştir','◈'],
 ['tools','ECC Skills','Otomatik Skill seçimi ve elle düzenleme','✳'],
 ['coding','Local Coder','Yerel GGUF / Ollama ve API modelleri','⌘'],
 ['memory','Memory Center','Proje hafızası, cihaz kasası ve yedekler','◉'],
 ['shield','AgentShield','Ajan güvenlik kontrolleri ve kayıtlar','⬡'],
 ['computerControl','Bağlantı ve izinler','QR eşleştirme ve ajan izin profilleri','▣'],
 ['models','AI Motorları','Ekipte kullanılacak hazır modeller','◎'],
 ['plugins','Plugin Market & MCP','Eklentiler ve harici bağlantı merkezi','▦']
];
const EXTRA_ITEMS=[['aiStudioPlugin','AI Studio eklentisi'],['compare','Model karşılaştırma'],['routeLLM','Route LLM'],['codeMode','Code Mode'],['gameEmulator','Game Emulator'],['home','Diğer çalışma araçları']];
const OPTIONAL_NAV={
 'social-media-studio':['social','Social Media Studio','Creator Studio eklentisi','✦'],
 'automation-center':['automationCenter','Automation Center','Kullanıcı kontrollü iş akışları','⟳']
};
let installedOptionalModules=[];
function renderNavigation(nav){
 const optional=installedOptionalModules.map(id=>OPTIONAL_NAV[id]).filter(Boolean);
 nav.innerHTML='<div class="studio-nav-caption">POCKETPC MODÜLLERİ</div>'+
  MAIN_ITEMS.map(([id,label,sub,icon])=>'<button type="button" data-go="'+id+'" class="studio-nav-item"><span class="studio-nav-icon" aria-hidden="true">'+icon+'</span><span><strong>'+label+'</strong><small>'+sub+'</small></span><span class="studio-nav-arrow" aria-hidden="true">›</span></button>').join('')+
  (optional.length?'<div class="studio-nav-caption">YÜKLÜ EKLENTİLER</div>'+optional.map(([id,label,sub,icon])=>'<button type="button" data-go="'+id+'" class="studio-nav-item studio-nav-optional"><span class="studio-nav-icon" aria-hidden="true">'+icon+'</span><span><strong>'+label+'</strong><small>'+sub+'</small></span><span class="studio-nav-arrow" aria-hidden="true">›</span></button>').join(''):'')+
  '<div class="studio-nav-caption studio-nav-caption-extra">AI STUDIO EKLENTİSİ / DİĞER ARAÇLAR</div>'+
  EXTRA_ITEMS.map(([id,label])=>'<button type="button" data-go="'+id+'" class="studio-nav-extra">'+label+'<span aria-hidden="true">↗</span></button>').join('');
}
export function mountStudioNavigation(){
 const nav=document.querySelector('.sidebar-feature-list');if(!nav)return;
 renderNavigation(nav);
 window.addEventListener('aistudio:optional-modules-changed',event=>{
  installedOptionalModules=Array.isArray(event.detail?.installed)?event.detail.installed.filter(id=>Object.hasOwn(OPTIONAL_NAV,id)):[];
  renderNavigation(nav);
 });
}

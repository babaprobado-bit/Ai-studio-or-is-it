const MAIN_ITEMS=[
 ['chat','Sohbet','Gerçek model sohbeti','◉'],
 ['aiTeam','AI Team','Ana uzman + yedek görev dağıtımı','✳'],
 ['routeLLM','Route LLM','Göreve göre model yönlendirme','⇢'],
 ['social','Creator Studio','What If, In My Town ve Social Media','✦'],
 ['codeMode','Code Mode','Çok dosyalı AI kod ajanı','⌘'],
 ['gameEmulator','Game Emulator','HTML5 ve retro oyun alanı','🎮'],
 ['computerControl','Computer View','Windows masaüstü görünümü','▣'],
 ['agents','Agent Center','Görev ve uzman ajanlar','✳'],
 ['models','AI Modelleri','Ücretsiz modeller ve bağlantılar','⌘'],
 ['plugins','Plugin Market','Eklentiler ve MCP kaynakları','◇'],
 ['coding','Coding Studio','Kod ve Local Coder','</>'],
 ['memory','Memory Center','Proje hafızası ve yedek','▤'],
 ['automation','Automation Center','Otomatik görevler ve hooks','⟳'],
 ['shield','AgentShield','Ajan güvenlik kontrolleri','⬡']
];
const EXTRA_ITEMS=[['compare','Model karşılaştırma'],['tools','Skills ve AI araçları'],['projects','Projeler'],['home','Çalışma panosu']];
export function mountStudioNavigation(){
 const nav=document.querySelector('.sidebar-feature-list');if(!nav)return;
 nav.innerHTML='<div class="studio-nav-caption">ÇALIŞMA ALANLARI</div>'+
 MAIN_ITEMS.map(([id,label,sub,icon])=>'<button type="button" data-go="'+id+'" class="studio-nav-item"><span class="studio-nav-icon" aria-hidden="true">'+icon+'</span><span><strong>'+label+'</strong><small>'+sub+'</small></span><span class="studio-nav-arrow" aria-hidden="true">›</span></button>').join('')+
 '<div class="studio-nav-caption studio-nav-caption-extra">DİĞER</div>'+
 EXTRA_ITEMS.map(([id,label])=>'<button type="button" data-go="'+id+'" class="studio-nav-extra">'+label+'<span aria-hidden="true">↗</span></button>').join('');
}
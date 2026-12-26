const WRITE_TOOLS = new Set(['mouse_move','mouse_drag','mouse_click','type_text','key_press','activate_window','click_accessibility_control']);
const READ_TOOLS = new Set(['get_accessibility_tree','find_accessibility_control']);

// Only pass screenshots to model families with a recognizable image-input interface.
// Unknown aliases and dynamic free-model pools are rejected rather than assumed multimodal.
export function supportsComputerVisionModel(providerId, model) {
 const id=String(providerId||'').trim().toLowerCase();
 const name=String(model||'').trim().toLowerCase();
 if(!name||id==='device'||/^(?:openrouter\/free|free|auto|default)$/.test(name))return false;
 return /(?:^|[/:])gemini-(?:1\.5|2(?:[.-]|$)|2\.5|3(?:[.-]|$))/.test(name)||
  /(?:^|[/:])claude-(?:3|4)(?:[.-]|$)/.test(name)||
  /(?:^|[/:])gpt-(?:4o|4\.1|4\.5|5)(?:[-/:]|$)/.test(name)||
  /(?:^|[/:])o[134](?:[-/:]|$)/.test(name)||
  /llama[-./ ]?4[-./ ]?(?:scout|maverick)/.test(name)||
  /(?:llava|qwen(?:2\.5|3)[-_.]?vl|minicpm[-_.]?v|pixtral|internvl|idefics|molmo|phi-3\.5-vision|phi-4-multimodal)/.test(name)||
  /(?:^|[/:])[^/]+(?:vision|multimodal)(?:[-/:]|$)/.test(name);
}

export function describePocketPcError(error) {
 const message=String(error?.message||error||'').trim();
 const lower=message.toLowerCase();
 if(message==='POCKETPC_NETWORK_ERROR'||/failed to fetch|networkerror|load failed|fetch failed/.test(lower)) {
  return 'PocketPC’ye ulaşılamadı. Windows lobisinin açık olduğunu ve AI Studio’nun aynı bilgisayarda çalıştığını kontrol et. Tarayıcı yerel ağ erişimini sorarsa izin ver; barındırılan AI Studio kullanıyorsan tam HTTPS origin’ini POCKETPC_AI_STUDIO_ORIGINS listesine ekle.';
 }
 if(/pocketpc http 401/.test(lower)) {
  return 'PocketPC eşleştirme yetkisi geçersiz veya kaldırılmış. Windows lobisindeki güncel 6 haneli kodla yeniden eşleştir.';
 }
 if(/pocketpc http 403/.test(lower)||/origin is not allowed|request rejected by local network policy/.test(lower)) {
  return 'PocketPC isteği güvenlik/ağ politikası tarafından engellendi. Wi-Fi lobisinin açık olduğunu ve gerekiyorsa AI Studio’nun tam HTTPS origin’inin izin listesinde bulunduğunu kontrol et.';
 }
 if(/pocketpc http 404/.test(lower)) {
  return 'PocketPC uç noktası bulunamadı. Windows uygulamasının güncel sürümünü başlatıp AI Studio’yu tekrar bağla.';
 }
 if(/pocketpc http 413/.test(lower)) {
  return 'PocketPC isteği izin verilen boyutu aştı. Ekran görüntüsünü yenile ve yeniden dene.';
 }
 if(/pocketpc http 5\d\d|request failed safely/.test(lower)) {
  return 'PocketPC isteği tamamlayamadı. Windows Skydive/HopToDesk bağlantısını, ekran paylaşım iznini ve Windows uygulamasının durumunu kontrol et.';
 }
 return message||'PocketPC işlemi tamamlanamadı. Bağlantıyı ve Windows uygulamasını kontrol et.';
}

export function parseComputerDecision(raw) {
 const text=String(raw||'').trim();
 if(!text||text.length>12000) throw new TypeError('AI yanıtı boş veya çok uzun.');
 const start=text.indexOf('{'),end=text.lastIndexOf('}');
 if(start<0||end<=start) throw new TypeError('AI geçerli JSON eylem planı döndürmedi.');
 let value;
 try{value=JSON.parse(text.slice(start,end+1));}catch{throw new TypeError('AI eylem planının JSON biçimi geçersiz.');}
 if(!value||typeof value!=='object'||Array.isArray(value)) throw new TypeError('AI eylem planı nesne olmalı.');
 if(value.done===true) return {done:true,explanation:String(value.explanation||'Görev tamamlandı.').slice(0,500)};
 const action=value.action;
 if(!action||typeof action!=='object'||Array.isArray(action)||(!WRITE_TOOLS.has(action.tool)&&!READ_TOOLS.has(action.tool))||!action.args||typeof action.args!=='object'||Array.isArray(action.args)) throw new TypeError('AI yalnızca desteklenen tek bir GUI eylemi veya salt-okunur AX gözlemi önerebilir.');
 return {done:false,explanation:String(value.explanation||'AI bir sonraki bilgisayar eylemini önerdi.').slice(0,500),action:{tool:action.tool,args:action.args}};
}


export function parsePocketPcLobbyQr(raw) {
 const value=String(raw||'').trim();
 if(!value||value.length>1024)throw new TypeError('QR kodu boş veya izin verilen boyuttan büyük.');
 let uri;
 try{uri=new URL(value);}catch{throw new TypeError('QR kodu geçerli bir PocketPC lobisi bağlantısı değil.');}
 const required=['v','address','fingerprint','code'];
 const keys=[...uri.searchParams.keys()];
 if(uri.protocol!=='pocketpc:'||uri.hostname!=='join'||(uri.pathname!==''&&uri.pathname!=='/')||
   uri.username||uri.password||keys.length!==required.length||required.some(key=>uri.searchParams.getAll(key).length!==1)||
   keys.some(key=>!required.includes(key)))throw new TypeError('Desteklenmeyen PocketPC lobi QR biçimi.');
 if(uri.searchParams.get('v')!=='1')throw new TypeError('PocketPC QR sürümü desteklenmiyor.');
 const address=uri.searchParams.get('address');
 let endpoint;
 try{endpoint=new URL(address);}catch{throw new TypeError('QR kodundaki Windows adresi geçersiz.');}
 const octets=endpoint.hostname.split('.');
 const validIpv4=octets.length===4&&octets.every(part=>/^(0|[1-9][0-9]{0,2})$/.test(part)&&Number(part)<=255);
 const ip=validIpv4?octets.map(Number):[];
 const privateIpv4=validIpv4&&(ip[0]===10||(ip[0]===192&&ip[1]===168)||(ip[0]===172&&ip[1]>=16&&ip[1]<=31));
 if(endpoint.protocol!=='https:'||!privateIpv4||endpoint.port!=='8787'||
   (endpoint.pathname!==''&&endpoint.pathname!=='/')||endpoint.username||endpoint.password||
   endpoint.search||endpoint.hash||(address!==endpoint.origin&&address!==endpoint.origin+'/'))throw new TypeError('QR kodundaki adres özel ağdaki kanonik HTTPS PocketPC adresi değil.');
 const fingerprint=String(uri.searchParams.get('fingerprint')||'').replace(/[:\s]/g,'').toUpperCase();
 const code=uri.searchParams.get('code');
 if(!/^[A-F0-9]{64}$/.test(fingerprint)||!/^[0-9]{6}$/.test(code||''))throw new TypeError('QR kodundaki sertifika parmak izi veya lobi kodu geçersiz.');
 return {address:endpoint.origin,fingerprint,code};
}

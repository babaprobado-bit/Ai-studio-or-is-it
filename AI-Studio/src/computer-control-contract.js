const WRITE_TOOLS = new Set(['mouse_move','mouse_drag','mouse_click','type_text','key_press']);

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
  return 'PocketPC isteği tamamlayamadı. HopToDesk bağlantısını, ekran paylaşım iznini ve Windows uygulamasının durumunu kontrol et.';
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
 if(!action||typeof action!=='object'||Array.isArray(action)||!WRITE_TOOLS.has(action.tool)||!action.args||typeof action.args!=='object'||Array.isArray(action.args)) throw new TypeError('AI yalnızca desteklenen tek bir GUI eylemi önerebilir.');
 return {done:false,explanation:String(value.explanation||'AI bir sonraki bilgisayar eylemini önerdi.').slice(0,500),action:{tool:action.tool,args:action.args}};
}

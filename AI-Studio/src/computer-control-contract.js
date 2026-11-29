const WRITE_TOOLS = new Set(['mouse_move','mouse_drag','mouse_click','type_text','key_press']);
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

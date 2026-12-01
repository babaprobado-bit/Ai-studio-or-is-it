const MAX_TASK_CHARS=6000;
const MAX_REASON_CHARS=220;
export function buildRoutePrompt({task,candidates,preferredProviderId=''}={}){
 const safe=(Array.isArray(candidates)?candidates:[]).filter(x=>x&&typeof x.id==='string'&&typeof x.name==='string').slice(0,20).map(x=>({id:x.id,name:x.name.slice(0,80),model:String(x.model||'').slice(0,140),kind:String(x.kind||'openai').slice(0,30),capabilities:String(x.capabilities||'Genel amaçlı metin görevleri').slice(0,220)}));
 if(!safe.length)throw new Error('Route LLM için hazır hedef model bulunamadı.');
 return ['Sen AI Studio Route LLM yönlendiricisisin. Görevi çözme; yalnızca verilen hazır sağlayıcılardan birini seç.','Görev türü ve yetenek açıklamalarına göre seçim yap. Yalnızca listedeki providerId değerlerinden birini döndür.','Sadece JSON döndür: {"providerId":"kimlik","reason":"Türkçe kısa gerekçe","confidence":0.0}. Başka metin ekleme.','Adaylar ve görev:',JSON.stringify({task:String(task||'').slice(0,MAX_TASK_CHARS),preferredProviderId:String(preferredProviderId||'').slice(0,40),candidates:safe})].join('\n\n');
}
function readJson(raw){
 const fence=String.fromCharCode(96).repeat(3);
 const value=String(raw||'').trim().replace(new RegExp('^'+fence+'(?:json)?\\s*','i'),'').replace(new RegExp('\\s*'+fence+'$'),'');
 try{return JSON.parse(value);}catch{}
 const start=value.indexOf('{'),end=value.lastIndexOf('}');
 if(start<0||end<=start)throw new Error('Route LLM geçerli JSON döndürmedi.');
 return JSON.parse(value.slice(start,end+1));
}
export function parseRouteDecision(raw,allowedProviderIds){
 const allowed=new Set(Array.isArray(allowedProviderIds)?allowedProviderIds:[]);
 if(!allowed.size)throw new Error('İzin verilen hedef model yok.');
 const data=readJson(raw),providerId=String(data?.providerId||data?.provider_id||'').trim();
 if(!allowed.has(providerId))throw new Error('Route LLM izin verilmeyen veya hazır olmayan model seçti.');
 const n=Number(data?.confidence);
 return {providerId,reason:String(data?.reason||'Görev türüne göre seçildi.').trim().slice(0,MAX_REASON_CHARS),confidence:Number.isFinite(n)?Math.max(0,Math.min(1,n)):0.5};
}
export function fallbackRouteDecision(task,candidates,preferredProviderId=''){
 const items=Array.isArray(candidates)?candidates.filter(x=>x&&typeof x.id==='string'):[];
 if(!items.length)throw new Error('Yerel yönlendirme için hazır hedef model yok.');
 const ids=new Set(items.map(x=>x.id)),text=String(task||'').toLocaleLowerCase('tr'),choose=arr=>arr.find(id=>ids.has(id));
 let providerId='',reason='Genel görev için hazır model seçildi.';
 if(/(gizli|özel bilgi|kişisel veri|internetsiz|çevrimdışı|offline|local only)/i.test(text)){providerId=choose(['device','ollama']);reason='Gizlilik veya çevrimdışı çalışma işareti: yerel model.';}
 if(!providerId&&/(kod|code|program|javascript|python|typescript|debug|hata ayıkla|bug|api|fonksiyon|sınıf)/i.test(text)){providerId=choose(['ollama','device','groq','nvidia','zai','gemini','openrouter','apinex']);reason='Kodlama görevi: hazır kodlama/yerel sağlayıcı.';}
 if(!providerId&&/(hızlı|kısa cevap|özetle|acele|low latency)/i.test(text)){providerId=choose(['groq','gemini','zai','merkium','requesty']);reason='Hız beklentisi: hazır hızlı sağlayıcı.';}
 if(!providerId)providerId=choose([preferredProviderId,'gemini','groq','zai','nvidia','merkium','requesty','openrouter','apinex','huggingface','ollama','device'])||items[0].id;
 return {providerId,reason,confidence:0.42};
}

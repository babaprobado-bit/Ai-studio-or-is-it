const ASR_URL='https://huggingface.co/localstack/vosk-models/resolve/134b459/vosk-model-small-tr-0.3.zip';
const ASR_SHA256='8c8d07cec1bce31add14967c16891c84152cdf76d391e33c08278119b9ea96e5';
const ASR_CACHE='ai-studio-voice-asr-v1';
const ASR_KEY='./voice-model-cache/vosk-model-small-tr-0.3.tar.gz';
const VOSK_JS='./vendor/vosk-browser/vosk.js';
const TTS_JS='./voice/tts/worker.js';
export function mountPocketPcVoiceAssistant({root,taskInput}){
 if(!root||!taskInput)return {setReply(){}};
 const $=id=>root.querySelector('#'+id),win=root.ownerDocument.defaultView,doc=root.ownerDocument;
 const listen=$('pcVoiceListen'),stop=$('pcVoiceStop'),asrDownload=$('pcVoiceModelDownload'),asrDelete=$('pcVoiceModelDelete');
 const asrStatus=$('pcVoiceStatus'),transcript=$('pcVoiceTranscript');
 const reply=$('pcAssistantReply'),speak=$('pcVoiceTtsSpeak'),ttsDownload=$('pcVoiceTtsDownload'),ttsDelete=$('pcVoiceTtsDelete'),ttsStop=$('pcVoiceTtsStop'),ttsStatus=$('pcVoiceTtsStatus'),voice=$('pcVoiceTtsVoice');
 let voskScript=null,voskModel=null,recognizer=null,mic=null,audio=null,source=null,processor=null,silent=null,finalText='';
 let ttsWorker=null,ttsReady=false,ttsLoading=false,ttsLoadPromise=null,ttsResolve=null,ttsReject=null,ttsContext=null,ttsQueue=[],ttsSource=null,ttsStopped=true,ttsRate=24000,ttsId=0;
 const status=(node,value)=>{if(node)node.textContent=String(value||'');};
 const asrKey=()=>new URL(ASR_KEY,doc.baseURI).href;
 async function hasAsr(){try{return Boolean(await (await win.caches.open(ASR_CACHE)).match(asrKey()));}catch{return false;}}
 async function updateButtons(){
  const saved=await hasAsr();
  if(listen)listen.disabled=!saved||Boolean(mic);
  if(asrDownload)asrDownload.disabled=Boolean(mic)||asrDownload.dataset.busy==='1';
  if(asrDelete)asrDelete.disabled=!saved||Boolean(mic);
  if(ttsDownload)ttsDownload.disabled=ttsLoading;
  if(ttsDelete)ttsDelete.disabled=!ttsReady;
  if(speak)speak.disabled=!ttsReady||!String(reply?.textContent||'').trim()||reply.textContent==='AI yanıtı burada görünecek.';
 }
 async function loadVosk(){
  if(win.Vosk?.createModel)return win.Vosk;
  if(voskScript)return voskScript;
  voskScript=new Promise((resolve,reject)=>{
   const script=doc.createElement('script');script.src=new URL(VOSK_JS,doc.baseURI).href;script.async=true;
   script.onload=()=>win.Vosk?.createModel?resolve(win.Vosk):reject(new Error('Vosk ses motoru açılamadı.'));
   script.onerror=()=>reject(new Error('Vosk ses motoru bulunamadı. Uygulama paketini güncelle.'));
   doc.head.append(script);
  }).catch(error=>{voskScript=null;throw error;});
  return voskScript;
 }
 async function fetchProgress(url,onProgress){
  const response=await win.fetch(url,{mode:'cors',credentials:'omit',cache:'no-store'});
  if(!response.ok)throw new Error('Ses modeli indirilemedi. HTTP '+response.status);
  const total=Number(response.headers.get('content-length'))||0;
  if(!response.body){const data=await response.arrayBuffer();onProgress?.(1);return data;}
  const reader=response.body.getReader(),chunks=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);length+=value.length;if(total)onProgress?.(Math.min(1,length/total));}
  const result=new Uint8Array(length);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}onProgress?.(1);return result.buffer;
 }
 async function convertArchive(buffer){
  return new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./voice-model-converter.js',import.meta.url),{type:'module'});
   worker.onmessage=({data})=>{worker.terminate();if(data?.type==='complete'&&data.buffer instanceof ArrayBuffer)resolve(data.buffer);else reject(new Error(data?.message||'Model arşivi hazırlanamadı.'));};
   worker.onerror=event=>{worker.terminate();reject(new Error(event.message||'Model dönüştürücü çalışmadı.'));};
   worker.postMessage({type:'convert',buffer},[buffer]);
  });
 }
 async function downloadAsr(){
  if(mic)throw new Error('Dinleme açıkken model değiştirilemez. Önce durdur.');
  asrDownload.dataset.busy='1';await updateButtons();
  try{
   status(asrStatus,'Türkçe konuşma modeli indiriliyor. Yaklaşık 37 MB. Model uygulamaya gömülü gelmez.');
   const zip=await fetchProgress(ASR_URL,p=>status(asrStatus,'Vosk modeli indiriliyor · '+Math.round(p*100)+'%'));
   const hash=await win.crypto.subtle.digest('SHA-256',zip);
   const actual=[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
   if(actual!==ASR_SHA256)throw new Error('Ses modeli SHA-256 kontrolünden geçmedi.');
   status(asrStatus,'İndirme doğrulandı. Yerel model arşivi hazırlanıyor…');
   const tarGz=await convertArchive(zip);
   const cache=await win.caches.open(ASR_CACHE);
   await cache.put(asrKey(),new Response(new Blob([tarGz],{type:'application/gzip'}),{headers:{'Content-Type':'application/gzip'}}));
   status(asrStatus,'Türkçe ses tanıma modeli bu cihaza indirildi ve kaydedildi.');
  }finally{delete asrDownload.dataset.busy;await updateButtons();}
 }
 async function getVoskModel(){
  if(voskModel)return voskModel;
  const cache=await win.caches.open(ASR_CACHE),saved=await cache.match(asrKey());
  if(!saved)throw new Error('Önce Türkçe ses tanıma modelini indir.');
  const Vosk=await loadVosk(),url=win.URL.createObjectURL(await saved.blob());
  try{voskModel=await Vosk.createModel(url);return voskModel;}
  finally{win.URL.revokeObjectURL(url);}
 }
 function stopListening(){
  if(processor){processor.onaudioprocess=null;try{processor.disconnect();}catch{}processor=null;}
  if(source){try{source.disconnect();}catch{}source=null;}
  if(silent){try{silent.disconnect();}catch{}silent=null;}
  if(mic){mic.getTracks().forEach(track=>track.stop());mic=null;}
  if(audio){void audio.close().catch(()=>{});audio=null;}
  if(recognizer){try{recognizer.remove();}catch{}recognizer=null;}
  if(stop)stop.disabled=true;status(asrStatus,'Dinleme durduruldu. Görev metni korundu.');void updateButtons();
 }
 async function startListening(){
  if(!win.isSecureContext||!win.navigator.mediaDevices?.getUserMedia)throw new Error('Mikrofon için HTTPS veya localhost gerekir.');
  if(listen)listen.disabled=true;
  try{
   status(asrStatus,'İndirilmiş Türkçe model açılıyor…');
   const model=await getVoskModel();recognizer=new model.KaldiRecognizer(16000);
   recognizer.on('partialresult',event=>{const part=String(event?.result?.partial||'').trim();if(part)status(transcript,finalText+(finalText?' ':'')+part);});
   recognizer.on('result',event=>{
    const text=String(event?.result?.text||'').trim();if(!text)return;
    finalText=(finalText+' '+text).trim();taskInput.value=finalText;taskInput.dispatchEvent(new win.Event('input',{bubbles:true}));
    status(transcript,finalText);status(asrStatus,'Metin görev alanına aktarıldı. AI önerisi için ayrıca sonraki adım düğmesine bas.');
   });
   mic=await win.navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,channelCount:1,sampleRate:16000}});
   const AudioContextClass=win.AudioContext||win.webkitAudioContext;if(!AudioContextClass)throw new Error('Web Audio desteklenmiyor.');
   audio=new AudioContextClass({sampleRate:16000});await audio.resume();
   source=audio.createMediaStreamSource(mic);processor=audio.createScriptProcessor(4096,1,1);silent=audio.createGain();silent.gain.value=0;
   processor.onaudioprocess=event=>{try{recognizer?.acceptWaveform(event.inputBuffer);}catch(error){status(asrStatus,'Ses işleme hatası: '+String(error?.message||error));}};
   source.connect(processor);processor.connect(silent);silent.connect(audio.destination);
   if(stop)stop.disabled=false;status(asrStatus,'Dinliyorum. Ses cihazda metne çevriliyor, kayıt sunucuya gönderilmiyor.');
  }catch(error){stopListening();throw error;}
 }
 function loadTts(){
  if(ttsReady)return Promise.resolve();
  if(ttsLoadPromise)return ttsLoadPromise;
  ttsLoading=true;status(ttsStatus,'Türkçe ses modeli indiriliyor ve hazırlanıyor…');
  ttsWorker=new Worker(new URL(TTS_JS,doc.baseURI));
  ttsLoadPromise=new Promise((resolve,reject)=>{
   ttsResolve=resolve;ttsReject=reject;
   ttsWorker.onmessage=({data})=>{
    if(data.type==='status'){status(ttsStatus,data.text||'Ses modeli indiriliyor…');return;}
    if(data.type==='ready'){
     ttsReady=true;ttsLoading=false;ttsRate=data.sampleRate||24000;
     if(voice){voice.replaceChildren();(data.voices||['MK','NK']).forEach((name,i)=>{const option=doc.createElement('option');option.value=String(i);option.textContent=i===0?'SES-A':'SES-B';voice.append(option);});}
     status(ttsStatus,'Seslendirme modeli bu cihaza indirildi. '+(data.voices||[]).length+' ses seçeneği hazır.');
     ttsResolve?.();ttsResolve=null;ttsReject=null;void updateButtons();return;
    }
    if(data.type==='removed'){ttsWorker?.terminate();ttsWorker=null;ttsReady=false;ttsLoading=false;ttsLoadPromise=null;status(ttsStatus,'Seslendirme modeli cihazdan kaldırıldı.');void updateButtons();return;}
    if(data.type==='sentence'){if(ttsStopped)return;ttsRate=data.sampleRate||ttsRate;if(data.audio)ttsQueue.push(data.audio);playNextTts();if(ttsStop)ttsStop.disabled=false;return;}
    if(data.type==='done'){status(ttsStatus,'Seslendirme tamamlandı.');return;}
    if(data.type==='error'){
     const error=new Error(data.message||'Ses modeli yüklenemedi.');status(ttsStatus,error.message);
     ttsReady=false;ttsLoading=false;ttsReject?.(error);ttsResolve=null;ttsReject=null;
     ttsWorker?.terminate();ttsWorker=null;ttsLoadPromise=null;void updateButtons();
    }
   };
   ttsWorker.onerror=event=>{
    const error=new Error(event.message||'Ses motoru açılamadı.');status(ttsStatus,error.message);
    ttsReady=false;ttsLoading=false;ttsReject?.(error);ttsResolve=null;ttsReject=null;
    ttsWorker?.terminate();ttsWorker=null;ttsLoadPromise=null;void updateButtons();
   };
   ttsWorker.postMessage({type:'load'});
  });
  return ttsLoadPromise;
 }
 function playNextTts(){
  if(ttsStopped||ttsSource||!ttsQueue.length)return;
  const samples=ttsQueue.shift(),buffer=ttsContext.createBuffer(1,samples.length,ttsRate);
  buffer.copyToChannel(samples,0);const node=ttsContext.createBufferSource();node.buffer=buffer;node.connect(ttsContext.destination);ttsSource=node;
  node.onended=()=>{ttsSource=null;playNextTts();if(!ttsQueue.length&&!ttsSource&&ttsStop)ttsStop.disabled=true;};node.start();
 }
 async function downloadTts(){if(ttsDownload)ttsDownload.disabled=true;try{await loadTts();}finally{await updateButtons();}}
 async function deleteTts(){
  if(!ttsWorker){ttsWorker=new Worker(new URL(TTS_JS,doc.baseURI));}
  await new Promise((resolve,reject)=>{
   const timer=win.setTimeout(()=>reject(new Error('Ses modeli önbelleği temizlenemedi.')),10000);
   const prior=ttsWorker.onmessage;
   ttsWorker.onmessage=event=>{
    if(event.data?.type==='removed'){win.clearTimeout(timer);resolve();return;}
    prior?.(event);
   };
   ttsWorker.postMessage({type:'remove-model'});
  });
 }
 function sendTts(text){
  if(!ttsReady||!ttsWorker)return;
  ttsStopped=false;ttsQueue=[];if(ttsSource){try{ttsSource.stop();}catch{}ttsSource=null;}
  ttsWorker.postMessage({type:'speak',id:++ttsId,text,voice:Number(voice?.value||0),speed:1});
  status(ttsStatus,'AI yanıtı seslendiriliyor…');
 }
 async function speakReply(){
  const text=String(reply?.textContent||'').trim();
  if(!text||text==='AI yanıtı burada görünecek.')throw new Error('Önce PocketPC AI’den bir yanıt al.');
  if(!ttsReady)throw new Error('Önce seslendirme modelini indir.');
  const AudioContextClass=win.AudioContext||win.webkitAudioContext;if(!AudioContextClass)throw new Error('Web Audio desteklenmiyor.');
  if(!ttsContext)ttsContext=new AudioContextClass();await ttsContext.resume();sendTts(text);
 }
 function stopTts(){
  ttsStopped=true;ttsQueue=[];if(ttsSource){try{ttsSource.stop();}catch{}ttsSource=null;}
  if(ttsStop)ttsStop.disabled=true;status(ttsStatus,'Seslendirme durduruldu.');
 }
 function setReply(text){if(reply)reply.textContent=String(text||'');void updateButtons();}
 asrDownload?.addEventListener('click',async()=>{asrDownload.disabled=true;try{await downloadAsr();}catch(error){status(asrStatus,String(error?.message||error));}finally{await updateButtons();}});
 asrDelete?.addEventListener('click',async()=>{stopListening();voskModel?.terminate?.();voskModel=null;await win.caches.delete(ASR_CACHE);status(asrStatus,'Türkçe ses tanıma modeli cihazdan kaldırıldı.');await updateButtons();});
 listen?.addEventListener('click',async()=>{finalText='';try{await startListening();}catch(error){status(asrStatus,String(error?.message||error));await updateButtons();}});
 stop?.addEventListener('click',stopListening);
 ttsDownload?.addEventListener('click',async()=>{ttsDownload.disabled=true;try{await downloadTts();}catch(error){status(ttsStatus,String(error?.message||error));}finally{await updateButtons();}});
 ttsDelete?.addEventListener('click',async()=>{
  stopTts();try{await deleteTts();ttsWorker?.terminate();ttsWorker=null;ttsReady=false;ttsLoading=false;ttsLoadPromise=null;status(ttsStatus,'Seslendirme modeli cihazdan kaldırıldı.');}
  catch(error){status(ttsStatus,String(error?.message||error));}await updateButtons();
 });
 speak?.addEventListener('click',async()=>{speak.disabled=true;try{await speakReply();}catch(error){status(ttsStatus,String(error?.message||error));}finally{await updateButtons();}});
 ttsStop?.addEventListener('click',stopTts);
 win.addEventListener('pagehide',()=>{stopListening();stopTts();voskModel?.terminate?.();ttsWorker?.terminate();if(ttsContext)void ttsContext.close().catch(()=>{});},{once:true});
 void (async()=>{const cached=await hasAsr();status(asrStatus,cached?'Türkçe konuşma modeli bu cihazda yüklü.':'Model yüklü değil. “Türkçe modeli indir” düğmesiyle cihazına al.');await updateButtons();})();
 return {setReply};
}
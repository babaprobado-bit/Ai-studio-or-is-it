const VOICE_MODEL_URL='./voice/models/vosk-model-small-tr-0.3.tar.gz';
const TTS_WORKER_URL='./voice/tts/worker.js';
export function mountPocketPcVoiceAssistant({root,taskInput}){
 if(!root||!taskInput)return {setReply(){}};
 const $=id=>root.querySelector('#'+id),win=root.ownerDocument.defaultView;
 const listenButton=$('pcVoiceListen'),stopButton=$('pcVoiceStop'),voiceStatus=$('pcVoiceStatus'),transcriptNode=$('pcVoiceTranscript');
 const replyNode=$('pcAssistantReply'),ttsButton=$('pcVoiceTtsSpeak'),ttsStopButton=$('pcVoiceTtsStop'),ttsStatus=$('pcVoiceTtsStatus'),voiceSelect=$('pcVoiceTtsVoice');
 let voskPromise=null,voiceModel=null,recognizer=null,microphone=null,audioContext=null,sourceNode=null,processorNode=null,silentGain=null;
 let finalTranscript='',ttsWorker=null,ttsReady=false,ttsLoading=false,ttsPendingText='',ttsId=0,ttsContext=null,ttsQueue=[],ttsSource=null,ttsStopped=true,ttsSampleRate=24000;
 const setStatus=(node,message)=>{if(node)node.textContent=String(message||'');};
 function loadVoskLibrary(){
  if(win.Vosk?.createModel)return Promise.resolve(win.Vosk);
  if(voskPromise)return voskPromise;
  voskPromise=new Promise((resolve,reject)=>{
   const script=root.ownerDocument.createElement('script');
   script.src=new URL('./vendor/vosk-browser/vosk.js',root.ownerDocument.baseURI).href;script.async=true;
   script.onload=()=>win.Vosk?.createModel?resolve(win.Vosk):reject(new Error('Vosk tarayıcı motoru yüklenemedi.'));
   script.onerror=()=>reject(new Error('Vosk ses motoru yüklenemedi. UI paketindeki voice assets klasörünü kontrol et.'));
   root.ownerDocument.head.append(script);
  }).catch(error=>{voskPromise=null;throw error;});
  return voskPromise;
 }
 function stopListening(){
  if(processorNode){processorNode.onaudioprocess=null;try{processorNode.disconnect();}catch{}processorNode=null;}
  if(sourceNode){try{sourceNode.disconnect();}catch{}sourceNode=null;}
  if(silentGain){try{silentGain.disconnect();}catch{}silentGain=null;}
  if(microphone){microphone.getTracks().forEach(track=>track.stop());microphone=null;}
  if(audioContext){void audioContext.close().catch(()=>{});audioContext=null;}
  recognizer=null;if(listenButton)listenButton.disabled=false;if(stopButton)stopButton.disabled=true;
  setStatus(voiceStatus,'Dinleme durduruldu. Görev metni korundu.');
 }
 async function startListening(){
  if(!win.navigator.mediaDevices?.getUserMedia)throw new Error('Bu ortam mikrofon erişimini desteklemiyor. HTTPS veya localhost üzerinden aç.');
  if(!win.isSecureContext)throw new Error('Mikrofon için güvenli bağlantı (HTTPS veya localhost) gerekir.');
  if(listenButton)listenButton.disabled=true;
  setStatus(voiceStatus,'Vosk Türkçe ses tanıma modeli yükleniyor. İlk kullanımda yaklaşık 35 MB indirilir; sonraki kullanımlarda önbellekten açılır.');
  try{
   const Vosk=await loadVoskLibrary();
   if(!voiceModel)voiceModel=await Vosk.createModel(new URL(VOICE_MODEL_URL,root.ownerDocument.baseURI).href);
   if(typeof voiceModel.KaldiRecognizer!=='function')throw new Error('Vosk tanıyıcı sınıfı bulunamadı.');
   recognizer=new voiceModel.KaldiRecognizer();
   recognizer.on('partialresult',message=>{const partial=String(message?.result?.partial||'').trim();if(partial)setStatus(transcriptNode,finalTranscript+(finalTranscript?' ':'')+partial);});
   recognizer.on('result',message=>{
    const text=String(message?.result?.text||'').trim();if(!text)return;
    finalTranscript=(finalTranscript+' '+text).trim();taskInput.value=finalTranscript;
    taskInput.dispatchEvent(new win.Event('input',{bubbles:true}));setStatus(transcriptNode,finalTranscript);
    setStatus(voiceStatus,'Metin görev alanına aktarıldı. AI önerisi için ayrıca “AI ile sonraki adımı öner” düğmesine bas.');
   });
   microphone=await win.navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,channelCount:1,sampleRate:16000}});
   const AudioContextClass=win.AudioContext||win.webkitAudioContext;if(!AudioContextClass)throw new Error('Tarayıcı Web Audio desteklemiyor.');
   audioContext=new AudioContextClass({sampleRate:16000});await audioContext.resume();
   sourceNode=audioContext.createMediaStreamSource(microphone);processorNode=audioContext.createScriptProcessor(4096,1,1);
   silentGain=audioContext.createGain();silentGain.gain.value=0;
   processorNode.onaudioprocess=event=>{try{recognizer?.acceptWaveform(event.inputBuffer);}catch(error){setStatus(voiceStatus,'Ses işleme hatası: '+String(error?.message||error));}};
   sourceNode.connect(processorNode);processorNode.connect(silentGain);silentGain.connect(audioContext.destination);
   if(stopButton)stopButton.disabled=false;setStatus(voiceStatus,'Dinliyorum. Konuşman cihazda metne çevriliyor; ses kaydı sunucuya gönderilmiyor.');
   if(listenButton)listenButton.disabled=false;
  }catch(error){stopListening();throw error;}
 }
 function ensureTtsWorker(){
  if(ttsWorker||ttsLoading)return;
  ttsLoading=true;setStatus(ttsStatus,'Türkçe seslendirme modeli yükleniyor. İlk kullanımda yaklaşık 8,5 MB indirilir.');
  ttsWorker=new Worker(new URL(TTS_WORKER_URL,root.ownerDocument.baseURI));
  ttsWorker.onmessage=({data})=>{
   if(data.type==='status'){setStatus(ttsStatus,data.text||'Ses motoru hazırlanıyor…');return;}
   if(data.type==='ready'){
    ttsReady=true;ttsLoading=false;ttsSampleRate=data.sampleRate||24000;
    if(voiceSelect){voiceSelect.replaceChildren();(data.voices||['MK','NK']).forEach((voice,index)=>{const option=root.ownerDocument.createElement('option');option.value=String(index);option.textContent=index===0?'SES-A':'SES-B';voiceSelect.append(option);});}
    setStatus(ttsStatus,'Türkçe seslendirme hazır · '+(data.voices||[]).length+' ses seçeneği · yerel işlem');
    if(ttsButton)ttsButton.disabled=!String(replyNode?.textContent||'').trim();
    if(ttsPendingText){const pending=ttsPendingText;ttsPendingText='';sendTts(pending);}return;
   }
   if(data.type==='sentence'){if(ttsStopped)return;ttsSampleRate=data.sampleRate||ttsSampleRate;if(data.audio)ttsQueue.push(data.audio);playNextTts();if(ttsStopButton)ttsStopButton.disabled=false;return;}
   if(data.type==='done'){setStatus(ttsStatus,'Seslendirme tamamlandı.');return;}
   if(data.type==='error'){setStatus(ttsStatus,'Seslendirme hatası: '+String(data.message||'Bilinmeyen hata'));ttsLoading=false;ttsWorker?.terminate();ttsWorker=null;ttsReady=false;}
  };
  ttsWorker.onerror=event=>{ttsLoading=false;setStatus(ttsStatus,'Ses motoru açılamadı: '+String(event.message||'Worker hatası'));ttsWorker?.terminate();ttsWorker=null;ttsReady=false;};
  ttsWorker.postMessage({type:'load'});
 }
 function playNextTts(){
  if(ttsStopped||ttsSource||!ttsQueue.length)return;
  const audio=ttsQueue.shift(),buffer=ttsContext.createBuffer(1,audio.length,ttsSampleRate);
  buffer.copyToChannel(audio,0);const source=ttsContext.createBufferSource();source.buffer=buffer;source.connect(ttsContext.destination);ttsSource=source;
  source.onended=()=>{ttsSource=null;playNextTts();if(!ttsQueue.length&&!ttsSource&&ttsStopButton)ttsStopButton.disabled=true;};source.start();
 }
 function sendTts(text){
  if(!ttsWorker||!ttsReady)return;ttsStopped=false;ttsQueue=[];
  if(ttsSource){try{ttsSource.stop();}catch{}ttsSource=null;}
  ttsWorker.postMessage({type:'speak',id:++ttsId,text,voice:Number(voiceSelect?.value||0),speed:1});
  setStatus(ttsStatus,'AI yanıtı seslendiriliyor…');
 }
 async function speakReply(){
  const text=String(replyNode?.textContent||'').trim();
  if(!text||text==='AI yanıtı burada görünecek.')throw new Error('Önce PocketPC AI’den bir yanıt al.');
  const AudioContextClass=win.AudioContext||win.webkitAudioContext;if(!AudioContextClass)throw new Error('Tarayıcı Web Audio desteklemiyor.');
  if(!ttsContext)ttsContext=new AudioContextClass();await ttsContext.resume();
  if(!ttsReady){ttsPendingText=text;ensureTtsWorker();return;}sendTts(text);
 }
 function stopTts(){
  ttsStopped=true;ttsPendingText='';ttsQueue=[];if(ttsSource){try{ttsSource.stop();}catch{}ttsSource=null;}
  if(ttsStopButton)ttsStopButton.disabled=true;setStatus(ttsStatus,'Seslendirme durduruldu.');
 }
 function setReply(text){if(replyNode)replyNode.textContent=String(text||'');if(ttsButton)ttsButton.disabled=!String(text||'').trim();}
 listenButton?.addEventListener('click',async()=>{finalTranscript='';try{await startListening();}catch(error){setStatus(voiceStatus,String(error?.message||error));}});
 stopButton?.addEventListener('click',stopListening);
 ttsButton?.addEventListener('click',async()=>{ttsButton.disabled=true;try{await speakReply();}catch(error){setStatus(ttsStatus,String(error?.message||error));}finally{if(ttsButton)ttsButton.disabled=!String(replyNode?.textContent||'').trim();}});
 ttsStopButton?.addEventListener('click',stopTts);
 win.addEventListener('pagehide',()=>{stopListening();stopTts();},{once:true});
 return {setReply};
}
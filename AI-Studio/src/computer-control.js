import { describePocketPcError, parseComputerDecision, parsePocketPcLobbyQr } from './computer-control-contract.js';
import { registerPlugin } from '@capacitor/core';
import { mountPocketPcVoiceAssistant } from './pocketpc-voice-assistant.js';

const PocketPcNative = registerPlugin('PocketPcNative');

const SECRET_ID = 'pocketpc-ai-studio';
const SESSION_TOKEN_KEY = 'ai-studio-pocketpc-session-token';
const NATIVE_TARGET_KEY = 'ai-studio-pocketpc-native-target-v1';
const MAX_AUDIT_ENTRIES = 30;
function readSessionToken(){try{return sessionStorage.getItem(SESSION_TOKEN_KEY)||'';}catch{return '';}}
function writeSessionToken(value){try{sessionStorage.setItem(SESSION_TOKEN_KEY,value);}catch{}}
function clearSessionToken(){try{sessionStorage.removeItem(SESSION_TOKEN_KEY);}catch{}}
const DEFAULT_ENDPOINT = 'http://127.0.0.1:8788';
const TOOL_LABELS = {mouse_move:'Fareci taşı',mouse_drag:'Fareyle sürükle',mouse_click:'Tıkla',type_text:'Metin yaz',key_press:'Tuşa bas'};

function localEndpoint(value) {
  const url = new URL(value || DEFAULT_ENDPOINT);
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) ||
      url.port !== '8788' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new TypeError('PocketPC adresi yalnızca bu Windows bilgisayarındaki http://127.0.0.1:8788 olabilir.');
  }
  return url.origin;
}

function validateNativeTarget(address,fingerprint){
  const url=new URL(String(address||'').trim());
  const octets=url.hostname.split('.');
  const validIpv4=octets.length===4&&octets.every(part=>/^(0|[1-9][0-9]{0,2})$/.test(part)&&Number(part)<=255);
  const values=validIpv4?octets.map(Number):[];
  const privateIpv4=validIpv4&&(values[0]===10||(values[0]===192&&values[1]===168)||(values[0]===172&&values[1]>=16&&values[1]<=31));
  if(url.protocol!=='https:'||!privateIpv4||url.port!=='8787'||(url.pathname!=='/'&&url.pathname!=='')||
    url.search||url.hash||url.username||url.password)throw new TypeError('Android bağlantısı için Windows bilgisayarın özel ağ HTTPS adresini kullan. Örnek: https://192.168.1.20:8787');
  const pin=String(fingerprint||'').replace(/[:\s]/g,'').toUpperCase();
  if(!/^[A-F0-9]{64}$/.test(pin))throw new TypeError('Windows PocketPC ekranındaki 64 karakterlik SHA-256 sertifika parmak izini gir.');
  return {address:url.origin,fingerprint:pin};
}
function readNativeTarget(){try{return JSON.parse(localStorage.getItem(NATIVE_TARGET_KEY)||'null');}catch{return null;}}
function saveNativeTarget(target){try{localStorage.setItem(NATIVE_TARGET_KEY,JSON.stringify(target));}catch{}}


export async function mountComputerControl({root,callProvider,getProviderId,getSecret,saveSecret,deleteSecret,scanPrompt=()=>true,logActivity=async()=>{},nativeApp=false}) {
  if (!root) return;
  const $ = id => root.querySelector('#'+id);
  const endpointInput=$('pcEndpoint'),pairCodeInput=$('pcPairCode'),statusNode=$('pcStatus');
  const fingerprintInput=$('pcFingerprint'),nativeFields=$('pcNativeFields');
  const connectionNode=$('pcConnection'),windowsNode=$('pcWindows'),screenshotNode=$('pcScreenshot');
  const proposalPanel=$('pcProposalPanel'),proposalTitle=$('pcProposalTitle'),proposalArgs=$('pcProposalArgs');
  const approveButton=$('pcApprove'),executeButton=$('pcExecute'),denyButton=$('pcDeny'),taskInput=$('pcTask');
  const voiceAssistant=mountPocketPcVoiceAssistant({root,taskInput});
  let auditList=$('pcAuditList'),clearAuditButton=$('pcClearAudit');
  let token='',proposal=null,busy=false;
  if(nativeApp){
    const savedTarget=readNativeTarget();
    endpointInput.readOnly=false;
    endpointInput.value=savedTarget?.address||'';
    if(fingerprintInput)fingerprintInput.value=savedTarget?.fingerprint||'';
    nativeFields?.classList.remove('hidden');
  }else{
    endpointInput.readOnly=true;
    endpointInput.value=DEFAULT_ENDPOINT;
    nativeFields?.classList.add('hidden');
  }

  function mountAuditPanel(){
    if(auditList)return;
    const doc=root.ownerDocument;
    const panel=doc.createElement('section');
    panel.className='panel';
    panel.id='pcAuditPanel';
    panel.setAttribute('aria-labelledby','pcAuditTitle');
    const header=doc.createElement('div');
    header.className='section-head';
    const heading=doc.createElement('div');
    const eyebrow=doc.createElement('div');
    eyebrow.className='eyebrow';
    eyebrow.textContent='SESSION AUDIT';
    const title=doc.createElement('h2');
    title.id='pcAuditTitle';
    title.textContent='İşlem geçmişi';
    const clear=doc.createElement('button');
    clear.type='button';
    clear.className='btn ghost';
    clear.id='pcClearAudit';
    clear.textContent='Geçmişi temizle';
    heading.append(eyebrow,title);
    header.append(heading,clear);
    const note=doc.createElement('p');
    note.className='fineprint';
    note.textContent='Bu liste yalnızca açık AI Studio oturumu boyunca tutulur. Ekran görüntüleri, yazılan metinler ve eylem parametreleri geçmişe kaydedilmez.';
    const list=doc.createElement('ol');
    list.id='pcAuditList';
    list.className='computer-control-audit';
    list.setAttribute('aria-live','polite');
    const empty=doc.createElement('li');
    empty.className='computer-control-audit-empty';
    empty.textContent='Henüz bilgisayar kontrolü işlemi yok.';
    list.append(empty);
    panel.append(header,note,list);
    root.append(panel);
    auditList=list;
    clearAuditButton=clear;
  }
  mountAuditPanel();

  let screenshotStatusNode = $('pcScreenshotStatus');
  function mountScreenshotStatus(){
    if(screenshotStatusNode||!screenshotNode)return;
    screenshotStatusNode=root.ownerDocument.createElement('p');
    screenshotStatusNode.id='pcScreenshotStatus';
    screenshotStatusNode.className='fineprint computer-control-screenshot-status';
    screenshotStatusNode.setAttribute('role','status');
    screenshotStatusNode.setAttribute('aria-live','polite');
    screenshotStatusNode.textContent='Henüz ekran görüntüsü alınmadı.';
    screenshotNode.insertAdjacentElement('afterend',screenshotStatusNode);
  }
  function setScreenshotStatus(message){if(screenshotStatusNode)screenshotStatusNode.textContent=String(message||'');}
  function clearScreenshot(message='Ekran görüntüsü şu anda gösterilmiyor.'){
    screenshotNode.removeAttribute('src');
    screenshotNode.classList.add('hidden');
    screenshotNode.alt='Windows masaüstü ekran görüntüsü';
    setScreenshotStatus(message);
  }
  async function displayScreenshot(image){
    const allowedMimeTypes=new Set(['image/png','image/jpeg','image/webp']);
    if(!image||!allowedMimeTypes.has(image.mimeType)||typeof image.data!=='string'||
      !image.data.length||image.data.length>18_000_000||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)){
      clearScreenshot('PocketPC geçerli bir ekran görüntüsü verisi döndürmedi.');
      throw new Error('PocketPC yanıtındaki ekran görüntüsü biçimi geçersiz.');
    }
    screenshotNode.alt='Windows masaüstü ekran görüntüsü yükleniyor';
    screenshotNode.src='data:'+image.mimeType+';base64,'+image.data;
    screenshotNode.classList.remove('hidden');
    try{
      if(typeof screenshotNode.decode==='function')await screenshotNode.decode();
      else await new Promise((resolve,reject)=>{
        screenshotNode.onload=()=>resolve();
        screenshotNode.onerror=()=>reject(new Error('Görüntü tarayıcıda çözümlenemedi.'));
      });
      if(!screenshotNode.naturalWidth||!screenshotNode.naturalHeight)throw new Error('Görüntü boyutları okunamadı.');
    }catch(error){
      clearScreenshot('Ekran görüntüsü alındı ancak AI Studio içinde görüntülenemedi. Yeniden yenilemeyi dene.');
      throw new Error('Ekran görüntüsü AI Studio içinde görüntülenemedi: '+String(error?.message||error));
    }
    screenshotNode.alt='Windows masaüstü ekran görüntüsü';
    const time=new Date().toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    setScreenshotStatus('Ekran görüntüsü ekranda gösteriliyor · '+screenshotNode.naturalWidth+' × '+screenshotNode.naturalHeight+' · '+time);
    return {width:screenshotNode.naturalWidth,height:screenshotNode.naturalHeight};
  }
  mountScreenshotStatus();

  function setStatus(message,tone='info'){statusNode.textContent=String(message||'');statusNode.dataset.tone=tone;}
  function addAudit(label,state,detail='',tone='info'){
    if(!auditList)return;
    const doc=root.ownerDocument;
    const item=doc.createElement('li');
    const heading=doc.createElement('div');
    const title=doc.createElement('strong');
    const stateNode=doc.createElement('span');
    const detailNode=doc.createElement('p');
    const timeNode=doc.createElement('time');
    const now=new Date();
    item.dataset.tone=tone;
    heading.className='computer-control-audit-heading';
    title.textContent=String(label||'PocketPC');
    stateNode.textContent=String(state||'Bilgi');
    stateNode.className='computer-control-audit-state';
    timeNode.dateTime=now.toISOString();
    timeNode.textContent=now.toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    detailNode.textContent=String(detail||'');
    if(!detail)detailNode.hidden=true;
    heading.append(title,stateNode);
    item.append(heading,detailNode,timeNode);
    auditList.prepend(item);
    while(auditList.children.length>MAX_AUDIT_ENTRIES)auditList.lastElementChild.remove();
  }
  function reportError(label,error){
    const message=describePocketPcError(error);
    setStatus(message,'error');
    addAudit(label,'Hata',message,'error');
  }
  function setBusy(value){
    busy=value;
    for(const id of ['pcPairConnect','pcUnpair','pcRefresh','pcNextAction','pcApprove','pcExecute','pcDeny']){
      const button=$(id);if(button)button.disabled=value||(id==='pcExecute'&&proposal?.status!=='approved')||
        ((id==='pcApprove'||id==='pcDeny')&&proposal?.status!=='pending');
    }
  }
  function apiUrl(path){return localEndpoint(endpointInput.value)+path;}
  async function request(path,options={},authenticated=true){
    const method=options.method||'GET';
    if(nativeApp){
      const target=validateNativeTarget(endpointInput.value,fingerprintInput?.value||'');
      return PocketPcNative.request({
        address:target.address,
        fingerprint:target.fingerprint,
        path,
        method,
        token:authenticated?token:'',
        body:options.body||{}
      });
    }
    const headers={Accept:'application/json'};
    if(options.body!==undefined)headers['Content-Type']='application/json';
    if(authenticated&&token)headers.Authorization='Bearer '+token;
    let response;
    try{
      response=await fetch(apiUrl(path),{method,mode:'cors',credentials:'omit',cache:'no-store',headers,
        body:options.body===undefined?undefined:JSON.stringify(options.body)});
    }catch(error){
      const networkError=new Error('POCKETPC_NETWORK_ERROR');
      networkError.cause=error;
      throw networkError;
    }
    const text=await response.text();let data={};try{data=text?JSON.parse(text):{};}catch{}
    if(!response.ok)throw new Error('PocketPC HTTP '+response.status+(data.error?': '+data.error:''));
    return data;
  }
  function renderProposal(){
    proposalPanel.hidden=!proposal;
    if(!proposal)return;
    proposalTitle.textContent=(TOOL_LABELS[proposal.tool]||proposal.tool)+' · '+proposal.explanation;
    proposalArgs.textContent=JSON.stringify(proposal.args,null,2);
    approveButton.disabled=busy||proposal.status!=='pending';
    executeButton.disabled=busy||proposal.status!=='approved';
    denyButton.disabled=busy||proposal.status!=='pending';
  }
  function showConnection(session){
    const state=session?.connection;
    connectionNode.textContent=state?.connected?'AI Studio eşleşti · HopToDesk bağlı · '+(state.tools||[]).length+' araç':'AI Studio eşleşti · HopToDesk bağlantısı bekleniyor';
    connectionNode.dataset.connected=String(Boolean(state?.connected));
    return Boolean(state?.connected);
  }
  async function refreshComputer(){
    if(!token)throw new Error('Önce AI Studio’yu PocketPC lobisine eşleştir.');
    const [screenResult,windowsResult]=await Promise.allSettled([
      request('/api/read/screenshot',{method:'POST'}),
      request('/api/read/windows',{method:'POST'})
    ]);
    let windows={text:''};
    let windowError=null;
    if(windowsResult.status==='fulfilled'){
      windows=windowsResult.value;
      windowsNode.textContent=String(windows.text||'Açık pencere bilgisi alınamadı.').slice(0,10000);
    }else{
      windowError=windowsResult.reason;
      windowsNode.textContent='Açık pencere listesi alınamadı: '+describePocketPcError(windowError);
    }
    if(windowError)addAudit('Açık pencere listesi','Alınamadı',describePocketPcError(windowError),'warning');

    if(screenResult.status!=='fulfilled'){
      const screenError=screenResult.reason;
      clearScreenshot('Ekran görüntüsü alınamadı. PocketPC ekran paylaşım iznini ve HopToDesk bağlantısını kontrol et.');
      addAudit('Ekran görüntüsü','Alınamadı',describePocketPcError(screenError),'error');
      throw screenError;
    }
    const screen=screenResult.value;
    if(!screen?.image){
      clearScreenshot('PocketPC bağlı ancak ekran görüntüsü verisi gelmedi. Windows ekran paylaşım iznini kontrol et.');
      throw new Error('Ekran görüntüsü alınamadı; HopToDesk ekran iznini kontrol et.');
    }
    const dimensions=await displayScreenshot(screen.image);
    addAudit('Ekran görüntüsü','Ekranda gösteriliyor',dimensions.width+' × '+dimensions.height,'success');
    if(windowError){
      setStatus('Ekran görüntüsü gösteriliyor; ancak açık pencere listesi alınamadı. '+describePocketPcError(windowError),'warning');
    }else{
      addAudit('Bilgisayar görünümü','Güncellendi','Ekran görüntüsü ve açık pencere listesi yenilendi.','success');
    }
    return {screen,windows,windowError};
  }
  async function connect(){
    if(nativeApp){
      const target=validateNativeTarget(endpointInput.value,fingerprintInput?.value||'');
      saveNativeTarget(target);
    }else{
      localEndpoint(endpointInput.value);
    }
    if(!token){
      const code=String(pairCodeInput.value||'').trim();
      if(!/^[0-9]{6}$/.test(code))throw new Error('PocketPC Windows lobisindeki 6 haneli kodu gir.');
      const health=await request('/api/health',{},false);
      if(!health?.ok)throw new Error('PocketPC AI servisi hazır değil.');
      const paired=await request('/api/pair',{method:'POST',body:{code,deviceName:'AI Studio'}},false);
      if(typeof paired.token!=='string'||!paired.token)throw new Error('PocketPC eşleştirme anahtarı döndürmedi.');
      token=paired.token;await saveSecret(SECRET_ID,token);if(!nativeApp)writeSessionToken(token);pairCodeInput.value='';
    }
    const session=await request('/api/session');showConnection(session);
    const connected=await request('/api/connect/hoptodesk',{method:'POST'});
    const hoptodeskConnected=showConnection({connection:connected.connection||connected});
    addAudit('PocketPC bağlantısı','Eşleşti','AI Studio yerel PocketPC köprüsüne bağlandı.','success');
    if(hoptodeskConnected)addAudit('HopToDesk','Bağlı','Masaüstü araçları kullanılabilir.','success');
    else addAudit('HopToDesk','Bağlantı bekleniyor','PocketPC eşleşti; ekran ve fare/klavye işlemleri için HopToDesk bağlantısını kontrol et.','warning');
    setStatus('AI Studio PocketPC lobisine bağlandı. Her bilgisayar eylemi ayrı kullanıcı onayı ister.',hoptodeskConnected?'success':'warning');
    await logActivity('PocketPC AI Studio bağlantısı','Bağlandı','AI Studio Windows yerel kontrol köprüsüne eşleşti.');
    await refreshComputer();
  }
  async function unpair(){
    if(token){try{await request('/api/unpair',{method:'POST'});}catch{}}
    token='';proposal=null;clearSessionToken();await deleteSecret(SECRET_ID);renderProposal();
    connectionNode.textContent='Bağlı değil';connectionNode.dataset.connected='false';
    setStatus('AI Studio eşleşmesi kaldırıldı.','info');
    addAudit('PocketPC bağlantısı','Eşleşme kaldırıldı','Bu oturumun eşleştirme anahtarı silindi.','info');
  }
  async function proposeNextAction(){
    const task=String(taskInput.value||'').trim();
    if(!task)throw new Error('Önce bilgisayarda yapılacak görevi yaz.');
    if(!token)throw new Error('Önce PocketPC lobisine bağlan.');
    if(!await scanPrompt(task,'computer-control-task'))throw new Error('AgentShield görevi engelledi.');
    addAudit('AgentShield','İzin verildi','Görev güvenlik kontrolünden geçti.','success');
    const providerId=getProviderId();
    const {screen}=await refreshComputer();
    if(!screen.image)throw new Error('Ekran görüntüsü alınamadı; HopToDesk ekran iznini kontrol et.');
    const prompt=[
      'Sen AI Studio içinde çalışan, PocketPC AI üzerinden Windows masaüstünü kullanan bir GUI ajanısın.',
      'Görev için yalnızca bir sonraki güvenli GUI eylemini öner. Eylemi kendin çalıştırma.',
      'İzin verilen araçlar: mouse_move, mouse_drag, mouse_click, type_text, key_press.',
      'Terminal, komut satırı, PowerShell, script çalıştırma, dosya silme, program yükleme/kaldırma, güvenlik ayarlarını değiştirme, parola veya gizli bilgi okuma/gönderme önerme.',
      'Geri döndürülemez veya hassas işlem gerekiyorsa dur ve done=true ile kullanıcıdan manuel işlem iste.',
      'Ekran görüntüsünü ve açık pencere listesini dikkatle incele. Koordinatları ekran görüntüsüne göre belirle.',
      'Bir seferde yalnızca tek eylem öner. Her eylem kullanıcı onayına sunulacak.',
      'Yalnızca JSON döndür. Eylem şeması: {"done":false,"explanation":"kısa Türkçe açıklama","action":{"tool":"mouse_click","args":{"x":100,"y":200}}}.',
      'Görev tamamlandıysa veya güvenli devam edemiyorsan: {"done":true,"explanation":"Türkçe açıklama"}.',
      'Kullanıcı görevi: '+task,
      'Açık pencereler:\n'+String(windowsNode.textContent||'').slice(0,10000)
    ].join('\n\n');
    const answer=await callProvider(providerId,prompt,[],{image:screen.image});
    const decision=parseComputerDecision(answer);
    if(decision.done){
      proposal=null;renderProposal();setStatus(decision.explanation,'success');voiceAssistant.setReply(decision.explanation);
      addAudit('AI ajanı','Görev tamamlandı veya durduruldu','AI başka bir GUI eylemi önermedi.','success');
      await logActivity('PocketPC AI ajanı','Görev tamamlandı / durdu',decision.explanation);return;
    }
    const created=await request('/api/actions/propose',{method:'POST',body:{tool:decision.action.tool,args:decision.action.args}});
    proposal={...created.proposal,explanation:decision.explanation,status:'pending'};
    voiceAssistant.setReply('Önerilen adım: '+decision.explanation+'. Bilgisayarda henüz işlem yapılmadı.');
    renderProposal();setStatus('AI bir sonraki adımı önerdi. Henüz bilgisayarda işlem yapılmadı.','warning');
    addAudit('AI eylem önerisi','Onay bekliyor',TOOL_LABELS[decision.action.tool]||decision.action.tool,'warning');
    await logActivity('PocketPC AI eylem önerisi','Onay bekliyor',decision.action.tool+' · '+decision.explanation);
  }

  $('pcScanQr')?.addEventListener('click',async()=>{
    if(!nativeApp)return;
    const button=$('pcScanQr');
    button.disabled=true;
    try{
      const scanned=await PocketPcNative.scanLobbyQr();
      const lobby=parsePocketPcLobbyQr(scanned?.rawValue);
      endpointInput.value=lobby.address;
      if(fingerprintInput)fingerprintInput.value=lobby.fingerprint;
      pairCodeInput.value=lobby.code;
      saveNativeTarget({address:lobby.address,fingerprint:lobby.fingerprint});
      setStatus('PocketPC QR kodu okundu. HTTPS adresi ve sertifika parmak izi hazır; eşleşmek için bağlan düğmesine bas.','success');
      addAudit('PocketPC QR','Okundu','Windows adresi, sertifika parmak izi ve tek kullanımlık lobi kodu forma aktarıldı.','success');
      pairCodeInput.focus();
    }catch(error){
      const message=String(error?.message||error);
      if(/cancel/i.test(message)){
        setStatus('QR okutma iptal edildi.','info');
        addAudit('PocketPC QR','İptal edildi','Eşleştirme bilgileri değiştirilmedi.','info');
      }else{
        reportError('PocketPC QR okutma',error);
      }
    }finally{
      button.disabled=false;
    }
  });
  $('pcPairConnect').addEventListener('click',async()=>{
    setBusy(true);try{await connect();}catch(error){reportError('PocketPC bağlantısı',error);}
    finally{setBusy(false);renderProposal();}
  });
  $('pcUnpair').addEventListener('click',async()=>{
    setBusy(true);try{await unpair();}catch(error){reportError('Eşleşmeyi kaldırma',error);}finally{setBusy(false);renderProposal();}
  });
  $('pcRefresh').addEventListener('click',async()=>{
    setBusy(true);try{
      const snapshot=await refreshComputer();
      if(!snapshot.windowError)setStatus('Ekran görüntüsü ekranda gösteriliyor; açık pencereler güncellendi.','success');
    }catch(error){reportError('Ekran yenileme',error);}finally{setBusy(false);renderProposal();}
  });
  $('pcNextAction').addEventListener('click',async()=>{
    setBusy(true);try{await proposeNextAction();}catch(error){reportError('AI sonraki adım önerisi',error);}
    finally{setBusy(false);renderProposal();}
  });
  approveButton.addEventListener('click',async()=>{
    if(!proposal?.id||proposal.status!=='pending')return;
    setBusy(true);try{
      const result=await request('/api/actions/'+encodeURIComponent(proposal.id)+'/approve',{method:'POST',body:{confirm:true}});
      proposal.status=result.proposal.status;setStatus('Eylem onaylandı. Uygulamak için ayrıca “Uygula” düğmesine bas.','warning');
      addAudit('AI eylemi','Onaylandı','Eylem henüz çalıştırılmadı. Uygulama için ayrı tıklama gerekir.','warning');
    }catch(error){reportError('Eylem onayı',error);}finally{setBusy(false);renderProposal();}
  });
  executeButton.addEventListener('click',async()=>{
    if(!proposal?.id||proposal.status!=='approved')return;
    setBusy(true);
    try{
      const tool=proposal.tool;
      const result=await request('/api/actions/'+encodeURIComponent(proposal.id)+'/execute',{method:'POST'});
      setStatus('Onaylanan eylem uygulandı. '+String(result.result?.text||'').slice(0,500),'success');
      proposal=null;renderProposal();
      addAudit('AI eylemi','Uygulandı',TOOL_LABELS[result.action?.tool||tool]||tool,'success');
      await logActivity('PocketPC AI eylemi','Uygulandı',String(result.action?.tool||tool));
      try{await refreshComputer();}
      catch(refreshError){
        const message=describePocketPcError(refreshError);
        setStatus('Eylem uygulandı; ancak ekran yenilenemedi. '+message,'warning');
        addAudit('İşlem sonrası ekran','Yenilenemedi',message,'warning');
      }
    }catch(error){reportError('Eylem uygulama',error);}
    finally{setBusy(false);renderProposal();}
  });
  denyButton.addEventListener('click',async()=>{
    if(!proposal?.id||proposal.status!=='pending')return;
    setBusy(true);try{
      await request('/api/actions/'+encodeURIComponent(proposal.id)+'/deny',{method:'POST'});
      proposal=null;renderProposal();setStatus('AI eylemi reddedildi; bilgisayarda uygulanmadı.','info');
      addAudit('AI eylemi','Reddedildi','Öneri uygulanmadan kapatıldı.','info');
    }catch(error){reportError('Eylemi reddetme',error);}finally{setBusy(false);renderProposal();}
  });
  clearAuditButton?.addEventListener('click',()=>{
    if(auditList)auditList.replaceChildren();
    addAudit('İşlem geçmişi','Temizlendi','Bu oturumdaki görünür geçmiş silindi.','info');
  });

  try{
    token=await getSecret(SECRET_ID)||(!nativeApp?readSessionToken():'');
    if(token&&nativeApp&&!endpointInput.value.trim()){
      connectionNode.textContent='Eşleştirme kaydı bulundu · Windows adresi gerekli';
      setStatus('Önceden eşleştirme anahtarı bulundu. Windows PocketPC HTTPS adresini ve SHA-256 sertifika parmak izini girip bağlan.','info');
      addAudit('PocketPC bağlantısı','Adres bekleniyor','Kayıtlı eşleştirme anahtarı mevcut; Windows ağ adresi yeniden girilmeli.','info');
    }else if(token){
      const session=await request('/api/session');
      showConnection(session);
      setStatus('Önceden eşleştirilmiş AI Studio bağlantısı bulundu.','success');
      addAudit('PocketPC bağlantısı','Oturum bulundu','Önceden eşleştirilmiş cihaz anahtarı bu oturumda kullanılabilir.','success');
    }else{
      connectionNode.textContent='Bağlı değil';
      setStatus(nativeApp
        ?'Android eşleştirmesi için Windows PocketPC HTTPS adresini, SHA-256 sertifika parmak izini ve 6 haneli lobi kodunu gir.'
        :'Windows PocketPC AI uygulamasında Wi-Fi lobisini aç, ardından 6 haneli kodla AI Studio’yu eşleştir.','info');
    }
  }catch(error){token='';connectionNode.textContent='Bağlı değil';setStatus(describePocketPcError(error),'warning');addAudit('PocketPC bağlantısı','Erişilemiyor',describePocketPcError(error),'warning');}
  renderProposal();
}

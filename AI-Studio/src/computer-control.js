import { parseComputerDecision } from './computer-control-contract.js';

const SECRET_ID = 'pocketpc-ai-studio';
const SESSION_TOKEN_KEY = 'ai-studio-pocketpc-session-token';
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

export async function mountComputerControl({root,callProvider,getProviderId,getSecret,saveSecret,deleteSecret,scanPrompt=()=>true,logActivity=async()=>{},nativeApp=false}) {
  if (!root) return;
  const $ = id => root.querySelector('#'+id);
  const endpointInput=$('pcEndpoint'),pairCodeInput=$('pcPairCode'),statusNode=$('pcStatus');
  const connectionNode=$('pcConnection'),windowsNode=$('pcWindows'),screenshotNode=$('pcScreenshot');
  const proposalPanel=$('pcProposalPanel'),proposalTitle=$('pcProposalTitle'),proposalArgs=$('pcProposalArgs');
  const approveButton=$('pcApprove'),executeButton=$('pcExecute'),denyButton=$('pcDeny'),taskInput=$('pcTask');
  let token='',proposal=null,busy=false;
  endpointInput.value=DEFAULT_ENDPOINT;

  function setStatus(message,tone='info'){statusNode.textContent=String(message||'');statusNode.dataset.tone=tone;}
  function setBusy(value){
    busy=value;
    for(const id of ['pcPairConnect','pcUnpair','pcRefresh','pcNextAction','pcApprove','pcExecute','pcDeny']){
      const button=$(id);if(button)button.disabled=value||(id==='pcExecute'&&proposal?.status!=='approved')||
        ((id==='pcApprove'||id==='pcDeny')&&proposal?.status!=='pending');
    }
  }
  function apiUrl(path){return localEndpoint(endpointInput.value)+path;}
  async function request(path,options={},authenticated=true){
    const headers={Accept:'application/json'};
    if(options.body!==undefined)headers['Content-Type']='application/json';
    if(authenticated&&token)headers.Authorization='Bearer '+token;
    const response=await fetch(apiUrl(path),{method:options.method||'GET',mode:'cors',credentials:'omit',cache:'no-store',headers,
      body:options.body===undefined?undefined:JSON.stringify(options.body)});
    const text=await response.text();let data={};try{data=text?JSON.parse(text):{};}catch{}
    if(!response.ok)throw new Error(data.error||('PocketPC HTTP '+response.status));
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
  }
  async function refreshComputer(){
    if(!token)throw new Error('Önce AI Studio’yu PocketPC lobisine eşleştir.');
    const [screen,windows]=await Promise.all([
      request('/api/read/screenshot',{method:'POST'}),
      request('/api/read/windows',{method:'POST'})
    ]);
    windowsNode.textContent=String(windows.text||'Açık pencere bilgisi alınamadı.').slice(0,10000);
    if(screen.image){
      screenshotNode.src='data:'+screen.image.mimeType+';base64,'+screen.image.data;
      screenshotNode.classList.remove('hidden');
    }else{screenshotNode.removeAttribute('src');screenshotNode.classList.add('hidden');}
    return {screen,windows};
  }
  async function connect(){
    if(nativeApp)throw new Error('Bu bağlantı Windows bilgisayarındaki AI Studio web sürümünde çalışır. Android uygulamasında 127.0.0.1 telefonu gösterir.');
    localEndpoint(endpointInput.value);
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
    showConnection({connection:connected.connection||connected});
    setStatus('AI Studio PocketPC lobisine bağlandı. Her bilgisayar eylemi ayrı kullanıcı onayı ister.','success');
    await logActivity('PocketPC AI Studio bağlantısı','Bağlandı','AI Studio Windows yerel kontrol köprüsüne eşleşti.');
    await refreshComputer();
  }
  async function unpair(){
    if(token){try{await request('/api/unpair',{method:'POST'});}catch{}}
    token='';proposal=null;clearSessionToken();await deleteSecret(SECRET_ID);renderProposal();
    connectionNode.textContent='Bağlı değil';connectionNode.dataset.connected='false';
    setStatus('AI Studio eşleşmesi kaldırıldı.','info');
  }
  async function proposeNextAction(){
    const task=String(taskInput.value||'').trim();
    if(!task)throw new Error('Önce bilgisayarda yapılacak görevi yaz.');
    if(!token)throw new Error('Önce PocketPC lobisine bağlan.');
    if(!await scanPrompt(task,'computer-control-task'))throw new Error('AgentShield görevi engelledi.');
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
      proposal=null;renderProposal();setStatus(decision.explanation,'success');
      await logActivity('PocketPC AI ajanı','Görev tamamlandı / durdu',decision.explanation);return;
    }
    const created=await request('/api/actions/propose',{method:'POST',body:{tool:decision.action.tool,args:decision.action.args}});
    proposal={...created.proposal,explanation:decision.explanation,status:'pending'};
    renderProposal();setStatus('AI bir sonraki adımı önerdi. Henüz bilgisayarda işlem yapılmadı.','warning');
    await logActivity('PocketPC AI eylem önerisi','Onay bekliyor',decision.action.tool+' · '+decision.explanation);
  }

  $('pcPairConnect').addEventListener('click',async()=>{
    setBusy(true);try{await connect();}catch(error){setStatus(error.message+' AI Studio web sürümünü aynı Windows bilgisayarında aç ve origin izinlerini kontrol et.','error');}
    finally{setBusy(false);renderProposal();}
  });
  $('pcUnpair').addEventListener('click',async()=>{setBusy(true);try{await unpair();}finally{setBusy(false);}});
  $('pcRefresh').addEventListener('click',async()=>{
    setBusy(true);try{await refreshComputer();setStatus('Ekran ve pencere listesi güncellendi.','success');}
    catch(error){setStatus(error.message,'error');}finally{setBusy(false);renderProposal();}
  });
  $('pcNextAction').addEventListener('click',async()=>{
    setBusy(true);try{await proposeNextAction();}catch(error){setStatus(error.message,'error');}
    finally{setBusy(false);renderProposal();}
  });
  approveButton.addEventListener('click',async()=>{
    if(!proposal?.id||proposal.status!=='pending')return;
    setBusy(true);try{
      const result=await request('/api/actions/'+encodeURIComponent(proposal.id)+'/approve',{method:'POST',body:{confirm:true}});
      proposal.status=result.proposal.status;setStatus('Eylem onaylandı. Uygulamak için ayrıca “Uygula” düğmesine bas.','warning');
    }catch(error){setStatus(error.message,'error');}finally{setBusy(false);renderProposal();}
  });
  executeButton.addEventListener('click',async()=>{
    if(!proposal?.id||proposal.status!=='approved')return;
    setBusy(true);try{
      const result=await request('/api/actions/'+encodeURIComponent(proposal.id)+'/execute',{method:'POST'});
      setStatus('Onaylanan eylem uygulandı. '+String(result.result?.text||'').slice(0,500),'success');
      proposal=null;renderProposal();await refreshComputer();
      await logActivity('PocketPC AI eylemi','Uygulandı',String(result.action?.tool||'GUI eylemi'));
    }catch(error){setStatus(error.message,'error');}finally{setBusy(false);renderProposal();}
  });
  denyButton.addEventListener('click',async()=>{
    if(!proposal?.id||proposal.status!=='pending')return;
    setBusy(true);try{
      await request('/api/actions/'+encodeURIComponent(proposal.id)+'/deny',{method:'POST'});
      proposal=null;renderProposal();setStatus('AI eylemi reddedildi; bilgisayarda uygulanmadı.','info');
    }catch(error){setStatus(error.message,'error');}finally{setBusy(false);renderProposal();}
  });

  try{
    token=await getSecret(SECRET_ID)||(!nativeApp?readSessionToken():'');
    if(token){const session=await request('/api/session');showConnection(session);setStatus('Önceden eşleştirilmiş AI Studio bağlantısı bulundu.','success');}
    else{connectionNode.textContent='Bağlı değil';setStatus('Windows PocketPC AI uygulamasında Wi-Fi lobisini aç, ardından 6 haneli kodla AI Studio’yu eşleştir.','info');}
  }catch{token='';connectionNode.textContent='Bağlı değil';setStatus('PocketPC henüz erişilebilir değil. Windows uygulamasında Wi-Fi lobisini aç ve AI Studio’yu aynı bilgisayarda çalıştır.','info');}
  renderProposal();
}

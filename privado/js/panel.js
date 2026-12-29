import {renderCommunications} from './panel-communications.js?v=20261216-r2';
import {getContentDiagnostics} from './content-store.js?v=20261014-r2';
import {readStoredFlyer} from './flyer-store.js?v=20261014-r2';
import {createContentClient,currentFlyer} from './content-client.js?v=20261216-r2';
import {validatePDF} from './pdf-service.js?v=20261014-r2';
import {renderPanelCover,stopPanelPreviews} from './panel-pdf-preview.js?v=20261014-r2';
import {esc as e,known,coordinates,localDate,leafletActive,validDate} from './utils.js?v=20261014-r2';
import {openViewer,closeViewer} from './viewer.js?v=20261229-r1';
import {initMenu} from './menu.js?v=20261211-r2';
import {requireSession,monitorSession,logout,goToLogin} from './auth.js?v=20261103-r2';

const root=document.querySelector('#panel');
const panelEvents=new AbortController();
let contentClient,stopSessionMonitor,validationController,flyerStorageError='',mobileMenu;
function stopPanelWork(){panelEvents.abort();validationController?.abort();stopSessionMonitor?.();stopPanelMotion();stopPanelPreviews({clearCache:true});closeViewer();}
window.addEventListener('pagehide',stopPanelWork,{once:true});
const motionPreference=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')||{matches:false};
const panelAnimations=new Set(),animationForNode=new WeakMap();
let cardEntryObserver;

function stopPanelMotion(){
 cardEntryObserver?.disconnect();cardEntryObserver=null;
 for(const animation of [...panelAnimations])animation.cancel();
 panelAnimations.clear();
}
function playPanelEntry(node,delay=0,{distance=7,duration=230}={}){
 if(!node?.isConnected)return;
 node.dataset.panelEntered='true';
 if(motionPreference.matches||typeof node.animate!=='function')return;
 animationForNode.get(node)?.cancel();
 const animation=node.animate([{opacity:.88,transform:`translate3d(0,${distance}px,0)`},{opacity:1,transform:'translate3d(0,0,0)'}],{duration,delay:Math.min(105,delay),easing:'cubic-bezier(.22,.72,.25,1)',fill:'backwards'});
 animationForNode.set(node,animation);panelAnimations.add(animation);
 const release=()=>{panelAnimations.delete(animation);if(animationForNode.get(node)===animation)animationForNode.delete(node);};
 animation.onfinish=release;animation.oncancel=release;
}
function observePanelEntries(scope){
 cardEntryObserver?.disconnect();cardEntryObserver=null;
 if(!scope||motionPreference.matches)return;
 const cards=[...scope.querySelectorAll('.metric,.network-card,.dashboard-grid>.pcard,.flyer-form,.flyer-preview-card,.store-selector,.export-card,.environment-card,.reset-card')].filter(node=>!node.dataset.panelEntered);
 if(!cards.length)return;
 if(typeof IntersectionObserver!=='function'){cards.forEach((node,i)=>playPanelEntry(node,(i%3)*35));return;}
 const order=new Map(cards.map((node,i)=>[node,i]));
 cardEntryObserver=new IntersectionObserver(entries=>{
  for(const entry of entries){if(!entry.isIntersecting)continue;cardEntryObserver?.unobserve(entry.target);if(entry.target.isConnected&&root.contains(entry.target))playPanelEntry(entry.target,(order.get(entry.target)%3)*35);}
 },{threshold:.08,rootMargin:'0px 0px -12px 0px'});
 cards.forEach(node=>cardEntryObserver.observe(node));
}
function enterPanelSection(){
 const scope=document.querySelector('#workspace-content');if(!scope)return;
 playPanelEntry(scope.querySelector('.page-heading'),0,{distance:5,duration:190});
 playPanelEntry(scope.querySelector('.campaign-strip,.section-ribbon'),25,{distance:8,duration:250});
 observePanelEntries(scope);
}
function syncPanelMotionPreference(){
 document.documentElement.classList.toggle('panel-motion-off',motionPreference.matches);
 if(motionPreference.matches)stopPanelMotion();
 else observePanelEntries(document.querySelector('#workspace-content'));
}
if(motionPreference.addEventListener)motionPreference.addEventListener('change',syncPanelMotionPreference,{signal:panelEvents.signal});
else motionPreference.addListener?.(syncPanelMotionPreference);
syncPanelMotionPreference();

const paths={grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',book:'M12 5c-3-2-6-2-10-1v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7-1-10 1v16',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',settings:'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM9 2h6l1 4 3-1 3 5-3 2 3 2-3 5-3-1-1 4H9l-1-4-3 1-3-5 3-2-3-2 3-5 3 1 1-4Z',arrow:'M5 12h14M13 6l6 6-6 6',external:'M14 3h7v7M21 3 10 14M21 14v7H3V3h7',upload:'M12 16V3M7 8l5-5 5 5M3 15v6h18v-6',check:'m5 12 4 4L19 6',clock:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 4v5l3 2',download:'M12 3v13m-5-5 5 5 5-5M3 17v4h18v-4',search:'M10.5 3a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15ZM16 16l5 5',file:'M4 2h10l6 6v14H4V2Zm10 0v6h6M8 13h8M8 17h6',edit:'m15 3 6 6-12 12H3v-6L15 3ZM12 6l6 6',refresh:'M3 10a9 9 0 0 1 15-6l3 3M21 3v4h-4M21 14a9 9 0 0 1-15 6l-3-3M3 21v-4h4',info:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM12 11v6M12 7h.01',close:'m6 6 12 12M6 18 18 6',menu:'M4 6h16M4 12h16M4 18h16',shield:'m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Z'};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.grid}"/></svg>`;
const navItems=[['overview','Visão geral','grid'],['flyer','Folheto','book'],['specials','Promoções especiais','basket'],['stores','Lojas','pin'],['inbox','Mensagens e CV','file'],['newsletter','Newsletter','book'],['settings','Definições','settings']];
const titles={overview:['Visão geral','Gerir os conteúdos da Marco Horizonte.'],flyer:['Folheto','Atualize o PDF e as datas de validade.'],specials:['Promoções especiais','Publique um PDF com as ofertas de produtos selecionados.'],stores:['Lojas','Moradas, contactos e horários das nove lojas.'],inbox:['Mensagens e candidaturas','Consulte e acompanhe os pedidos recebidos.'],newsletter:['Newsletter','Prepare e envie novidades aos subscritores.'],settings:['Definições','Exporte os conteúdos e gira os dados do site.']};
let cfg,baseStores,baseFlyer,stores,saved,secondFlyer=null,candidate,flyerDraft=null,validating=false,active='overview',selectedStore,savingFlyer=false,storageAvailable=true,adminSession;
const storeDrafts=new Map(),storeTabs=new Map();
let previewPage=1;
const days=[['1','Segunda-feira'],['2','Terça-feira'],['3','Quarta-feira'],['4','Quinta-feira'],['5','Sexta-feira'],['6','Sábado'],['0','Domingo']];
const dateFormat=value=>validDate(value)?new Intl.DateTimeFormat('pt-PT',{day:'numeric',month:'short',year:'numeric'}).format(new Date(`${value}T12:00:00`)):'Sem validade definida';
const readableSize=bytes=>bytes>=1024*1024?`${(bytes/1024/1024).toLocaleString('pt-PT',{maximumFractionDigits:1})} MB`:`${Math.round(bytes/1024)} KB`;
// O segundo folheto (só no servidor) começa só com os metadados: o PDF pode ter 30 MB e o painel não espera por ele.
// Descarrega-se quando a capa, a pré-visualização ou a cópia precisarem; pedidos ao mesmo tempo partilham a transferência.
let secondFlyerPDF=null;
function loadSecondFlyer(){
 if(secondFlyer?.blob)return Promise.resolve(secondFlyer);
 const info=secondFlyer;
 return secondFlyerPDF||=contentClient.readFlyer(2).then(value=>{if(!value)throw Error('O segundo folheto já não está guardado.');if(secondFlyer===info)secondFlyer=value;return value;}).finally(()=>{secondFlyerPDF=null;});
}
// Só o segundo folheto do servidor pode vir sem PDF; o espaço principal e o modo local já o trazem.
const flyerWithPDF=value=>value&&!value.blob&&contentClient.shared?loadSecondFlyer():Promise.resolve(value||baseDemo());
// O folheto que o painel resume, entre o espaço principal (saved) e o segundo (secondFlyer).
const shownFlyer=()=>currentFlyer([saved,secondFlyer],localDate().date);
const flyerState=value=>!value?'Sem publicação':leafletActive(value)?'Ativo':value.inicio>localDate().date?'Agendado':'Terminou';
const flyerBadge=()=>{const value=shownFlyer();return `<span class="badge ${value&&leafletActive(value)?'green':'neutral'}">${icon('clock')}${flyerState(value)}</span>`;};
const baseDemo=()=>baseFlyer.demo||baseFlyer;
const notice=text=>`<div class="local-note">${icon('shield')}<p>${text}</p></div>`;
function friendlyError(error,fallback){if(error?.name==='QuotaExceededError')return 'O navegador ficou sem espaço. Exporte os dados antes de libertar armazenamento.';if(error?.name==='SecurityError')return 'O armazenamento está bloqueado neste navegador. Verifique as permissões.';return error?.message||fallback;}
function toast(message,type='success'){
 document.querySelector('.toast')?.remove();const el=document.createElement('div');el.className=`toast ${type}`;el.setAttribute('role',type==='error'?'alert':'status');el.innerHTML=`${icon(type==='error'?'info':'check')}<span>${e(message)}</span><button aria-label="Fechar mensagem">${icon('close')}</button>`;document.body.append(el);el.querySelector('button').onclick=()=>el.remove();setTimeout(()=>el.remove(),6500);
}
function shell(){
 root.innerHTML=`<aside class="sidebar" aria-label="Menu do painel">
 <a class="panel-brand" href="/"><img src="/${e(cfg.marca.logo)}" alt="${e(cfg.marca.nome)}" width="512" height="186"></a>
 <span class="nav-label">GESTÃO</span>
 <nav>${navItems.filter(([id])=>id!=='specials'||contentClient.shared).map(([id,title,ic])=>`<button type="button" data-section="${id}"${id===active?' class="active" aria-current="page"':''}>${icon(ic)}<span>${title}</span>${id==='stores'?`<small>${stores.length}</small>`:''}</button>`).join('')}</nav>
 <div class="sidebar-bottom"><a class="back-site" href="/" target="_blank" rel="noopener">${icon('external')} Abrir o site</a><div class="sidebar-profile"><span>${icon('shield')}</span><div><b>${e(adminSession.email)}</b><small>Administrador</small></div></div><a class="back-site" href="/login/?action=change">Mudar palavra-passe</a><button type="button" class="panel-logout" id="panel-logout">${icon('external')} Terminar sessão</button></div>
 </aside><div class="workspace">
 <header class="topbar"><div class="topbar-left"><button class="mobile-toggle" aria-label="Abrir menu de gestão" aria-expanded="false">${icon('menu')}</button><div class="breadcrumb">Painel <span>/</span> <b id="breadcrumb">Visão geral</b></div></div><div class="topbar-right"><span class="save-status"><span class="dot"></span>${storageAvailable?'Dados disponíveis':'Armazenamento indisponível'}</span><a class="pbtn secondary compact" href="/" target="_blank" rel="noopener">Ver site ${icon('external')}</a></div></header>
 <main id="workspace" tabindex="-1"><div id="workspace-content"></div></main><footer class="workspace-footer"><span>Marco Horizonte · Gestão</span></footer></div>`;
 const syncSidebar=initMobileSidebar();
 mobileMenu=initMenu({button:document.querySelector('.mobile-toggle'),menu:root.querySelector('.sidebar'),labels:{open:'Abrir menu de gestão',close:'Fechar menu de gestão'},setOpen:open=>{root.classList.toggle('menu-open',open);syncSidebar();},signal:panelEvents.signal});
 root.removeAttribute('aria-busy');root.addEventListener('click',ev=>{const btn=ev.target.closest('[data-section]');if(btn)navigate(btn.dataset.section);else if(mobileMenu.isOpen()&&!ev.target.closest('.sidebar,.mobile-toggle'))mobileMenu.close();},{signal:panelEvents.signal});document.querySelector('#panel-logout').onclick=async event=>{const button=event.currentTarget;button.disabled=true;try{await logout();}catch(error){button.disabled=false;toast(error.message,'error');}};render();
}
function initMobileSidebar(){
 const sidebar=root.querySelector('.sidebar'),media=matchMedia('(max-width:760px)');
 const sync=()=>{const hidden=media.matches&&!root.classList.contains('menu-open');sidebar.inert=hidden;sidebar.setAttribute('aria-hidden',String(hidden));};
 const observer=new MutationObserver(sync);observer.observe(root,{attributes:true,attributeFilter:['class']});
 media.addEventListener('change',sync,{signal:panelEvents.signal});sync();
 panelEvents.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
 return sync;
}
function rememberDraft(){if(active==='flyer'&&document.querySelector('#title'))flyerDraft={title:document.querySelector('#title').value,start:document.querySelector('#start').value,end:document.querySelector('#end').value};if(active==='stores'&&document.querySelector('#store-form'))storeDrafts.set(selectedStore,[...document.querySelectorAll('#store-form input,#store-form textarea')].map(x=>({value:x.value,checked:x.checked})));}
function navigate(section){if(!titles[section])return;if(validating){toast('Aguarde um instante pela validação do PDF.','error');return;}rememberDraft();active=section;mobileMenu.close();root.querySelectorAll('nav [data-section]').forEach(b=>{b.classList.toggle('active',b.dataset.section===active);b.toggleAttribute('aria-current',b.dataset.section===active);if(b.dataset.section===active)b.setAttribute('aria-current','page');});document.querySelector('#breadcrumb').textContent=navItems.find(x=>x[0]===active)[1];render();if(innerWidth<=760)document.querySelector('#workspace').focus({preventScroll:true});else restoreFocus(null);window.scrollTo({top:0,behavior:'instant'});}
function storeHealth(store){
 const location=known(store.morada)&&!store.moradaPendente&&coordinates(store),contact=known(store.telefone)||known(store.email),schedule=Array.from({length:7},(_,day)=>Array.isArray(store.horario?.semana?.[day])).every(Boolean);
 return {location,contact,schedule,count:Number(location)+Number(contact)+Number(schedule)};
}
function render(){
 stopPanelMotion();stopPanelPreviews();closeViewer();
 const [title,subtitle]=titles[active],content=document.querySelector('#workspace-content');
 const action=active==='overview'?`<button class="pbtn" data-section="flyer">${icon('upload')} Atualizar folheto</button>`:active==='flyer'?flyerBadge():active==='stores'?`<span class="network-count">${icon('pin')}${stores.length} lojas na rede</span>`:'';
 content.innerHTML=`<div class="page-heading"><div><h1>${e(title)}</h1><p>${e(subtitle)}</p></div>${action?`<div class="heading-actions">${action}</div>`:""}</div><div id="section-content"></div>`;
 ({overview:renderOverview,flyer:renderFlyer,specials:()=>renderPublicationSlots(document.querySelector('#section-content'), [3, 4], 'Promoção'),stores:renderStores,settings:renderSettings,inbox:()=>renderCommunications(document.querySelector('#section-content'),'inbox',stores),newsletter:()=>renderCommunications(document.querySelector('#section-content'),'newsletter',stores)})[active]();
 enterPanelSection();
}
function renderOverview(){
 const flyer=shownFlyer();
 const health=stores.map(storeHealth),complete=health.filter(value=>value.count===3).length,pending=stores.filter(store=>!store.confirmada).length;
 document.querySelector('#section-content').innerHTML=`
 <section class="metrics" aria-label="Estado das lojas">
  <article class="metric"><span class="metric-icon">${icon('pin')}</span><div><span>Lojas</span><strong>${stores.length}</strong></div></article>
  <article class="metric"><span class="metric-icon">${icon('check')}</span><div><span>Dados completos</span><strong>${complete}<small>/ ${stores.length}</small></strong></div></article>
  <article class="metric"><span class="metric-icon">${icon('clock')}</span><div><span>Por confirmar</span><strong>${pending}</strong></div></article>
 </section>
 <div class="dashboard-grid">
  <section class="pcard flyer-summary"><div class="card-head"><h2>Folheto atual</h2><span class="badge ${flyer&&leafletActive(flyer)?'green':'neutral'}">${flyerState(flyer)}</span></div>
   <button class="summary-preview" id="overview-preview" aria-label="Pré-visualizar o folheto"><div class="pdf-cover" id="overview-cover"><span class="pdf-fallback">${icon('file')}<b>A carregar o PDF…</b></span></div><span class="preview-open">${icon('book')} Abrir PDF</span></button>
   <div class="summary-copy"><div><h3>${e(flyer?.titulo||baseDemo().titulo)}</h3><p>${flyer?`${dateFormat(flyer.inicio)} — ${dateFormat(flyer.fim)}`:'PDF de exemplo · sem validade comercial'}</p></div><button class="pbtn secondary" data-section="flyer">Editar ${icon('arrow')}</button></div>
  </section>
  <section class="pcard quick-actions"><div class="card-head"><h2>Ações rápidas</h2></div>
   ${[['inbox','Mensagens e candidaturas','Consultar pedidos e currículos','file'],['newsletter','Newsletter','Preparar uma campanha','book'],['stores','Lojas','Editar moradas, contactos e horários','pin'],['settings','Exportar conteúdos','Guardar uma cópia dos dados','download']].map(([section,title,description,glyph])=>`<button type="button" class="quick-action" data-section="${section}"><span class="quick-action-icon">${icon(glyph)}</span><span><b>${title}</b><small>${description}</small></span>${icon('arrow')}</button>`).join('')}
  </section>
 </div>`;
 document.querySelector('#overview-preview').onclick=async event=>{const button=event.currentTarget;try{const value=await flyerWithPDF(flyer);if(button.isConnected)await previewFlyer(value);}catch(error){if(!panelEvents.signal.aborted)toast(friendlyError(error,'Não foi possível abrir o PDF.'),'error');}};
 const cover=document.querySelector('#overview-cover');
 flyerWithPDF(flyer).then(value=>renderCover(value,cover)).catch(()=>{if(cover.isConnected)cover.innerHTML=coverFallback();});
}
function renderFlyer(){
 previewPage=1;
 document.querySelector('#section-content').innerHTML=`<div class="editor-layout"><form class="pcard flyer-form" id="flyer-form"><div class="card-head"><div><span class="eyebrow">01 / PREPARAR</span><h2>Atualizar folheto</h2><p class="card-description">PDF, título e validade.</p></div><span class="form-save-state" id="flyer-save-state">${saved?(contentClient.shared?'Guardado no servidor':'Guardado localmente'):'Por preparar'}</span></div><label class="dropzone" id="dropzone" tabindex="0"><input type="file" id="pdf" accept="application/pdf,.pdf"><span class="upload-icon">${icon('upload')}</span><b>Adicionar PDF</b><span>Arraste o ficheiro ou <strong>escolha no computador</strong></span><small>PDF até 30 MB · 40 páginas · sem palavra-passe</small></label><div class="selected-file" id="file-info">${fileInfo(saved)}</div><div class="field"><label for="title">Título do folheto <span>Obrigatório</span></label><input id="title" name="title" required maxlength="120" placeholder="Ex.: Boas escolhas para esta semana" value="${e(saved?.titulo||'O folheto da semana')}"></div><div class="date-heading"><span>Validade no site</span><button type="button" id="quick-dates" class="text-button">Próximos 7 dias ${icon('arrow')}</button></div><div class="field-pair"><div class="field"><label for="start">Começa em</label><input id="start" name="start" type="date" required value="${e(saved?.inicio||localDate().date)}"></div><div class="field"><label for="end">Termina em</label><input id="end" name="end" type="date" required value="${e(saved?.fim||'')}"></div></div><div class="form-hint">${icon('clock')}<span>O folheto aparece no site durante este período, no horário de Portugal.</span></div><div class="form-actions"><button class="pbtn" id="save-flyer" type="submit">${icon('check')}Guardar folheto</button><button class="pbtn secondary" id="preview" type="button">${icon('book')}Abrir PDF</button></div><p class="form-status" role="status" aria-live="polite" id="panel-status"></p><div class="scope-note">${icon('shield')}${contentClient.shared?'Guardado no servidor. Disponível no site durante a validade.':'Guardado neste navegador. Sem publicação remota.'}</div></form><aside class="flyer-preview-aside"><div class="pcard flyer-preview-card"><div class="card-head"><div><span class="eyebrow">02 / CONFERIR</span><h2>Pré-visualização</h2></div><span class="badge neutral">${icon('file')}PDF</span></div><div class="preview-stage"><div class="pdf-cover large" id="flyer-cover"><span class="pdf-fallback">${icon('book')}<b>A preparar o folheto…</b><small>O documento completo aparecerá aqui.</small></span></div></div><div class="preview-toolbar"><span id="preview-counter" aria-live="polite">A preparar a pré-visualização</span><div><button type="button" id="cover-prev" class="icon-btn" aria-label="Página anterior da pré-visualização" disabled>‹</button><button type="button" id="cover-next" class="icon-btn" aria-label="Página seguinte da pré-visualização" disabled>›</button></div></div><div class="preview-caption"><span class="eyebrow">NO SITE</span><b id="preview-title">${e(saved?.titulo||'O folheto da semana')}</b><p id="preview-date">${saved?`${dateFormat(saved.inicio)} — ${dateFormat(saved.fim)}`:'Defina as datas para o próximo folheto.'}</p></div><div class="preview-help"><span>${icon('info')}A proporção e o conteúdo do PDF são preservados.</span><button type="button" class="text-button" id="reset-flyer">${icon('refresh')}Retirar publicação</button></div><div id="flyer-reset-confirm"></div></div></aside></div>`;
 const section=document.querySelector('#section-content'),field=id=>section.querySelector(`#${id}`),isCurrent=()=>section.isConnected&&active==='flyer'&&!panelEvents.signal.aborted,status=text=>{if(isCurrent())field('panel-status').textContent=text;};
 const dirty=()=>{field('flyer-save-state').textContent='Alterações por guardar';field('flyer-save-state').classList.add('dirty');};
 field('quick-dates').onclick=()=>{field('start').value=localDate().date;const last=new Date(`${localDate().date}T12:00:00Z`);last.setUTCDate(last.getUTCDate()+6);field('end').value=last.toISOString().slice(0,10);field('end').dispatchEvent(new Event('input'));};
 field('cover-prev').onclick=()=>{previewPage=Math.max(1,previewPage-1);renderCover(candidate||baseDemo(),field('flyer-cover'),previewPage);};field('cover-next').onclick=()=>{previewPage++;renderCover(candidate||baseDemo(),field('flyer-cover'),previewPage);};
 if(flyerDraft){field('title').value=flyerDraft.title;field('start').value=flyerDraft.start;field('end').value=flyerDraft.end;if(flyerDraft.title!==(saved?.titulo||'O folheto da semana')||flyerDraft.start!==(saved?.inicio||localDate().date)||flyerDraft.end!==(saved?.fim||''))dirty();}if(candidate&&candidate!==saved)dirty();
 field('file-info').innerHTML=fileInfo(candidate);
 field('preview-title').textContent=field('title').value;
 if(field('start').value&&field('end').value)field('preview-date').textContent=`${dateFormat(field('start').value)} a ${dateFormat(field('end').value)}`;
 field('pdf').onchange=()=>field('pdf').files[0]&&acceptPDF(field('pdf').files[0]);
 const zone=field('dropzone');zone.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();field('pdf').click();}};['dragenter','dragover'].forEach(name=>zone.addEventListener(name,ev=>{ev.preventDefault();zone.classList.add('dragging');}));['dragleave','drop'].forEach(name=>zone.addEventListener(name,ev=>{ev.preventDefault();zone.classList.remove('dragging');}));zone.addEventListener('drop',ev=>{const file=ev.dataTransfer.files[0];if(file)acceptPDF(file);});
 async function acceptPDF(file){
  if(validating||savingFlyer)return;validating=true;validationController=new AbortController();field('save-flyer').disabled=true;status('A validar o PDF e a preparar a capa…');zone.classList.add('busy');
  try{const pages=await validatePDF(file,validationController.signal);if(!isCurrent())return;candidate={blob:file,nomeFicheiro:file.name,paginas:pages};previewPage=1;dirty();field('file-info').innerHTML=fileInfo(candidate);status(`${pages} ${pages===1?'página pronta':'páginas prontas'}. Defina a validade e guarde.`);await renderCover(candidate,field('flyer-cover'));}
  catch(err){if(!isCurrent())return;status(err.message||'Não foi possível validar o PDF.');toast(err.message||'Não foi possível validar o PDF.','error');field('pdf').value='';}
  finally{validating=false;validationController=null;if(isCurrent()){field('save-flyer').disabled=false;zone.classList.remove('busy');}}
 }
 function value(){if(validating)throw Error('Aguarde pela validação do PDF.');if(!candidate?.blob)throw Error('Escolha primeiro um PDF para o novo folheto.');const title=field('title').value.trim(),start=field('start').value,end=field('end').value;if(!title)throw Error('Indique um título para o folheto.');if(!validDate(start)||!validDate(end)||end<start)throw Error('O fim da validade deve ser igual ou posterior ao início.');return {...candidate,titulo:title,inicio:start,fim:end,exemplo:false,caminho:'local.pdf',updatedAt:new Date().toISOString()};}
 field('flyer-form').onsubmit=async ev=>{
  ev.preventDefault();if(savingFlyer)return;const opener=document.activeElement;
  try{const next=value();savingFlyer=true;field('save-flyer').disabled=true;const previous=candidate;const result=await contentClient.saveFlyer(next);saved=result;if(candidate===previous)candidate=result;flyerDraft=null;
   if(isCurrent()){document.querySelector('.heading-actions').innerHTML=flyerBadge();field('flyer-save-state').textContent=contentClient.shared?'Guardado no servidor':'Guardado localmente';field('flyer-save-state').classList.remove('dirty');status(contentClient.shared?'Folheto guardado no servidor. Está disponível no site durante a validade definida.':'Guardado neste navegador. Abra ou atualize o site para ver o folheto nas datas definidas.');}
   if(!panelEvents.signal.aborted)toast(contentClient.shared?'Folheto guardado no servidor.':'Folheto guardado neste navegador.');
  }catch(err){if(!panelEvents.signal.aborted){status(friendlyError(err,'Não foi possível guardar o folheto.'));toast(friendlyError(err,'Não foi possível guardar o folheto.'),'error');}}
  finally{savingFlyer=false;if(isCurrent()){field('save-flyer').disabled=false;restoreFocus(opener);}}
 };
 field('preview').onclick=()=>candidate?.blob?previewFlyer({...candidate,titulo:field('title').value.trim()||'Folheto em preparação',inicio:field('start').value,fim:field('end').value,exemplo:true},true):previewFlyer(baseDemo());
 ['title','start','end'].forEach(id=>field(id).addEventListener('input',()=>{dirty();field('preview-title').textContent=field('title').value||'O folheto da semana';field('preview-date').textContent=field('start').value&&field('end').value?`${dateFormat(field('start').value)} a ${dateFormat(field('end').value)}`:'Defina as datas de validade.';}));
 field('reset-flyer').onclick=()=>confirmInline(field('flyer-reset-confirm'),contentClient.shared?'Retirar este folheto do site?':'Remover o PDF local e voltar ao exemplo?',async()=>{await contentClient.resetFlyer();saved=candidate=null;flyerDraft=null;if(isCurrent()){stopPanelPreviews();renderFlyer();}toast('Publicação removida.');},'Confirmar retirada');renderCover(candidate||baseDemo(),field('flyer-cover'));
 if(contentClient.shared){
  const schedule=document.createElement('div');
  section.append(schedule);
  renderPublicationSlots(schedule,[2],'Segundo folheto');
 }
}
function renderPublicationSlots(container, ids, label){
 const description=ids.length===1
  ? 'Use este espaço para preparar o próximo folheto enquanto o outro está em vigor. Pode alternar entre os dois espaços.'
  : 'Use os dois espaços para preparar uma promoção seguinte. Escolha períodos sem sobreposição.';
 container.innerHTML=`<p class="local-note">${description}</p><div class="settings-grid">${ids.map((id,index)=>`
  <section class="pcard" data-publication-slot="${id}">
   <h2>${label}${ids.length>1?` ${index+1}`:''}</h2>
   <form>
    <div class="field"><label for="publication-title-${id}">Título</label><input id="publication-title-${id}" name="title" maxlength="120" required></div>
    <div class="field-pair">
     <div class="field"><label for="publication-start-${id}">Começa em</label><input id="publication-start-${id}" name="start" type="date" required></div>
     <div class="field"><label for="publication-end-${id}">Termina em</label><input id="publication-end-${id}" name="end" type="date" required></div>
    </div>
    <div class="field"><label for="publication-file-${id}">PDF (até 30 MB, 40 páginas)</label><input id="publication-file-${id}" type="file" name="pdf" accept="application/pdf,.pdf"></div>
    <div class="form-actions"><button class="pbtn" type="submit">Guardar</button>
     <button class="pbtn secondary" type="button" data-preview>Abrir PDF</button>
     <button class="text-button" type="button" data-remove>Retirar publicação</button>
    </div>
    <p class="form-status" role="status"></p><div data-confirm></div>
   </form>
  </section>`).join('')}</div>`;
 for(const id of ids) bindPublicationSlot(container.querySelector(`[data-publication-slot="${id}"]`),id);
}

async function bindPublicationSlot(card,id){
 const form=card.querySelector('form'),fields=form.elements;
 const status=card.querySelector('[role="status"]');
 const remove=card.querySelector('[data-remove]'),preview=card.querySelector('[data-preview]');
 let savedPublication=null,selected=null;
 const busy=value=>{
  for(const field of fields) field.disabled=value;
  if(!value){remove.disabled=!savedPublication;preview.disabled=!selected;}
 };
 const fill=value=>{
  savedPublication=selected=value;
  if(id===2){
   secondFlyer=value;
   if(active==='flyer'&&card.isConnected)document.querySelector('.heading-actions').innerHTML=flyerBadge();
  }
  form.reset();
  fields.title.value=value?.titulo||'';
  fields.start.value=value?.inicio||localDate().date;
  fields.end.value=value?.fim||'';
  status.textContent=value
   ? `${leafletActive(value)?'Em vigor':value.inicio>localDate().date?'Agendada':'Terminada'} · ${value.nomeFicheiro}`
   : 'Sem publicação.';
 };
 busy(true);
 try{fill(await contentClient.readFlyer(id));}
 catch(error){status.textContent=error.message;return;}
 finally{busy(false);}
 fields.pdf.onchange=async()=>{
  if(validating){fields.pdf.value='';status.textContent='Aguarde pela validação do outro PDF.';return;}
  const file=fields.pdf.files[0];
  if(!file){selected=savedPublication;busy(false);return;}
  const controller=validationController=new AbortController();
  validating=true;busy(true);
  try{
   const pages=await validatePDF(file,controller.signal);
   selected={blob:file,nomeFicheiro:file.name,paginas:pages};
   status.textContent=`${file.name} · ${pages} pág.`;
  }catch(error){selected=savedPublication;fields.pdf.value='';status.textContent=error.message;}
  finally{validating=false;validationController=null;busy(false);}
 };
 preview.onclick=()=>previewFlyer({...selected,titulo:fields.title.value.trim(),inicio:fields.start.value,fim:fields.end.value,exemplo:true},true);
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!selected){status.textContent='Escolha um PDF.';return;}
  const next={...selected,titulo:fields.title.value.trim(),inicio:fields.start.value,fim:fields.end.value};
  busy(true);
  try{fill(await contentClient.saveFlyer(next,id));toast('Publicação guardada.');}
  catch(error){status.textContent=error.message;}
  finally{busy(false);}
 };
 remove.onclick=()=>confirmInline(card.querySelector('[data-confirm]'),'Retirar esta publicação?',async()=>{
  busy(true);
  try{await contentClient.resetFlyer(id);fill(null);toast('Publicação removida.');}
  finally{busy(false);}
 },'Confirmar retirada');
}
function fileInfo(value){return value?.blob?`${icon('file')}<span><b>${e(value.nomeFicheiro)}</b><small>${readableSize(value.blob.size)}${value.paginas?` · ${value.paginas} páginas`:''}</small></span><span class="file-check">${icon('check')}</span>`:`${icon('info')}<span>Ainda não foi carregado um PDF.</span>`;}
const coverFallback=()=>`<span class="pdf-fallback">${icon('file')}<b>Pré-visualização indisponível</b><small>Pode abrir o PDF completo em «Abrir PDF».</small></span>`;
async function renderCover(value,target,pageNumber=1){
 return renderPanelCover(value,target,pageNumber,{
  fallbackHTML:coverFallback(),
  onPage:entry=>{if(target.id!=='flyer-cover')return;previewPage=entry.page;const counter=document.querySelector('#preview-counter');if(counter)counter.textContent=`Página ${entry.page} de ${entry.numPages}`;const prev=document.querySelector('#cover-prev'),next=document.querySelector('#cover-next');if(prev)prev.disabled=entry.page<=1;if(next)next.disabled=entry.page>=entry.numPages;},
  onError:()=>{const counter=document.querySelector('#preview-counter');if(counter&&target.id==='flyer-cover')counter.textContent='Abra o PDF para consultar o documento.';}
 });
}
async function previewFlyer(value,draft=false){try{const text=draft?{...cfg.textos,ui:{...cfg.textos.ui,demo:'Pré-visualização · folheto em preparação'}}:cfg.textos;await openViewer(value,text,icon);}catch{toast('Não foi possível abrir a pré-visualização. Tente novamente.','error');}}
function renderStores(){
 selectedStore ||= stores[0]?.id;const edited=contentClient.readContent().stores;
 document.querySelector('#section-content').innerHTML=`${notice(contentClient.shared?'As alterações guardadas ficam visíveis no site.':'As alterações ficam guardadas neste navegador.')}<div class="stores-editor-layout"><aside class="pcard store-selector"><div class="selector-heading"><h2>Lojas</h2><span class="badge neutral">${stores.length} lojas</span></div><label class="store-search">${icon('search')}<input type="search" id="store-search" placeholder="Encontrar uma loja" aria-label="Encontrar uma loja"></label><div id="store-options">${stores.map(s=>`<button class="store-option ${s.id===selectedStore?'selected':''}" data-store="${e(s.id)}"><span class="option-pin">${icon('pin')}</span><span><b>${e(s.nome)}</b><small>${Object.hasOwn(edited,s.id)?(contentClient.shared?'Editada no servidor':'Editada neste navegador'):s.confirmada?'Informação confirmada':'Informação por confirmar'}</small></span>${icon('arrow')}</button>`).join('')}</div><p class="selector-note">Selecione uma loja para editar a sua informação.</p></aside><div id="store-editor"></div></div>`;
 document.querySelectorAll('[data-store]').forEach(b=>b.onclick=()=>{rememberDraft();selectedStore=b.dataset.store;document.querySelectorAll('[data-store]').forEach(x=>x.classList.toggle('selected',x.dataset.store===selectedStore));renderStoreEditor();});document.querySelector('#store-search').oninput=ev=>{const q=ev.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();let count=0;document.querySelectorAll('[data-store]').forEach(b=>{const match=b.textContent.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(q);b.hidden=!match;if(match)count++;});document.querySelector('.selector-note').textContent=count?'Selecione uma loja para editar a sua informação.':'Não encontrámos lojas com esse nome.';};renderStoreEditor();
}
function renderStoreEditor(){
 const s=stores.find(x=>x.id===selectedStore);if(!s)return;const value=key=>known(s[key])?s[key]:'';
 document.querySelector('#store-editor').innerHTML=`<form class="pcard store-form" id="store-form"><div class="card-head"><div><span class="eyebrow">INFORMAÇÃO DA LOJA</span><h2>${e(s.nome)}</h2></div><a class="pbtn secondary compact" href="/?loja=${e(s.slug)}" target="_blank" rel="noopener">Ver loja ${icon('external')}</a></div><div class="form-section"><h3>${icon('pin')} Localização</h3><div class="field"><label for="store-name">Nome da loja</label><input id="store-name" required maxlength="100" value="${e(s.nome)}"></div><div class="field"><label for="store-address">Morada completa</label><input id="store-address" required maxlength="240" placeholder="Rua, número, código postal e localidade" value="${e(value('morada'))}"><small>Inclua o código postal e a localidade para facilitar a visita.</small></div><div class="field-pair"><div class="field"><label for="store-lat">Latitude</label><input id="store-lat" type="number" step="any" min="-90" max="90" required value="${e(s.coordenadas?.lat??'')}"></div><div class="field"><label for="store-lng">Longitude</label><input id="store-lng" type="number" step="any" min="-180" max="180" required value="${e(s.coordenadas?.lng??'')}"></div></div><a id="verify-pin" class="text-button" href="https://www.google.com/maps/search/?api=1&query=${e(s.coordenadas?.lat)},${e(s.coordenadas?.lng)}" target="_blank" rel="noopener">${icon('external')} Conferir esta localização no mapa</a></div><div class="form-section"><h3>${icon('info')} Contactos e serviços</h3><div class="field-pair"><div class="field"><label for="store-phone">Telefone</label><input id="store-phone" type="tel" maxlength="30" placeholder="Ex.: 255 000 000" value="${e(value('telefone'))}"></div><div class="field"><label for="store-email">E-mail</label><input id="store-email" type="email" maxlength="150" placeholder="Ex.: loja@marcohorizonte.pt" value="${e(value('email'))}"></div></div><div class="field"><label for="store-description">Descrição</label><textarea id="store-description" rows="3" maxlength="600">${e(s.descricao)}</textarea></div><div class="field"><label>Serviços disponíveis</label><div class="service-options">${cfg.servicosCatalogo.map(item=>`<label class="service-check"><input type="checkbox" name="service" value="${e(item.id)}" ${s.servicos.includes(item.id)?'checked':''}><span>${e(item.nome)}</span></label>`).join('')}</div><small>Selecione apenas os serviços que confirmou nesta loja.</small></div></div><div class="form-section"><h3>${icon('clock')} Horários</h3><p class="field-note">Pode definir dois períodos por dia. O segundo é opcional. Deixe ambos vazios se estiverem por confirmar. Ative o interruptor nos dias em que a loja está encerrada.</p><div class="schedule-head"><span>Dia</span><span>1.º período</span><span>2.º período</span><span>Encerrada</span></div><div class="schedule-rows">${days.map(([day,name])=>{const slots=s.horario?.semana?.[day],closed=Array.isArray(slots)&&!slots.length;return `<div class="schedule-row ${closed?'is-closed':''}" data-day="${day}"><b>${name}</b><div class="time-pair"><input type="time" data-slot="0" data-part="0" aria-label="${name}: primeira abertura" value="${e(slots?.[0]?.[0]||'')}" ${closed?'disabled':''}><span>–</span><input type="time" data-slot="0" data-part="1" aria-label="${name}: primeiro fecho" value="${e(slots?.[0]?.[1]||'')}" ${closed?'disabled':''}></div><div class="time-pair"><input type="time" data-slot="1" data-part="0" aria-label="${name}: segunda abertura" value="${e(slots?.[1]?.[0]||'')}" ${closed?'disabled':''}><span>–</span><input type="time" data-slot="1" data-part="1" aria-label="${name}: segundo fecho" value="${e(slots?.[1]?.[1]||'')}" ${closed?'disabled':''}></div><label class="closed-toggle"><input type="checkbox" class="day-closed" aria-label="${name}: loja encerrada" ${closed?'checked':''}><span></span></label></div>`;}).join('')}</div><div class="confirm-data"><label><input type="checkbox" id="store-confirmed" ${s.confirmada?'checked':''}><span><b>Confirmei os dados desta loja</b><small>Assinale depois de verificar a morada, os contactos e os horários.</small></span></label></div></div><div class="form-actions"><button type="submit" class="pbtn" id="save-store">${icon('check')} Guardar alterações</button><button type="button" class="pbtn secondary" id="reset-store" title="Repor os dados originais desta loja">Repor dados</button></div><p id="store-status" class="form-status" role="status" aria-live="polite"></p><div id="store-reset-confirm"></div></form>`;
 const draft=storeDrafts.get(selectedStore),draftInputs=[...document.querySelectorAll('#store-form input,#store-form textarea')];document.querySelector('#store-form').dataset.dirty=String(!!draft&&draftInputs.some((x,i)=>draft[i]&&(draft[i].value!==x.value||draft[i].checked!==x.checked)));if(draft)draftInputs.forEach((x,i)=>{if(draft[i]){x.value=draft[i].value;x.checked=draft[i].checked;}});
 const field=id=>document.getElementById(id);['store-lat','store-lng'].forEach(id=>field(id).oninput=()=>{field('verify-pin').href=`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${field('store-lat').value},${field('store-lng').value}`)}`;});document.querySelectorAll('.day-closed').forEach(b=>b.onchange=()=>{const row=b.closest('.schedule-row');row.classList.toggle('is-closed',b.checked);row.querySelectorAll('input[type=time]').forEach(x=>x.disabled=b.checked);});document.querySelectorAll('.day-closed').forEach(b=>b.onchange());field('store-lat').oninput();
 const form=field('store-form');let saving=false;
 field('store-form').onsubmit=async ev=>{ev.preventDefault();if(saving)return;const opener=document.activeElement;try{
  const lat=Number(field('store-lat').value),lng=Number(field('store-lng').value);if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw Error('Indique coordenadas válidas.');
  const week={};document.querySelectorAll('.schedule-row').forEach(row=>{const day=row.dataset.day;if(row.querySelector('.day-closed').checked){week[day]=[];return;}const slots=[];[0,1].forEach(slot=>{const a=row.querySelector(`[data-slot="${slot}"][data-part="0"]`).value,b=row.querySelector(`[data-slot="${slot}"][data-part="1"]`).value;if(!!a!==!!b)throw Error(`Complete a abertura e o fecho de ${days.find(x=>x[0]===day)[1].toLowerCase()}.`);if(a===b&&a)throw Error('A abertura e o fecho devem ter horas diferentes.');if(a&&b){if(slots.length){const previous=slots[0];if(previous[1]<=previous[0]||a<previous[1]||b<=a)throw Error('Os dois períodos do mesmo dia não podem sobrepor-se.');}slots.push([a,b]);}});week[day]=slots.length?slots:null;});
  const next={...s,nome:field('store-name').value.trim(),morada:field('store-address').value.trim(),coordenadas:{lat,lng},telefone:field('store-phone').value.trim(),email:field('store-email').value.trim(),descricao:field('store-description').value.trim(),servicos:[...document.querySelectorAll('[name=service]:checked')].map(x=>x.value),confirmada:field('store-confirmed').checked,horario:{...s.horario,fuso:'Europe/Lisbon',semana:week},mapsUrl:`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,mapsPesquisa:`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,coordenadasFonte:contentClient.shared?'Coordenadas editadas no painel de gestão':'Coordenadas editadas no painel local',verificadoEm:localDate().date,notaDados:field('store-confirmed').checked?'Dados revistos no painel de gestão. Confirme eventuais alterações em feriados.':'Dados editados no painel de gestão; informação sujeita a confirmação.'};
  next.moradaPendente=next.confirmada||next.morada!==s.morada?'':(s.moradaPendente||'');
  if(!next.nome||!next.morada)throw Error('Preencha o nome e a morada da loja.');if(known(next.telefone)&&(!/^[+()\d\s.-]+$/.test(next.telefone)||next.telefone.replace(/\D/g,'').length<9||next.telefone.replace(/\D/g,'').length>15))throw Error('Indique um telefone válido, com 9 a 15 algarismos.');saving=true;form.querySelector('[type=submit]').disabled=true;await contentClient.saveStore(next);storeDrafts.delete(s.id);stores=await contentClient.loadStores();if(form.isConnected){renderStores();restoreFocus(opener);}toast(`${next.nome}: ${contentClient.shared?'alterações guardadas no servidor.':'alterações guardadas neste navegador.'}`);
 }catch(err){if(form.isConnected){if(/períodos|abertura|fecho/.test(err.message||''))form.selectPane?.(2);field('store-status').textContent=friendlyError(err,'Não foi possível guardar. Verifique o armazenamento.');}if(!panelEvents.signal.aborted)toast(friendlyError(err,'Não foi possível guardar a loja.'),'error');}finally{saving=false;if(form.isConnected){form.querySelector('[type=submit]').disabled=false;restoreFocus(opener);}}};
 enhanceStoreEditor(s);
 field('reset-store').onclick=()=>confirmInline(field('store-reset-confirm'),`Repor os dados originais de ${s.nome}?`,async()=>{await contentClient.removeStore(s.id);storeDrafts.delete(s.id);stores=await contentClient.loadStores();if(form.isConnected)renderStores();toast('Dados originais desta loja repostos.');});
 playPanelEntry(field('store-form'),0,{distance:5,duration:180});
}
function enhanceStoreEditor(store){
 const form=document.querySelector('#store-form'),sections=[...form.querySelectorAll('.form-section')],names=[['Localização','pin'],['Contactos e serviços','info'],['Horários','clock']];
 const tabs=document.createElement('div');tabs.className='editor-tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Informação da loja');tabs.innerHTML=names.map(([name,ic],i)=>`<button type="button" role="tab" id="store-tab-${i}" aria-controls="store-pane-${i}" data-store-tab="${i}">${icon(ic)}${name}</button>`).join('');sections[0].before(tabs);
 const confirmation=form.querySelector('.confirm-data');form.querySelector('.form-actions').before(confirmation);
 sections.forEach((section,i)=>{section.id=`store-pane-${i}`;section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby',`store-tab-${i}`);});
 const selectTab=index=>{storeTabs.set(store.id,index);sections.forEach((section,i)=>section.hidden=i!==index);tabs.querySelectorAll('button').forEach((button,i)=>{button.classList.toggle('active',i===index);button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});playPanelEntry(sections[index],0,{distance:4,duration:160});};
 tabs.querySelectorAll('button').forEach((button,i)=>{button.onclick=()=>selectTab(i);button.onkeydown=ev=>{if(ev.key==='ArrowRight'||ev.key==='ArrowLeft'){ev.preventDefault();const next=(i+(ev.key==='ArrowRight'?1:2))%3;selectTab(next);tabs.querySelectorAll('button')[next].focus();}};});selectTab(storeTabs.get(store.id)||0);form.selectPane=selectTab;
 const health=storeHealth(store),status=document.createElement('div');status.className='store-editor-status';status.innerHTML=`<span class="badge ${store.confirmada?'green':'neutral'}">${store.confirmada?'Dados confirmados':'Dados por confirmar'}</span><span>${health.count} de 3 grupos preenchidos</span><span class="form-save-state" id="store-save-state">${Object.hasOwn(contentClient.readContent().stores,store.id)?(contentClient.shared?'Guardado no servidor':'Guardado localmente'):'Dados de origem'}</span>`;tabs.before(status);if(form.dataset.dirty==='true'){status.querySelector('.form-save-state').textContent='Alterações por guardar';status.querySelector('.form-save-state').classList.add('dirty');}
 form.noValidate=true;form.addEventListener('submit',ev=>{const invalid=[...form.querySelectorAll('input,textarea')].find(input=>!input.disabled&&!input.checkValidity());if(invalid){ev.preventDefault();ev.stopImmediatePropagation();const section=invalid.closest('.form-section');if(section)selectTab(sections.indexOf(section));invalid.reportValidity();}},true);
 form.addEventListener('input',()=>{const state=document.querySelector('#store-save-state');state.textContent='Alterações por guardar';state.classList.add('dirty');});
 const actions=form.querySelector('.form-actions');actions.classList.add('store-save-bar');const note=document.createElement('span');note.className='save-bar-note';note.innerHTML=`${icon('shield')}${contentClient.shared?'Guardado no servidor':'Guardado neste navegador'}`;actions.append(note);form.addEventListener('focusin',ev=>{if(innerWidth>760||!ev.target.matches('input:not([type=checkbox]),textarea'))return;requestAnimationFrame(()=>{if(!form.isConnected)return;const field=ev.target.getBoundingClientRect(),bar=actions.getBoundingClientRect();if(field.bottom>bar.top-16&&field.top<bar.bottom)ev.target.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});});});
 if(store.moradaPendente){const pending=document.createElement('div');pending.className='address-warning';pending.innerHTML=`${icon('info')}<p><b>Atenção a esta morada</b><span>${e(store.moradaPendente)}</span></p>`;sections[0].querySelector('h3').after(pending);}
 const copy=document.createElement('button');copy.type='button';copy.className='text-button schedule-copy';copy.textContent='Copiar segunda-feira para terça a sexta';copy.onclick=()=>{const monday=form.querySelector('[data-day="1"]');['2','3','4','5'].forEach(day=>{const row=form.querySelector(`[data-day="${day}"]`);row.querySelectorAll('input[type=time]').forEach((input,i)=>input.value=monday.querySelectorAll('input[type=time]')[i].value);row.querySelector('.day-closed').checked=monday.querySelector('.day-closed').checked;row.querySelector('.day-closed').onchange();});form.dispatchEvent(new Event('input',{bubbles:true}));toast('Horário de segunda-feira copiado para os dias úteis.');};sections[2].querySelector('.field-note').after(copy);
}
function renderSettings(){
 const flyer=shownFlyer();
 const summary=contentClient.summary(),last=summary.updatedAt?new Intl.DateTimeFormat('pt-PT',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Lisbon'}).format(new Date(summary.updatedAt)):'Ainda sem alterações nas lojas';
 document.querySelector('#section-content').innerHTML=`<div class="settings-grid"><section class="pcard export-card"><div class="card-head"><div><h2>Exportar conteúdos</h2></div><span class="metric-icon blue">${icon('download')}</span></div><p class="card-description">Exporte os dados completos da rede, com todas as alterações ${contentClient.shared?'guardadas no servidor':'guardadas neste navegador'}.</p><div class="settings-stats"><div><strong>${stores.length}</strong><span>lojas no ficheiro</span></div><div><strong>${summary.editedStores}</strong><span>lojas editadas</span></div></div><div class="download-item"><span class="download-file-icon">${icon('pin')}</span><div><h3>Dados das lojas</h3><p>Moradas, contactos, serviços e horários · JSON</p></div><button class="pbtn" id="export-data">${icon('download')}Exportar</button></div><div class="download-item"><span class="download-file-icon orange">${icon('book')}</span><div><h3>Folheto guardado</h3><p>${flyer?`${e(flyer.nomeFicheiro)} · ${readableSize(flyer.blob?.size??flyer.tamanho)}`:'Guarde primeiro o seu PDF no painel.'}</p></div><button class="pbtn secondary" id="download-flyer" ${!flyer?'disabled':''}>${icon('download')}PDF</button></div><div class="settings-meta"><span>Última edição das lojas</span><b>${e(last)}</b></div></section><section class="pcard environment-card"><div class="card-head"><h2>Armazenamento</h2>${icon('shield')}</div><div class="environment-status"><span class="dot"></span><div><b>${storageAvailable?'Disponível':'Indisponível'}</b><p>${contentClient.shared?'Conteúdos guardados no servidor.':storageAvailable?'Conteúdos guardados neste navegador.':'Verifique as permissões e o espaço disponível.'}</p></div></div><p class="card-description">${contentClient.shared?'As alterações guardadas ficam disponíveis no site. Atualize a página para as consultar.':'Abra o site neste navegador e endereço para consultar as alterações.'}</p><p class="settings-access-note">${icon('shield')} Acesso protegido por sessão.</p></section><section class="pcard reset-card"><div><h2>${contentClient.shared?'Repor conteúdos do servidor':'Repor a demonstração'}</h2><p>${contentClient.shared?'Remove as alterações das lojas e retira do site todos os folhetos e promoções especiais, incluindo os agendados.':'Remove apenas as alterações locais e o PDF guardado. O site volta a usar os dados originais e o folheto de exemplo.'}</p></div><button class="pbtn secondary danger" id="reset-all">${icon('refresh')}${contentClient.shared?'Repor dados do servidor':'Repor dados locais'}</button><div id="reset-all-confirm"></div></section></div>`;
 document.querySelector('#export-data').onclick=()=>download(new Blob([JSON.stringify(stores,null,2)],{type:'application/json'}),`marco-horizonte-lojas-${localDate().date}.json`);document.querySelector('#download-flyer').onclick=async event=>{const button=event.currentTarget;button.disabled=true;try{const value=await flyerWithPDF(flyer);if(value.blob)download(value.blob,value.nomeFicheiro||'folheto-marco-horizonte.pdf');}catch(error){if(!panelEvents.signal.aborted)toast(friendlyError(error,'Não foi possível descarregar o PDF.'),'error');}finally{button.disabled=false;}};document.querySelector('#reset-all').onclick=()=>confirmInline(document.querySelector('#reset-all-confirm'),contentClient.shared?'Repor as lojas e retirar todos os folhetos e promoções especiais? Exporte primeiro se quiser guardar uma cópia.':'Repor as lojas e o folheto? Exporte primeiro se quiser guardar uma cópia.',async()=>{await contentClient.resetAll();saved=candidate=secondFlyer=null;flyerDraft=null;storeDrafts.clear();storeTabs.clear();stores=await contentClient.loadStores();if(document.querySelector('#reset-all-confirm'))renderSettings();toast('Dados originais repostos.');});
 void renderStorageActions();
}
async function renderStorageActions(){
 const grid=document.querySelector('.settings-grid');if(!grid)return;
 if(contentClient.shared){
  const card=document.createElement('section');card.className='pcard';card.innerHTML=`<div class="card-head"><h2>Importar o trabalho deste navegador</h2></div><p>Reveja as lojas editadas e o PDF local antes de substituir os conteúdos do servidor. A cópia neste navegador será conservada.</p><button type="button" class="pbtn secondary" id="prepare-import">Rever importação</button><div id="import-confirm"></div>`;grid.append(card);
  const button=card.querySelector('#prepare-import');button.onclick=async()=>{
   button.disabled=true;
   try{const value=await contentClient.prepareLocalImport();if(!button.isConnected)return;if(!value.stores.length&&!value.flyer)throw Error('Este navegador não tem lojas editadas nem um folheto local para importar.');
    const names=value.stores.map(store=>store.nome).join(', ')||'nenhuma loja editada';
    const pdf=value.flyer?`PDF «${value.flyer.titulo}» (${readableSize(value.flyer.blob.size)})`:'sem PDF local (o folheto do primeiro espaço será retirado do site)';
    confirmInline(card.querySelector('#import-confirm'),`Importar ${value.stores.length} lojas: ${names}; ${pdf}. Esta operação substitui as alterações e o folheto guardados no servidor. Os dados deste navegador serão conservados.`,async()=>{
     await contentClient.importLocal(value);stores=await contentClient.loadStores();saved=candidate=await contentClient.readFlyer();flyerDraft=null;storeDrafts.clear();if(card.isConnected)renderSettings();toast('Conteúdos importados para o servidor. A cópia local foi conservada.');
    },'Importar para o servidor');
   }catch(error){if(button.isConnected)toast(friendlyError(error,'Não foi possível preparar a importação.'),'error');}
   finally{if(button.isConnected)button.disabled=false;}
  };return;
 }
 const diagnostics=getContentDiagnostics();let raw;
 try{raw=await readStoredFlyer();}catch(error){if(!flyerStorageError)flyerStorageError=error.message;}
 if(!grid.isConnected||(!diagnostics.message&&!flyerStorageError))return;
 const card=document.createElement('section');card.className='pcard';card.innerHTML=`<div class="card-head"><h2>Recuperar dados locais</h2></div><p>${e([diagnostics.message,flyerStorageError].filter(Boolean).join(' '))}</p><p>Os dados guardados foram conservados. Descarregue uma cópia antes de os repor.</p>${diagnostics.raw!==null?'<button type="button" class="pbtn secondary" data-recover="stores">Copiar dados originais das lojas</button>':''}${raw?.blob instanceof Blob?'<button type="button" class="pbtn secondary" data-recover="pdf">Descarregar PDF original</button>':''}`;grid.append(card);
 card.querySelector('[data-recover="stores"]')?.addEventListener('click',()=>download(new Blob([diagnostics.raw],{type:'application/json'}),'marco-horizonte-recuperacao-local.json'));
 card.querySelector('[data-recover="pdf"]')?.addEventListener('click',()=>download(raw.blob,raw.nomeFicheiro||'folheto-recuperado.pdf'));
}
// Depois de uma ação que volta a desenhar o painel, o foco do teclado não pode ficar perdido no body:
// volta ao elemento de onde partiu, ao seu equivalente no novo desenho (mesmo id) ou ao conteúdo.
function restoreFocus(opener){const current=document.activeElement;if(current&&current!==document.body&&current.isConnected)return;const target=[opener,opener?.id&&document.querySelector(`#${opener.id}`),document.querySelector('#workspace')].find(item=>item?.isConnected&&!item.disabled);target?.focus({preventScroll:true});}
function confirmInline(target,message,callback,label='Confirmar reposição'){const opener=document.activeElement;target.innerHTML=`<div class="inline-confirm"><p>${e(message)}</p><div><button type="button" class="pbtn danger">${e(label)}</button><button type="button" class="pbtn secondary">Cancelar</button></div></div>`;const [yes,no]=target.querySelectorAll('button');yes.onclick=async()=>{yes.disabled=true;try{await callback();if(yes.isConnected)target.replaceChildren();restoreFocus(opener);}catch(error){if(!panelEvents.signal.aborted)toast(friendlyError(error,'Não foi possível concluir a operação.'),'error');if(yes.isConnected){yes.disabled=false;yes.focus();}}};no.onclick=()=>{target.replaceChildren();restoreFocus(opener);};yes.focus();}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Ficheiro preparado para descarregar.');}
function closePanelAccess(error){
 stopPanelWork();root.classList.remove('menu-open');root.innerHTML=`<div class="panel-error">${icon('shield')}<h1>Não foi possível verificar o acesso.</h1><p>${e(error.message||'Tente novamente daqui a pouco.')}</p><a class="pbtn" href="/painel/">Tentar novamente</a><a class="pbtn secondary" href="/">Voltar ao site</a></div>`;root.removeAttribute('aria-busy');
}
try{
 adminSession=await requireSession();
 const results=await Promise.all(['config','lojas','folheto'].map(async name=>{const res=await fetch(`/data/${name}.json`,{cache:'no-store'});if(!res.ok)throw Error();return res.json();}));[cfg,baseStores,baseFlyer]=results;contentClient=createContentClient(adminSession.contentMode,baseStores,{signal:panelEvents.signal});stores=await contentClient.loadStores();
 try{saved=await contentClient.readFlyer();}catch(error){if(contentClient.shared)throw error;storageAvailable=false;saved=null;flyerStorageError=error.message;}candidate=saved;
 let secondFlyerError=false;if(contentClient.shared){try{secondFlyer=await contentClient.readFlyerInfo(2);}catch(error){if(error.status===401)throw error;secondFlyerError=true;}}
 if(!contentClient.shared){try{const key='mh-panel-storage-check';localStorage.setItem(key,'1');localStorage.removeItem(key);}catch{storageAvailable=false;}}
 shell();if(secondFlyerError)toast('Não foi possível ler o segundo folheto. Atualize a página para tentar novamente.','error');stopSessionMonitor=monitorSession(adminSession,closePanelAccess);window.addEventListener('storage',async event=>{if(!contentClient.shared&&event.key==='marco-horizonte-content-v1'&&document.querySelector('#workspace-content')){stores=await contentClient.loadStores();if(active==='overview')render();}},{signal:panelEvents.signal});const diagnostics=getContentDiagnostics();if(!contentClient.shared&&(diagnostics.message||flyerStorageError))toast([diagnostics.message,flyerStorageError].filter(Boolean).join(' '),'error');
}catch(error){if(error.status===401){root.replaceChildren();goToLogin();}else if(!adminSession){closePanelAccess(error);}else{root.innerHTML=`<div class="panel-error">${icon('info')}<h1>Não foi possível abrir o painel.</h1><p>Verifique a ligação e os ficheiros de dados. Pode tentar atualizar a página.</p><a class="pbtn" href="/">Voltar ao site</a></div>`;root.removeAttribute('aria-busy');console.error(error);}}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const utilities=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('public/js/utils.js','utf8')).toString('base64'));
const nearestSource=fs.readFileSync('public/js/nearest.js','utf8').replace(/^import .*\n/m,'');
const {distanceKm}=await import('data:text/javascript;base64,'+Buffer.from(nearestSource).toString('base64'));
const stores=JSON.parse(fs.readFileSync('conteudo/base/lojas.json'));
const config=JSON.parse(fs.readFileSync('conteudo/base/config.json'));
const elements=new Map();
function fixture(){
 const listeners=new Map(),classes=new Set();
 return {innerHTML:'',textContent:'',hidden:false,dataset:{},attributes:{},listeners,
  classList:{toggle(name,enabled){if(enabled)classes.add(name);else classes.delete(name);},contains:name=>classes.has(name)},
  setAttribute(name,value){this.attributes[name]=value;},scrollIntoView(options){this.scrolled=true;this.scrollOptions=options;},
  addEventListener(name,callback,options={}){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(callback);options.signal?.addEventListener('abort',()=>listeners.get(name).delete(callback),{once:true});},
  dispatch(name,event={}){for(const callback of [...(listeners.get(name)||[])])callback(event);},
  contains(node){return node===this||node?.card===this;},closest(){return this.card||null;}
 };
}
const element=selector=>{if(!elements.has(selector))elements.set(selector,fixture());return elements.get(selector);};
let cards=[];
const rebuildCards=ids=>{cards=Array.from(ids,id=>Object.assign(fixture(),{dataset:{store:id},closest(){return this;}}));};
element('.explorer-results').contains=node=>cards.includes(node)||cards.includes(node?.card);
const mapCalls=[],mapActions=[];
let onSelect,clearCount=0;
function markerFixture(){
 const markerElement=fixture(),events=new Map();
 return {events,getElement:()=>markerElement,setZIndexOffset(value){this.zIndex=value;},
  on(name,callback){if(!events.has(name))events.set(name,new Set());events.get(name).add(callback);return this;},
  emit(name,event={}){for(const callback of [...(events.get(name)||[])])callback(event);},
  getLatLng:()=>({lat:41,lng:-8}),openPopup(){mapActions.push('popup');}
 };
}
const markers=stores.map(markerFixture);
const context=vm.createContext({
 document:{querySelector:selector=>selector==='.explorer-map.map-expanded'?(context.expandedMap?element(selector):null):element(selector),querySelectorAll:selector=>selector==='.explorer-store[data-store]'?cards:[]},
 location:{search:'',href:'http://localhost/'},localStorage:{getItem:()=>null},URLSearchParams,AbortController,
 createFavorites:()=>({has:()=>false}), createStoreMap:()=>({}),
 storeDirections:store=>`https://www.google.com/maps/dir/?api=1&destination=${store.coordenadas.lat},${store.coordenadas.lng}`,
 storeAddress:store=>utilities.known(store.morada)?store.morada:'Morada postal por confirmar.',photoMarkup:()=>'<span class="store-thumbnail"></span>',
 icon:name=>`<svg data-icon="${name}"></svg>`,
 e:utilities.esc,known:utilities.known,safeUrl:utilities.safeUrl,openingStatus:utilities.openingStatus,coordinates:utilities.coordinates,distanceKm,
 initLocation(_config,_text,callback){onSelect=callback;},
 requestAnimationFrame:callback=>callback(),matchMedia:query=>({matches:query.includes('max-width')?!!context.mobile:!!context.reducedMotion}),
 mapCalls,mapActions,markers,rebuildCards,
 innerHeight:844,
 mapSpy:{invalidateSize(){mapActions.push('invalidate');},setView(){mapActions.push('view');},getBounds:()=>({contains:()=>true}),panTo(){mapActions.push('pan');}},
});
const appSource=fs.readFileSync('public/js/app.js','utf8')
 .replace(/^import[\s\S]*?from ['"][^'"]+['"];?\n/gm,'')
 .replace(/^export\s*\{\s*icon\s*\};?\n/gm,'');
const mapSource=fs.readFileSync('public/js/store-map.js','utf8');
const mapBody=mapSource.slice(mapSource.indexOf('let activeMap'),mapSource.lastIndexOf('\n  return {'))
 .replaceAll('import.meta.url',JSON.stringify('http://localhost/js/store-map.js'));
const bootstrap=appSource.search(/\ntry\s*\{\s*\[cfg,\s*stores,\s*flyer\]/);
assert.ok(bootstrap>0,'Application bootstrap must remain separate from view/controller definitions');
vm.runInContext(appSource.slice(0,bootstrap)+'\nconst getOrigin=()=>selectedOrigin;\n'+mapBody,context);
vm.runInContext(`cfg=${JSON.stringify(config)};stores=${JSON.stringify(stores)};t=cfg.textos;storeMap={resetPending(){pendingMapFocus=null;}};const originalMakeMap=makeMap;makeMap=(id,list)=>{const ids=list.map(store=>store.id);mapCalls.push({id,ids,origin:selectedOrigin});rebuildCards(ids);};motion={refresh(){}};`,context);
element('#location-clear').click=()=>{clearCount++;onSelect(null);};
vm.runInContext('initStoreExplorer()',context);
assert.equal(mapCalls.at(-1).ids.length,9);
assert.equal(mapCalls.at(-1).origin,null);
vm.runInContext('stores.forEach((store,i)=>{markerLookup.set(store.id,markers[i]);bindMarkerHighlight(markers[i],store.id);markers[i].emit("add");});',context);

const point={...stores[4].coordenadas,label:'Morada completa, localidade, Portugal',title:'Morada de teste'};
onSelect(point);
const selectedMarkup=element('#store-results').innerHTML;
assert.equal((selectedMarkup.match(/data-store=/g)||[]).length,9);
assert.equal((selectedMarkup.match(/is-nearest/g)||[]).length,1);
assert.equal((selectedMarkup.match(/class="distance-badge"/g)||[]).length,9);
assert.equal((selectedMarkup.match(/class="store-select"/g)||[]).length,9);
assert.equal(selectedMarkup.includes('card-address'),false,'Full addresses belong in the selected store summary instead of compact tiles.');
assert.equal(mapCalls.at(-1).ids[0],stores[4].id);
assert.equal(mapCalls.at(-1).ids.length,9);
assert.equal(mapCalls.at(-1).origin,point);
assert.ok(element('#explorer-summary').textContent.includes(stores[4].nome));
assert.ok(element('#explorer-summary').textContent.includes(point.title));
assert.ok(element('#explorer-summary').textContent.includes(`fica mais perto de ${point.title}.`));
assert.equal(element('#nearest-result').innerHTML,'');
assert.equal(element('#explorer-reset').hidden,false);
onSelect({...stores[4].coordenadas,label:'A minha localização',title:'A minha localização',source:'device'});
assert.equal(element('#explorer-summary').textContent,`${stores[4].nome} fica mais perto da sua localização. 9 lojas por distância.`);
onSelect(point);
assert.ok(element('#explorer-map-note').innerHTML.includes('linha reta'));

element('#explorer-reset').onclick();
assert.equal(clearCount,1);
assert.equal(mapCalls.at(-1).origin,null);
assert.deepEqual([...mapCalls.at(-1).ids],stores.map(store=>store.id));
assert.equal(element('#explorer-reset').hidden,true);
assert.equal(element('#explorer-summary').textContent,'9 lojas para conhecer');
assert.equal(element('#store-results').innerHTML.includes('distance-badge'),false);
assert.equal(element('#store-results').innerHTML.includes('is-nearest'),false);

const highlighted=()=>cards.filter(card=>card.classList.contains('is-highlighted')).map(card=>card.dataset.store);
const highlightedPins=()=>markers.flatMap((marker,i)=>marker.getElement().classList.contains('is-highlighted')?[stores[i].id]:[]);
const expectHighlight=id=>{assert.deepEqual(highlighted(),id?[id]:[]);assert.deepEqual(highlightedPins(),id?[id]:[]);};
const results=element('.explorer-results'),child=card=>({card,closest:()=>card});
const first=cards[0],second=cards[1],third=cards[2];

// Delegation survives rebuilt cards, and movement between children never clears a tile.
results.dispatch('pointerover',{target:child(first),pointerType:'mouse'});
expectHighlight(stores[0].id);assert.equal(markers[0].zIndex,1000);
results.dispatch('pointerout',{target:child(first),relatedTarget:child(first),pointerType:'mouse'});
expectHighlight(stores[0].id);
results.dispatch('pointerout',{target:child(first),relatedTarget:null,pointerType:'mouse'});
expectHighlight(null);
results.dispatch('pointerover',{target:child(first),pointerType:'touch'});
expectHighlight(null);

// Keyboard focus coordinates both views and returns after a temporary pointer hover.
results.dispatch('focusin',{target:child(second)});
expectHighlight(stores[1].id);
results.dispatch('pointerover',{target:child(third),pointerType:'mouse'});
expectHighlight(stores[2].id);
results.dispatch('pointerout',{target:child(third),relatedTarget:null,pointerType:'mouse'});
expectHighlight(stores[1].id);
results.dispatch('focusout',{target:child(second),relatedTarget:child(second)});
expectHighlight(stores[1].id);
results.dispatch('focusout',{target:child(second),relatedTarget:null});
expectHighlight(null);

markers[2].emit('mouseover',{originalEvent:{}});
expectHighlight(stores[2].id);
markers[2].emit('mouseout',{originalEvent:{relatedTarget:null}});
expectHighlight(null);
markers[1].getElement().dispatch('focusin');
expectHighlight(stores[1].id);
markers[1].getElement().dispatch('focusout',{relatedTarget:null});
expectHighlight(null);
assert.deepEqual(mapActions,[],'Hover and focus never pan, scroll or open popups.');
for(const key of ['Enter',' ']){
 markers[1].getElement().dispatch('keydown',{key,preventDefault(){},stopPropagation(){}});
 expectHighlight(stores[1].id);
 assert.equal(markers[1].getElement().attributes['aria-pressed'],'true');
 vm.runInContext('resetStoreHighlight()',context);
}


// Leaving a hovered marker restores the store selected by clicking.
markers[0].emit('click');
assert.equal(element('#map-selection').hidden,false);
assert.ok(element('#map-selection').innerHTML.includes(stores[0].nome));
assert.ok(element('#map-selection').innerHTML.includes(utilities.esc(stores[0].morada)));
assert.ok(element('#map-selection').innerHTML.includes('data-clear-map-store'));
assert.equal(element('#explorer-map-note').hidden,true);
markers[2].emit('mouseover',{originalEvent:{}});
expectHighlight(stores[2].id);
markers[2].emit('mouseout',{originalEvent:{relatedTarget:null}});
expectHighlight(stores[0].id);

// The main map keeps all shops in view, without a zoom jump or Leaflet popup on selection.
element('#map').getBoundingClientRect=()=>({top:260,bottom:660});
vm.runInContext(`activeMap=mapSpy;mapHost=document.querySelector('#map');focusStore('${stores[2].id}');`,context);
expectHighlight(stores[2].id);
assert.deepEqual(mapActions,['invalidate']);
assert.equal(element('.explorer-map').scrolled,undefined,'A visible map does not trigger a scroll jump.');
assert.ok(element('#map-selection').innerHTML.includes(stores[2].nome));
element('#map').getBoundingClientRect=()=>({top:1200,bottom:1600});
vm.runInContext(`focusStore('${stores[1].id}');`,context);
assert.equal(element('.explorer-map').scrolled,true,'An offscreen mobile map is revealed on a deliberate tile action.');
context.mapSpy.getBounds=()=>({contains:()=>false});
vm.runInContext(`focusStore('${stores[0].id}');`,context);
assert.ok(mapActions.includes('pan'),'A pin outside the current bounds is panned into view without changing zoom.');
assert.equal(mapActions.includes('view'),false);
assert.equal(mapActions.includes('popup'),false);

// A deliberate pin click reveals the summary on a small screen; hover/focus never do.
context.mobile=true;
element('#map-selection').getBoundingClientRect=()=>({top:690,bottom:990});
element('.header').getBoundingClientRect=()=>({bottom:72});
markers[2].emit('click');
assert.equal(element('#map-selection').scrolled,true);
assert.equal(element('#map-selection').scrollOptions.block,'nearest');
assert.equal(element('#map-selection').scrollOptions.behavior,'smooth');
element('#map-selection').scrolled=false;
markers[0].emit('mouseover',{originalEvent:{}});
assert.equal(element('#map-selection').scrolled,false);
markers[0].emit('mouseout',{originalEvent:{relatedTarget:null}});
element('#map-selection').getBoundingClientRect=()=>({top:210,bottom:570});
markers[1].emit('click');
assert.equal(element('#map-selection').scrolled,false,'A summary already visible beneath the header is left in place.');
element('#map-selection').getBoundingClientRect=()=>({top:50,bottom:420});
context.reducedMotion=true;
markers[0].emit('click');
assert.equal(element('#map-selection').scrollOptions.behavior,'instant');
// Keep the whole compact store selector and map together when the window fits.
const compactLayout=element('.explorer-layout');
compactLayout.getBoundingClientRect=()=>({top:500,bottom:1100,height:600});
element('#map-selection').scrolled=false;
markers[1].emit('click');
assert.equal(compactLayout.scrolled,true);
assert.equal(compactLayout.scrollOptions.behavior,'instant');
assert.equal(element('#map-selection').scrolled,false,'A fitting explorer is revealed as a unit, preserving the nine store buttons.');
compactLayout.scrolled=false;
compactLayout.getBoundingClientRect=()=>({top:90,bottom:690,height:600});
markers[2].emit('click');
assert.equal(compactLayout.scrolled,false,'An already visible explorer is left in place.');
compactLayout.getBoundingClientRect=()=>({top:500,bottom:1320,height:820});
element('#map-selection').getBoundingClientRect=()=>({top:1090,bottom:1320});
markers[1].emit('click');
assert.equal(element('#map-selection').scrolled,true,'A too-tall explorer falls back to the selected details.');
element('#map-selection').scrolled=false;
compactLayout.getBoundingClientRect=()=>({top:500,bottom:1100,height:600});
context.expandedMap=true;
markers[2].emit('click');
assert.equal(element('#map-selection').scrolled,true,'Expanded maps retain the summary fallback.');
context.expandedMap=false;
delete compactLayout.getBoundingClientRect;
context.mobile=false;context.reducedMotion=false;

// A new search removes the previous selection, and event delegation follows the new order.
onSelect(point);expectHighlight(null);
assert.equal(element('#map-selection').hidden,true);
assert.equal(element('#map-selection').innerHTML,'');
assert.equal(element('#explorer-map-note').hidden,false);
results.dispatch('pointerover',{target:child(cards[0]),pointerType:'mouse'});
expectHighlight(stores[4].id);
onSelect(null);expectHighlight(null);
results.dispatch('focusin',{target:child(cards[0])});
expectHighlight(stores[0].id);
results.dispatch('focusout',{target:child(cards[0]),relatedTarget:null});
markers[0].emit('remove');
assert.equal(markers[0].getElement().listeners.get('focusin').size,0);
markers[0].emit('add');
assert.equal(markers[0].getElement().listeners.get('focusin').size,1);

const redirect=query=>vm.runInContext(`explorerRedirect(new URLSearchParams(${JSON.stringify(query)}))`,context);
for(const page of ['lojas','encontrar']){
 assert.equal(redirect(`pagina=${page}`),'./#lojas');
 const morada='Rua A & B, São João #12';
 const destination=new URL(redirect(new URLSearchParams({pagina:page,morada}).toString()),'http://localhost/');
 assert.equal(destination.origin,'http://localhost');
 assert.equal(destination.searchParams.has('morada'),false);
 assert.equal(destination.searchParams.has('pagina'),false);
 assert.equal(destination.hash,'#lojas');
}
assert.equal(redirect('pagina=outro'),null);
assert.equal(new URL(redirect('pagina=encontrar&morada=https%3A%2F%2Fexample.com&next=https%3A%2F%2Fexample.com'),'http://localhost/').origin,'http://localhost');
assert.equal(vm.runInContext(`navigationHref('?pagina=lojas')`,context),'./#lojas');
assert.equal(vm.runInContext(`navigationHref('?pagina=encontrar')`,context),'./#lojas');
assert.deepEqual([...vm.runInContext('orderedNavigation().map(item=>navigationHref(item.href))',context)],['./#sobre','./#folheto','./#promocoes-especiais','./#lojas','./#contactos','/trabalhe-connosco/']);

vm.runInContext('cfg.contentMode = "server"', context);
context.archive = JSON.parse(fs.readFileSync('conteudo/base/folheto.json')).demo;
const { formatDate } = await import('../public/js/format-date.js');
context.formatDate = formatDate;
context.leafletActive = value => utilities.leafletActive(value, new Date('2026-12-02T12:00:00Z'));
assert.equal(vm.runInContext('publicationSchedule=[archive]; currentPublication("folheto")',context),undefined);
vm.runInContext(`publicationSchedule = [
 {id: 1, caminho: "terminou.pdf", inicio: "2026-12-01", fim: "2026-12-01"},
 {id: 2, caminho: "folheto.pdf", inicio: "2026-12-02", fim: "2026-12-02"},
 {id: 3, caminho: "agendada.pdf", inicio: "2026-12-03", fim: "2026-12-04"},
 {id: 4, caminho: "especial.pdf", inicio: "2026-12-01", fim: "2026-12-02"},
]`,context);
assert.equal(vm.runInContext('currentPublication("folheto").caminho',context),'folheto.pdf');
assert.equal(vm.runInContext('currentPublication("promocoes-especiais").caminho',context),'especial.pdf');

// Os mesmos pontos de inserção servem a navegação de desktop e o menu móvel.
element('#app').querySelector = element;
for (const activeIds of [[], [2], [4], [2, 4], []]) {
 vm.runInContext(`publicationSchedule = ${JSON.stringify(activeIds.map(id => ({
  id, titulo: 'Publicação de teste', caminho: `teste-${id}.pdf`, inicio: '2026-12-02', fim: '2026-12-02'
 })))}; syncPublications();`, context);
 for (const [section, id] of [['folheto', 2], ['promocoes-especiais', 4]]) {
  const active = activeIds.includes(id);
  const nav = element(`[data-publication-nav="${section}"]`).innerHTML;
  const hero = element(`[data-publication-hero="${section}"]`).innerHTML;
  const content = element(`[data-publication-content="${section}"]`).innerHTML;
  assert.equal(nav.includes(`href="./#${section}"`), active);
  assert.equal(hero.includes(`data-flyer="${section}"`), active);
  assert.equal(content.includes(`id="${section}"`), active);
  assert.equal(content.includes(`data-flyer="${section}"`), active);
 }
}

// Check the real Leaflet construction policy rather than mirroring its fit calculation.
const leafletCalls={icons:[],popups:[],fits:[]};
const mapElement=Object.assign(fixture(),{isConnected:true,clientWidth:342,clientHeight:350});
const mapFixture={setView(){return this;},on(){return this;},stop(){},closePopup(){},removeLayer(){},remove(){},fitBounds(points,options){leafletCalls.fits.push({points,options});}};
const layerFixture=()=>({addTo(){return this;},clearLayers(){}});
context.document.getElementById=()=>mapElement;
context.window={L:{map:element=>{assert.equal(element.innerHTML,'','The loading placeholder is removed before Leaflet owns the host');return mapFixture;},control:{zoom:()=>({addTo(){}})},tileLayer:()=>{leafletCalls.tiles=(leafletCalls.tiles || 0)+1;return {addTo(){}};},layerGroup:layerFixture,
 divIcon:options=>{leafletCalls.icons.push(options);return options;},
 marker:()=>Object.assign(markerFixture(),{bindPopup(markup,options){leafletCalls.popups.push({markup,options});return this;},addTo(){return this;}}),
}};
await vm.runInContext('makeMap=originalMakeMap;mapHost=undefined;activeMap=undefined;selectedOrigin=null;pendingMapFocus=null;originalMakeMap("map",stores)',context);
assert.equal(leafletCalls.tiles,1,'External tiles are requested automatically on render.');
assert.equal(leafletCalls.icons.length,9);
assert.equal(leafletCalls.popups.length,0,'Explorer pins use the responsive summary, never a cramped Leaflet popup.');
assert.equal(leafletCalls.fits.at(-1).points.length,9);
assert.equal(leafletCalls.fits.at(-1).options.maxZoom,12);
assert.deepEqual([...leafletCalls.fits.at(-1).options.padding],[24,24]);
assert.ok(leafletCalls.icons.every(icon=>icon.className.includes('explorer-map-marker')&&icon.iconSize[0]===30));
await vm.runInContext('selectedOrigin={lat:0,lng:0};originalMakeMap("map",stores)',context);
assert.equal(leafletCalls.fits.at(-1).points.length,9,'Visitor coordinates do not determine external tile bounds');
assert.equal(leafletCalls.fits.at(-1).points.some(point=>point[0]===0&&point[1]===0),false);
await vm.runInContext('releaseMap(); originalMakeMap("mini-map",[stores[0]])',context);
assert.equal(leafletCalls.popups.length,1,'The individual store page keeps its full Leaflet detail popup.');
assert.equal(leafletCalls.fits.at(-1).points.length,1);
assert.equal(leafletCalls.fits.at(-1).options.maxZoom,14);

const tilesBeforeRelease = leafletCalls.tiles;
vm.runInContext('releaseMap()',context);
assert.equal(leafletCalls.tiles,tilesBeforeRelease,'Releasing the map does not start another tile request.');
console.log('Explorador: nove tiles compactos, ordem/reset, hover e teclado bidirecional, resumo móvel sem popup/zoom brusco, enquadramento regional e rotas: PASS');

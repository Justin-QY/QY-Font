'use strict';
const api=window.fontDesk;
const taxonomy=window.FontTaxonomy;
const fontToolsData=window.FontToolsData;
const $=id=>document.getElementById(id);
const ICONS={
 library:'<rect x="3" y="3" width="7" height="18" rx="1"/><path d="M14 4l5-1 3 17-5 1z"/>',
 star:'<path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
 folder:'<path d="M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
 trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
 search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 6a8 8 0 0 1 14 6M4 12a8 8 0 0 0 14 6"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 export:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
 import:'<path d="M12 16V3m-4 4 4-4 4 4M4 16v5h16v-5"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
 restore:'<path d="M4 4v6h6M4 10a8 8 0 1 1 1 8"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
 tag:'<path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1"/>',
 globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18z"/>',
 store:'<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9h16v11H4z"/><path d="M9 20v-6h6v6"/>',
 download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"/>',
 compare:'<path d="M8 3v18M16 3v18M3 8h10M11 16h10"/>',
 external:'<path d="M14 3h7v7m0-7L10 14M10 3H4v17h17v-6"/>'
};
function icon(name){const s=document.createElement('span');s.className='icon';s.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]||ICONS.info}</svg>`;return s.firstChild;}
function el(tag,className='',value){const n=document.createElement(tag);if(className)n.className=className;if(value!==undefined)n.textContent=value;return n;}
function button(label,cls,fn,ico){const b=el('button',cls,label);b.type='button';if(ico)b.prepend(icon(ico));if(fn)b.addEventListener('click',fn);return b;}
const LABEL={free:'免费商用',licensed:'已获商用授权',system:'软件条件许可',personal:'个人 / 非商用',paid:'商用需授权',restricted:'受限版本',unknown:'待核实'};
const PRIORITY=['得意黑','思源黑体 CN','思源宋体 CN','MiSans','阿里巴巴普惠体','优设标题黑','HarmonyOS Sans SC','Inter','站酷高端黑','Bebas Neue','Noto Sans SC','方正书宋_GBK'];
const PAGE_SIZE=24;
const FONT_COLLATOR=new Intl.Collator('zh-CN',{numeric:true});
const DEFAULT_PREVIEW='滚滚长江东逝水 2026forever love';
const PREVIEW_PRESET='jiang-2026';
const state={fonts:[],trash:[],collections:[],settings:{},scope:'all',collection:null,license:null,search:'',shape:'',language:'',sort:'recommended',page:1,view:'grid',selectMode:false,selected:new Set(),detailId:null,paper:'light',fontSize:42,previewColor:'#1f2d3d',previewText:DEFAULT_PREVIEW,fileIndex:0,animateGrid:true,market:null,marketFilter:'all',marketSource:'all',marketScript:'all',marketSearch:'',marketLimit:60,marketProgress:{},marketInstalling:null,marketRefreshing:false,marketStatus:''};
const fontCache=new Map();let toastTimer,settingsTimer,previewTimer,observer;
let favoriteSortContext=null,favoriteSortSnapshot=new Set();
const FONT_DRAG_TYPE='application/x-qyfont-ids';let draggedFontIds=[];
function toast(message,error=false){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').classList.toggle('error',error);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,error?6500:4200);}
async function run(fn){try{return await fn();}catch(e){toast(e.message||'操作失败',true);return null;}}
function sync(snapshot){if(!snapshot)return;if(state.settings.lastWatchScan?.at!==snapshot.settings?.lastWatchScan?.at||state.settings.lastSystemScan?.at!==snapshot.settings?.lastSystemScan?.at){for(const promise of fontCache.values())promise.then(face=>document.fonts.delete(face)).catch(()=>{});fontCache.clear();}Object.assign(state,{fonts:snapshot.fonts,trash:snapshot.trash,collections:snapshot.collections,settings:snapshot.settings||{},scanning:Boolean(snapshot.scanning),busy:Boolean(snapshot.busy),watchedFolders:snapshot.watchedFolders||[],autoScanOnLaunch:Boolean(snapshot.autoScanOnLaunch)});if(state.detailId&&!([...state.fonts,...state.trash].some(f=>f.id===state.detailId)))state.detailId=null;workbench.hydrate();render();}
function applyScanSnapshot(snapshot){const font=detailFont(),draft={};if(font){const fields={detailTags:font.tags.join('，'),detailSource:font.licenseSource,detailLicenseNote:font.licenseNote,detailNote:font.note,detailShape:font.shape,detailSubtype:font.subtype||'',detailLicense:font.license};for(const [id,value]of Object.entries(fields)){const node=$(id);if(node&&node.value!==String(value).replace(/\r\n/g,'\n'))draft[id]=node.value;}}sync(snapshot);for(const [id,value]of Object.entries(draft))if($(id))$(id).value=value;}
function replaceFont(font){for(const group of ['fonts','trash']){const i=state[group].findIndex(f=>f.id===font.id);if(i>=0)state[group][i]=font;}renderNav();renderCards();}
function commitFavorite(font){
 for(const group of ['fonts','trash']){const index=state[group].findIndex(f=>f.id===font.id);if(index>=0)state[group][index]=font;}
 const nav=[...$('libraryNav').children].find(n=>n.querySelector('.label')?.textContent==='我的收藏');if(nav)nav.querySelector('.count').textContent=state.fonts.filter(f=>f.favorite).length.toLocaleString();
 if(state.scope==='favorites'&&!font.favorite){const card=$('fontGrid').querySelector('[data-id="'+font.id+'"]'),focused=card?.contains(document.activeElement),neighbor=card?.nextElementSibling||card?.previousElementSibling;card?.remove();const count=filtered().length;$('resultCount').textContent=`${count.toLocaleString()} 款字体`;const pages=Math.max(1,Math.ceil(count/PAGE_SIZE));if(!count||state.page>pages){state.page=Math.min(state.page,pages);renderCards();}else renderPagination(count);if(focused)(neighbor?.querySelector('.star')||nav)?.focus({preventScroll:true});}
 favorites.repaint(font.id);
}

function isChinese(font){return Boolean(font.coverage?.scripts?.han);}
function languageShort(font){if(taxonomy.matchesLanguage(font,'latin-only'))return '纯英文 / 拉丁';if(taxonomy.matchesLanguage(font,'han'))return '含汉字';if(taxonomy.matchesLanguage(font,'symbols'))return '符号专用';if(taxonomy.matchesLanguage(font,'multilingual'))return '多语言';if(taxonomy.matchesLanguage(font,'unknown'))return '覆盖待确认';return taxonomy.coverageSummary(font);}
function displayIndex(font){const match=file=>state.scope!=='folder'||fontToolsData.inFolder(file.path,state.folderPath);let index=font.files.findIndex(file=>file.available!==false&&match(file));if(index<0)index=font.files.findIndex(match);return Math.max(0,index);}
function sampleFor(){return state.previewText||DEFAULT_PREVIEW;}
function setSample(element){delete element.dataset.marked;const sample=sampleFor();element.dataset.sampleText=sample;element.setAttribute('aria-label',sample);if(sample===DEFAULT_PREVIEW){element.replaceChildren(el('span','sample-line primary','滚滚长江东逝水'),el('span','sample-line secondary','2026forever love'));}else element.textContent=sample;}
function badge(font){return el('span','license-badge '+font.license,LABEL[font.license]||LABEL.unknown);}
function navigate(scope,license=null,collection=null){favorites.cancel();favoriteSortContext=null;state.scope=scope;state.license=license;state.collection=collection;state.page=1;state.selected.clear();state.detailId=null;if(['compare','watch','market'].includes(scope))state.selectMode=false;if(scope==='market'&&!state.market)loadMarket();state.animateGrid=true;render();window.scrollTo(0,0);}
function navButton(label,ico,count,active,fn,dot){const b=button('','nav-item'+(active?' active':''),fn);if(dot)b.append(el('span','nav-dot '+dot));else b.append(icon(ico));b.append(el('span','label',label),el('span','count',count.toLocaleString()));return b;}
function renderNav(){
 const all=state.fonts;const nav=$('libraryNav');nav.replaceChildren(
  navButton('全部字体','library',all.length,state.scope==='all'&&!state.license,()=>navigate('all')),
  navButton('我的收藏','star',all.filter(f=>f.favorite).length,state.scope==='favorites',()=>navigate('favorites')),
  navButton('字体市场','store',state.market?.items?.length||0,state.scope==='market',()=>navigate('market')),
  navButton('字体对比','compare',workbench.count(),state.scope==='compare',()=>navigate('compare')),
  navButton('监听文件夹','folder',(state.watchedFolders||[]).length,['watch','folder'].includes(state.scope),()=>navigate('watch')),
  navButton('我的导入','folder',all.filter(f=>f.files.some(x=>x.managed)).length,state.scope==='imported',()=>navigate('imported')),
  navButton('回收站','trash',state.trash.length,state.scope==='trash',()=>navigate('trash'))
 );
 [...nav.children].find(b=>b.querySelector('.label')?.textContent==='字体对比').dataset.workbenchNav='compare';
 $('licenseNav').replaceChildren(...Object.keys(LABEL).map(k=>navButton(LABEL[k],'tag',all.filter(f=>f.license===k).length,state.scope==='all'&&state.license===k,()=>navigate('all',k),k)));
 const collections=$('collectionNav');collections.replaceChildren();
 for(const c of state.collections){const b=navButton(c.name,'folder',all.filter(f=>f.collections.includes(c.id)).length,state.scope==='collection'&&state.collection===c.id,()=>navigate('collection',null,c.id));b.dataset.collectionId=c.id;b.title='拖入字体即可加入「'+c.name+'」；右键管理分类';bindCollectionDrop(b,c);b.addEventListener('contextmenu',event=>{event.preventDefault();collectionMenu(c);});collections.append(b);}
 if(!state.collections.length){const empty=el('div','empty-collection','把字体卡片拖到这里\n新建分类并加入。');bindCollectionDrop(empty);collections.append(empty);}
}
function filtered(ignoreGlyph=false){
 const sortContext=JSON.stringify([state.scope,state.collection,state.license,state.search,state.shape,state.language,state.sort,state.folderPath,state.glyphOnly]);if(sortContext!==favoriteSortContext){favoriteSortContext=sortContext;favoriteSortSnapshot=new Set(state.fonts.filter(f=>f.favorite).map(f=>f.id));}
 let fonts=state.scope==='trash'?state.trash:state.fonts;
 if(state.scope==='folder')fonts=fonts.filter(f=>f.files.some(file=>fontToolsData.inFolder(file.path,state.folderPath)));
 if(state.scope==='favorites')fonts=fonts.filter(f=>f.favorite);
 if(state.scope==='imported')fonts=fonts.filter(f=>f.files.some(x=>x.managed));
 if(state.scope==='collection')fonts=fonts.filter(f=>f.collections.includes(state.collection));
 if(state.license)fonts=fonts.filter(f=>f.license===state.license);
 if(state.shape)fonts=fonts.filter(f=>taxonomy.matchesType(f,state.shape));
 if(state.language)fonts=fonts.filter(f=>taxonomy.matchesLanguage(f,state.language));
 if(state.search){const q=state.search.toLocaleLowerCase();fonts=fonts.filter(f=>[f.family,f.aliases,f.note,...f.tags].join(' ').toLocaleLowerCase().includes(q));}
 if(state.glyphOnly&&!ignoreGlyph)fonts=fonts.filter(f=>workbench.supports(f));
 return [...fonts].sort((a,b)=>{
  if(state.sort==='recent')return String(b.createdAt).localeCompare(String(a.createdAt));
  if(state.sort==='recommended'){
   const af=favoriteSortSnapshot.has(a.id)?-1:PRIORITY.indexOf(a.family),bf=favoriteSortSnapshot.has(b.id)?-1:PRIORITY.indexOf(b.family),ar=af<0?(favoriteSortSnapshot.has(a.id)?-1:999):af,br=bf<0?(favoriteSortSnapshot.has(b.id)?-1:999):bf;
   if(ar!==br)return ar-br;
  }
  return FONT_COLLATOR.compare(a.family,b.family);
 });
}
function title(){if(state.scope==='compare')return '字体对比';if(state.scope==='watch')return '监听文件夹';if(state.scope==='folder')return state.folderPath.split(/[\\/]/).filter(Boolean).at(-1);if(state.scope==='market')return '字体市场';if(state.scope==='favorites')return '我的收藏';if(state.scope==='imported')return '我的导入';if(state.scope==='trash')return '回收站';if(state.scope==='collection')return state.collections.find(c=>c.id===state.collection)?.name||'字体分类';if(state.license)return LABEL[state.license];return '全部字体';}
function renderTypeChips(){
 const items=[['衬线','shape','衬线'],['无衬线','shape','无衬线'],['等宽','shape','等宽'],['手写','shape','手写'],['书法','shape','书法'],['展示装饰','shape','展示 / 装饰'],['纯英文','language','latin-only'],['中文 / 汉字','language','han']];
 $('typeChips').replaceChildren(...items.map(([label,field,value])=>{const active=state[field]===value,count=state.fonts.filter(f=>field==='shape'?taxonomy.matchesType(f,value):taxonomy.matchesLanguage(f,value)).length;const b=button('','type-chip'+(active?' active':''),()=>{state[field]=active?'':value;$(field==='shape'?'shapeFilter':'languageFilter').value=state[field];state.page=1;state.animateGrid=true;render();});b.setAttribute('aria-pressed',String(active));b.append(document.createTextNode(label),el('span','',count));b.title=field==='language'&&value==='latin-only'?'全库数量。支持英文字母且不含其他文字脚本；不把符号字体算作英文。':'全库中此类字体数量；可与授权和语言筛选组合。';return b;}));
}
function render(){
 renderNav();renderTypeChips();const special=['compare','watch','market'].includes(state.scope);$('marketPanel').hidden=state.scope!=='market';$('comparePanel').hidden=state.scope!=='compare';$('watchPanel').hidden=state.scope!=='watch';$('photoshopBar').hidden=state.scope==='market';document.querySelector('.workspace').classList.toggle('compare-mode',state.scope==='compare');document.querySelector('.tools').hidden=['watch','market'].includes(state.scope);for(const node of document.querySelectorAll('.results-toolbar,.content-area,#pagination'))node.hidden=special;
 $('pageTitle').textContent=title();$('pageSubtitle').textContent=state.scope==='compare'?'候选保留在对比台中，切换页面也不会丢失。':state.scope==='watch'?'把存放字体的文件夹交给QY Font，新增与变化自动收录。':state.scope==='folder'?'此目录及子文件夹中已收录的字体；按原文件位置引用。':state.scope==='market'?'挑选免费可商用的字体，下载后直接安装到这台电脑。':state.scanning?'正在扫描这台电脑的已安装字体，完成后会自动加入字体库…':state.scope==='trash'?'从库中移除的字体，可在这里恢复。':`${state.fonts.length.toLocaleString()} 款本地字体 · 类型与语言可以组合筛选`;
 $('refreshFonts').disabled=Boolean(state.busy);$('importFonts').disabled=Boolean(state.busy);$('clearFilters').hidden=!(state.search||state.shape||state.language||state.glyphOnly);
 if(special){observer?.disconnect();$('fontGrid').replaceChildren();$('batchBar').hidden=true;if(state.scope==='market')renderMarket();else if(state.scope==='compare')workbench.renderCompare();else workbench.renderWatch();}else{renderCards();renderDetail();}workbench.renderTray();
}
async function loadMarket(force=false){
 if(state.market&&!force)return state.market;
 try{const data=await api.marketList();for(const item of data.items||[])item.searchText=marketSearchText(item);state.market=data;injectMarketFaces();renderNav();if(state.scope==='market')renderMarket();return data;}
 catch(error){toast(error.message||'字体市场加载失败',true);return null;}
}
function marketSearchText(item){
 return [item.name,item.family,...(item.aliases||[]),item.publisher,item.description,item.category,item.source,...(item.tags||[])].join(' ').normalize('NFC').toLowerCase().replace(/\s+/g,'');
}
function marketSize(bytes){if(!bytes)return '';return bytes>=1024*1024?(bytes/1024/1024).toFixed(1)+' MB':Math.round(bytes/1024)+' KB';}
function injectMarketFaces(){
 const rules=(state.market?.items||[]).filter(item=>item.downloaded).map(item=>`@font-face{font-family:"qyfont-market-${item.id}";src:url("http://qyfont-market.localhost/${item.id}") format("${/\.otf$/i.test(item.file)?'opentype':'truetype'}");font-display:swap}`);
 let style=document.getElementById('marketFontFaces');if(!style){style=document.createElement('style');style.id='marketFontFaces';document.head.append(style);}style.textContent=rules.join('\n');
}
async function installMarket(item){
 if(state.marketInstalling)return;
 state.marketInstalling=item.id;state.marketProgress[item.id]={id:item.id,stage:'download',received:0,total:item.size||0};if(state.scope==='market')renderMarket();
 try{
  const result=await api.marketInstall(item.id);
  sync(result.snapshot);state.market=null;await loadMarket(true);
  toast(`已安装「${item.name}」到这台电脑，并加入字体库`);
 }catch(error){toast(error.message||'字体安装失败',true);}
 finally{delete state.marketProgress[item.id];state.marketInstalling=null;if(state.scope==='market')renderMarket();}
}
async function refreshMarketCatalog(){
 if(state.marketRefreshing)return;
 state.marketRefreshing=true;state.marketStatus='正在连接字体目录…';if(state.scope==='market')renderMarket();
 try{
  const result=await api.marketRefresh();
  state.market=result.market;
  for(const item of state.market?.items||[])item.searchText=marketSearchText(item);
  injectMarketFaces();renderNav();
  toast(`字体目录已更新，共 ${Number(result.total||result.count||0).toLocaleString()} 款字体`);
 }catch(error){toast(error.message||'字体目录更新失败',true);}
 finally{state.marketRefreshing=false;state.marketStatus='';if(state.scope==='market')renderMarket();}
}
let marketSearchTimer,marketSearchComposing=false;
function renderMarket(options={}){
 injectMarketFaces();
 const host=$('marketPanel'),data=state.market;
 if(!data){host.replaceChildren(el('div','market-loading','正在读取字体市场…'));return;}
 const allItems=data.items||[],sources=Array.isArray(data.sources)?data.sources:[];
 const categories=['all',...new Set(allItems.map(item=>item.category).filter(Boolean))];
 const focus=document.activeElement,focusId=focus?.id,focusStart=focus?.selectionStart,scrollY=window.scrollY;
 const intro=el('div','source-intro'),copy=el('div');
 copy.append(el('h2','',`${allItems.length.toLocaleString()} 款开源字体，下载即安装`),el('p','','已接入 Google Fonts 全量目录、霞鹜开源字库和精选字体。可以按名称、来源、语言与分类筛选，按用户级安装到当前电脑，不需要管理员权限。'));
 if(data.error)copy.append(el('p','market-warning',`部分目录未加载：${data.error}`));
 const refresh=button(state.marketRefreshing?'正在更新…':'更新目录','button',()=>refreshMarketCatalog(),'refresh');refresh.disabled=state.marketRefreshing;
 const introActions=el('div','source-intro-actions');introActions.append(refresh,el('span','source-intro-note',state.marketStatus||`${sources.filter(source=>source.count).length} 个字体来源 · 开源许可`));
 intro.append(copy,introActions);

 const toolbar=el('div','market-toolbar');
 const search=el('input','market-search');search.id='marketSearch';search.type='search';search.autocomplete='off';search.placeholder='搜索字体名称、厂商或语言…';search.value=state.marketSearch;search.setAttribute('aria-label','搜索字体市场');
 search.addEventListener('compositionstart',()=>{marketSearchComposing=true;});
 search.addEventListener('compositionend',()=>{marketSearchComposing=false;state.marketSearch=search.value;state.marketLimit=60;clearTimeout(marketSearchTimer);renderMarket({keepScroll:true});});
 search.addEventListener('input',event=>{state.marketSearch=event.target.value;state.marketLimit=60;if(marketSearchComposing)return;clearTimeout(marketSearchTimer);marketSearchTimer=setTimeout(()=>renderMarket({keepScroll:true}),140);});
 search.addEventListener('keydown',event=>{if(event.key==='Escape'){search.value='';state.marketSearch='';state.marketLimit=60;renderMarket({keepScroll:true});}});
 const searchWrap=el('label','market-search-wrap');searchWrap.append(icon('search'),search);
 toolbar.append(searchWrap);

 const sourceNav=el('nav','source-filters market-source-filters');sourceNav.setAttribute('aria-label','字体来源');
 const sourceItems=[{id:'all',label:'全部来源',count:allItems.length},...sources.filter(source=>source.count).map(source=>({id:source.id,label:source.label,count:source.count}))];
 for(const source of sourceItems){const active=state.marketSource===source.id;const b=button(`${source.label} ${source.count.toLocaleString()}`,'source-filter'+(active?' active':''),()=>{state.marketSource=source.id;state.marketLimit=60;renderMarket();});b.setAttribute('aria-pressed',String(active));sourceNav.append(b);}

 const scriptNav=el('nav','source-filters market-script-filters');scriptNav.setAttribute('aria-label','字体语言');
 const scripts=[['all','全部语言'],['zh','中文'],['ja','日文'],['ko','韩文'],['latin','西文']];
 for(const [key,label] of scripts){const count=key==='all'?allItems.length:allItems.filter(item=>item.script===key).length;if(!count&&key!=='all')continue;const active=state.marketScript===key;const b=button(`${label} ${count.toLocaleString()}`,'source-filter'+(active?' active':''),()=>{state.marketScript=key;state.marketLimit=60;renderMarket();});b.setAttribute('aria-pressed',String(active));scriptNav.append(b);}

 const filters=el('nav','source-filters market-category-filters');filters.setAttribute('aria-label','字体市场分类');
 for(const key of categories){const label=key==='all'?'全部分类':key;const active=state.marketFilter===key;const b=button(label,'source-filter'+(active?' active':''),()=>{state.marketFilter=key;state.marketLimit=60;renderMarket();});b.setAttribute('aria-pressed',String(active));filters.append(b);}

 const query=state.marketSearch.normalize('NFC').toLowerCase().replace(/\s+/g,'');
 const items=allItems.filter(item=>{
  if(state.marketSource!=='all'&&item.sourceId!==state.marketSource)return false;
  if(state.marketScript!=='all'&&item.script!==state.marketScript)return false;
  if(state.marketFilter!=='all'&&item.category!==state.marketFilter)return false;
  if(query&&!(item.searchText||'').includes(query))return false;
  return true;
 });
 const shown=items.slice(0,state.marketLimit);
 const count=el('p','market-count',`找到 ${items.length.toLocaleString()} 款字体${items.length>shown.length?`，已显示 ${shown.length.toLocaleString()} 款`:''}`);
 const grid=el('div','market-grid');
 if(!items.length)grid.append(el('p','market-empty','没有找到匹配字体，可以更换关键词或清除筛选。'));
 for(const item of shown){
  const card=el('article','market-card');card.dataset.marketId=item.id;
  const top=el('div','market-card-top');top.append(el('span','market-category',item.category||'字体'),el('span','license-badge free','免费商用'));
  const title=el('div','market-title',item.name);
  const publisher=el('p','market-publisher',item.publisher||item.source||'开源字库');
  const sample=el('div','market-sample'),marketText=item.sample||(item.script==='zh'?'滚滚长江东逝水':item.script==='ja'?'いろはにほへと':item.script==='ko'?'다람쥐 헌 쳇바퀴':'The quick brown fox');
  if(item.downloaded){sample.style.fontFamily=`"qyfont-market-${item.id}", "Microsoft YaHei", sans-serif`;sample.textContent=marketText;}
  else if(item.installed){const installedFamily=String(item.installedFamily||item.family||'').replace(/["\\]/g,'');sample.style.fontFamily=`"${installedFamily}", "Microsoft YaHei", sans-serif`;sample.textContent=marketText;}
  else{sample.classList.add('placeholder');sample.textContent='下载后可在这里预览';}
  const desc=el('p','market-description',item.description||'开源字体，下载后安装到当前电脑。');
  const meta=el('p','market-meta',`${marketSize(item.size)} · ${item.license} · ${String(item.file||'').split('.').pop().toUpperCase()}`);
  const actions=el('div','market-actions');
  const progress=state.marketProgress[item.id],downloading=progress&&(progress.stage==='download'||progress.stage==='mirror');
  if(downloading){
   const total=progress.total||item.size||1,received=Math.min(progress.received||0,total);
   const wrap=el('div','market-progress'),bar=el('progress');bar.max=total;bar.value=received;wrap.append(bar,el('span','',`${progress.stage==='mirror'?'镜像 ':''}${Math.round(received/total*100)}%`));actions.append(wrap);
  }
  if(item.installed){actions.append(el('span','market-state installed','已安装到本机'));const reinstall=button('重新安装','text-button',()=>installMarket(item));reinstall.disabled=Boolean(state.marketInstalling);actions.append(reinstall);}
  else{const b=button(item.downloaded?'安装到电脑':'下载并安装','button primary',()=>installMarket(item),item.downloaded?'check':'download');if(downloading){b.disabled=true;b.textContent=progress.stage==='mirror'?'正在从镜像下载…':'正在下载…';}else if(state.marketInstalling){b.disabled=true;b.textContent='等待其他安装完成';}actions.append(b);}
  if(item.homepage)actions.append(button('官网','text-button',()=>run(()=>api.marketHomepage(item.id)),'external'));
  card.append(top,title,publisher,sample,desc,meta,actions);grid.append(card);
 }
 const more=el('div','market-more');
 if(shown.length<items.length)more.append(button(`加载更多（还有 ${(items.length-shown.length).toLocaleString()} 款）`,'button',()=>{state.marketLimit+=60;renderMarket({keepScroll:true});}));
 const sourceText=sources.filter(source=>source.count).map(source=>`${source.label} ${source.count.toLocaleString()}`).join(' · ');
 const licenses=[...new Set(allItems.map(item=>item.license).filter(Boolean))].join(' / ')||'开源许可';
 host.replaceChildren(intro,toolbar,sourceNav,scriptNav,filters,count,grid,more,el('p','source-footer',`字体来源：${sourceText}。采用 ${licenses} 许可，可免费商用；修改、再分发与保留名称等条件须遵守各自许可证。目录通过 Fontsource / GitHub 公共接口生成，下载时会校验文件大小、摘要与字体结构。安装位置为当前用户的 Windows 字体目录。`));
 if(focusId==='marketSearch'){const input=$('marketSearch');if(input){input.focus({preventScroll:true});const position=Math.min(focusStart??input.value.length,input.value.length);try{input.setSelectionRange(position,position);}catch{}}}
 if(options.keepScroll)window.scrollTo(0,scrollY);
}
function renderCards(){
 favorites.cancel();
 if(['compare','watch'].includes(state.scope)){if(state.scope==='compare')workbench.renderCompare();else workbench.renderWatch();$('batchBar').hidden=true;workbench.renderTray();return;}
 $('clearFilters').hidden=!(state.search||state.shape||state.language||state.glyphOnly);const result=filtered(),pages=Math.max(1,Math.ceil(result.length/PAGE_SIZE));state.page=Math.min(state.page,pages);
 $('resultCount').textContent=`${result.length.toLocaleString()} 款字体`;
 $('selectionMode').textContent=state.selectMode?'退出批量选择':'批量选择';
 const grid=$('fontGrid');grid.className='font-grid'+(state.view==='list'?' list-view':'')+(state.paper==='dark'?' paper-dark':'')+(state.animateGrid?' entering':'');state.animateGrid=false;grid.style.setProperty('--sample-size',state.fontSize+'px');grid.replaceChildren();
 observer?.disconnect();observer=new IntersectionObserver(entries=>{for(const item of entries){if(item.isIntersecting){const f=result.find(f=>f.id===item.target.dataset.id);if(f)applyFont(item.target.querySelector('.sample-text'),f,Number(item.target.dataset.previewIndex)||0);observer.unobserve(item.target);}}},{rootMargin:'100px'});
 const slice=result.slice((state.page-1)*PAGE_SIZE,state.page*PAGE_SIZE);
 if(!slice.length){const empty=el('div','empty-state'),initial=state.scope==='all'&&!state.fonts.length;empty.append(icon(state.scope==='trash'?'trash':state.scanning?'refresh':'search'),el('h2','',initial&&state.scanning?'正在扫描本机字体':initial?'开始建立你的字体库':state.scope==='favorites'?'收藏你经常用的字体':state.scope==='collection'?'这个分类还没有字体':state.scope==='imported'?'导入你的第一款字体':state.scope==='trash'?'回收站是空的':'没有找到匹配字体'),el('p','',initial&&state.scanning?'首次扫描可能需要一点时间。字体会自动导入，原文件不会移动或重复复制。':initial?'扫描已安装字体，或通过右上角导入字体文件。':state.scope==='collection'?'使用卡片上的“分类”，或把字体拖入左侧分类。':state.scope==='imported'?'选择字体文件，或直接把字体拖进这个窗口。':'可以更换关键词或清除筛选。'));if(state.scope==='imported')empty.append(button('导入字体','button primary',()=>run(importFonts),'plus'));if(initial&&!state.scanning)empty.append(button('扫描当前电脑字体','button primary',()=>run(async()=>{const r=await api.scan();applyScanSnapshot(r.snapshot);toast(`扫描完成，新增 ${r.added} 款字体`);}),'refresh'));grid.append(empty);}
 for(const f of slice){
  const card=el('article','font-card'+(state.detailId===f.id||state.selected.has(f.id)?' selected':''));card.tabIndex=0;card.dataset.id=f.id;card.dataset.previewIndex=displayIndex(f);card.setAttribute('aria-label',`${f.family}，${LABEL[f.license]}`);
  const open=()=>{if(state.selectMode){state.selected.has(f.id)?state.selected.delete(f.id):state.selected.add(f.id);renderCards();return;}if(state.scope!=='trash'&&adobeLink.clickMode()){adobeLink.apply(f,displayIndex(f));return;}state.detailId=f.id;state.fileIndex=displayIndex(f);renderCards();renderDetail();};card.addEventListener('click',open);card.addEventListener('keydown',e=>{if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open();}});
  const top=el('div','card-top');
  if(state.selectMode){const check=el('input','select-box');check.type='checkbox';check.checked=state.selected.has(f.id);check.setAttribute('aria-label','选择 '+f.family);check.addEventListener('click',e=>{e.stopPropagation();state.selected.has(f.id)?state.selected.delete(f.id):state.selected.add(f.id);renderBatch();card.classList.toggle('selected',state.selected.has(f.id));});top.append(check);}
  const name=el('div','font-title',f.family);name.title=f.family;
  const star=favorites.makeButton(f);top.append(name);
  if(state.scope!=='trash'){const classify=button(f.collections.length?'分类 '+f.collections.length:'分类','card-classify'+(f.collections.length?' has-collections':''),e=>{e.stopPropagation();openCollectionPicker(collectionTargets(f));},'folder');classify.setAttribute('aria-label','分类 '+f.family);classify.title=f.collections.length?'已加入：'+collectionNames(f).join('、'):'加入分类；也可拖到左侧分类';top.append(classify);card.draggable=true;card.addEventListener('contextmenu',e=>{e.preventDefault();openCollectionPicker(collectionTargets(f));});card.addEventListener('dragstart',e=>{draggedFontIds=collectionTargets(f);e.dataTransfer.setData(FONT_DRAG_TYPE,JSON.stringify(draggedFontIds));e.dataTransfer.setData('text/plain',draggedFontIds.length===1?f.family:`QY Font：${draggedFontIds.length}款字体`);e.dataTransfer.effectAllowed='copy';card.classList.add('dragging');document.body.classList.add('font-dragging');});card.addEventListener('dragend',clearFontDrag);}
  if(state.scope!=='trash')top.append(workbench.compareButton(f),adobeLink.makeButton(f,()=>displayIndex(f),true));top.append(star);
  const preview=el('div','card-sample'),sample=el('div','sample-text'+(!isChinese(f)?' latin':''));setSample(sample);sample.style.opacity='.28';preview.append(sample);card.style.setProperty('--card-delay',Math.min(grid.children.length,7)*12+'ms');
  const styles=new Set(f.files.map(x=>x.style||'Regular')).size,meta=el('span','font-meta',`${languageShort(f)} · ${styles} 字重`);meta.title=taxonomy.coverageSummary(f)+(f.coverage?.sampleHanComplete?'':'；预览中缺少的中文字形由系统字体补字。');
  const kind=el('span','font-type-badge',f.subtype||f.shape);kind.title=(f.manualShape?'手动分类；自动参考：':'')+(f.classificationBasis||'尚未识别');
  const bottom=el('div','card-bottom');bottom.append(badge(f),kind,meta);card.append(top,preview,bottom);grid.append(card);workbench.attachGlyph(sample,f,displayIndex(f),preview);observer.observe(card);
 }
 renderPagination(result.length);
 renderBatch();workbench.renderTray();workbench.schedule();
}
function renderPagination(count){const pages=Math.max(1,Math.ceil(count/PAGE_SIZE));const pager=$('pagination');pager.replaceChildren();if(pages>1){pager.append(button('上一页','button',()=>{state.page--;renderCards();window.scrollTo(0,0);}),el('span','',`${state.page} / ${pages}`),button('下一页','button',()=>{state.page++;renderCards();window.scrollTo(0,0);}));pager.firstChild.disabled=state.page===1;pager.lastChild.disabled=state.page===pages;}
}

async function applyFont(element,font,index){
 if(!element)return;const request=(element._fontRequest||0)+1;element._fontRequest=request;const requestedSample=sampleFor();const file=font.files[index];if(!file){element.textContent='没有可用的字体文件';return;}
 const name='zi_'+font.id+'_'+index+'_'+(file.hash||'').slice(0,8);let promise=fontCache.get(name);
 if(!promise){
  promise=(async()=>{
   let face;
   if(/\.(ttc|otc)$/i.test(file.path)){if(!file.registered||!file.postscript)throw Error('collection');face=new FontFace(name,'local('+JSON.stringify(file.postscript)+')');await face.load();}
   else{face=new FontFace(name,`url("http://qyfont.localhost/${font.id}/${index}")`);await face.load();}
   document.fonts.add(face);return face;
  })();fontCache.set(name,promise);
  if(fontCache.size>64){const [oldKey,oldPromise]=fontCache.entries().next().value;fontCache.delete(oldKey);oldPromise.then(face=>document.fonts.delete(face)).catch(()=>{});}
 }
 try{await promise;if(!element.isConnected||element._fontRequest!==request)return;element.style.fontFamily=`"${name}",sans-serif`;element.style.opacity='1';}
 catch{
  if(!element.isConnected||element._fontRequest!==request)return;
  try{
   const result=await api.outline(font.id,index,requestedSample);if(!element.isConnected||element._fontRequest!==request)return;
   const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox',`0 0 ${result.width} ${result.ascent-result.descent}`);svg.setAttribute('aria-label',sampleFor(font));svg.style.cssText='width:100%;height:auto;max-height:110px;fill:currentColor;stroke:none;display:block';
   const group=document.createElementNS(NS,'g');group.setAttribute('transform',`translate(0 ${result.ascent}) scale(1 -1)`);
   for(const glyph of result.glyphs){const p=document.createElementNS(NS,'path');p.setAttribute('d',glyph.d);p.setAttribute('transform',`translate(${glyph.x} ${glyph.y})`);group.append(p);}svg.append(group);element.replaceChildren(svg);element.style.opacity='1';element.style.width='100%';
  }catch{if(!element.isConnected||element._fontRequest!==request)return;element.style.opacity='1';element.textContent='预览不可用 · 文件可能缺失或格式不兼容';element.className='sample-status';}
 }
}
function detailFont(){return [...state.fonts,...state.trash].find(f=>f.id===state.detailId);}
function field(label,node){const group=el('div');const l=el('label','detail-label',label);if(node.id)l.htmlFor=node.id;group.append(l,node);return group;}
function select(options,value,id){const n=el('select');if(id)n.id=id;for(const [v,label] of options){const o=el('option','',label);o.value=v;n.append(o);}n.value=value;return n;}
function renderDetail(){
 const panel=$('detailPanel'),font=detailFont();panel.hidden=!font;document.querySelector('.content-area').classList.toggle('with-detail',Boolean(font));panel.replaceChildren();if(!font)return;
 const head=el('div','detail-top');head.append(el('span','','字体详情'),button('','icon-button',()=>{state.detailId=null;renderCards();renderDetail();},'close'));head.lastChild.setAttribute('aria-label','关闭详情');panel.append(head);
 const body=el('div','detail-body');body.append(el('h2','detail-title',font.family),badge(font));if(font.fileStatus)body.append(el('p','detail-text',font.fileStatus));
 const styleOptions=[],seen=new Set();font.files.forEach((file,index)=>{const k=file.style+'|'+file.postscript;if(!seen.has(k)){seen.add(k);styleOptions.push([String(index),file.style||'Regular']);}});
 const styles=select(styleOptions,String(state.fileIndex),'detailStyle');
 const preview=el('div','detail-preview');const text=el('div','sample-text');setSample(text);text.style.fontSize=state.fontSize+'px';preview.append(text);styles.addEventListener('change',()=>{state.fileIndex=Number(styles.value);setSample(text);applyFont(text,font,state.fileIndex);workbench.attachGlyph(text,font,state.fileIndex,preview);});body.append(field('字重与样式',styles),preview);applyFont(text,font,state.fileIndex);workbench.attachGlyph(text,font,state.fileIndex,preview);
 const favorite=favorites.makeButton(font,true);const quickActions=el('div','detail-quick-actions');quickActions.append(favorite);if(!font.removedAt)quickActions.append(adobeLink.makeButton(font,()=>state.fileIndex));if(!font.removedAt){const classify=button(font.collections.length?'分类 · '+font.collections.length:'加入分类','button',()=>openCollectionPicker([font.id]),'folder');classify.id='detailClassify';quickActions.append(classify);}body.append(quickActions);
 if(state.scope==='trash'){body.append(button('恢复到字体库','button primary',()=>run(async()=>{sync(await api.restore([font.id]));toast('已恢复字体资料');}),'restore'));}
 const license=select(Object.entries(LABEL),font.license,'detailLicense');
 const shapeOptions=[...taxonomy.SHAPES];if(!shapeOptions.includes(font.shape))shapeOptions.push(font.shape);
 const shape=select(shapeOptions.map(x=>[x,x]),font.shape,'detailShape');
 const subtype=select([['','无 / 不适用'],...taxonomy.SUBTYPES.map(x=>[x,x])],font.subtype||'','detailSubtype');
 const tags=el('input');tags.id='detailTags';tags.value=font.tags.join('，');tags.placeholder='例如：标题、复古、客户已授权';
 const source=el('textarea');source.id='detailSource';source.value=font.licenseSource;source.rows=2;source.placeholder='作者声明、订单或许可证地址';
 const licenseNote=el('textarea');licenseNote.id='detailLicenseNote';licenseNote.value=font.licenseNote;licenseNote.rows=3;licenseNote.placeholder='授权主体、范围、期限等';
 const note=el('textarea');note.id='detailNote';note.value=font.note;note.rows=2;note.placeholder='记录项目用途或使用心得';
 body.append(field('授权标签',license),field('字体类型',shape),field('中文细分',subtype));
 const coverage=el('div','coverage-info');coverage.append(el('strong','',taxonomy.coverageSummary(font)));
 if(font.coverage?.verified){coverage.append(el('div','',`英文基本字母 ${font.coverage.basicLatin}/52 · 数字 ${font.coverage.digits}/10`),el('div','',`汉字 ${(font.coverage.scripts?.han||0).toLocaleString()} · 已映射字符 ${font.coverage.characterCount.toLocaleString()}`));}
 else coverage.append(el('div','','无法读取有效字符映射，语言类型暂不推测。'));
 if(font.traits?.length)coverage.append(el('div','',font.traits.join(' · ')));
 coverage.append(el('div','coverage-basis',(font.manualShape?'你已手动分类；自动参考：':'结构依据：')+(font.classificationBasis||'待识别')));
 coverage.title='字符数量来自代表字面，不保证每个字重覆盖一致。'+(font.representative||'');
 body.append(field('字形与语言覆盖',coverage),field('自定义标签（用逗号分开）',tags),field('授权来源',source),field('授权说明',licenseNote),field('我的备注',note));
 const picker=el('div','collections-picker');picker.id='detailCollections';fillDetailCollections(picker,font);body.append(field('加入分类（勾选即保存）',picker));
 const save=button('保存资料','button primary',()=>run(async()=>{
  const patch={tags:tags.value.split(/[,，]/).map(x=>x.trim()).filter(Boolean),licenseSource:source.value,licenseNote:licenseNote.value,note:note.value,collections:[...picker.querySelectorAll('input:checked')].map(x=>x.value)};
  if(shape.value!==font.shape)patch.shape=shape.value;if(subtype.value!==(font.subtype||''))patch.subtype=subtype.value;
  if(license.value!==font.license)patch.license=license.value;
  replaceFont(await api.update(font.id,patch));renderDetail();toast('已保存字体资料');
 }),'check');save.id='saveFontDetails';body.append(save);
 body.append(button('添加授权书 / 许可证副本','button',()=>run(async()=>{const result=await api.attachment(font.id);if(result){replaceFont(result);renderDetail();toast('授权附件已保存在本机');}}),'folder'));
 body.append(el('hr','section-rule'),el('div','detail-label','授权判断依据'),el('div','detail-text',font.basis||'尚未添加许可依据。'));
 if(font.licenseReview){const review=el('div','coverage-info');review.id='licenseReview';review.append(el('strong','',`${font.licenseReview.reviewedAt} 授权复核`),el('div','',font.licenseReview.license==='unknown'?'已继续查找，尚缺可靠许可或对应版本证明。':'已补充作者、官方或发行平台的许可依据。'));if(font.manualLicense||font.manualLicenseEvidence)review.append(el('div','','你已手动编辑；自动复核记录仅作参考。'));if(font.licenseReview.embeddedEvidence){const details=el('details');details.append(el('summary','','查看本地文件中的许可声明'),el('div','detail-text',font.licenseReview.embeddedEvidence));review.append(details);}body.append(review);}
 if(font.manualLicense)body.append(el('div','detail-text','当前授权标签由你手动设置。最初分类：'+font.originalCategory));
 if(font.licenseText){const details=el('details');details.append(el('summary','detail-label','查看字体内嵌许可原文'),el('div','detail-text',font.licenseText));body.append(details);}
 const pathDetails=el('details');pathDetails.append(el('summary','detail-label',`文件位置（${new Set(font.files.map(x=>x.path)).size} 个文件）`),el('div','detail-text',[...new Set(font.files.map(x=>x.path))].join('\n\n')));body.append(pathDetails);
 const actions=el('div','details-actions');actions.append(
  button('在文件夹中显示','text-button',()=>run(()=>api.reveal(font.id,state.fileIndex)),'folder'),
  button('查看 / 安装此字体','text-button',()=>run(()=>api.openFont(font.id,state.fileIndex)),'plus'),
  button('导出字体文件','text-button',()=>run(()=>exportFonts([font.id])),'export'),
  button('在 Windows 中管理 / 卸载','text-button',()=>run(async()=>{await api.systemFonts(font.id);toast('已打开Windows字体设置，字体名称已复制到剪贴板');}),'settings'),
  button('从字体库移除','text-button danger',()=>run(async()=>{sync(await api.remove([font.id]));}),'trash')
 );
 if(font.files.some(x=>x.managed))actions.append(button('删除QY Font中的导入副本','text-button danger',()=>run(async()=>{const result=await api.recycleFiles([font.id]);if(result){sync(result.snapshot);toast(`已删除 ${result.deleted.length} 个导入副本${result.failed.length?'，部分文件未能删除':''}`);}}),'trash'));
 actions.append(el('div','muted','“从库移除”可恢复，不会卸载系统字体。删除导入副本会将文件放入 Windows 回收站。'));body.append(el('hr','section-rule'),actions);panel.append(body);
}
function renderBatch(){
 const bar=$('batchBar');bar.hidden=!state.selectMode;bar.replaceChildren();if(!state.selectMode)return;
 bar.append(el('span','batch-count',`已选 ${state.selected.size} 款`),button('选择本页','text-button',()=>{filtered().slice((state.page-1)*PAGE_SIZE,state.page*PAGE_SIZE).forEach(f=>state.selected.add(f.id));renderCards();}),button('选择筛选结果','text-button',()=>{filtered().forEach(f=>state.selected.add(f.id));renderCards();}),button('清空','text-button',()=>{state.selected.clear();renderCards();}));
 const ids=()=>[...state.selected];
 const actions=state.scope==='trash'?[['恢复','restore',()=>run(async()=>sync(await api.restore(ids())))]]:[['对比','compare',()=>workbench.setCandidates(ids())],['收藏','star',()=>run(async()=>sync(await api.batch(ids(),{favorite:true})))],['归入分类','folder',()=>batchCollection()],['字体类型','library',()=>batchType()],['授权标签','tag',()=>batchLicense()],['导出','export',()=>run(()=>exportFonts(ids()))],['移除','trash',()=>run(async()=>sync(await api.remove(ids())))]];
 for(const [label,ico,fn] of actions){const b=button(label,'button',fn,ico);b.disabled=!state.selected.size;bar.append(b);}
 bar.append(button('结束','text-button',()=>{state.selectMode=false;state.selected.clear();renderCards();}));
}
function modal(title,content,actions=[]){const node=$('modalContent');node.replaceChildren(el('h2','',title),...content);const row=el('div','modal-actions');for(const a of actions)row.append(a);if(actions.length)node.append(row);$('modal').showModal();}
function closeModal(){$('modal').close();}
function collectionTargets(font){return state.selectMode&&state.selected.has(font.id)?[...state.selected]:[font.id];}
function collectionNames(font){return font.collections.map(id=>state.collections.find(c=>c.id===id)?.name).filter(Boolean);}
function clearFontDrag(){draggedFontIds=[];document.body.classList.remove('font-dragging');document.querySelectorAll('.drag-over,.dragging').forEach(node=>node.classList.remove('drag-over','dragging'));api.dockInteraction($('modal').open);}
function bindCollectionDrop(node,collection=null){
 node.classList.add('collection-drop-target');const accepts=e=>Array.from(e.dataTransfer?.types||[]).includes(FONT_DRAG_TYPE);
 node.addEventListener('dragover',e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';node.classList.add('drag-over');});
 node.addEventListener('dragleave',e=>{if(!node.contains(e.relatedTarget))node.classList.remove('drag-over');});
 node.addEventListener('drop',e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();run(async()=>{const ids=JSON.parse(e.dataTransfer.getData(FONT_DRAG_TYPE));clearFontDrag();if(!Array.isArray(ids)||!ids.length||ids.length>10000||ids.some(id=>!state.fonts.some(f=>f.id===id)))throw Error('没有找到可加入分类的字体。');if(collection){const result=await api.assignCollection(ids,collection.id,true);applyCollectionSnapshot(result.snapshot);toast(result.changed?`已将 ${result.changed} 款字体加入「${collection.name}」`:`所选字体已在「${collection.name}」中`);}else openCollectionPicker(ids,true);});});
}
function fillDetailCollections(picker,font){
 picker.replaceChildren();for(const c of state.collections){const label=el('label'),box=el('input');box.type='checkbox';box.value=c.id;box.checked=font.collections.includes(c.id);box.setAttribute('aria-label',c.name);box.addEventListener('change',()=>run(async()=>{try{const result=await api.assignCollection([font.id],c.id,box.checked);applyCollectionSnapshot(result.snapshot);toast('分类已保存');}catch(e){refreshDetailCollections();throw e;}}));label.append(box,document.createTextNode(c.name));picker.append(label);}
 picker.append(button('＋ 新建并加入分类','text-button',()=>openCollectionPicker([font.id],true)));
}
function refreshDetailCollections(){const font=detailFont();if(!font)return;const picker=$('detailCollections');if(picker)fillDetailCollections(picker,font);const quick=$('detailClassify');if(quick){quick.replaceChildren(icon('folder'),document.createTextNode(font.collections.length?'分类 · '+font.collections.length:'加入分类'));quick.title=collectionNames(font).join('、');}}
function applyCollectionSnapshot(snapshot){Object.assign(state,{fonts:snapshot.fonts,trash:snapshot.trash,collections:snapshot.collections});renderNav();renderCards();refreshDetailCollections();}
function openCollectionPicker(ids,focusNew=false){
 ids=[...new Set(ids)].filter(id=>state.fonts.some(f=>f.id===id));if(!ids.length)return;const selected=state.fonts.filter(f=>ids.includes(f.id)),picker=el('div','quick-collection-picker');picker.id='quickCollectionPicker';
 const summary=el('p','collection-summary',ids.length===1?selected[0].family:`已选择 ${ids.length} 款字体`),search=el('input');search.id='quickCollectionSearch';search.type='search';search.placeholder='搜索分类';search.setAttribute('aria-label','搜索分类');
 const list=el('div','quick-collection-list');list.id='quickCollectionList';const status=el('div','collection-save-status','勾选立即保存，可以同时加入多个分类');status.setAttribute('role','status');let busy=false;
 const createRow=el('div','collection-create-row'),name=el('input');name.id='quickCollectionName';name.placeholder='新分类名称';name.maxLength=60;name.setAttribute('aria-label','新分类名称');
 async function save(operation,focusId){if(busy)return;busy=true;status.textContent='正在保存…';picker.querySelectorAll('input,button').forEach(n=>n.disabled=true);try{const result=await operation();applyCollectionSnapshot(result.snapshot);status.textContent='已自动保存';if(result.collection){name.value='';search.value='';toast(`已加入「${result.collection.name}」`);}}catch(e){status.textContent='保存失败，请重试';throw e;}finally{busy=false;if(picker.isConnected){picker.querySelectorAll('input,button').forEach(n=>n.disabled=false);renderChoices();create.disabled=!name.value.trim();if(focusId)list.querySelector(`[data-collection-id="${focusId}"]`)?.focus();}}}
 const create=button('新建并加入','button',()=>run(()=>save(()=>api.createCollectionForFonts(name.value,ids))),'plus');create.disabled=true;name.addEventListener('input',()=>create.disabled=busy||!name.value.trim());name.addEventListener('keydown',e=>{if(e.key==='Enter'&&name.value.trim()){e.preventDefault();run(()=>save(()=>api.createCollectionForFonts(name.value,ids)));}});createRow.append(name,create);
 function renderChoices(){list.replaceChildren();const q=search.value.trim().toLocaleLowerCase(),choices=state.collections.filter(c=>c.name.toLocaleLowerCase().includes(q));for(const c of choices){const selectedFonts=state.fonts.filter(f=>ids.includes(f.id)),count=selectedFonts.filter(f=>f.collections.includes(c.id)).length,label=el('label','collection-choice'),box=el('input');box.type='checkbox';box.dataset.collectionId=c.id;box.setAttribute('aria-label',c.name);box.checked=count===ids.length;box.indeterminate=count>0&&count<ids.length;box.disabled=busy;box.addEventListener('change',()=>{const member=box.checked;run(()=>save(()=>api.assignCollection(ids,c.id,member),c.id));});label.append(box,el('span','collection-choice-name',c.name),el('span','collection-membership',count===ids.length?'已加入':count?`${count} / ${ids.length}`:''));list.append(label);}if(!choices.length)list.append(el('p','collection-empty',state.collections.length?'没有匹配分类，可以在下方新建。':'还没有分类，在下方新建后会自动加入所选字体。'));}
 search.addEventListener('input',renderChoices);picker.append(summary,search,list,status,createRow);renderChoices();modal(ids.length===1?'加入分类':'批量归类',[picker],[button('完成','button primary',closeModal)]);(focusNew?name:search).focus();
}
function promptText(title,initial,onSave){const input=el('input');input.value=initial;input.maxLength=60;input.placeholder='例如：视频字幕、品牌标题';modal(title,[input],[button('取消','button',closeModal),button('保存','button primary',()=>run(async()=>{await onSave(input.value);closeModal();}))]);input.focus();input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();run(async()=>{await onSave(input.value);closeModal();});}});}
function newCollection(){promptText('建立字体分类','',async name=>{sync(await api.createCollection(name));toast('已创建分类');renderDetail();});}
function collectionMenu(c){modal('管理“'+c.name+'”',[el('p','','重命名或删除分类，不会删除字体文件。')],[button('取消','button',closeModal),button('重命名','button',()=>{closeModal();promptText('重命名分类',c.name,async name=>sync(await api.renameCollection(c.id,name)));}),button('删除分类','button danger',()=>run(async()=>{closeModal();sync(await api.deleteCollection(c.id));}))]);}
function batchCollection(){
 openCollectionPicker([...state.selected]);
}
function batchLicense(){const picker=select(Object.entries(LABEL),'unknown');modal('设置授权标签',[el('p','',`修改所选 ${state.selected.size} 款字体的授权标签。请按你持有的许可设置；原始依据会保留。`),picker],[button('取消','button',closeModal),button('保存标签','button primary',()=>run(async()=>{sync(await api.batch([...state.selected],{license:picker.value}));closeModal();toast('已更新授权标签');}))]);}
function batchType(){const picker=select(taxonomy.SHAPES.map(x=>[x,x]),'未分类');modal('批量设置字体类型',[el('p','',`为所选 ${state.selected.size} 款字体设置类型；这是手动分类，后续识别不会覆盖。`),picker],[button('取消','button',closeModal),button('保存类型','button primary',()=>run(async()=>{sync(await api.batch([...state.selected],{shape:picker.value,subtype:''}));closeModal();toast('已更新字体类型');}))]);}
async function importFonts(folder=false){const result=await(folder?api.importFolder():api.importFonts());showImportResult(result);}
function showImportResult(result){if(!result)return;sync(result.snapshot);toast(`导入 ${result.imported.length} 个文件，重复 ${result.duplicates.length} 个${result.failed.length?'，失败 '+result.failed.length+' 个':''}`);if(result.failed.length)showReport('部分字体未能导入',result.failed.map(x=>x.file+'\n'+x.error).join('\n\n'));}
async function exportFonts(ids){const result=await api.exportFonts(ids);if(!result)return;toast(`导出 ${result.exported.length} 个文件，跳过相同文件 ${result.skipped.length} 个${result.failed.length?'，失败 '+result.failed.length+' 个':''}`);if(result.failed.length)showReport('部分文件未能导出',result.failed.map(x=>x.file+'\n'+x.error).join('\n\n'));}
function showReport(title,details){modal(title,[el('div','details',details)],[button('知道了','button primary',closeModal)]);}
function menu(){
 const action=(title,description,ico,fn)=>{const b=button('','menu-action',()=>{closeModal();run(fn);},ico);const label=el('div','',title);label.append(el('span','',description));b.append(label);return b;};
 const toggle=(title,description,checked,ico,onChange)=>{const row=el('label','menu-toggle');const text=el('div','menu-toggle-text');text.append(el('strong','',title),el('span','',description));const switchWrap=el('span','switch');const input=el('input');input.type='checkbox';input.checked=checked;input.setAttribute('role','switch');const track=el('span','switch-track');switchWrap.append(input,track);input.addEventListener('change',()=>run(async()=>{await onChange(input.checked);}));row.append(icon(ico),text,switchWrap);return row;};
 modal('字体库工具',[
  toggle('启动时自动扫描','打开后每次启动都会扫描系统和当前用户字体',Boolean(state.autoScanOnLaunch),'refresh',async enabled=>{state.settings=await api.settings({autoScanOnLaunch:enabled});state.autoScanOnLaunch=enabled;toast(enabled?'已开启启动时自动扫描':'已关闭启动时自动扫描');}),
  action('上次扫描结果','查看扫描数量及未能读取的文件','info',async()=>{const result=state.settings.lastSystemScan;if(!result){showReport('扫描结果','还没有扫描记录，点击右上角“扫描字体”开始。');return;}showReport('上次扫描结果',`检查 ${result.checked} 个文件，新增 ${result.added} 款字体；未能读取 ${result.failed} 个文件。\n\n`+(result.failures||[]).map(f=>f.file+'\n'+f.error).join('\n\n'));}),
  toggle('屏幕边缘吸附','拖到左右屏幕边缘吸附；移开鼠标后收起，悬停展开',state.settings.edgeDock!==false,'settings',async enabled=>{state.settings=await api.settings({edgeDock:enabled});if(!enabled)await api.dock('float');toast(enabled?'已开启屏幕边缘吸附':'已关闭屏幕边缘吸附');}),
  action('退出吸附，恢复浮动窗口','随时也可以直接拖动窗口离开屏幕边缘','restore',()=>api.dock('float')),
  action('从文件夹导入','包含子文件夹中的字体；相同内容自动跳过','folder',()=>importFonts(true)),
  action('备份字体资料','导出收藏、分类、授权和路径；不包含字体二进制文件','export',async()=>{const result=await api.backup();if(result)toast('资料备份已保存');}),
  action('导入资料备份','合并其他时间保存的QY Font资料备份','import',async()=>{const result=await api.restoreBackup();if(result){sync(result.snapshot);toast('已合并 '+result.total+' 款字体资料');}}),
  action('打开本地数据文件夹','字体副本、许可证附件与字体资料库','folder',()=>api.dataFolder()),
  action('Windows 字体设置','管理电脑已安装字体，卸载前检查旧工程依赖','settings',()=>api.systemFonts())
 ],[button('关闭','button',closeModal)]);
}
function normalizeColor(value){
 let text=String(value||'').trim();
 if(/^#[0-9a-f]{3}$/i.test(text))return '#'+text.slice(1).split('').map(c=>c+c).join('');
 if(/^#[0-9a-f]{6}$/i.test(text))return text.toLowerCase();
 let match=text.match(/^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/i)||text.match(/^(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})$/);
 if(match){const rgb=[match[1],match[2],match[3]].map(n=>Math.max(0,Math.min(255,Number(n))));return '#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join('');}
 return null;
}
function applyPreviewColor(value,persist=false){
 const hex=normalizeColor(value)||state.previewColor||'#1f2d3d';
 state.previewColor=hex;
 document.documentElement.style.setProperty('--preview-color',hex);
 const picker=$('previewColor'),text=$('previewColorText');
 if(picker&&picker.value!==hex)picker.value=hex;
 if(text&&document.activeElement!==text)text.value=hex.toUpperCase();
 if(persist)saveSettings();
}
function saveSettings(){clearTimeout(settingsTimer);settingsTimer=setTimeout(()=>run(()=>api.settings({previewText:state.previewText,fontSize:state.fontSize,previewMode:state.paper,view:state.view,previewColor:state.previewColor})),500);}
function updatePreview(){if(state.glyphOnly)$('glyphFilterStatus').textContent='正在核对样字…';state.previewText=$('previewText').value;state.fontSize=Number($('fontSize').value);$('fontSizeLabel').textContent=state.fontSize;clearTimeout(previewTimer);previewTimer=setTimeout(()=>{renderCards();const font=detailFont(),sample=$('detailPanel').querySelector('.detail-preview .sample-text');if(font&&sample){setSample(sample);delete sample.dataset.marked;sample.style.fontSize=state.fontSize+'px';applyFont(sample,font,state.fileIndex);workbench.attachGlyph(sample,font,state.fileIndex);}saveSettings();},160);}
const favorites=window.FontFavorites.create({api,getFont:id=>[...state.fonts,...state.trash].find(f=>f.id===id),commit:commitFavorite,icon,el,onError:message=>toast(message,true)});
const adobeLink=window.AdobeFontLink.create({api,$,el,button,toast,renderCards});
const workbench=window.FontWorkbench.create({api,state,$,el,button,toast,run,sampleFor,applyFont,setSample,renderCards,navigate,filtered,displayIndex,openCollectionPicker,photoshopButton:(font,index)=>adobeLink.makeButton(font,index)});
function wire(){
 adobeLink.mount();
 $('edgeCollapse').addEventListener('click',()=>run(async()=>{applyTauriDock(await api.dock('collapse'));}));
 let interactionTimer;const updateInteraction=()=>api.dockInteraction($('modal').open);new MutationObserver(updateInteraction).observe($('modal'),{attributes:true,attributeFilter:['open']});document.addEventListener('keydown',()=>{api.dockInteraction(true);clearTimeout(interactionTimer);interactionTimer=setTimeout(updateInteraction,1800);});
 api.onDockState(value=>{state.dock=value;state.settings.edgeDock=value.enabled;$('edgeCollapse').title=value.side?'当前已吸附；移开鼠标后自动收起。点此立即收起。':'收缩到屏幕侧边，悬停标签展开';});
 const shapeFilter=$('shapeFilter');shapeFilter.replaceChildren(el('option','','所有类型'));shapeFilter.firstChild.value='';for(const [label,values] of [['基本类型',taxonomy.SHAPES],['中文细分',taxonomy.SUBTYPES],['字形特征',taxonomy.TRAITS]]){const group=el('optgroup');group.label=label;for(const value of values){const option=el('option','',value);option.value=value;group.append(option);}shapeFilter.append(group);}
 const languageFilter=$('languageFilter');languageFilter.replaceChildren(el('option','','所有语言'));languageFilter.firstChild.value='';for(const [value,label] of taxonomy.LANGUAGES){const option=el('option','',label);option.value=value;languageFilter.append(option);}languageFilter.title='按字体文件的实际字符映射筛选，不按字体名字判断语言。';
 $('taxonomyHelp').addEventListener('click',()=>showReport('字体分类说明','基本类型：衬线、无衬线、等宽、手写、书法、展示装饰、像素点阵、哥特黑字、符号图标。\n\n中文细分：黑体、宋体明朝、仿宋、楷体、圆体、行草隶篆与钢笔。\n\n纯英文 / 拉丁：支持英文字母，且未映射到其他文字脚本；多语言字体请用“支持英文”筛选。\n\n中文 / 汉字按实际汉字覆盖筛选；不保证简繁字齐全，也不保证各个字重相同。\n\n类型参考名称与字体内结构标记；可以在详情中手动修正，也可以批量设置。手动分类不会被自动识别覆盖。\n\n快速分类旁的数字是全库数量；类型、语言、授权和收藏可以组合筛选。'));
 $('searchIcon').append(icon('search'));$('gridView').append(icon('grid'));$('listView').append(icon('list'));$('moreActions').append(icon('more'));$('moreActions').setAttribute('aria-label','导入导出与备份工具');$('settings').append(icon('settings'));
 $('refreshFonts').append(icon('refresh'),document.createTextNode('扫描字体'));$('refreshFonts').title='扫描系统字体目录、当前用户字体目录及已注册的字体路径';$('importFonts').append(icon('plus'),document.createTextNode('导入字体'));
 $('coverageOnly').addEventListener('change',()=>{state.glyphOnly=$('coverageOnly').checked;state.page=1;render();});
 $('search').addEventListener('input',()=>{state.search=$('search').value.trim();state.page=1;render();});
 $('shapeFilter').addEventListener('change',()=>{state.shape=$('shapeFilter').value;state.page=1;render();});
 $('languageFilter').addEventListener('change',()=>{state.language=$('languageFilter').value;state.page=1;render();});
 $('sortBy').addEventListener('change',()=>{state.sort=$('sortBy').value;state.page=1;renderCards();});
 $('gridView').addEventListener('click',()=>{state.view='grid';$('gridView').classList.add('active');$('listView').classList.remove('active');renderCards();saveSettings();});
 $('listView').addEventListener('click',()=>{state.view='list';$('listView').classList.add('active');$('gridView').classList.remove('active');renderCards();saveSettings();});
 $('previewText').addEventListener('input',updatePreview);$('fontSize').addEventListener('input',updatePreview);
 $('previewColor').addEventListener('input',()=>applyPreviewColor($('previewColor').value,false));
 $('previewColor').addEventListener('change',()=>applyPreviewColor($('previewColor').value,true));
 $('previewColorText').addEventListener('input',()=>{const hex=normalizeColor($('previewColorText').value);if(hex)applyPreviewColor(hex,false);});
 $('previewColorText').addEventListener('change',()=>{const hex=normalizeColor($('previewColorText').value);if(hex)applyPreviewColor(hex,true);else{$('previewColorText').value=state.previewColor.toUpperCase();toast('颜色格式示例：#1F2D3D 或 rgb(31,45,61)',true);}});
 for(const mode of ['light','dark'])$(mode+'Paper').addEventListener('click',()=>{state.paper=mode;$('lightPaper').classList.toggle('active',mode==='light');$('darkPaper').classList.toggle('active',mode==='dark');renderCards();saveSettings();});
 $('selectionMode').addEventListener('click',()=>{state.selectMode=!state.selectMode;state.selected.clear();renderCards();});
 $('clearFilters').addEventListener('click',()=>{state.search='';state.shape='';state.language='';state.glyphOnly=false;$('coverageOnly').checked=false;state.page=1;$('search').value='';$('shapeFilter').value='';$('languageFilter').value='';render();});
 $('newCollection').addEventListener('click',newCollection);$('newCollectionBottom').addEventListener('click',newCollection);
 bindCollectionDrop($('newCollection'));bindCollectionDrop($('newCollectionBottom'));document.addEventListener('dragstart',e=>{if(e.dataTransfer?.types.includes(FONT_DRAG_TYPE))api.dockInteraction(true);});document.addEventListener('dragend',clearFontDrag);
 $('importFonts').addEventListener('click',()=>run(importFonts));$('moreActions').addEventListener('click',menu);$('settings').addEventListener('click',menu);
 $('refreshFonts').addEventListener('click',()=>run(async()=>{$('refreshFonts').disabled=true;try{const result=await api.scan();applyScanSnapshot(result.snapshot);toast(`扫描 ${result.checked} 个文件，新增 ${result.added} 款字体${result.failed?'，'+result.failed+' 个文件未解析':''}`);}finally{$('refreshFonts').disabled=false;}}));
 $('modalForm').addEventListener('submit',e=>e.preventDefault());$('modal').addEventListener('click',e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}});
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(['compare','watch','market'].includes(state.scope))navigate('all');$('search').focus();}if(e.key==='Escape'&&!$('modal').open){state.detailId=null;state.selectMode=false;state.selected.clear();render();}});
 let drag=0;document.addEventListener('dragenter',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();drag++;$('dropOverlay').hidden=false;}});document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();});document.addEventListener('dragleave',e=>{if(e.dataTransfer?.types.includes('Files')&&--drag<=0){drag=0;$('dropOverlay').hidden=true;}});document.addEventListener('drop',e=>{if(e.dataTransfer.types.includes(FONT_DRAG_TYPE)){e.preventDefault();clearFontDrag();return;}if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();drag=0;$('dropOverlay').hidden=true;run(async()=>{const paths=[...e.dataTransfer.files].map(f=>api.pathForFile(f)).filter(Boolean);if(paths.length)showImportResult(await api.importPaths(paths));});});
 window.addEventListener('qyfont-drop-paths',event=>{const paths=Array.isArray(event.detail)?event.detail.filter(Boolean):[];if(!paths.length)return;run(async()=>{showImportResult(await api.importPaths(paths));});});
 api.onProgress(p=>{$('progress').hidden=p.stage==='完成';$('progressText').textContent=`${p.stage} ${p.current}/${p.total} ${p.detail}`;$('progressValue').max=p.total||1;$('progressValue').value=p.current;});
 api.onMarketProgress(p=>{const previous=state.marketProgress[p.id];state.marketProgress[p.id]=p;if(state.scope==='market'&&(!previous||previous.stage!==p.stage||(p.received||0)-(previous.received||0)>=1024*1024))renderMarket();});
 api.onMarketCatalogProgress(p=>{if(!state.marketRefreshing)return;state.marketStatus=p.message||'正在更新目录…';if(state.scope==='market')renderMarket();});
 api.onLibraryChanged(event=>{applyScanSnapshot(event.snapshot);if(event.error)toast((event.kind==='watch'?'监听收录未完成：':'字体扫描未完成：')+event.error,true);else if(event.result)toast(`${event.kind==='watch'?'监听收录完成':'自动扫描完成'}：${event.result.checked} 个文件，新增 ${event.result.added} 款字体${event.result.failed?'，部分文件未能解析':''}`);});
}
wire();
const dockHandle=document.createElement('div');dockHandle.id='tauriDockHandle';dockHandle.setAttribute('role','button');dockHandle.setAttribute('aria-label','展开 QY Font');dockHandle.innerHTML='<img src="branding/user-logo.png" alt=""><span>QY</span>';document.body.append(dockHandle);
const dockStyle=document.createElement('style');dockStyle.textContent='#tauriDockHandle{display:none;position:fixed;inset:0;z-index:99999;background:#fff;border:1px solid #b4cdff;border-radius:14px;box-sizing:border-box;color:#2d69e8;cursor:pointer;flex-direction:column;align-items:center;justify-content:center;gap:8px;font:600 15px system-ui,sans-serif;user-select:none}#tauriDockHandle:hover{background:#edf4ff}#tauriDockHandle img{width:32px;height:32px;object-fit:contain;mix-blend-mode:multiply}#tauriDockHandle span{font-size:10px;letter-spacing:2px;writing-mode:vertical-rl}body.tauri-dock-collapsed #tauriDockHandle{display:flex}body.tauri-dock-collapsed .app-shell{visibility:hidden}';document.head.append(dockStyle);
function applyTauriDock(value){const collapsed=Boolean(value&&value.collapsed);clearTimeout(window.__dockOverlayTimer);if(!collapsed){document.body.classList.remove('tauri-dock-collapsed');return;}window.__dockOverlayTimer=setTimeout(()=>{if(window.innerWidth<240){document.body.classList.add('tauri-dock-collapsed');$('toast').hidden=true;}},80);}
dockHandle.addEventListener('click',()=>run(async()=>applyTauriDock(await api.dock('float'))));
dockHandle.addEventListener('mouseenter',()=>{if(document.body.classList.contains('tauri-dock-collapsed'))run(async()=>applyTauriDock(await api.dock('float')));});
api.onDockState(applyTauriDock);
run(async()=>{const data=await api.boot();if(data.settings.previewPreset!==PREVIEW_PRESET)data.settings=await api.settings({previewText:DEFAULT_PREVIEW,previewPreset:PREVIEW_PRESET,previewMode:'light'});Object.assign(state,{previewText:data.settings.previewText||DEFAULT_PREVIEW,fontSize:Number(data.settings.fontSize)||42,paper:data.settings.previewMode==='dark'?'dark':'light',view:data.settings.view==='list'?'list':'grid',previewColor:normalizeColor(data.settings.previewColor)||'#1f2d3d'});applyPreviewColor(state.previewColor,false);$('previewText').value=state.previewText;$('fontSize').value=state.fontSize;$('fontSizeLabel').textContent=state.fontSize;$('gridView').classList.toggle('active',state.view==='grid');$('listView').classList.toggle('active',state.view==='list');$('lightPaper').classList.toggle('active',state.paper==='light');$('darkPaper').classList.toggle('active',state.paper==='dark');sync(data);if(data.warning)toast(data.warning,true);loadMarket().catch(()=>{});});

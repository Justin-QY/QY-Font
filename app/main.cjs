const {app,BrowserWindow,ipcMain,dialog,shell,protocol,net,Menu,clipboard,screen}=require('electron');
const {EdgeDock}=require('./dock.cjs');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {Library,EXTENSIONS,text}=require('./library.cjs');
const {discoverFontFiles,readRegistryFontPaths,runFontScan,applyFontScan}=require('./font-scan.cjs');
const {FontMarket}=require('./market.cjs');
const {GlyphChecker}=require('./glyph-check.cjs');
const {WatchedFolders}=require('./watched-folders.cjs');
const {PhotoshopBridge}=require('./photoshop.cjs');
const {IllustratorBridge}=require('./illustrator.cjs');
const {installCloseBehavior}=require('./close-behavior.cjs');
const buildConfigFile=path.join(__dirname,'..','distribution.json');
const shareBuild=fs.existsSync(buildConfigFile)&&JSON.parse(fs.readFileSync(buildConfigFile,'utf8')).mode==='share';
const root=process.env.QYFONT_DATA_DIR||path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'QYFont');
app.setPath('userData',path.join(root,'runtime'));
app.setName('QY Font');
protocol.registerSchemesAsPrivileged([{scheme:'qyfont',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}},{scheme:'qyfont-market',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
let win,library,market,dock,watchedFolders,glyphChecker,photoshopBridge,illustratorBridge,closeBehavior,busy=false,scanning=false,fontMetadata={};
const ownWindow=event=>{if(event.sender!==win?.webContents||!event.senderFrame?.url.startsWith(pathToFileURL(path.join(__dirname,'ui','index.html')).href))throw Error('拒绝来自未知页面的操作。');};
function handle(name,fn){ipcMain.handle('fonts:'+name,async(event,...args)=>{ownWindow(event);try{return {ok:true,value:await fn(...args)};}catch(e){return {ok:false,error:e.message||'操作失败，请重试。'};}});}
function snapshot(){return {fonts:library.list(),trash:library.list({trash:true}),collections:library.collections(),settings:library.data.settings,scanning,busy:busy||Boolean(watchedFolders?.running),watchedFolders:watchedFolders?.list()||[],autoScanOnLaunch:library.data.settings.autoScanOnLaunch??shareBuild,dock:dock?.state(),root:library.root,warning:library.warning,version:app.getVersion()};}
function progress(stage,current,total,detail=''){win?.webContents.send('fonts:progress',{stage,current,total,detail});}
async function importPaths(paths){
 if(busy)throw Error('还有一个文件任务正在进行，请稍后。');
 if(!Array.isArray(paths)||paths.length>10000||paths.some(p=>typeof p!=='string'||!path.isAbsolute(p)))throw Error('导入路径无效。');
 busy=true;const result={imported:[],duplicates:[],failed:[]};
 try{for(const [i,file] of paths.entries()){
  progress('导入字体',i+1,paths.length,path.basename(file));
  try{const r=await library.importFont(file);(r.duplicate?result.duplicates:result.imported).push(r);}catch(error){result.failed.push({file,error:error.message});}
  await new Promise(resolve=>setImmediate(resolve));
 }}finally{busy=false;progress('完成',paths.length,paths.length);}
 return {...result,snapshot:snapshot()};
}
async function chooseImport(folder=false){
 const answer=await dialog.showOpenDialog(win,{title:folder?'选择字体文件夹':'导入字体',buttonLabel:'导入',properties:folder?['openDirectory']:['openFile','multiSelections'],filters:folder?undefined:[{name:'字体文件',extensions:['ttf','otf','ttc','otc','woff','woff2']}]});
 if(answer.canceled)return null;
 let paths=answer.filePaths;
 if(folder){paths=[];const visit=async(dir,depth=0)=>{if(depth>12||paths.length>=10000)return;for(const entry of await fs.promises.readdir(dir,{withFileTypes:true})){if(entry.isSymbolicLink())continue;const file=path.join(dir,entry.name);if(entry.isDirectory())await visit(file,depth+1);else if(EXTENSIONS.has(path.extname(entry.name).toLowerCase()))paths.push(file);}};await visit(answer.filePaths[0]);}
 return importPaths(paths);
}
async function seed(){
 if(shareBuild)return;
 const base=path.join(__dirname,'..','seed');
 if(library.data.fonts.length||!fs.existsSync(path.join(base,'families.json')))return;
 const families=JSON.parse(await fs.promises.readFile(path.join(base,'families.json'),'utf8'));
 const faces=JSON.parse(await fs.promises.readFile(path.join(base,'faces.json'),'utf8'));
 library.seed(families,faces);
}
async function scanSystemFonts(automatic=false){
 if(busy)throw Error('请等待当前文件任务结束。');busy=true;scanning=true;let result;
 const notify=payload=>{if(win&&!win.isDestroyed())win.webContents.send('fonts:libraryChanged',{snapshot:snapshot(),...payload});};
 notify();progress('查找本机字体',0,1,'正在读取系统和当前用户的已安装字体');
 try{
  const directories=[path.join(process.env.WINDIR||'C:\\Windows','Fonts'),path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Microsoft','Windows','Fonts')];
  const registryPaths=await readRegistryFontPaths(directories),files=await discoverFontFiles(directories,registryPaths);
  const scanned=await runFontScan({files,cache:library.data.scanCache||{},existing:[...library.list(),...library.list({trash:true})]},p=>progress('扫描本机字体',p.current,p.total,p.detail));
  result=applyFontScan(library,scanned);Object.assign(fontMetadata,scanned.metadata);return {...result,snapshot:{...snapshot(),scanning:false,busy:false}};
 }catch(error){if(automatic)notify({error:error.message});throw error;}
 finally{busy=false;scanning=false;progress('完成',1,1);notify(result&&automatic?{result}:{});}
}
function registerHandlers(){
 handle('closeWindow',action=>closeBehavior.respond(action));
 handle('closeWindowState',()=>closeBehavior?.isPromptOpen()||false);
 handle('photoshopStatus',options=>{if(options!==undefined&&(!options||typeof options!=='object'||Array.isArray(options)||'launch'in options&&typeof options.launch!=='boolean'))throw Error('PS连接参数无效。');return photoshopBridge.status({launch:options?.launch===true});});
 handle('photoshopApply',(id,index,target)=>{
  const font=library.get(id);if(font.removedAt)throw Error('请先从回收站恢复这款字体。');if(!Number.isInteger(index)||index<0||!font.files[index])throw Error('字体样式不存在。');
  const postscript=font.files[index].postscript;if(!postscript)throw Error('这个字重缺少PS字体标识，请换一个字重或重新扫描。');
  if(!target||typeof target!=='object'||Array.isArray(target))throw Error('请先连接Photoshop并选择文字图层。');
  if(process.env.QYFONT_PS_DOCUMENT_GUARD&&String(target.documentId)!==process.env.QYFONT_PS_DOCUMENT_GUARD)throw Error('测试会话拒绝修改非测试文档。');
  return photoshopBridge.apply({postscript,documentId:target.documentId,layerId:target.layerId,returnFocus:target.returnFocus===true});
 });
 handle('illustratorStatus',options=>{if(options!==undefined&&(!options||typeof options!=='object'||Array.isArray(options)||'launch'in options&&typeof options.launch!=='boolean'))throw Error('AI连接参数无效。');return illustratorBridge.status({launch:options?.launch===true});});
 handle('illustratorApply',(id,index,target)=>{
  const font=library.get(id);if(font.removedAt)throw Error('请先从回收站恢复这款字体。');if(!Number.isInteger(index)||index<0||!font.files[index])throw Error('字体样式不存在。');
  const postscript=font.files[index].postscript;if(!postscript)throw Error('这个字重缺少PostScript字体标识，请换一个字重或重新扫描。');
  if(!target||typeof target!=='object'||Array.isArray(target))throw Error('请先连接Illustrator并选择文字对象。');
  if(process.env.QYFONT_AI_DOCUMENT_GUARD&&String(target.documentId)!==process.env.QYFONT_AI_DOCUMENT_GUARD)throw Error('测试会话拒绝修改非测试文档。');
  return illustratorBridge.apply({postscript,documentId:target.documentId,itemId:target.itemId,returnFocus:target.returnFocus===true});
 });
 handle('checkGlyphs',async(jobs,sample)=>{
  if(!Array.isArray(jobs)||jobs.length>64||typeof sample!=='string'||sample.length>500)throw Error('字符核对请求无效。');
  const files=jobs.map(job=>{const font=library.get(job?.id),index=job.index;if(!Number.isInteger(index)||index<0||!font.files[index])throw Error('字体样式不存在。');const file=font.files[index];return {id:font.id,index,path:file.path,face:file.face||0};});
  return glyphChecker.check(files,sample);
 });
 handle('watchFolders',async(action,id,enabled)=>{
  if(action==='add'){const answer=await dialog.showOpenDialog(win,{title:'选择要自动收录的字体文件夹',buttonLabel:'监听此文件夹',properties:['openDirectory']});if(answer.canceled)return null;watchedFolders.add(answer.filePaths[0]);}
  else if(action==='remove')watchedFolders.remove(id);
  else if(action==='toggle')watchedFolders.toggle(id,enabled);
  else if(action==='scan'){const result=await watchedFolders.flush();return {result,snapshot:snapshot()};}
  else throw Error('未知监听文件夹操作。');return {snapshot:snapshot()};
 });
 handle('outline',async(id,index,sample)=>{
  const fontRecord=library.get(id).files[index];if(!fontRecord)throw Error('字体样式不存在。');
  const fontkit=await import('fontkit');const container=await fontkit.open(fontRecord.path);
  const font=container.fonts?container.fonts[fontRecord.face||0]:container;if(!font)throw Error('集合字体字面不存在。');
  const run=font.layout(text(sample,100)),glyphs=[];let x=0,y=0;
  for(let i=0;i<run.glyphs.length;i++){const p=run.positions[i];glyphs.push({d:run.glyphs[i].path.toSVG(),x:x+p.xOffset,y:y+p.yOffset});x+=p.xAdvance;y+=p.yAdvance;}
  return {glyphs,width:Math.max(1,x),ascent:font.ascent,descent:font.descent};
 });
 handle('boot',()=>snapshot());
 handle('update',(id,patch)=>library.update(id,patch));
 handle('batch',(ids,patch)=>{library.batchUpdate(ids,patch);return snapshot();});
 handle('createCollection',name=>{library.createCollection(name);return snapshot();});
 handle('assignCollection',(ids,collectionId,member)=>({changed:library.assignCollection(ids,collectionId,member),snapshot:snapshot()}));
 handle('createCollectionForFonts',(name,ids)=>({...library.createCollectionForFonts(name,ids),snapshot:snapshot()}));
 handle('renameCollection',(id,name)=>{library.renameCollection(id,name);return snapshot();});
 handle('deleteCollection',async id=>{
  const c=library.collections().find(x=>x.id===id);if(!c)throw Error('分类不存在。');
  const r=await dialog.showMessageBox(win,{type:'question',title:'删除分类',message:`删除“${c.name}”分类？`,detail:'字体和收藏会保留，只移除这个分类。',buttons:['保留','删除分类'],defaultId:0,cancelId:0});
  if(r.response===1)library.deleteCollection(id);return snapshot();
 });
 handle('importFonts',()=>chooseImport());handle('importFolder',()=>chooseImport(true));
 handle('importPaths',paths=>importPaths(paths));
 handle('exportFonts',async ids=>{
  library.assertIds(ids);
  const selection=await dialog.showOpenDialog(win,{title:'选择字体导出文件夹',buttonLabel:'导出到这里',properties:['openDirectory','createDirectory']});
  if(selection.canceled)return null;
  const result=await library.exportFonts(ids,selection.filePaths[0]);
  const manifest={exportedAt:new Date().toISOString(),fonts:ids.map(id=>{const f=library.get(id);return {family:f.family,license:f.license,source:f.licenseSource,note:f.licenseNote,tags:f.tags};}),result};
  await fs.promises.writeFile(path.join(selection.filePaths[0],'QY Font-字体资料-'+Date.now()+'.json'),JSON.stringify(manifest,null,2));
  return {...result,directory:selection.filePaths[0]};
 });
 handle('backup',async()=>{
  const answer=await dialog.showSaveDialog(win,{title:'备份收藏、分类和授权资料',defaultPath:'QY Font资料备份-'+new Date().toISOString().slice(0,10)+'.json',filters:[{name:'QY Font资料备份',extensions:['json']}]});
  if(answer.canceled)return null;await fs.promises.writeFile(answer.filePath,JSON.stringify(library.exportCatalog(),null,2));return answer.filePath;
 });
 handle('restoreBackup',async()=>{
  const answer=await dialog.showOpenDialog(win,{title:'导入QY Font资料备份',properties:['openFile'],filters:[{name:'QY Font资料备份',extensions:['json']}]});
  if(answer.canceled)return null;
  if((await fs.promises.stat(answer.filePaths[0])).size>80*1024*1024)throw Error('备份过大，超过80MB。');
  const data=JSON.parse(await fs.promises.readFile(answer.filePaths[0],'utf8'));library.validate(data);
  const confirm=await dialog.showMessageBox(win,{type:'question',title:'导入资料备份',message:`合并 ${data.fonts.length} 款字体的资料？`,detail:'同一字体的收藏、分类和授权会采用备份中的内容。字体文件不会复制或删除。',buttons:['取消','合并资料'],defaultId:0,cancelId:0});
  if(confirm.response!==1)return null;const result=library.importCatalog(data);library.enrichTypes(fontMetadata);return {...result,snapshot:snapshot()};
 });
 handle('remove',async ids=>{
  library.assertIds(ids);
  const r=await dialog.showMessageBox(win,{type:'question',title:'移入QY Font回收站',message:`从字体库移除 ${ids.length} 款字体？`,detail:'这不会删除硬盘文件，也不会卸载Windows已安装字体。可在“回收站”恢复。',buttons:['取消','移入回收站'],defaultId:0,cancelId:0});
  if(r.response===1)library.remove(ids);return snapshot();
 });
 handle('restore',ids=>{library.restore(ids);return snapshot();});
 handle('recycleFiles',async ids=>{
  const {files,affected}=library.managedDeletionPlan(ids);
  if(!files.length)throw Error('所选字体没有由QY Font保管的文件。电脑原有字体请通过Windows字体设置卸载。');
  const r=await dialog.showMessageBox(win,{type:'warning',title:'删除QY Font保管的字体文件',message:`将 ${files.length} 个字体文件放入Windows回收站？`,detail:'只处理QY Font独立库中的导入文件。原始导入位置和系统字体不会改动。\n\n涉及 '+affected.length+' 款字体（集合文件可能包含多个家族）：\n'+affected.slice(0,12).map(f=>f.family).join('、'),buttons:['取消','删除导入副本'],defaultId:0,cancelId:0});
  if(r.response!==1)return null;
  const deleted=[],failed=[];for(const file of files){try{await shell.trashItem(file);deleted.push(file);}catch(error){failed.push({file,error:error.message});}}
  const next=JSON.parse(JSON.stringify(library.data));for(const f of next.fonts){if(f.files.some(x=>deleted.includes(x.path))){f.fileStatus='导入副本已移至Windows回收站；还原文件后可继续使用。';if(!f.files.some(x=>fs.existsSync(x.path)))f.removedAt=new Date().toISOString();}}library.commit(next);
  return {deleted,failed,snapshot:snapshot()};
 });
 handle('reveal',(id,index=0)=>{const f=library.get(id),file=f.files[index];if(!file||!fs.existsSync(file.path))throw Error('文件不存在，可能已移动或磁盘未连接。');shell.showItemInFolder(file.path);return true;});
 handle('openFont',async(id,index=0)=>{const file=library.get(id).files[index];if(!file||!EXTENSIONS.has(path.extname(file.path).toLowerCase()))throw Error('字体文件无效。');const error=await shell.openPath(file.path);if(error)throw Error(error);return true;});
 handle('dataFolder',()=>shell.openPath(library.root));
 handle('systemFonts',async id=>{
  if(id){const f=library.get(id);clipboard.writeText(f.family);}
  await shell.openExternal('ms-settings:fonts');return true;
 });
 handle('attachment',async id=>{
  library.get(id);const answer=await dialog.showOpenDialog(win,{title:'保存授权书或许可证副本',properties:['openFile'],filters:[{name:'授权资料',extensions:['pdf','txt','md','png','jpg','jpeg','webp']}]});
  if(answer.canceled)return null;const src=answer.filePaths[0];if((await fs.promises.stat(src)).size>30*1024*1024)throw Error('附件超过30MB。');
  const dir=path.join(library.root,'licenses',id);await fs.promises.mkdir(dir,{recursive:true});const destination=path.join(dir,Date.now()+'-'+path.basename(src));await fs.promises.copyFile(src,destination);library.update(id,{note:library.get(id).note+'\n授权附件：'+destination});return library.get(id);
 });
 handle('settings',patch=>{
  const next=JSON.parse(JSON.stringify(library.data));
  for(const k of ['previewText','previewPreset','fontSize','previewMode','view'])if(k in patch)next.settings[k]=typeof patch[k]==='number'?patch[k]:text(patch[k],500);
  if('edgeDock'in patch){if(typeof patch.edgeDock!=='boolean')throw Error('吸附设置格式错误。');next.settings.edgeDock=patch.edgeDock;}
  if('autoScanOnLaunch'in patch){if(typeof patch.autoScanOnLaunch!=='boolean')throw Error('自动扫描设置格式错误。');next.settings.autoScanOnLaunch=patch.autoScanOnLaunch;}
  if('compareFonts'in patch){if(!Array.isArray(patch.compareFonts)||patch.compareFonts.length>6||new Set(patch.compareFonts.map(x=>x?.id)).size!==patch.compareFonts.length||patch.compareFonts.some(x=>!x||!Number.isInteger(x.index)||x.index<0||!library.data.fonts.some(f=>f.id===x.id&&f.files[x.index])))throw Error('对比候选无效，最多6款字体。');next.settings.compareFonts=patch.compareFonts.map(x=>({id:x.id,index:x.index}));}
  library.commit(next);if('edgeDock'in patch)dock?.setEnabled(patch.edgeDock);return next.settings;
 });
 handle('dock',async action=>{if(action==='collapse'){const next=JSON.parse(JSON.stringify(library.data));next.settings.edgeDock=true;library.commit(next);return dock.collapse();}if(action==='float')return dock.release();if(action==='state')return dock.state();throw Error('未知窗口操作。');});
 handle('scan',()=>scanSystemFonts(false));
 handle('marketList',()=>market.list());
 handle('marketHomepage',id=>{const entry=market.entry(id);return shell.openExternal(entry.homepage);});
 handle('marketInstall',async id=>{
  if(busy)throw Error('还有一个文件任务正在进行，请稍后。');
  busy=true;let result;
  try{
   result=await market.install(id,payload=>{if(win&&!win.isDestroyed())win.webContents.send('fonts:marketProgress',payload);});
   const files=[...new Set(result.installed.map(item=>item.path))];
   const scanned=await runFontScan({files,cache:library.data.scanCache||{},existing:library.list()},payload=>progress('安装字体',payload.current,payload.total,payload.detail));
   applyFontScan(library,scanned);Object.assign(fontMetadata,scanned.metadata);
  }finally{busy=false;progress('完成',1,1);}
  return {...result,snapshot:snapshot()};
 });
 handle('marketRefresh',async()=>{
  if(busy)throw Error('还有一个文件任务正在进行，请稍后。');
  busy=true;
  try{return await market.refresh(payload=>{if(win&&!win.isDestroyed())win.webContents.send('fonts:marketCatalogProgress',payload);});}
  finally{busy=false;}
 });
}
app.whenReady().then(async()=>{
 if(!app.requestSingleInstanceLock()){app.quit();return;}
 library=new Library(root);await seed();market=new FontMarket(library,root);if(!shareBuild){const metadataPath=path.join(__dirname,'..','seed','font-metadata.json');if(fs.existsSync(metadataPath))fontMetadata=JSON.parse(await fs.promises.readFile(metadataPath,'utf8'));
 const reviewsPath=path.join(__dirname,'..','seed','license-reviews.json');if(fs.existsSync(reviewsPath))library.applyLicenseReviews(JSON.parse(await fs.promises.readFile(reviewsPath,'utf8')));
 const downloadsPath=path.join(__dirname,'..','seed','downloaded-fonts-20261113.json');if(fs.existsSync(downloadsPath)){const downloaded=JSON.parse(await fs.promises.readFile(downloadsPath,'utf8'));library.seed(downloaded.families,downloaded.faces);Object.assign(fontMetadata,downloaded.metadata);library.enrichTypes(fontMetadata);}
 else library.enrichTypes(fontMetadata);}
 protocol.handle('qyfont',async request=>{
  try{
   const url=new URL(request.url),id=url.hostname,index=Number(url.pathname.slice(1));
   if(!/^[a-f0-9]{24}$/.test(id)||!Number.isInteger(index)||index<0)return new Response('',{status:404});
   const file=library.get(id).files[index];if(!file||!EXTENSIONS.has(path.extname(file.path).toLowerCase()))return new Response('',{status:404});
   return net.fetch(pathToFileURL(file.path).href);
  }catch{return new Response('',{status:404});}
 });
 protocol.handle('qyfont-market',async request=>{
  try{
   const url=new URL(request.url),file=market.previewFile(url.hostname);
   if(!file)return new Response('',{status:404});
   return net.fetch(pathToFileURL(file).href);
  }catch{return new Response('',{status:404});}
 });
 glyphChecker=new GlyphChecker(root);photoshopBridge=new PhotoshopBridge();illustratorBridge=new IllustratorBridge();registerHandlers();Menu.setApplicationMenu(null);
 win=new BrowserWindow({title:'QY Font · 我的本地字体库',width:1500,height:980,minWidth:1024,minHeight:700,backgroundColor:'#F3F7FE',icon:path.join(__dirname,'ui','branding','user-logo.png'),autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(pathToFileURL(path.join(__dirname,'ui','index.html')).href))event.preventDefault();});
 win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_details,callback)=>callback({cancel:true}));
 dock=new EdgeDock(win,{screen,BrowserWindow,enabled:library.data.settings.edgeDock!==false,isBusy:()=>busy||photoshopBridge.applying||illustratorBridge.applying||closeBehavior?.isPromptOpen(),notify:value=>{if(!win.isDestroyed())win.webContents.send('fonts:dockState',value);}});
 closeBehavior=installCloseBehavior({app,win,onMinimize:()=>dock.release(),showPrompt:()=>{dock.expand(true);const notify=()=>{if(!win.isDestroyed())win.webContents.send('fonts:closeRequested');};if(win.webContents.isLoadingMainFrame())win.webContents.once('did-finish-load',notify);else notify();}});
 ipcMain.on('dock:expand',event=>{if(event.sender===dock.handle?.webContents)dock.expand(true);});
 ipcMain.on('fonts:dockInteraction',(event,active)=>{ownWindow(event);dock.interaction=active===true;});
 app.on('second-instance',()=>{dock.expand(true);});
 watchedFolders=new WatchedFolders(library,{isBusy:()=>busy,onChange:event=>{if(win&&!win.isDestroyed())win.webContents.send('fonts:libraryChanged',{snapshot:snapshot(),kind:'watch',...event});},scan:async folders=>{
  busy=true;try{const files=await discoverFontFiles(folders.map(f=>f.path),[],{maxDepth:Infinity,maxFiles:20000}),scanned=await runFontScan({files,cache:library.data.watchCache||{},existing:library.data.fonts,registered:false},p=>progress('收录监听文件夹',p.current,p.total,p.detail));const result=applyFontScan(library,scanned,{registered:false,cacheKey:'watchCache',system:false,watchedRoots:folders.map(f=>f.path)});Object.assign(fontMetadata,scanned.metadata);return result;}finally{busy=false;progress('完成',1,1);}
 }});
 await win.loadFile(path.join(__dirname,'ui','index.html'));
 if(library.data.settings.autoScanOnLaunch??shareBuild)setImmediate(()=>scanSystemFonts(true).catch(()=>{}));
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>{watchedFolders?.close();glyphChecker?.close();photoshopBridge?.close();illustratorBridge?.close();});
process.on('uncaughtException',error=>{fs.mkdirSync(root,{recursive:true});fs.appendFileSync(path.join(root,'error.log'),new Date().toISOString()+' '+error.stack+'\n');dialog.showErrorBox('QY Font遇到问题',error.message);app.quit();});

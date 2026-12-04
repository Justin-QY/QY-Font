const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {inFolder}=require('./ui/font-tools-data.js');
const same=(a,b)=>path.resolve(a).normalize('NFC').toLowerCase()===path.resolve(b).normalize('NFC').toLowerCase();
class WatchedFolders{
 constructor(library,{scan,onChange=()=>{},isBusy=()=>false,delay=1000,interval=30000}){this.library=library;this.scan=scan;this.onChange=onChange;this.isBusy=isBusy;this.delay=delay;this.handles=new Map();this.status=new Map();this.closed=false;this.running=null;this.timer=null;this.pending=false;this.interval=setInterval(()=>{if(this.refreshHandles())this.schedule();},interval);this.interval.unref();this.refreshHandles();if(this.config().some(x=>x.enabled))this.schedule();}
 config(){const items=this.library.data.settings.watchedFolders;return Array.isArray(items)?items.filter(x=>x&&typeof x.id==='string'&&typeof x.path==='string'&&path.isAbsolute(x.path)).slice(0,12):[];}
 list(){return this.config().map(x=>({...x,...(this.status.get(x.id)||{status:x.enabled?'ready':'paused'}),...(x.enabled&&this.running?{status:'scanning'}:{})}));}
 save(items){const next=this.library.exportCatalog();next.settings.watchedFolders=items;this.library.commit(next);this.refreshHandles();this.onChange();}
 add(folder){
  if(typeof folder!=='string'||!path.isAbsolute(folder)||!fs.statSync(folder).isDirectory())throw Error('请选择可访问的字体文件夹。');folder=fs.realpathSync(folder);
  if(same(folder,path.parse(folder).root)||same(folder,this.library.root)||inFolder(folder,this.library.root)||inFolder(this.library.root,folder))throw Error('请选择具体的字体文件夹，不能监听整盘或QY Font数据目录。');
  const items=this.config(),existing=items.find(x=>same(x.path,folder));if(existing)return existing;if(items.length>=12)throw Error('最多监听12个字体文件夹。');
  const item={id:crypto.randomBytes(12).toString('hex'),path:folder,enabled:true};this.save([...items,item]);this.schedule();return item;
 }
 remove(id){const items=this.config();if(!items.some(x=>x.id===id))throw Error('监听文件夹不存在。');this.save(items.filter(x=>x.id!==id));}
 toggle(id,enabled){if(typeof enabled!=='boolean'||!this.config().some(x=>x.id===id))throw Error('监听设置无效。');this.save(this.config().map(x=>x.id===id?{...x,enabled}:x));if(enabled)this.schedule();}
 refreshHandles(){
  if(this.closed)return false;let changed=false;const items=this.config(),active=new Set(items.filter(x=>x.enabled).map(x=>x.id));for(const [id,handle]of this.handles)if(!active.has(id)){handle.close();this.handles.delete(id);}
  for(const item of items){const previous=this.status.get(item.id)?.status;let status=item.enabled?'ready':'paused',error='';
   if(item.enabled){try{if(!fs.statSync(item.path).isDirectory())throw Error('文件夹不再可访问。');if(!this.handles.has(item.id)){const handle=fs.watch(item.path,{recursive:true},()=>this.schedule());handle.on('error',err=>{handle.close();this.handles.delete(item.id);this.status.set(item.id,{status:'error',error:err.message});this.onChange();});this.handles.set(item.id,handle);changed=true;}}catch(err){status='offline';error='文件夹未连接或无法读取';const handle=this.handles.get(item.id);handle?.close();this.handles.delete(item.id);}}
   if(previous!==status)changed=true;this.status.set(item.id,{status,error});
  }
  if(changed)this.onChange();return changed;
 }
 schedule(delay=this.delay){if(this.closed)return;clearTimeout(this.timer);this.timer=setTimeout(()=>{this.flush().catch(()=>{});},delay);this.timer.unref();}
 async flush(){
  clearTimeout(this.timer);if(this.closed)return null;if(this.running){this.pending=true;await this.running;return this.closed?null:this.flush();}this.refreshHandles();
  const folders=this.config().filter(x=>x.enabled&&this.status.get(x.id)?.status==='ready');if(!folders.length)return null;if(this.isBusy()){this.schedule(1500);return {deferred:true};}
  this.running=Promise.resolve().then(()=>this.scan(folders));this.onChange();let result;
  try{result=await this.running;this.onChange({result,kind:'watch'});return result;}catch(error){this.onChange({error:error.message,kind:'watch'});throw error;}finally{this.running=null;this.onChange();if(this.pending){this.pending=false;this.schedule();}}
 }
 async close(){this.closed=true;clearTimeout(this.timer);clearInterval(this.interval);for(const handle of this.handles.values())handle.close();this.handles.clear();if(this.running)await this.running.catch(()=>{});}
}
module.exports={WatchedFolders};

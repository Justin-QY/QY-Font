const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const taxonomy=require('./ui/taxonomy.js');
const LICENSES=['free','licensed','system','personal','paid','restricted','unknown'];
const EXTENSIONS=new Set(['.ttf','.otf','.ttc','.otc','.woff','.woff2']);
const clone=value=>JSON.parse(JSON.stringify(value));
const key=value=>String(value).normalize('NFC').toLowerCase();
const idFor=value=>crypto.createHash('sha256').update(key(value)).digest('hex').slice(0,24);
const text=(value,max=2000)=>String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').slice(0,max);
function licenseFor(category=''){
 if(category.startsWith('免费商用'))return 'free';
 if(category.startsWith('可商用')||category.startsWith('软件条件许可'))return 'system';
 if(category.startsWith('个人'))return 'personal';
 if(category.startsWith('商用需授权'))return 'paid';
 if(category.startsWith('受限'))return 'restricted';
 return 'unknown';
}
function shapeFor(name){
 if(/黑|sans|gothic|helvetica|arial|等线|等綫/i.test(name))return '黑体 / 无衬线';
 if(/宋|明|serif|times|baskerville|garamond/i.test(name))return '宋体 / 衬线';
 if(/楷|行|草|书|筆|笔|script|hand|calligraph/i.test(name))return '手写 / 书法';
 if(/mono|consolas|courier|等宽/i.test(name))return '等宽';
 if(/emoji|symbol|ding|图标|符号/i.test(name))return '符号 / 图标';
 return '未分类';
}
function mappedPaths(value){return (Array.isArray(value)?value:String(value||'').split('\n')).filter(Boolean).map(p=>path.resolve(p));}

class Library{
 constructor(root){
  this.root=path.resolve(root);this.file=path.join(this.root,'catalog.json');this.fontDir=path.join(this.root,'fonts');
  fs.mkdirSync(this.fontDir,{recursive:true});this.warning='';
  this.data={format:'qyfont',version:1,fonts:[],collections:[],settings:{}};
  if(fs.existsSync(this.file)){
   try{this.data=this.validate(JSON.parse(fs.readFileSync(this.file,'utf8')));}
   catch(error){
    const backup=this.file+'.bak';
    if(!fs.existsSync(backup))throw Error('字体资料库无法读取，请先保留数据目录并恢复备份。');
    this.data=this.validate(JSON.parse(fs.readFileSync(backup,'utf8')));this.warning='主资料库读取失败，已从上次备份恢复。请尽快导出备份。';
    fs.copyFileSync(this.file,this.file+'.corrupt-'+Date.now());fs.copyFileSync(backup,this.file);
   }
  }
 }
 validate(data){
  if(!data||data.format!=='qyfont'||data.version!==1||!Array.isArray(data.fonts)||!Array.isArray(data.collections)||data.fonts.length>50000)throw Error('不是有效的QY Font备份。');
  const ids=new Set();
  for(const f of data.fonts){
   if(typeof f.id!=='string'||!/^[a-f0-9]{24}$/.test(f.id)||ids.has(f.id)||typeof f.family!=='string'||!f.family.trim()||!Array.isArray(f.files)||!LICENSES.includes(f.license))throw Error('备份字体资料格式不正确。');
   if(typeof f.favorite!=='boolean'||!Array.isArray(f.tags)||f.tags.some(x=>typeof x!=='string')||!Array.isArray(f.collections)||f.collections.some(x=>typeof x!=='string')||['shape','note','licenseSource','licenseNote'].some(k=>typeof f[k]!=='string'))throw Error('备份的收藏、分类或授权资料格式不正确。');
   ids.add(f.id);if(f.files.some(x=>!x||typeof x.path!=='string'||!path.isAbsolute(x.path)))throw Error('备份包含无效的字体路径。');
  }
  if(data.collections.some(c=>!c||typeof c.id!=='string'||!/^[a-f0-9]{24}$/.test(c.id)||typeof c.name!=='string'))throw Error('备份分类格式不正确。');
  return data;
 }
 commit(next){
  this.validate(next);const temp=this.file+'.tmp';
  const fd=fs.openSync(temp,'w');try{fs.writeFileSync(fd,JSON.stringify(next));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  if(fs.existsSync(this.file))fs.copyFileSync(this.file,this.file+'.bak');
  fs.renameSync(temp,this.file);this.data=next;
 }
 list({trash=false}={}){return clone(this.data.fonts.filter(f=>Boolean(f.removedAt)===trash));}
 get(id){const f=this.data.fonts.find(f=>f.id===id);if(!f)throw Error('没有找到这款字体。');return clone(f);}
 collections(){return clone(this.data.collections);}
 licenseFileKey(font){return crypto.createHash('sha256').update(JSON.stringify(font.files.map(f=>[key(path.resolve(f.path)),f.face||0,f.postscript||'',f.version||'']).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))).digest('hex');}
 applyLicenseReviews(reviews=[]){
  if(!Array.isArray(reviews)||reviews.some(r=>!r||typeof r.family!=='string'||!LICENSES.includes(r.license)||typeof r.fileKey!=='string'||typeof r.source!=='string'||typeof r.basis!=='string'||typeof r.note!=='string'||typeof r.reviewedAt!=='string'))throw Error('授权复核资料格式不正确。');
  const next=clone(this.data),byFamily=new Map(reviews.map(r=>[r.family,r]));let changed=0;
  for(const f of next.fonts){
   const r=byFamily.get(f.family);if(!r||f.manualLicense||f.manualLicenseEvidence||this.licenseFileKey(f)!==r.fileKey||f.license!=='unknown'&&!f.licenseReview)continue;
   const revision=crypto.createHash('sha256').update(JSON.stringify(r)).digest('hex');if(f.licenseReview?.revision===revision)continue;
   f.licenseHistory=[...(f.licenseHistory||[]),{license:f.license,source:f.licenseSource,note:f.licenseNote,basis:f.basis,review:f.licenseReview||null}];
   f.license=r.license;f.licenseSource=r.source;f.licenseNote=r.note;f.basis=r.basis;f.licenseReview={...clone(r),revision};changed++;
  }
  if(changed)this.commit(next);return changed;
 }
 enrichTypes(metadataMap={}){
  const next=clone(this.data);let changed=0;
  for(const f of next.fonts){
   const metadata=metadataMap[f.family];
   if(f.classificationVersion===taxonomy.VERSION&&(!metadata||f.classificationSourceKey===metadata.sourceKey))continue;
   const manualShape=f.manualShape===true||(!f.classificationVersion&&f.shape!==shapeFor(f.family));
   const result=taxonomy.classify(f.family,{...(metadata||{}),aliases:f.aliases||''}),savedShape=f.shape,savedSubtype=f.subtype;
   Object.assign(f,result,{manualShape,classificationSourceKey:metadata?.sourceKey||'unavailable'});
   if(manualShape)f.shape=taxonomy.normalizeLegacy(savedShape);
   if(f.manualSubtype)f.subtype=savedSubtype||'';
   changed++;
  }
  if(changed)this.commit(next);return changed;
 }
 seed(families,faces=[]){
  const next=clone(this.data),byFamily=new Map();
  for(const face of faces){if(face.error)continue;if(!byFamily.has(face.family))byFamily.set(face.family,[]);byFamily.get(face.family).push(face);}
  let added=0,changed=false;
  for(const family of families){
   const name=text(family.family,200);if(!name)continue;
   const id=idFor('family:'+name);
   const records=byFamily.get(family.family)||[];
   let files=records.map(r=>({path:path.resolve(r.file),face:r.face??0,style:text(r.style,120),postscript:text(r.postscript,200),registered:Boolean(r.registration?.length),bytes:r.bytes||0,managed:false,version:text(r.version,100)}));
   if(!files.length)files=mappedPaths(family.paths).map(p=>({path:p,face:0,style:'Regular',managed:false,registered:Boolean(family.registered)}));
   const seen=new Set();files=files.filter(f=>{const k=key(f.path)+':'+f.face;if(seen.has(k))return false;seen.add(k);return true;});
   files.sort((a,b)=>Number(b.registered)-Number(a.registered)||Number(!/regular|常规|正常/i.test(a.style))-Number(!/regular|常规|正常/i.test(b.style)));
   const existing=next.fonts.find(f=>f.id===id);
   if(existing){for(const file of files){if(!existing.files.some(x=>key(x.path)===key(file.path)&&x.face===file.face)){existing.files.push(file);changed=true;}}continue;}
   next.fonts.push({id,family:name,aliases:text(family.aliases,1200),files,license:licenseFor(family.category),originalCategory:text(family.category),basis:text(family.basis,3000),licenseSource:text(family.source,4000),licenseNote:text(family.restriction,4000),licenseText:text([...new Set(records.map(r=>r.license).filter(Boolean))].join('\n\n'),15000),favorite:false,tags:[],collections:[],shape:shapeFor(name),note:'',origin:'system',manualLicense:false,createdAt:new Date().toISOString(),removedAt:null});added++;
  }
  if(added||changed)this.commit(next);return added;
 }
 applyPatch(f,patch,collections){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('字体资料格式错误。');
  for(const field of ['favorite','license','licenseSource','licenseNote','note','shape','subtype','tags','collections']){
   if(!(field in patch))continue;const value=patch[field];
   if(field==='favorite'){if(typeof value!=='boolean')throw Error('收藏状态格式错误。');f[field]=value;}
   else if(field==='license'){if(!LICENSES.includes(value))throw Error('未知的授权标签。');f.license=value;f.manualLicense=true;}
   else if(field==='shape'){const shape=taxonomy.normalizeLegacy(value);if(!taxonomy.SHAPES.includes(shape)&&shape!==f.shape)throw Error('未知的字体类型。');f.shape=shape;f.manualShape=true;}
   else if(field==='subtype'){if(value!==''&&!taxonomy.SUBTYPES.includes(value))throw Error('未知的字体细分类。');f.subtype=value;f.manualSubtype=true;}
   else if(field==='tags'||field==='collections'){
    if(!Array.isArray(value)||value.length>100)throw Error('标签或分类格式错误。');
    f[field]=[...new Set(value.map(v=>text(v,field==='tags'?40:100).trim()).filter(Boolean))];
    if(field==='collections'&&f.collections.some(id=>!collections.some(c=>c.id===id)))throw Error('分类不存在。');
   }else{if((field==='licenseSource'||field==='licenseNote')&&f[field]!==text(value,5000))f.manualLicenseEvidence=true;f[field]=text(value,field==='shape'?80:5000);}
  }
  f.updatedAt=new Date().toISOString();
 }
 update(id,patch){this.batchUpdate([id],patch);return this.get(id);}
 batchUpdate(ids,patch){this.assertIds(ids);const next=clone(this.data);for(const f of next.fonts.filter(f=>ids.includes(f.id)))this.applyPatch(f,patch,next.collections);this.commit(next);return ids.length;}
 createCollection(name){
  name=text(name,60).trim();if(!name)throw Error('请输入分类名称。');
  if(this.data.collections.some(c=>key(c.name)===key(name)))throw Error('这个分类已经存在。');
  const next=clone(this.data),c={id:crypto.randomBytes(12).toString('hex'),name};next.collections.push(c);this.commit(next);return c;
 }
 assignCollection(ids,collectionId,member){
  this.assertIds(ids);if(typeof member!=='boolean'||!this.data.collections.some(c=>c.id===collectionId))throw Error('分类或操作无效。');
  const next=clone(this.data),selected=new Set(ids);let changed=0;
  for(const f of next.fonts){if(!selected.has(f.id)||f.collections.includes(collectionId)===member)continue;f.collections=member?[...f.collections,collectionId]:f.collections.filter(id=>id!==collectionId);f.updatedAt=new Date().toISOString();changed++;}
  if(changed)this.commit(next);return changed;
 }
 createCollectionForFonts(name,ids){
  this.assertIds(ids);name=text(name,60).trim();if(!name)throw Error('请输入分类名称。');
  const existing=this.data.collections.find(c=>key(c.name)===key(name));if(existing)return {collection:clone(existing),created:false,changed:this.assignCollection(ids,existing.id,true)};
  const next=clone(this.data),collection={id:crypto.randomBytes(12).toString('hex'),name},selected=new Set(ids);next.collections.push(collection);
  for(const f of next.fonts)if(selected.has(f.id)){f.collections.push(collection.id);f.updatedAt=new Date().toISOString();}
  this.commit(next);return {collection,created:true,changed:selected.size};
 }
 renameCollection(id,name){
  const next=clone(this.data),c=next.collections.find(x=>x.id===id);if(!c)throw Error('分类不存在。');
  name=text(name,60).trim();if(!name||next.collections.some(x=>x.id!==id&&key(x.name)===key(name)))throw Error('名称为空或已存在。');
  c.name=name;this.commit(next);return c;
 }
 deleteCollection(id){
  if(!this.data.collections.some(c=>c.id===id))throw Error('分类不存在。');
  const next=clone(this.data);next.collections=next.collections.filter(c=>c.id!==id);next.fonts.forEach(f=>f.collections=f.collections.filter(x=>x!==id));this.commit(next);
 }
 assertIds(ids){if(!Array.isArray(ids)||ids.length<1||ids.length>10000||ids.some(id=>!this.data.fonts.some(f=>f.id===id)))throw Error('字体选择无效。');}
 remove(ids){this.assertIds(ids);const next=clone(this.data);next.fonts.filter(f=>ids.includes(f.id)).forEach(f=>f.removedAt=new Date().toISOString());this.commit(next);return ids.length;}
 restore(ids){this.assertIds(ids);const next=clone(this.data);next.fonts.filter(f=>ids.includes(f.id)).forEach(f=>f.removedAt=null);this.commit(next);return ids.length;}
 isManaged(file){
  try{const root=fs.realpathSync(this.fontDir);if(key(root)!==key(path.resolve(this.fontDir)))return false;const actual=fs.realpathSync(file),relative=path.relative(root,actual);return relative!==''&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&EXTENSIONS.has(path.extname(actual).toLowerCase());}catch{return false;}
 }
 managedDeletionPlan(ids){
  this.assertIds(ids);const selected=ids.map(id=>this.get(id));
  const files=[...new Set(selected.flatMap(f=>f.files.filter(x=>x.managed&&this.isManaged(x.path)).map(x=>x.path)))];
  const affected=this.data.fonts.filter(f=>f.files.some(x=>files.includes(x.path))).map(f=>({id:f.id,family:f.family}));
  return {files,affected};
 }
 exportCatalog(){return clone({...this.data,exportedAt:new Date().toISOString()});}
 importCatalog(data){
  this.validate(data);const next=clone(this.data);let added=0;
  for(const c of data.collections){if(!next.collections.some(x=>x.id===c.id))next.collections.push(clone(c));}
  for(const incoming of data.fonts){
   const f=clone(incoming);f.files.forEach(file=>{file.managed=this.isManaged(file.path);});
   const index=next.fonts.findIndex(x=>x.id===f.id);
   if(index<0){next.fonts.push(f);added++;}else next.fonts[index]=f;
  }
  this.commit(next);return {added,total:data.fonts.length};
 }
 async importFont(file){
  if(!EXTENSIONS.has(path.extname(file).toLowerCase()))throw Error('只支持TTF、OTF、TTC、OTC、WOFF、WOFF2字体。');
  const stat=fs.statSync(file);if(!stat.isFile()||stat.size>150*1024*1024)throw Error('字体文件无效或超过150MB。');
  const buffer=await fs.promises.readFile(file),hash=crypto.createHash('sha256').update(buffer).digest('hex');
  const existing=this.data.fonts.find(f=>f.files.some(x=>x.hash===hash));
  if(existing){if(existing.removedAt)this.restore([existing.id]);return {duplicate:true,family:existing.family,id:existing.id};}
  const fontkit=await import('fontkit');const parsed=fontkit.create(buffer);const parsedFaces=parsed.fonts||[parsed];
  const destination=path.join(this.fontDir,hash+path.extname(file).toLowerCase());
  if(!fs.existsSync(destination))await fs.promises.writeFile(destination,buffer,{flag:'wx'});
  const next=clone(this.data),familyMap=new Map();
  try{
   for(const [index,font] of parsedFaces.entries()){
    const family=text(font.familyName||font.fullName||path.basename(file,path.extname(file)),200);const id=idFor('family:'+family);
    const existing=next.fonts.find(f=>f.id===id);
    const record={path:destination,originalName:path.basename(file),face:index,style:text(font.subfamilyName||'Regular',120),postscript:text(font.postscriptName,200),registered:false,managed:true,hash,bytes:buffer.length};
    if(existing){if(!existing.files.some(f=>f.hash===hash&&f.face===index))existing.files.push(record);existing.removedAt=null;familyMap.set(id,family);}
    else{const classified=taxonomy.classify(family,{...taxonomy.metadataFromCodepoints(font.characterSet),italic:Boolean(font.italicAngle),variable:Object.keys(font.variationAxes||{}).length>0,representative:destination+' #'+index});next.fonts.push({id,family,aliases:'',files:[record],license:'unknown',originalCategory:'待核实',basis:'用户导入；请添加原始授权依据',licenseSource:'',licenseNote:'',licenseText:'',favorite:false,tags:[],collections:[],...classified,note:'',origin:'imported',manualLicense:false,manualShape:false,createdAt:new Date().toISOString(),removedAt:null});familyMap.set(id,family);}
   }
   this.commit(next);
  }catch(error){if(!this.data.fonts.some(f=>f.files.some(x=>x.path===destination)))await fs.promises.unlink(destination).catch(()=>{});throw error;}
  return {duplicate:false,family:[...familyMap.values()].join(' / '),ids:[...familyMap.keys()]};
 }
 async exportFonts(ids,directory){
  this.assertIds(ids);if(!fs.statSync(directory).isDirectory())throw Error('导出位置不是文件夹。');
  const fileRecords=new Map(ids.flatMap(id=>this.get(id).files.map(f=>[f.path,f])));const result={exported:[],skipped:[],failed:[]};
  sources:for(const [source,record] of fileRecords){
   if(!fs.existsSync(source)){result.failed.push({file:source,error:'原文件不存在'});continue;}
   try{
    const buffer=await fs.promises.readFile(source),hash=crypto.createHash('sha256').update(buffer).digest('hex');
    const originalName=path.basename(record.originalName||source);let destination=path.join(directory,originalName);
    if(fs.existsSync(destination)){
     const existing=crypto.createHash('sha256').update(await fs.promises.readFile(destination)).digest('hex');
     if(existing===hash){result.skipped.push(destination);continue;}
     const ext=path.extname(originalName),stem=path.basename(originalName,ext);let suffix=0;
     do{
      destination=path.join(directory,`${stem}-${hash.slice(0,8)}${suffix?'-'+suffix:''}${ext}`);suffix++;
      if(fs.existsSync(destination)&&crypto.createHash('sha256').update(await fs.promises.readFile(destination)).digest('hex')===hash){result.skipped.push(destination);continue sources;}
     }while(fs.existsSync(destination));
    }
    await fs.promises.writeFile(destination,buffer,{flag:'wx'});result.exported.push(destination);
   }catch(error){result.failed.push({file:source,error:error.message});}
  }
  return result;
 }
}
module.exports={Library,LICENSES,EXTENSIONS,licenseFor,shapeFor,idFor,text};

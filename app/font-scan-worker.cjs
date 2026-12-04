const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const taxonomy=require('./ui/taxonomy.js');
const {inferLicense}=require('./license-inference.cjs');
const clean=(value,max=3000)=>String(value||'').replace(/[\x00-\x1f]/g,' ').trim().slice(0,max);
const optional=(read,fallback)=>{try{return read()??fallback;}catch{return fallback;}};
const localized=record=>record&&(record.zh||record['zh-CN']||record['zh-Hans']||record['zh-TW']||record.en||Object.values(record)[0]);
async function main(){
 const fontkit=await import('fontkit'),{files,cache={},identities={},registered=true}=workerData,result={families:[],faces:[],metadata:{},cache:{},checked:files.length,parsed:0,failed:[],duplicateFiles:0},hashes=new Map(),groups=new Map();
 for(const [index,file]of files.entries()){
  parentPort.postMessage({type:'progress',current:index+1,total:files.length,detail:path.basename(file)});
  try{const stat=await fs.promises.stat(file),key=path.resolve(file).normalize('NFC').toLowerCase(),fingerprint=stat.size+':'+stat.mtimeMs;let entry;
   if(cache[key]?.fingerprint===fingerprint)entry=cache[key];
   else{if(stat.size>512*1024*1024)throw Error('字体文件超过512MB，未自动读取。');const buffer=await fs.promises.readFile(file),hash=crypto.createHash('sha256').update(buffer).digest('hex');
    if(hashes.has(hash))entry={...hashes.get(hash),fingerprint};
    else{result.parsed++;const parsed=fontkit.create(buffer),faces=[];for(const [face,font]of (parsed.fonts||[parsed]).entries()){
      const names=optional(()=>font.name.records,{}),family=clean(localized(names.preferredFamily)||localized(names.fontFamily)||optional(()=>font.familyName,'')||optional(()=>font.fullName,'')||path.basename(file,path.extname(file)),200),style=clean(localized(names.preferredSubfamily)||optional(()=>font.subfamilyName,'Regular'),120),aliases=[...new Set([optional(()=>font.familyName,''),optional(()=>font.fullName,''),...Object.values(names.preferredFamily||{}),...Object.values(names.fontFamily||{})].filter(Boolean))].map(a=>clean(a,200)).join(' / ').slice(0,1200),os2=optional(()=>font['OS/2'],{});
      faces.push({face,family,aliases,style,postscript:clean(optional(()=>font.postscriptName,''),200),version:clean(optional(()=>font.version,''),100),license:clean(localized(names.license),3000),metadata:{...taxonomy.metadataFromCodepoints(optional(()=>font.characterSet,[])),panose:os2.panose,familyClass:(os2.sFamilyClass||0)>>8,widthClass:os2.usWidthClass,variable:Object.keys(optional(()=>font.variationAxes,{})).length>0,italic:Boolean(optional(()=>font.italicAngle,0)),fixedPitch:Boolean(optional(()=>font.post?.isFixedPitch,false))}});
     }entry={hash,fingerprint,faces};}
   }
   if(hashes.has(entry.hash))result.duplicateFiles++;else hashes.set(entry.hash,entry);result.cache[key]=entry;
   for(const original of entry.faces){const family=identities[original.postscript]||original.family,record={family,file,face:original.face,style:original.style,postscript:original.postscript,version:original.version,license:original.license,bytes:stat.size,hash:entry.hash,fingerprint,registration:registered?['扫描本机已安装字体']:[]};result.faces.push(record);
    if(!groups.has(family))groups.set(family,{family,aliases:new Set(),paths:[],records:[]});const group=groups.get(family);group.aliases.add(original.aliases);group.aliases.add(original.family);group.paths.push(file);group.records.push(record);
    if(!result.metadata[family]||/^(Regular|常规|正常)$/i.test(original.style))result.metadata[family]={...original.metadata,aliases:original.aliases,sourceKey:entry.hash+':'+original.face,representative:file+' #'+original.face};
   }
  }catch(error){result.failed.push({file,error:clean(error.message,300)});}
 }
 for(const group of groups.values()){
  const paths=[...new Set(group.paths)],aliases=[...group.aliases].join(' / ').slice(0,1200);
  const licenseText=[...new Set(group.records.map(r=>r.license).filter(Boolean))].join('\n\n');
  const info=inferLicense({family:group.family,aliases,licenseText,paths,registered});
  result.families.push({family:group.family,aliases,paths,category:info.category,basis:info.basis,source:info.source,restriction:info.note,license:info.license,embeddedEvidence:info.evidence});
 }
 parentPort.postMessage({type:'done',result});
}
main().catch(error=>parentPort.postMessage({type:'error',error:clean(error.message,500)}));

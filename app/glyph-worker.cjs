const {parentPort,workerData}=require('node:worker_threads'),fs=require('node:fs'),path=require('node:path');
const {rangesFrom,assess}=require('./ui/font-tools-data.js');
const cacheFile=path.join(workerData.root,'glyph-ranges.json');let cache={},loaded=false,queue=Promise.resolve();
async function check(jobs,sample){
 if(!loaded){loaded=true;try{if(fs.statSync(cacheFile).size<40*1024*1024)cache=JSON.parse(fs.readFileSync(cacheFile,'utf8'));}catch{}}
 const fontkit=await import('fontkit'),results=[];let changed=false;
 for(const job of jobs){try{
  const stat=await fs.promises.stat(job.path);if(!stat.isFile()||stat.size>512*1024*1024)throw Error('文件不可用或超过512MB。');
  const key=path.resolve(job.path).normalize('NFC').toLowerCase()+'#'+job.face,fingerprint=stat.size+':'+stat.mtimeMs;let record=cache[key];
  if(!record||record.fingerprint!==fingerprint){const container=fontkit.create(await fs.promises.readFile(job.path)),font=container.fonts?container.fonts[job.face]:job.face===0?container:null;if(!font)throw Error('字体字面不存在。');const points=font.characterSet;if(!points?.length)throw Error('没有可读取的字符映射。');record={fingerprint,ranges:rangesFrom(points.filter(cp=>font.hasGlyphForCodePoint(cp)))};cache[key]=record;changed=true;}
  results.push({id:job.id,index:job.index,...assess(record.ranges,sample)});
 }catch(error){results.push({id:job.id,index:job.index,...assess(null,sample),error:String(error.message).slice(0,200)});}}
 if(changed){try{if(Object.keys(cache).length>16000)cache=Object.fromEntries(Object.entries(cache).slice(-12000));fs.mkdirSync(workerData.root,{recursive:true});const tmp=cacheFile+'.tmp';await fs.promises.writeFile(tmp,JSON.stringify(cache));await fs.promises.rename(tmp,cacheFile);}catch{/* Optional cache failures do not change the font library. */}}
 return results;
}
parentPort.on('message',message=>{queue=queue.then(async()=>{try{parentPort.postMessage({id:message.id,results:await check(message.jobs,message.sample)});}catch(error){parentPort.postMessage({id:message.id,error:error.message});}});});

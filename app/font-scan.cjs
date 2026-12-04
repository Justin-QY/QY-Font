const fs=require('node:fs'),path=require('node:path');
const {Worker}=require('node:worker_threads');
const {execFile}=require('node:child_process');
const {EXTENSIONS}=require('./library.cjs');
const {inFolder}=require('./ui/font-tools-data.js');
const fileKey=p=>path.resolve(p).normalize('NFC').toLowerCase();
async function discoverFontFiles(directories,registryPaths=[],{maxDepth=4,maxFiles=50000}={}){
 const found=new Map();const add=async file=>{if(!EXTENSIONS.has(path.extname(file).toLowerCase()))return;try{const stat=await fs.promises.stat(file);if(stat.isFile())found.set(fileKey(file),path.resolve(file));}catch{}if(found.size>maxFiles)throw Error('字体文件过多，请选择更具体的字体文件夹。');};
 async function visit(dir,depth=0){if(depth>maxDepth)return;let entries;try{entries=await fs.promises.readdir(dir,{withFileTypes:true});}catch{return;}for(const entry of entries){if(entry.isSymbolicLink())continue;const file=path.join(dir,entry.name);if(entry.isDirectory())await visit(file,depth+1);else if(entry.isFile())await add(file);}}
 for(const dir of directories.filter(Boolean))await visit(dir);for(const file of registryPaths)await add(file);return [...found.values()].sort();
}
function readRegistryFontPaths(directories){
 if(process.platform!=='win32')return Promise.resolve([]);
 const script="$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$result=@();foreach($key in @('HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts','HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts')){$item=Get-ItemProperty -LiteralPath $key;foreach($p in $item.PSObject.Properties){if($p.Name -notlike 'PS*' -and $p.Value -is [string]){$result+=$p.Value}}};ConvertTo-Json -InputObject $result -Compress";
 return new Promise(resolve=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:15000,maxBuffer:4*1024*1024,encoding:'utf8'},(error,stdout)=>{if(error)return resolve([]);try{const rows=JSON.parse(stdout.replace(/^\uFEFF/,''));resolve((Array.isArray(rows)?rows:[rows]).filter(p=>typeof p==='string').flatMap(p=>{p=p.replace(/%([^%]+)%/g,(m,name)=>process.env[name]||m);return path.isAbsolute(p)?[p]:directories.map(dir=>path.join(dir,p));}));}catch{resolve([]);}}));
}
function runFontScan({files,cache={},existing=[],registered=true},onProgress=()=>{}){
 const identities={};for(const font of existing)for(const f of font.files)if(f.postscript&&!identities[f.postscript])identities[f.postscript]=font.family;
 return new Promise((resolve,reject)=>{const worker=new Worker(path.join(__dirname,'font-scan-worker.cjs'),{workerData:{files,cache,identities,registered}});let complete=false;worker.on('message',message=>{if(message.type==='progress')onProgress(message);else if(message.type==='done'){complete=true;resolve(message.result);}else if(message.type==='error')reject(Error(message.error));});worker.once('error',reject);worker.once('exit',code=>{if(!complete)reject(Error('字体扫描工作进程退出（'+code+'），资料库未被替换。'));});});
}
function applyFontScan(library,result,{registered=true,cacheKey='scanCache',system=true,watchedRoots=[]}={}){
 const previous=new Set(library.data.fonts.map(f=>f.id)),added=library.seed(result.families,result.faces),next=JSON.parse(JSON.stringify(library.data)),records=new Map(result.faces.map(f=>[fileKey(f.file)+':'+f.face,f])),ofl=license=>/This Font Software is licensed under the SIL Open Font License[\s,]+Version 1\.1|SIL OPEN FONT LICENSE Version 1\.1/i.test(license||'');
 for(const font of next.fonts){if(!previous.has(font.id)){if(font.license==='free')font.scanLicense=true;if(!system)font.origin='watched';}for(const file of font.files){const record=records.get(fileKey(file.path)+':'+(file.face||0));if(system&&file.registered||watchedRoots.some(root=>inFolder(file.path,root)))file.available=Boolean(record);if(!record)continue;Object.assign(file,{hash:record.hash,scanFingerprint:record.fingerprint,bytes:record.bytes,version:record.version,available:true,registered:registered||file.registered===true});}
  const matches=font.files.map(file=>records.get(fileKey(file.path)+':'+(file.face||0)));if(!matches.some(Boolean)||font.manualLicense||font.manualLicenseEvidence||font.license!=='unknown'&&!font.scanLicense)continue;
  const granted=matches.length>0&&matches.every(record=>record&&ofl(record.license));if(granted||font.scanLicense){font.license=granted?'free':'unknown';font.scanLicense=true;font.basis=granted?'本机各字面均内嵌 SIL OFL 1.1 许可；自动扫描识别。':'字体文件已变化，目前未取得覆盖所有字面的明确许可。';font.licenseSource=granted?'字体文件内嵌 SIL OFL 1.1 许可':'';font.licenseNote=granted?'按OFL 1.1可用于商业作品；字体软件的再分发、修改和保留名称条件须遵原许可证。':'安装或扫描成功不等于拥有免费商用授权。';}
 }
 next[cacheKey]=result.cache;const report={at:new Date().toISOString(),checked:result.checked,parsed:result.parsed,failed:result.failed.length,added,duplicateFiles:result.duplicateFiles,failures:result.failed};if(system){next.settings.systemScanCompleted=true;next.settings.lastSystemScan=report;}else next.settings.lastWatchScan=report;library.commit(next);library.enrichTypes(result.metadata);
 const familyInfo=new Map((result.families||[]).map(f=>[f.family,f])),reviews=[];
 for(const font of library.data.fonts){
  const info=familyInfo.get(font.family);
  if(!info||!info.license||info.license==='unknown'||font.manualLicense||font.manualLicenseEvidence)continue;
  reviews.push({family:font.family,license:info.license,fileKey:library.licenseFileKey(font),source:info.source||'',basis:info.basis||'',note:info.restriction||'',reviewedAt:font.licenseReview?.reviewedAt||report.at,embeddedEvidence:String(info.embeddedEvidence||'').slice(0,3000)});
 }
 if(reviews.length)library.applyLicenseReviews(reviews);
 return report;
}
module.exports={discoverFontFiles,readRegistryFontPaths,runFontScan,applyFontScan};

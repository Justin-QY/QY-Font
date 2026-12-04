const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const template=fs.readFileSync(path.join(__dirname,'photoshop-script.jsx'),'utf8');
function buildPhotoshopScript(request){
 if(!request||!['status','apply'].includes(request.operation))throw Error('未知的Photoshop操作。');
 const data={operation:request.operation};if(request.operation==='apply'){
  if(typeof request.postscript!=='string'||!request.postscript.trim()||request.postscript.length>256||/[\x00-\x1f]/.test(request.postscript)||!Number.isInteger(request.documentId)||request.documentId<0||!Number.isInteger(request.layerId)||request.layerId<0)throw Error('字体或PS目标信息无效。');
  Object.assign(data,{postscript:request.postscript,documentId:request.documentId,layerId:request.layerId,returnFocus:request.returnFocus===true});
 }
 return template.replace('__QYFONT_REQUEST__',()=>JSON.stringify(data).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029'));
}
class PowerShellPhotoshopRunner{
 constructor({application='Photoshop',runnerFile='photoshop-runner.ps1'}={}){this.application=application;this.runnerFile=runnerFile;this.queue=Promise.resolve();this.child=null;this.closed=false;this.sequence=0;}
 run(source,{launch=false,timeout=launch?60000:15000}={}){const result=this.queue.then(()=>this.send(source,launch,timeout));this.queue=result.catch(()=>{});return result;}
 send(source,launch,timeout){
  if(this.closed)return Promise.reject(Error(this.application+'连接已关闭。'));if(process.platform!=='win32')return Promise.reject(Error(this.application+'联动仅支持Windows。'));
  if(!this.child){const executable=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),child=spawn(executable,['-NoLogo','-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',path.join(__dirname,this.runnerFile)],{windowsHide:true,stdio:['pipe','pipe','pipe']});this.child=child;let buffer='';child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{buffer+=chunk;if(buffer.length>2*1024*1024){this.abort(child,Error(this.application+'返回的数据过大。'));return;}let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end).trim().replace(/^\uFEFF/,'');buffer=buffer.slice(end+1);if(!line)continue;try{const response=JSON.parse(line);if(this.pending?.id===response.id){clearTimeout(this.pending.timer);const task=this.pending;this.pending=null;task.resolve(response.result);}}catch{this.abort(child,Error('无法读取'+this.application+'返回结果。'));}}});child.stdin.on('error',error=>this.abort(child,error));child.stderr.resume();child.on('error',error=>this.abort(child,error));child.on('exit',()=>this.abort(child,Error(this.application+'连接进程已退出。')));}
  const child=this.child,id=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>this.abort(child,Error(this.application+'未及时回应。请先检查应用中的实际结果，再重试；本次不会自动重复换字。')),timeout);this.pending={id,resolve,reject,timer};child.stdin.write(JSON.stringify({id,source,launch})+'\n',error=>{if(error)this.abort(child,error);});});
 }
 abort(child,error){if(this.child!==child)return;this.child=null;if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(error);this.pending=null;}child.kill();}
 async close(){this.closed=true;if(this.child)this.abort(this.child,Error(this.application+'连接已关闭。'));}
}
function bridgeMessage(result){return ({'not-running':'PS未启动。请打开Photoshop后重新连接。','automation-error':'PS没有接受脚本请求。请完成PS中的对话框或操作，再重试。'})[result?.code]||result?.message||'PS换字未完成。';}
class PhotoshopBridge{
 constructor({runner=new PowerShellPhotoshopRunner()}={}){this.runner=runner;this.applying=false;}
 async status({launch=false}={}){const result=await this.runner.run(buildPhotoshopScript({operation:'status'}),{launch});if(!result?.ok)return {connected:false,canApply:false,code:result?.code||'unavailable',message:bridgeMessage(result)};return result;}
 async apply(request){if(this.applying)throw Error('正在换字，请稍候。');const source=buildPhotoshopScript({...request,operation:'apply'});this.applying=true;try{const result=await this.runner.run(source);if(!result?.ok)throw Error(bridgeMessage(result));return result;}finally{this.applying=false;}}
 async close(){await this.runner.close();}
}
module.exports={buildPhotoshopScript,PhotoshopBridge,PowerShellPhotoshopRunner};

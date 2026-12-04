const fs=require('node:fs'),path=require('node:path');
const {PowerShellPhotoshopRunner}=require('./photoshop.cjs');
const template=fs.readFileSync(path.join(__dirname,'illustrator-script.jsx'),'utf8');
function buildIllustratorScript(request){
 if(!request||!['status','apply'].includes(request.operation))throw Error('未知的Illustrator操作。');
 const data={operation:request.operation};if(request.operation==='apply'){
  for(const [key,max] of [['postscript',256],['documentId',100],['itemId',100]])if(typeof request[key]!=='string'||!request[key].trim()||request[key].length>max||/[\x00-\x1f]/.test(request[key]))throw Error('字体或AI目标信息无效。');
  Object.assign(data,{postscript:request.postscript,documentId:request.documentId,itemId:request.itemId,returnFocus:request.returnFocus===true});
 }
 return template.replace('__QYFONT_REQUEST__',()=>JSON.stringify(data).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029'));
}
class PowerShellIllustratorRunner extends PowerShellPhotoshopRunner{constructor(){super({application:'Illustrator',runnerFile:'illustrator-runner.ps1'});}}
function message(result){return ({'not-running':'AI未启动。请打开Illustrator后重新连接。','automation-error':'AI没有接受脚本请求。请完成Illustrator中的对话框或操作，再重试。'})[result?.code]||result?.message||'AI换字未完成。';}
class IllustratorBridge{
 constructor({runner=new PowerShellIllustratorRunner()}={}){this.runner=runner;this.applying=false;}
 async status({launch=false}={}){const result=await this.runner.run(buildIllustratorScript({operation:'status'}),{launch});return result?.ok?result:{connected:false,canApply:false,code:result?.code||'unavailable',message:message(result)};}
 async apply(request){if(this.applying)throw Error('正在换字，请稍候。');const source=buildIllustratorScript({...request,operation:'apply'});this.applying=true;try{const result=await this.runner.run(source);if(!result?.ok)throw Error(message(result));return result;}finally{this.applying=false;}}
 async close(){await this.runner.close();}
}
module.exports={buildIllustratorScript,IllustratorBridge,PowerShellIllustratorRunner};

const {Worker}=require('node:worker_threads'),path=require('node:path');
class GlyphChecker{
 constructor(root){this.root=root;this.pending=new Map();this.sequence=0;this.closed=false;}
 check(jobs,sample){
  if(this.closed)return Promise.reject(Error('字符核对已关闭。'));
  if(!this.worker){this.worker=new Worker(path.join(__dirname,'glyph-worker.cjs'),{workerData:{root:this.root}});this.worker.on('message',message=>{const task=this.pending.get(message.id);if(!task)return;this.pending.delete(message.id);message.error?task.reject(Error(message.error)):task.resolve(message.results);});const fail=error=>{for(const task of this.pending.values())task.reject(error);this.pending.clear();this.worker=null;};this.worker.on('error',fail);this.worker.on('exit',()=>fail(Error('字符核对工作线程已退出。')));}
  const id=++this.sequence;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.worker.postMessage({id,jobs,sample});});
 }
 async close(){this.closed=true;if(this.worker)await this.worker.terminate();}
}
module.exports={GlyphChecker};

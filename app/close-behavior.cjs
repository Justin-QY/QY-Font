function installCloseBehavior({app,win,showPrompt,onMinimize=()=>{}}){
 let quitting=false,prompting=false;
 app.on('before-quit',()=>{quitting=true;prompting=false;});
 win.on('close',event=>{
  if(quitting)return;event.preventDefault();if(prompting)return;prompting=true;
  showPrompt();
 });
 return {isPromptOpen:()=>prompting,respond(action){
  if(!['minimize','quit','cancel'].includes(action))throw Error('关闭选项无效。');
  if(!prompting||quitting||win.isDestroyed())return false;
  prompting=false;if(action==='minimize'){onMinimize();win.minimize();}else if(action==='quit')app.quit();return true;
 }};
}
module.exports={installCloseBehavior};

(function(){'use strict';
 window.AdobeFontLink={create({api,$,el,button,toast}){
  const applications={photoshop:{name:'Photoshop',short:'PS',mark:'Ps',status:'photoshopStatus',apply:'photoshopApply',target:'当前活动文字图层（整层）'},illustrator:{name:'Illustrator',short:'AI',mark:'Ai',status:'illustratorStatus',apply:'illustratorApply',target:'当前选中的独立文字对象（整框）'}};
  let selected='photoshop',state={connected:false,canApply:false,message:'正在检测本机 Photoshop…'},pending=false;
  const config=()=>applications[selected];
  function paint(){const app=config();
   const linkTitle=$('adobeLinkTitle'),version=$('psVersion'),target=$('psTarget');
   if(linkTitle)linkTitle.textContent=app.name+' 联动 · 试用';
   if(version)version.textContent=state.connected?'· '+state.version:'';
   if(target){target.textContent=pending?'正在与 '+app.name+' 通信…':state.canApply?`${state.documentName} · ${state.layerName||state.itemName}（${app.short==='PS'?'整层':'整框'}换字）`:state.message||`请在 ${app.name} 中选择文字`;target.title=target.textContent;}
   $('adobeReturnLabel').textContent='换字后返回'+app.short;
   const clickLabel=$('adobeClickLabel');
   if(clickLabel)clickLabel.title=!state.connected?`请先打开 ${app.name} 并点击“检测连接”`:!state.canApply?`已连接 ${app.name}，请先选择一个可编辑文字${app.short==='PS'?'图层':'对象'}`:`开启后点击卡片，更换${app.name}${app.target}的字体`;
   $('photoshopBar').classList.toggle('ready',state.canApply);$('photoshopBar').classList.toggle('click-to-apply',$('psClickMode').checked);$('psRefresh').disabled=pending;$('psRefresh').textContent=state.connected?'刷新目标':'检测连接';$('psLaunch').hidden=state.connected||state.code!=='not-running';$('psLaunch').disabled=pending;$('psLaunch').textContent='打开'+app.short;$('psClickMode').disabled=pending||!state.connected&&!$('psClickMode').checked;
   for(const node of document.querySelectorAll('[data-adobe-app]')){node.setAttribute('aria-pressed',String(node.dataset.adobeApp===selected));node.disabled=pending;}
   for(const node of document.querySelectorAll('.ps-apply-font')){node.disabled=pending||!state.canApply;node.textContent=node.dataset.compact==='true'?app.mark:'应用到'+app.short;node.setAttribute('aria-label','应用到'+app.short+' '+node.dataset.fontFamily);node.title='应用到'+app.name+app.target+'；以该软件已识别的字重为准';}
  }
  async function refresh(launch=false){if(pending)return state;pending=true;paint();try{state=await api[config().status]({launch});return state;}catch(error){state={connected:false,canApply:false,message:error.message};return state;}finally{pending=false;paint();}}
  async function apply(font,index){const app=config();if(pending){toast('正在与'+app.short+'通信，请稍候。');return;}pending=true;paint();
   try{state=await api[app.status]();if(!state.canApply)throw Error(state.message||`请在 ${app.name} 中选择可编辑文字。`);const target={documentId:state.documentId,returnFocus:$('psReturnFocus').checked};if(selected==='photoshop')target.layerId=state.layerId;else target.itemId=state.itemId;
    state=await api[app.apply](font.id,index,target);toast(state.changed?`已应用到${app.short}「${state.layerName||state.itemName}」：${font.family} · ${font.files[index]?.style||'Regular'}`:`当前${app.short}文字已经使用这个字重`);
   }catch(error){toast(error.message||app.short+'换字未完成',true);}finally{pending=false;paint();}
  }
  function makeButton(font,getIndex,compact=false){const app=config(),b=button(compact?app.mark:'应用到'+app.short,compact?'icon-button card-ps ps-apply-font':'button ps-apply-font',event=>{event.stopPropagation();apply(font,typeof getIndex==='function'?getIndex():getIndex);});b.dataset.compact=String(compact);b.dataset.fontFamily=font.family;b.setAttribute('aria-label','应用到'+app.short+' '+font.family);b.title='应用到'+app.name+app.target;b.disabled=pending||!state.canApply;return b;}
  function mount(){
   for(const node of document.querySelectorAll('[data-adobe-app]'))node.addEventListener('click',()=>{if(pending||selected===node.dataset.adobeApp)return;selected=node.dataset.adobeApp;$('psClickMode').checked=false;state={connected:false,canApply:false};refresh();});
   $('psRefresh').addEventListener('click',()=>refresh());$('psLaunch').addEventListener('click',()=>refresh(true));$('psClickMode').addEventListener('change',()=>{if($('psClickMode').checked&&!state.canApply){$('psClickMode').checked=false;toast(state.message||'请先选择文字',true);}paint();});
   document.addEventListener('visibilitychange',()=>{if(!document.hidden&&$('psClickMode').checked)refresh();});setInterval(()=>{if($('psClickMode').checked&&!document.hidden&&!pending)refresh();},3000);refresh();
  }
  return {mount,refresh,makeButton,apply,clickMode:()=>$('psClickMode').checked};
 }};
})();

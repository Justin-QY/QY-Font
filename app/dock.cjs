const path=require('node:path');
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
const inside=(p,r)=>p.x>=r.x&&p.x<r.x+r.width&&p.y>=r.y&&p.y<r.y+r.height;
function fitBounds(rect,area){const width=Math.min(rect.width,area.width),height=Math.min(rect.height,area.height);return {x:Math.round(clamp(rect.x,area.x,area.x+area.width-width)),y:Math.round(clamp(rect.y,area.y,area.y+area.height-height)),width:Math.round(width),height:Math.round(height)};}
function edgeFor(rect,area,threshold=18){const left=Math.abs(rect.x-area.x),right=Math.abs(rect.x+rect.width-area.x-area.width);return Math.min(left,right)>threshold?null:left<=right?'left':'right';}
function dockBounds(rect,area,side){const inset=2,safe={x:area.x+inset,y:area.y+inset,width:Math.max(1,area.width-inset*2),height:Math.max(1,area.height-inset*2)},r=fitBounds(rect,safe);r.x=side==='left'?safe.x:safe.x+safe.width-r.width;return r;}
function handleBounds(area,side,y,size={width:36,height:116}){const height=Math.min(size.height,area.height),width=size.width;return {x:side==='left'?area.x:area.x+area.width-width,y:Math.round(clamp(y,area.y,area.y+area.height-height)),width,height};}
class EdgeDock{
 constructor(win,{screen,BrowserWindow,enabled=true,notify=()=>{},isBusy=()=>false}){
  Object.assign(this,{win,screen,BrowserWindow,enabled,notify,isBusy,side:null,collapsed:false,handle:null,interaction:false,guardUntil:0,outsideSince:0});
  this.moved=()=>{clearTimeout(this.moveTimer);this.moveTimer=setTimeout(()=>this.checkEdge(),220);};
  win.on('move',this.moved);win.on('moved',this.moved);win.on('resize',()=>{if(win.isMaximized()||win.isFullScreen())this.release(false);});
  win.on('minimize',()=>{if(this.handle&&!this.handle.isDestroyed())this.handle.hide();});
  win.on('show',()=>{if(this.collapsed){this.collapsed=false;this.handle?.hide();this.changed();}});
  this.displayChanged=()=>this.reflow();screen.on('display-removed',this.displayChanged);screen.on('display-metrics-changed',this.displayChanged);
  this.timer=setInterval(()=>this.tick(),120);this.timer.unref();win.once('closed',()=>this.destroy());
 }
 state(){return {enabled:this.enabled,side:this.side,collapsed:this.collapsed};}
 changed(){this.notify(this.state());}
 setEnabled(enabled){this.enabled=Boolean(enabled);if(!this.enabled)this.release();this.changed();return this.state();}
 getDisplay(){return this.screen.getDisplayMatching(this.win.getBounds());}
 apply(bounds){
  this.guardUntil=Date.now()+450;const area=this.screen.getDisplayMatching(bounds).workArea;this.win.setMinimumSize(Math.min(1024,Math.max(1,area.width-4)),Math.min(700,Math.max(1,area.height-4)));
  // Preserve client dimensions through native DPI conversion rather than round-tripping the rounded outer border through setPosition().
  const outer=this.win.getBounds(),content=this.win.getContentBounds(),left=content.x-outer.x,top=content.y-outer.y;
  this.win.setContentBounds({x:bounds.x+left,y:bounds.y+top,width:Math.max(1,bounds.width-outer.width+content.width),height:Math.max(1,bounds.height-outer.height+content.height)});
 }
 positionHandle(area,y){const bounds=handleBounds(area,this.side,y);this.handle.setContentBounds(bounds);const actual=this.handle.getBounds(),fitted=fitBounds(actual,area);if(fitted.x!==actual.x||fitted.y!==actual.y)this.handle.setContentBounds({...bounds,x:bounds.x+fitted.x-actual.x,y:bounds.y+fitted.y-actual.y});}
 checkEdge(){
  if(!this.enabled||this.collapsed||this.win.isDestroyed()||!this.win.isVisible()||this.win.isMaximized()||this.win.isMinimized()||this.win.isFullScreen()||Date.now()<this.guardUntil)return;
  const rect=this.win.getBounds(),display=this.getDisplay(),side=edgeFor(rect,display.workArea);
  if(side)this.attach(side,display);else if(this.side)this.release(false);
 }
 attach(side,display=this.getDisplay()){
  if(!this.side)this.floatingBounds=this.win.getNormalBounds();
  this.side=side;this.displayId=display.id;this.outsideSince=0;this.apply(dockBounds(this.win.getBounds(),display.workArea,side));this.guardUntil=Date.now()+1000;this.changed();
 }
 async ensureHandle(){
  if(this.handle&&!this.handle.isDestroyed())return this.handle;
  const w=new this.BrowserWindow({title:'QY Font · 侧边标签',width:36,height:116,frame:false,transparent:true,resizable:false,movable:false,show:false,skipTaskbar:true,alwaysOnTop:true,focusable:false,hasShadow:false,webPreferences:{preload:path.join(__dirname,'dock-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  this.handle=w;w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',e=>e.preventDefault());await w.loadFile(path.join(__dirname,'ui','dock.html'));return w;
 }
 async collapse(){
  if(this.win.isDestroyed()||this.isBusy()||!this.win.isEnabled())return this.state();
  if(this.win.isFullScreen())this.win.setFullScreen(false);
  if(this.win.isMaximized())this.win.unmaximize();if(this.win.isMinimized())this.win.restore();
  this.enabled=true;if(!this.side){const display=this.getDisplay(),r=this.win.getBounds(),side=r.x+r.width/2<display.workArea.x+display.workArea.width/2?'left':'right';this.attach(side,display);}
  const w=await this.ensureHandle();if(this.win.isDestroyed()||w.isDestroyed())return this.state();
  const display=this.getDisplay(),area=display.workArea;this.displayId=display.id;
  this.guardUntil=Date.now()+600;this.outsideSince=0;this.positionHandle(area,this.win.getBounds().y+72);this.collapsed=true;w.showInactive();this.win.hide();this.changed();return this.state();
 }
 expand(focus=false){if(this.win.isDestroyed())return;this.collapsed=false;this.outsideSince=0;this.guardUntil=Date.now()+700;this.handle?.hide();if(this.win.isMinimized())this.win.restore();focus?this.win.show():this.win.showInactive();if(focus)this.win.focus();this.changed();}
 release(restore=true){const hadSide=Boolean(this.side);this.side=null;this.interaction=false;if(this.collapsed)this.expand(true);this.handle?.hide();this.outsideSince=0;this.guardUntil=Date.now()+700;if(restore&&hadSide&&this.floatingBounds)this.apply(fitBounds(this.floatingBounds,this.getDisplay().workArea));this.changed();return this.state();}
 reflow(){if(!this.side||this.win.isDestroyed())return;const display=this.screen.getAllDisplays().find(d=>d.id===this.displayId)||this.screen.getPrimaryDisplay();this.apply(dockBounds(this.win.getBounds(),display.workArea,this.side));if(this.collapsed&&this.handle)this.positionHandle(display.workArea,this.win.getBounds().y+72);}
 tick(){
  if(!this.side||!this.enabled||this.win.isDestroyed()||Date.now()<this.guardUntil)return;
  const p=this.screen.getCursorScreenPoint();
  if(this.collapsed){if(this.handle&&!this.handle.isDestroyed()&&inside(p,this.handle.getBounds()))this.expand();return;}
  if(!this.win.isVisible()||this.win.isMinimized()||this.interaction||this.isBusy()||!this.win.isEnabled()||this.win.getChildWindows().some(w=>w.isVisible())){this.outsideSince=0;return;}
  if(inside(p,this.win.getBounds()))this.outsideSince=0;else{if(!this.outsideSince)this.outsideSince=Date.now();if(Date.now()-this.outsideSince>800){this.guardUntil=Date.now()+1000;this.collapse().catch(()=>{this.release(false);});}}
 }
 destroy(){clearTimeout(this.moveTimer);clearInterval(this.timer);this.screen.removeListener('display-removed',this.displayChanged);this.screen.removeListener('display-metrics-changed',this.displayChanged);if(this.handle&&!this.handle.isDestroyed())this.handle.destroy();}
}
module.exports={EdgeDock,fitBounds,edgeFor,dockBounds,handleBounds};

(function(){'use strict';
 window.FontFavorites={create({api,getFont,commit,icon,el,onError}){
  const busy=new Set();let pending=null,timer;
  function paint(button){const font=getFont(button.dataset.favoriteId);if(!font)return;const confirming=pending?.button===button,detail=button.dataset.favoriteDetail==='true';button.classList.toggle('active',font.favorite);button.classList.toggle('primary',detail&&font.favorite);button.classList.toggle('favorite-confirming',confirming);button.setAttribute('aria-busy',String(busy.has(font.id)));button.setAttribute('aria-pressed',String(font.favorite));button.setAttribute('aria-label',confirming?'确认取消收藏 '+font.family:detail?(font.favorite?'已收藏 ':'收藏这款字体 ')+font.family:(font.favorite?'取消收藏 ':'收藏 ')+font.family);button.title=confirming?'':font.favorite?'取消收藏':'收藏字体';if(confirming)button.setAttribute('aria-describedby','favoriteConfirm');else button.removeAttribute('aria-describedby');const label=button.querySelector('.favorite-label');if(label)label.textContent=font.favorite?'已收藏':'收藏这款字体';}
  function repaint(id){for(const button of document.querySelectorAll('[data-favorite-id]'))if(button.dataset.favoriteId===id)paint(button);}
  function cancel(){if(!pending)return;const id=pending.id;pending=null;clearTimeout(timer);document.getElementById('favoriteConfirm')?.remove();repaint(id);}
  function arm(id,button){
   cancel();const tip=el('div','favorite-confirm');tip.id='favoriteConfirm';tip.setAttribute('role','status');const confirm=el('button','','再点一次确认取消');confirm.type='button';confirm.addEventListener('click',event=>{event.stopPropagation();activate(id,button);});tip.append(confirm);document.body.append(tip);pending={id,button,tip};const rect=button.getBoundingClientRect(),bounds=tip.getBoundingClientRect();pending.anchorTop=rect.top;pending.anchorLeft=rect.left;tip.style.left=Math.max(10,Math.min(window.innerWidth-bounds.width-10,rect.right-bounds.width))+'px';tip.style.top=(rect.bottom+bounds.height+10<window.innerHeight?rect.bottom+7:Math.max(8,rect.top-bounds.height-7))+'px';timer=setTimeout(cancel,4000);repaint(id);
  }
  async function activate(id,button){
   if(busy.has(id))return;const font=getFont(id);if(!font)return;if(font.favorite&&pending?.button!==button){arm(id,button);return;}cancel();busy.add(id);repaint(id);
   try{const updated=await api.update(id,{favorite:!font.favorite});commit(updated);}catch(error){onError(error.message||'收藏未能保存，请重试。');}finally{busy.delete(id);repaint(id);}
  }
  function makeButton(font,detail=false){const button=el('button',detail?'button favorite-toggle detail-favorite':'icon-button star favorite-toggle');button.type='button';button.dataset.favoriteId=font.id;button.dataset.favoriteDetail=String(detail);button.append(icon('star'));if(detail)button.append(el('span','favorite-label'));button.addEventListener('click',event=>{event.stopPropagation();activate(font.id,button);});paint(button);return button;}
  document.addEventListener('pointerdown',event=>{if(pending&&!pending.button.contains(event.target)&&!pending.tip.contains(event.target))cancel();},true);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&pending){cancel();event.preventDefault();event.stopImmediatePropagation();}},true);
  window.addEventListener('scroll',()=>{if(!pending)return;const rect=pending.button.getBoundingClientRect();if(!pending.button.isConnected||Math.abs(rect.top-pending.anchorTop)>1||Math.abs(rect.left-pending.anchorLeft)>1)cancel();},true);window.addEventListener('resize',cancel);window.addEventListener('blur',cancel);
  return {makeButton,repaint,cancel};
 }};
})();

(function(){'use strict';
 const api=window.fontDesk,dialog=document.getElementById('closeWindowDialog');let submitting=false;
 function open(){if(!dialog.open)dialog.showModal();}
 async function respond(action){if(submitting)return;submitting=true;try{await api.closeWindow(action);dialog.close();}finally{submitting=false;}}
 for(const button of dialog.querySelectorAll('[data-close-action]'))button.addEventListener('click',()=>respond(button.dataset.closeAction));
 dialog.addEventListener('cancel',event=>{event.preventDefault();respond('cancel');});
 dialog.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();respond('cancel');}});
 api.onCloseRequested(open);api.closeWindowState().then(pending=>{if(pending)open();});
})();

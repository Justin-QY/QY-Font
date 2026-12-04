const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('edgeTab',{expand:()=>ipcRenderer.send('dock:expand')});

(function (request) {
 function quote(value) {return '"'+String(value).replace(/[\\"\x00-\x1f\u2028\u2029]/g,function(c){var named={'"':'\\"','\\':'\\\\','\n':'\\n','\r':'\\r','\t':'\\t'};if(named[c])return named[c];return '\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4);})+'"';}
 function json(value) {if(value===null||typeof value==='undefined')return 'null';if(typeof value==='string')return quote(value);if(typeof value==='number'||typeof value==='boolean')return String(value);var parts=[],i;if(value instanceof Array){for(i=0;i<value.length;i++)parts.push(json(value[i]));return '['+parts.join(',')+']';}for(i in value)if(Object.prototype.hasOwnProperty.call(value,i))parts.push(quote(i)+':'+json(value[i]));return '{'+parts.join(',')+'}';}
 function fail(code,message) {return {ok:false,code:code,message:message};}
 function selectedCount() {try{var ref=new ActionReference();ref.putProperty(stringIDToTypeID('property'),stringIDToTypeID('targetLayersIDs'));ref.putEnumerated(charIDToTypeID('Dcmn'),charIDToTypeID('Ordn'),charIDToTypeID('Trgt'));var descriptor=executeActionGet(ref);if(descriptor.hasKey(stringIDToTypeID('targetLayersIDs')))return descriptor.getList(stringIDToTypeID('targetLayersIDs')).count;}catch(ignore){}return -1;}
 function allCharactersUseFont(layerId,fontName) {try{var ref=new ActionReference();ref.putProperty(stringIDToTypeID('property'),stringIDToTypeID('textKey'));ref.putIdentifier(stringIDToTypeID('layer'),layerId);var text=executeActionGet(ref).getObjectValue(stringIDToTypeID('textKey')),ranges=text.getList(stringIDToTypeID('textStyleRange'));if(!ranges.count)return false;for(var i=0;i<ranges.count;i++){var style=ranges.getObjectValue(i).getObjectValue(stringIDToTypeID('textStyle'));if(!style.hasKey(stringIDToTypeID('fontPostScriptName'))||style.getString(stringIDToTypeID('fontPostScriptName'))!==fontName)return false;}return true;}catch(ignore){return false;}}
 function status() {
  var result={ok:true,connected:true,version:String(app.version),documentCount:app.documents.length,canApply:false};if(!app.documents.length){result.code='no-document';result.message='请先在 Photoshop 中打开文档并选择一个文字图层。';return result;}
  var doc=app.activeDocument,layer=doc.activeLayer;result.documentId=doc.id;result.documentName=String(doc.name);result.layerId=layer.id;result.layerName=String(layer.name);result.selectedCount=selectedCount();
  if(layer.kind!==LayerKind.TEXT){result.code='not-text';result.message='请在 Photoshop 中选择文字图层，当前不是可编辑文字。';}
  else if(layer.allLocked){result.code='locked';result.message='当前文字图层已锁定，请先解锁。';}
  else if(result.selectedCount<0){result.code='selection-unavailable';result.message='暂时无法确认PS图层选择，请退出文字编辑或对话框后重试。';}
  else if(result.selectedCount!==1){result.code='multiple-layers';result.message='试用版先支持一个活动文字图层，请只选择一个文字图层。';}
  else{result.canApply=true;result.font=String(layer.textItem.font);result.message='可以更换当前文字图层的字体';}return result;
 }
 try {
  var current=status();if(request.operation==='status')return json(current);
  if(!current.canApply)return json(fail(current.code,current.message));
  if(current.documentId!==request.documentId||current.layerId!==request.layerId)return json(fail('target-changed','PS中的目标文档或图层已变化，本次未修改，请重新点击应用。'));
  var font;try{font=app.fonts.getByName(request.postscript);}catch(missing){return json(fail('font-unavailable','Photoshop 尚未识别这个字重，请先安装或启用字体，再重试。'));}
  if(String(font.postScriptName)!==request.postscript)return json(fail('font-unavailable','PS中的字体名称不完全匹配，本次未替换字体。'));
  if(current.font===request.postscript&&allCharactersUseFont(current.layerId,request.postscript)){current.changed=false;return json(current);}
  var document=app.activeDocument,layer=document.activeLayer,before=document.activeHistoryState,globalKey='__qyfontApply',previous=$.global[globalKey];
  try {
   $.global[globalKey]=function(){layer.textItem.font=request.postscript;};
   document.suspendHistory('QY Font：更换字体','$.global.__qyfontApply()');
   if(String(layer.textItem.font)!==request.postscript)throw Error('Photoshop未应用请求的字体。');
  } catch(error) {var rolledBack=false;try{document.activeHistoryState=before;rolledBack=true;}catch(rollbackError){}return json(fail('apply-failed',rolledBack?'换字未完成，已恢复本次修改。':'换字未完成，请检查PS当前图层并使用撤销。'));}
  finally {if(typeof previous==='undefined')delete $.global[globalKey];else $.global[globalKey]=previous;}
  current=status();current.changed=true;if(request.returnFocus){try{app.bringToFront();}catch(ignore){}}return json(current);
 }catch(error){return json(fail('photoshop-error','PS暂时无法执行换字，请完成当前对话框或操作后重试。'));}
})(__QYFONT_REQUEST__)

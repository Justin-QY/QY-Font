(function(request){
 function quote(value){return '"'+String(value).replace(/[\\"\x00-\x1f\u2028\u2029]/g,function(c){return '\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4);})+'"';}
 function json(value){if(value===null||typeof value==='undefined')return 'null';if(typeof value==='string')return quote(value);if(typeof value==='number'||typeof value==='boolean')return String(value);var a=[],k;if(value instanceof Array){for(k=0;k<value.length;k++)a.push(json(value[k]));return '['+a.join(',')+']';}for(k in value)if(Object.prototype.hasOwnProperty.call(value,k))a.push(quote(k)+':'+json(value[k]));return '{'+a.join(',')+'}';}
 function fail(code,message){return {ok:false,code:code,message:message};}
 function documentKey(doc){var store=$.global.__qyFontIllustratorDocuments;if(!store)store=$.global.__qyFontIllustratorDocuments={items:[],sequence:0,session:String(new Date().getTime())};for(var i=0;i<store.items.length;i++){try{var name=store.items[i].doc.name;if(store.items[i].doc===doc)return store.items[i].key;}catch(closed){store.items.splice(i--,1);}}var key=store.session+'-'+(++store.sequence);store.items.push({doc:doc,key:key});return key;}
 function status(){
  var result={ok:true,connected:true,canApply:false,version:String(app.version),documentCount:app.documents.length};if(!app.documents.length){result.code='no-document';result.message='请在 Illustrator 中打开文档，选择一个文字对象。';return result;}
  var doc=app.activeDocument,selection=doc.selection;result.documentId=documentKey(doc);result.documentName=String(doc.name);
  if(!selection||selection.typename==='TextRange'){result.code='text-editing';result.message='请退出文字编辑，用选择工具选中一个文字对象（整个文本框换字）。';return result;}
  if(selection.length!==1){result.code='selection-count';result.message='请只选择一个文字对象。';return result;}
  var item=selection[0];if(item.typename!=='TextFrame'){result.code='not-text';result.message='当前不是可编辑文字，请选择一个文字对象。';return result;}
  var parent=item;while(parent&&parent.typename!=='Document'){if(parent.locked||parent.hidden||parent.typename==='Layer'&&parent.visible===false){result.code='locked';result.message='当前文字或所在图层已锁定或隐藏，请先解锁。';return result;}parent=parent.parent;}
  if(item.editable===false){result.code='not-editable';result.message='当前文字无法编辑。';return result;}
  if(item.story&&item.story.textFrames.length!==1){result.code='linked-text';result.message='暂不支持串接文本框，请选择独立文字对象。';return result;}
  if(!item.uuid){result.code='identity-unavailable';result.message='当前AI版本无法确认文字对象，请使用支持对象UUID的Illustrator版本。';return result;}
  result.itemId=String(item.uuid);result.itemName=String(item.name||item.contents).replace(/[\r\n]+/g,' ').slice(0,40)||'文字对象';result.font=String(item.textRange.characterAttributes.textFont.name);result.canApply=true;result.message='可以更换整个文字对象的字体';return result;
 }
 function allUseFont(item,name){if(!item.characters.length)return String(item.textRange.characterAttributes.textFont.name)===name;for(var i=0;i<item.characters.length;i++)if(String(item.characters[i].characterAttributes.textFont.name)!==name)return false;return true;}
 try{
  var current=status();if(request.operation==='status')return json(current);if(!current.canApply)return json(fail(current.code,current.message));
  if(current.documentId!==request.documentId||current.itemId!==request.itemId)return json(fail('target-changed','AI中的目标文档或文字对象已变化，本次未修改，请重新点击应用。'));
  var font;try{font=app.textFonts.getByName(request.postscript);}catch(missing){return json(fail('font-unavailable','Illustrator 尚未识别这个字重，请先安装或启用字体，再重试。'));}if(String(font.name)!==request.postscript)return json(fail('font-unavailable','AI中的字体名称不完全匹配，本次未替换字体。'));
  var item=app.activeDocument.selection[0];if(allUseFont(item,request.postscript)){current.changed=false;return json(current);}
  var previous=[],i;for(i=0;i<item.characters.length;i++)previous.push(item.characters[i].characterAttributes.textFont);var emptyFont=item.textRange.characterAttributes.textFont;
  try{item.textRange.characterAttributes.textFont=font;if(!allUseFont(item,request.postscript))throw Error('Font did not apply');}
  catch(error){var restored=true;try{if(!previous.length)item.textRange.characterAttributes.textFont=emptyFont;else for(i=0;i<previous.length;i++)item.characters[i].characterAttributes.textFont=previous[i];}catch(rollback){restored=false;}return json(fail('apply-failed',restored?'AI换字未完成，已恢复本次字体。':'AI换字未完成，请检查文字并使用撤销。'));}
  current=status();current.changed=true;if(request.returnFocus){try{BridgeTalk.bringToFront('illustrator');}catch(ignore){}}return json(current);
 }catch(error){return json(fail('illustrator-error','AI暂时无法执行换字，请完成当前对话框或操作后重试。'));}
})(__QYFONT_REQUEST__)

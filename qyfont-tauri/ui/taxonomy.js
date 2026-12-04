(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FontTaxonomy=api;})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const VERSION=2;
 const SHAPES=['衬线','无衬线','等宽','手写','书法','展示 / 装饰','像素 / 点阵','哥特 / 黑字','符号 / 图标','未分类'];
 const SUBTYPES=['黑体','宋体 / 明朝','仿宋','楷体','圆体','行书','草书','隶书','篆书','钢笔'];
 const TRAITS=['可变字体','含斜体','含窄体','含宽体'];
 const LANGUAGES=[['latin-only','纯英文 / 拉丁'],['latin','支持英文'],['western','英文可用 · 无中日韩'],['han','中文 / 汉字'],['kana','日文 · 假名'],['hangul','韩文 · 谚文'],['multilingual','多语言文字'],['symbols','符号专用'],['cyrillic','西里尔文'],['greek','希腊文'],['arabic','阿拉伯文'],['hebrew','希伯来文'],['devanagari','天城文'],['thai','泰文'],['other','其他文字'],['unknown','覆盖待确认']];
 const SCRIPT_LABELS={latin:'英文 / 拉丁',han:'汉字',kana:'假名',hangul:'谚文',cyrillic:'西里尔文',greek:'希腊文',arabic:'阿拉伯文',hebrew:'希伯来文',devanagari:'天城文',thai:'泰文',other:'其他文字'};
 const RANGES={han:[[0x3400,0x4dbf],[0x4e00,0x9fff],[0xf900,0xfaff],[0x20000,0x323af]],kana:[[0x3040,0x30ff],[0x31f0,0x31ff],[0xff66,0xff9d]],hangul:[[0x1100,0x11ff],[0x3130,0x318f],[0xac00,0xd7af]],cyrillic:[[0x400,0x52f],[0x2de0,0x2dff],[0xa640,0xa69f]],greek:[[0x370,0x3ff],[0x1f00,0x1fff]],arabic:[[0x600,0x6ff],[0x750,0x77f],[0x8a0,0x8ff],[0xfb50,0xfdff],[0xfe70,0xfeff]],hebrew:[[0x590,0x5ff],[0xfb1d,0xfb4f]],devanagari:[[0x900,0x97f],[0xa8e0,0xa8ff]],thai:[[0xe00,0xe7f]]};
 const LEGACY={'黑体 / 无衬线':'无衬线','宋体 / 衬线':'衬线','手写 / 书法':'手写'};
 const OBSERVED_TYPES={'阿里巴巴普惠体':['无衬线',''],'01 digitgraphics':['展示 / 装饰',''],'47':['展示 / 装饰',''],'abnes':['展示 / 装饰',''],'adelia':['手写',''],'airstrike':['展示 / 装饰',''],'airstrike 3d':['展示 / 装饰','']};
 function metadataFromCodepoints(points){
  const scripts=Object.fromEntries(Object.keys(SCRIPT_LABELS).map(k=>[k,0]));let basicLatin=0,digits=0;
  const unique=new Set(points);
  for(const cp of unique){if((cp>=65&&cp<=90)||(cp>=97&&cp<=122))basicLatin++;if(cp>=48&&cp<=57)digits++;
   const character=String.fromCodePoint(cp);if(!/\p{Letter}/u.test(character))continue;
   if(/\p{Script=Latin}/u.test(character)){scripts.latin++;continue;}if(/[\p{Script=Common}\p{Script=Inherited}]/u.test(character))continue;let found=false;
   for(const [script,ranges] of Object.entries(RANGES)){if(ranges.some(([a,b])=>cp>=a&&cp<=b)){scripts[script]++;found=true;break;}}
   if(!found)scripts.other++;
  }
  return {verified:unique.size>0,characterCount:unique.size,basicLatin,digits,scripts,sampleHanComplete:[...'滚滚长江东逝水'].every(c=>unique.has(c.codePointAt(0)))};
 }
 function normalizeLegacy(shape){return LEGACY[shape]||shape;}
 function classify(name,metadata={}){
  const family=String(name||''),n=family+' '+(metadata.aliases||''),p=metadata.panose||{},familyClass=metadata.familyClass||0;let shape='未分类',subtype='',basis='暂无足够结构信息，可手动分类';
  const assign=(s,sub='',why='字体名称中的类型标记')=>{shape=s;subtype=sub;basis=why;};
  if(OBSERVED_TYPES[family.toLowerCase()])assign(...OBSERVED_TYPES[family.toLowerCase()],'已核对本机样字的参考分类，可手动调整');
  else if(/emoji|symbol|dingbat|wingdings|webdings|awesome|icon|braille|图标|符号|盲文/i.test(n))assign('符号 / 图标','','字体名称中的符号类型标记');
  else if(/monospace|\bmono\b|consolas|courier|等宽|cascadia/i.test(n)||(!metadata.scripts?.han&&(metadata.fixedPitch||(p.familyType===2&&p.proportion===9))))assign('等宽','','等宽标记或字体名称；中文方格字不单独视为等宽字体');
  else if(/pixel|bitmap|点阵|像素|\b[58]bit\b|press start/i.test(n))assign('像素 / 点阵');
  else if(/blackletter|fraktur|old\s?english|哥特|黑字/i.test(n))assign('哥特 / 黑字');
  else if(/仿宋|fang\s?song/i.test(n))assign('衬线','仿宋');
  else if(/楷|kai\s?ti|kaisho/i.test(n))assign('书法','楷体');
  else if(/行书|行書|行楷|行草|gyosho/i.test(n))assign('书法','行书');
  else if(/草书|草書|sosho/i.test(n))assign('书法','草书');
  else if(/隶书|隸書|隶变/i.test(n))assign('书法','隶书');
  else if(/篆书|篆書|小篆|大篆/i.test(n))assign('书法','篆书');
  else if(/手写|手寫|手书|手書|handwrit|handwriting|hand\b|cursive|signature|autograph|script|sign\b|sacramento/i.test(n))assign('手写',/钢笔|鋼筆/.test(n)?'钢笔':'');
  else if(/毛笔|毛筆|书法|書法|brush|calligraph/i.test(n))assign('书法');
  else if(/圆体|圓體|丸|rounded|\bround\b/i.test(n))assign('无衬线','圆体');
  else if(/黑|等线|等綫|sans|gothic|helvetica|arial|calibri|aptos|inter\b|bebas/i.test(n))assign('无衬线',/黑|等线|等綫|gothic/i.test(n)?'黑体':'');
  else if(/宋|明体|明體|明朝|mincho|ming\b|simsun|serif|times|baskerville|garamond|georgia|cambria|marcellus/i.test(n))assign('衬线',/宋|明体|明體|明朝|mincho|ming\b|simsun/i.test(n)?'宋体 / 明朝':'');
  else if(/display|decorat|stencil|outline|inline|glitch|poster|装饰|展示|镂空|空心|综艺|海报|卡通/i.test(n)||p.familyType===4||familyClass===9)assign('展示 / 装饰','','名称或装饰类结构标记');
  else if(!metadata.scripts?.han&&(p.familyType===3||familyClass===10))assign('手写','','字体内部手写类标记');
  else if(p.familyType===5||familyClass===12)assign('符号 / 图标','','字体内部符号类标记');
  else if(p.familyType===2&&p.serifStyle>=2&&p.serifStyle<=10)assign('衬线','','字体内部PANOSE衬线标记');
  else if(p.familyType===2&&p.serifStyle>=11&&p.serifStyle<=15)assign('无衬线','','字体内部PANOSE无衬线标记');
  else if(familyClass>=1&&familyClass<=7)assign('衬线','','字体内部OS/2结构类别');
  else if(familyClass===8)assign('无衬线','','字体内部OS/2结构类别');
  const traits=[];if(metadata.variable)traits.push('可变字体');if(metadata.italic)traits.push('含斜体');if(metadata.widthClass>0&&metadata.widthClass<5)traits.push('含窄体');if(metadata.widthClass>5||metadata.expanded)traits.push('含宽体');
  const coverage={verified:Boolean(metadata.verified),characterCount:metadata.characterCount||0,basicLatin:metadata.basicLatin||0,digits:metadata.digits||0,sampleHanComplete:Boolean(metadata.sampleHanComplete),scripts:{...Object.fromEntries(Object.keys(SCRIPT_LABELS).map(k=>[k,0])),...metadata.scripts}};
  return {shape,subtype,traits,coverage,classificationBasis:basis,classificationVersion:VERSION,representative:metadata.representative||''};
 }
 function matchesType(font,type){return !type||font.shape===type||font.subtype===type||(font.traits||[]).includes(type);}
 function matchesLanguage(font,language){
  if(!language)return true;const c=font.coverage||{},s=c.scripts||{};if(language==='unknown')return !c.verified;if(!c.verified)return false;
  const latin=c.basicLatin>=20;
  if(language==='latin')return latin;
  if(language==='latin-only')return latin&&!Object.entries(s).some(([script,count])=>script!=='latin'&&count>0);
  if(language==='western')return latin&&!s.han&&!s.kana&&!s.hangul;
  if(language==='multilingual')return Object.values(s).filter(n=>n>=20).length>=2;
  if(language==='symbols')return c.characterCount>0&&Object.values(s).reduce((a,b)=>a+b,0)<10;
  return Boolean(s[language]);
 }
 function coverageSummary(font){const c=font.coverage||{};if(!c.verified)return '字形覆盖待确认';return Object.entries(c.scripts||{}).filter(([,n])=>n>0).map(([k])=>SCRIPT_LABELS[k]).join(' · ')||'符号 / 图形';}
 return {VERSION,SHAPES,SUBTYPES,TRAITS,LANGUAGES,SCRIPT_LABELS,RANGES,classify,metadataFromCodepoints,matchesType,matchesLanguage,coverageSummary,normalizeLegacy};
});

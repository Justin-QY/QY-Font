(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.FontToolsData=value;})(typeof globalThis==='object'?globalThis:this,function(){
 function rangesFrom(points){const ranges=[];for(const cp of [...new Set(points)].sort((a,b)=>a-b)){const last=ranges.at(-1);if(last&&last[1]+1===cp)last[1]=cp;else ranges.push([cp,cp]);}return ranges;}
 function contains(ranges,cp){let low=0,high=ranges.length-1;while(low<=high){const mid=(low+high)>>1,[start,end]=ranges[mid];if(cp<start)high=mid-1;else if(cp>end)low=mid+1;else return true;}return false;}
 function assess(ranges,sample){
  const chars=[...new Set([...sample].filter(c=>!/[\s\x00-\x1f\x7f]/u.test(c)))],controls=chars.filter(c=>/[\p{Cf}\p{Variation_Selector}]/u.test(c)),checked=chars.filter(c=>!controls.includes(c));
  if(!ranges)return {status:'unknown',missing:[],checked:checked.length,controls};
  const missing=checked.filter(c=>!contains(ranges,c.codePointAt(0)));return {status:missing.length?'missing':controls.length?'uncertain':'complete',missing,checked:checked.length,controls};
 }
 function inFolder(file,folder){const normalize=s=>String(s).normalize('NFC').replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase();return normalize(file).startsWith(normalize(folder)+'/');}
 return {rangesFrom,assess,inFolder};
});

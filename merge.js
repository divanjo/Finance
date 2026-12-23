/* Трёхстороннее слияние: base — что было при прошлой синхронизации. Учитывает и правки, и удаления. */
(function (g) {
'use strict';
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const canon=v=>Array.isArray(v)?v.map(canon):isObj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v;
const same=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
const byId=a=>Object.fromEntries(a.map(x=>[isObj(x)?x.id:x,x]));
function merge3(base,local,remote){
  if(same(local,remote)) return local;
  if(same(local,base)) return remote;
  if(same(remote,base)) return local;
  if(Array.isArray(local)&&Array.isArray(remote)) return Object.values(merge3(byId(Array.isArray(base)?base:[]),byId(local),byId(remote)));
  if(isObj(local)&&isObj(remote)){
    const b=isObj(base)?base:{}, out={};
    for(const k of new Set([...Object.keys(local),...Object.keys(remote)])){
      const v=merge3(b[k],local[k],remote[k]);
      if(v!==undefined) out[k]=v;
    }
    return out;
  }
  if(base===undefined&&(local===null||local===undefined)) return remote;
  return local; /* изменено с обеих сторон: остаётся версия этого устройства */
}
g.Merge={merge3,same};
})(typeof window!=='undefined'?window:globalThis);

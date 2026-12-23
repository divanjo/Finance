/* Хранилище для GitHub Pages: всё лежит в localStorage этого браузера. */
(function () {
'use strict';
const KEY='finance-cabinet:data';
let next=null, fail=null;
const load=()=>JSON.parse(localStorage.getItem(KEY)||'{}');
const save=d=>{ try{localStorage.setItem(KEY,JSON.stringify(d));}catch{throw {code:'quota_exceeded'};} emit(); window.Sync?.changed(); };
function emit(){
  if(!next) return;
  setTimeout(()=>{ let d; try{d=load();}catch{return fail({code:'данные повреждены или недоступны'});}
    next({metadata:{fromCache:false},docs:Object.entries(d).map(([id,v])=>({id,data:()=>v}))}); },0);
}
const merge=(a,b)=>{ for(const k in b){ if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]) merge(a[k],b[k]); else a[k]=b[k]; } };
const col={
  doc:id=>({
    get:async()=>{const d=load(); return {exists:id in d, data:()=>d[id]};},
    set:async v=>{const d=load(); d[id]=v; save(d);},
    update:async v=>{const d=load(); merge(d[id],v); save(d);},
    delete:async()=>{const d=load(); delete d[id]; save(d);}
  }),
  limit:()=>({onSnapshot:(n,f)=>{next=n; fail=f; emit();}})
};
const downloads={save:async({filename,data})=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data])); a.download=filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}};
window.addEventListener('storage',e=>{ if(e.key===KEY||e.key===null) emit(); });
navigator.storage?.persist?.().catch(()=>{});
window.LocalData={load, refresh:emit, replace:d=>{localStorage.setItem(KEY,JSON.stringify(d)); emit();}};
window.claude={use:async n=>({db:{collection:()=>col},user:{id:async()=>'local'},downloads})[n]};
})();

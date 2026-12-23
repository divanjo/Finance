/* Синхронизация через файл data.json в приватном репозитории GitHub. */
(function () {
'use strict';
const CFG='finance-cabinet:sync', BASE='finance-cabinet:base', FILE='data.json';
const read=k=>{try{return JSON.parse(localStorage.getItem(k));}catch{return null;}};
let status=read(CFG)?'Ожидает синхронизации':'Не подключена', running=false, again=false, timer;
const setStatus=t=>{status=t; const el=document.getElementById('syncStatus'); if(el) el.textContent=t;};
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function api(cfg,path,opt={}){
  const r=await fetch(`https://api.github.com/repos/${cfg.repo}${path}`,{cache:'no-store',...opt,
    headers:{Authorization:'Bearer '+cfg.token,Accept:'application/vnd.github+json'}});
  if(!r.ok&&r.status!==404) throw {status:r.status};
  return r.status===404?null:r.json();
}
const encode=s=>{const b=new TextEncoder().encode(s); let t=''; for(let i=0;i<b.length;i+=32768) t+=String.fromCharCode(...b.subarray(i,i+32768)); return btoa(t);};
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));

async function once(cfg){
  const file=await api(cfg,'/contents/'+FILE);
  let remote={};
  if(file){
    const content=file.encoding==='base64'?file.content:(await api(cfg,'/git/blobs/'+file.sha)).content;
    remote=JSON.parse(decode(content));
  }
  if(read(CFG)?.token!==cfg.token) return; /* отключили, пока шёл запрос */
  /* если файла в репозитории нет, ничего локально не удаляем */
  const base=file?(read(BASE)||{}):{};
  const local=LocalData.load();
  const merged=Merge.merge3(base,local,remote);
  if(!Merge.same(merged,local)) LocalData.replace(merged);
  if(!file||!Merge.same(merged,remote)){
    await api(cfg,'/contents/'+FILE,{method:'PUT',body:JSON.stringify({message:'sync',content:encode(JSON.stringify(merged)),sha:file?.sha})})
      .then(r=>{if(!r) throw {status:404};});
  }
  localStorage.setItem(BASE,JSON.stringify(merged));
}
async function sync(){
  const cfg=read(CFG); if(!cfg) return;
  if(running){again=true; return;}
  running=true; setStatus('Синхронизация…');
  try{
    for(let i=0;;i++){ try{await once(cfg); break;}catch(e){ if(i>=3||(e.status!==409&&e.status!==422)) throw e; } }
    if(read(CFG)) setStatus('Синхронизировано в '+new Date().toLocaleTimeString('ru-RU',{timeZone:'Europe/Tallinn'}));
  }catch(e){
    setStatus(e.status===401?'Ошибка: токен неверный или истёк.':e.status===403||e.status===404?'Ошибка: нет доступа к репозиторию. Проверь права токена.':'Не синхронизировано. Записи сохранены на устройстве, повторю позже.');
  }
  running=false; if(again){again=false; sync();}
}
const changed=()=>{ if(!read(CFG)) return; setStatus('Есть неотправленные изменения'); clearTimeout(timer); timer=setTimeout(sync,800); };

function card(){
  const cfg=read(CFG);
  return `<p id="syncStatus" role="status">${esc(status)}</p>`+(cfg
    ?`<p>Репозиторий: ${esc(cfg.repo)}</p><div class="row"><button class="btn" id="syncNow">Синхронизировать сейчас</button><button class="btn danger" id="syncOff">Отключить это устройство</button></div>`
    :`<form id="syncForm" class="form"><label>Приватный репозиторий для данных<input name="repo" placeholder="логин/finance-data" autocapitalize="off" required></label><label>Токен доступа<input name="token" type="password" autocomplete="off" required></label><button class="btn primary">Подключить</button></form>`);
}
document.addEventListener('submit',async e=>{
  if(e.target.id!=='syncForm') return;
  e.preventDefault();
  const v=Object.fromEntries(new FormData(e.target)), cfg={repo:v.repo.trim().replace(/^https:\/\/github\.com\//,'').replace(/\/$/,''),token:v.token.trim()};
  if(!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) return setStatus('Укажи репозиторий в виде логин/название.');
  setStatus('Проверяю доступ…');
  try{
    const repo=await api(cfg,'');
    if(!repo) return setStatus('Репозиторий не найден или токен его не видит.');
    if(!repo.private) return setStatus('Этот репозиторий публичный. Для финансовых данных нужен приватный.');
  }catch(x){ return setStatus(x.status===401?'Токен неверный.':'Не удалось подключиться.'); }
  localStorage.removeItem(BASE); localStorage.setItem(CFG,JSON.stringify(cfg));
  document.activeElement.blur(); LocalData.refresh(); sync();
});
document.addEventListener('click',e=>{
  if(e.target.id==='syncNow') sync();
  if(e.target.id==='syncOff'){ localStorage.removeItem(CFG); localStorage.removeItem(BASE); status='Не подключена'; e.target.blur(); LocalData.refresh(); }
});
window.addEventListener('online',sync);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) sync(); });
setInterval(()=>{ if(!document.hidden) sync(); },60000);
window.Sync={card,changed,sync};
setTimeout(sync,0);
})();

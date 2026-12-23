/* Хранение. Личная ветка data/users/<id>/: документ settings и по документу на месяц (m-YYYY-MM).
   Операция — ключ в ops, поэтому повторное сохранение с тем же id не создаёт дубль. */
(function (g) {
'use strict';
const EMPTY = () => ({v:1, start:null, cats:[], optional:{}, budgets:{}, recurring:[], lastBackup:null});
const S = {ready:false, error:null, ops:[], settings:EMPTY()};
let col=null, months={}, listener=()=>{}, chain=Promise.resolve();

async function init(onChange) {
  listener=onChange;
  const fail = msg => { S.error=msg; listener(); };
  if (!g.claude) return fail('Хранилище доступно только на опубликованной странице.');
  const [db,user] = await Promise.all([claude.use('db'), claude.use('user')]);
  const uid = user && await user.id();
  if (!db || !uid) return fail('Хранилище сейчас недоступно. Открой страницу в приложении Claude или на claude.ai под своим аккаунтом.');
  col = db.collection('data/users/'+uid);
  const timer = setTimeout(()=>{ if(!S.ready) fail('Не удаётся получить данные. Проверь соединение: пока они не загружены, запись отключена.'); }, 10000);
  col.limit(1000).onSnapshot(snap => {
    months={}; let settings=EMPTY();
    for (const d of snap.docs) {
      if (d.id==='settings') settings={...EMPTY(), ...JSON.parse(JSON.stringify(d.data()))};
      else if (d.id.startsWith('m-')) months[d.id]=d.data().ops||{};
    }
    S.settings=settings;
    S.ops=Object.values(months).flatMap(m=>Object.values(m)).filter(Calc.validOp);
    if (!snap.metadata.fromCache) { S.ready=true; S.error=null; clearTimeout(timer); }
    listener();
  }, e => { clearTimeout(timer); S.ready=false; fail('Связь с хранилищем потеряна ('+e.code+'). Перезагрузи страницу.'); });
}

/* Записи идут строго по очереди. */
function queue(fn) {
  const run = chain.then(()=>{ if(!S.ready) throw {code:'not_ready'}; return fn(); });
  chain = run.catch(()=>{});
  return run;
}
const key = date => 'm-'+date.slice(0,7);
async function merge(docId, ops) {
  const ref=col.doc(docId), snap=await ref.get();
  if (snap.exists) await ref.update({ops}); else await ref.set({ops});
}
const saveOp = (op, oldDate) => queue(async()=>{
  await merge(key(op.date), {[op.id]:op});
  if (oldDate && key(oldDate)!==key(op.date)) await merge(key(oldDate), {[op.id]:null});
});
const deleteOp = op => queue(()=>merge(key(op.date), {[op.id]:null}));
/* mutate получает свежую копию настроек */
const saveSettings = mutate => queue(async()=>{
  const snap=await col.doc('settings').get();
  const s={...EMPTY(), ...(snap.exists?JSON.parse(JSON.stringify(snap.data())):{})};
  mutate(s);
  await col.doc('settings').set(s);
});
const restore = (data, mode) => queue(async()=>{
  const have = new Set(S.ops.map(o=>o.id));
  const add = mode==='merge' ? data.ops.filter(o=>!have.has(o.id)) : data.ops;
  const by={};
  for (const o of add) (by[key(o.date)] ||= {})[o.id]=o;
  if (mode==='replace') {
    for (const [id,ops] of Object.entries(by)) await col.doc(id).set({ops});
    for (const id of Object.keys(months)) if (!by[id]) await col.doc(id).delete();
    await col.doc('settings').set({...EMPTY(), ...data.settings});
  } else {
    for (const [id,ops] of Object.entries(by)) await merge(id,ops);
    const snap=await col.doc('settings').get();
    const cur={...EMPTY(), ...(snap.exists?JSON.parse(JSON.stringify(snap.data())):{})};
    const inc={...EMPTY(), ...data.settings};
    const union=(a,b)=>[...a, ...b.filter(x=>!a.some(y=>y.id===x.id))];
    await col.doc('settings').set({...cur, start:cur.start||inc.start, cats:union(cur.cats,inc.cats),
      recurring:union(cur.recurring,inc.recurring), optional:{...inc.optional,...cur.optional}, budgets:{...inc.budgets,...cur.budgets}});
  }
  return add.length;
});
g.Store={S,init,saveOp,deleteOp,saveSettings,restore,EMPTY};
})(window);

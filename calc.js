/* Чистые расчёты. Все суммы — целые центы, даты — строки YYYY-MM-DD. */
(function (g) {
'use strict';
const TZ = 'Europe/Tallinn';
const EXP_CATS = [
  ['food','Продукты',false],['transport','Транспорт',false],['fun','Развлечения',true],
  ['games','Игры и цифровые покупки',true],['clothes','Одежда',true],['tech','Техника',true],
  ['subs','Подписки',true],['edu','Образование',false],['health','Здоровье',false],['other','Другое',false]
].map(([id,name,optional])=>({id,name,optional}));
const INC_CATS = [['salary','Зарплата'],['side','Подработка'],['gift','Подарок'],['interest','Проценты и инвестиции'],['refund','Возврат'],['inc_other','Другое']].map(([id,name])=>({id,name}));

const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const toD = s => new Date(s+'T00:00:00Z');
const iso = d => d.toISOString().slice(0,10);
const addDays = (s,n) => { const d=toD(s); d.setUTCDate(d.getUTCDate()+n); return iso(d); };
const daysBetween = (a,b) => Math.round((toD(b)-toD(a))/864e5)+1;
const month = s => s.slice(0,7);
const addMonths = (m,n) => { const d=toD(m+'-01'); d.setUTCMonth(d.getUTCMonth()+n); return iso(d).slice(0,7); };
const monthDays = m => daysBetween(m+'-01', addDays(addMonths(m,1)+'-01',-1));
const monthEnd = m => m+'-'+String(monthDays(m)).padStart(2,'0');
const weekStart = s => addDays(s, -((toD(s).getUTCDay()+6)%7));
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(toD(s)) && iso(toD(s))===s && s>='2000-01-01';

/* "1 234,5" -> 123450; некорректное -> null. Без плавающей арифметики. */
function parseMoney(str, {negative=false, zero=false}={}) {
  const t = String(str).replace(/[\s\u00a0€₽]/g,'').replace(',', '.');
  const m = /^(-)?(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m || (m[1] && !negative)) return null;
  const c = (+m[2])*100 + +((m[3]||'').padEnd(2,'0'));
  if (c===0 && !zero) return null;
  return m[1] ? -c : c;
}
const fmt = c => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(c/100);
const sum = a => a.reduce((s,o)=>s+o.cents,0);
const inRange = (ops,a,b) => ops.filter(o=>o.date>=a && o.date<=b);
const ofType = (ops,t) => ops.filter(o=>o.type===t);
const pct = (part,whole) => whole ? Math.round(part/whole*100) : null;
function groupSum(ops,key){ const m=new Map(); for(const o of ops){const k=key(o); m.set(k,(m.get(k)||0)+o.cents);} return [...m].sort((a,b)=>b[1]-a[1]); }

function balanceAt(ops, start, date) {
  let b = start ? start.cents : 0;
  for (const o of ops) if (o.date<=date && (!start || o.date>=start.date)) b += o.type==='income' ? o.cents : -o.cents;
  return b;
}

/* Период для сравнения. Незавершённый месяц сравнивается с теми же днями прошлого. */
function prevRange(from, to, kind, now) {
  const end = to>now && from<=now ? now : to;
  if (kind==='month') {
    const pm = addMonths(month(from),-1);
    const day = end<to ? Math.min(+end.slice(8), monthDays(pm)) : monthDays(pm);
    return {from:pm+'-01', to:pm+'-'+String(day).padStart(2,'0'), partial:end<to};
  }
  if (kind==='year') {
    const y = +from.slice(0,4)-1;
    let md = end<to ? end.slice(5) : '12-31'; if (md==='02-29') md='02-28';
    return {from:y+'-01-01', to:y+'-'+md, partial:end<to};
  }
  const n = daysBetween(from,end);
  const pf = addDays(from, -daysBetween(from,to));
  return {from:pf, to:addDays(pf,n-1), partial:end<to};
}

function summary(ops, from, to, now) {
  const list = inRange(ops,from,to<now?to:now);
  const exp = ofType(list,'expense'), inc = ofType(list,'income');
  const expense = sum(exp), income = sum(inc);
  const firstOp = ops.reduce((m,o)=>!m||o.date<m?o.date:m, null);
  /* дни считаем с начала учёта, чтобы не занижать среднее */
  const begin = firstOp && firstOp>from ? firstOp : from;
  const end = to<now ? to : now;
  const days = begin<=end ? daysBetween(begin,end) : 0;
  return {list, exp, inc, expense, income, net:income-expense, count:exp.length, days,
    perDay: days ? Math.round(expense/days) : 0, savings: income ? pct(income-expense,income) : null};
}

function repeats(exp) {
  const m = new Map();
  for (const o of exp) { const k=o.name.trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' '); if(!m.has(k))m.set(k,[]); m.get(k).push(o); }
  return [...m.values()].filter(a=>a.length>=3 || new Set(a.map(o=>month(o.date))).size>=3)
    .map(a=>({name:a[0].name, times:a.length, total:sum(a)})).sort((a,b)=>b.total-a.total);
}

/* Текстовые выводы. Каждый имеет порог, ниже которого не делается. */
function insights(ops, from, to, kind, cats, now) {
  const s = summary(ops,from,to,now), out=[];
  const name = id => (cats.find(c=>c.id===id)||{name:'Без категории'}).name;
  if (!s.exp.length && !s.inc.length) return ['За этот период нет операций, выводы делать не из чего.'];
  if (s.exp.length < 5) out.push(`Покупок за период: ${s.exp.length}. Для выводов о привычках нужно хотя бы 5.`);
  const byCat = groupSum(s.exp,o=>o.cat);
  if (s.exp.length>=3 && byCat.length>1) out.push(`Самая затратная категория: «${name(byCat[0][0])}», ${fmt(byCat[0][1])} (${pct(byCat[0][1],s.expense)}% расходов).`);
  const p = prevRange(from,to,kind,now);
  const prev = ofType(inRange(ops,p.from,p.to),'expense');
  const firstOp = ops.reduce((m,o)=>!m||o.date<m?o.date:m, null);
  const label = p.partial ? 'с теми же днями прошлого периода' : 'с предыдущим периодом';
  if (!prev.length) out.push('В предыдущем периоде нет расходов, сравнивать не с чем.');
  else if (firstOp>p.from) out.push('Учёт начат в середине предыдущего периода, поэтому сравнение с ним было бы неточным.');
  else {
    const ps = sum(prev), d = s.expense-ps;
    out.push(d===0 ? `Расходы не изменились по сравнению ${label}.` : `Расходы ${d>0?'выросли':'снизились'} на ${fmt(Math.abs(d))} (${pct(Math.abs(d),ps)}%) по сравнению ${label}.`);
    const before = new Map(groupSum(prev,o=>o.cat));
    byCat.map(([c,v])=>[c,v,before.get(c)||0]).filter(([,v,b])=>b>0 && v-b>=50000 && v>=b*1.2)
      .sort((a,b)=>(b[1]-b[2])-(a[1]-a[2])).slice(0,3)
      .forEach(([c,v,b])=>out.push(`Расходы в категории «${name(c)}» увеличились: ${fmt(b)} → ${fmt(v)}.`));
  }
  if (s.exp.length>=8) {
    const sorted=[...s.exp].sort((a,b)=>b.cents-a.cents), n=Math.max(1,Math.min(3,Math.floor(s.exp.length*0.25)));
    const top=sum(sorted.slice(0,n));
    if (top>=s.expense*0.5) out.push(`Основная часть расходов приходится на несколько крупных покупок: самые дорогие (${n}) дают ${pct(top,s.expense)}% суммы.`);
    const small=s.exp.filter(o=>o.cents<50000);
    if (small.length>=5) {
      const m=new Map(); small.forEach(o=>m.set(o.cat,(m.get(o.cat)||0)+1));
      const [c,n2]=[...m].sort((a,b)=>b[1]-a[1])[0];
      if (n2>=5 && n2>=small.length*0.4) out.push(`Небольшие покупки (до 500 ₽) чаще всего в категории «${name(c)}»: ${n2} из ${small.length}.`);
    }
  }
  if (s.exp.length>=5) {
    const opt = sum(s.exp.filter(o=>(cats.find(c=>c.id===o.cat)||{}).optional));
    out.push(`На необязательные категории ушло ${fmt(opt)} (${pct(opt,s.expense)}% расходов).`);
  }
  if (!s.income) out.push('Доходы за период не записаны, долю сбережений посчитать нельзя.');
  else if (s.net>=0) out.push(`Сохранено ${fmt(s.net)}, это ${s.savings}% дохода за период.`);
  else out.push(`Расходы превысили доходы периода на ${fmt(-s.net)}.`);
  return out;
}

/* Бюджет месяца: свой или унаследованный от ближайшего более раннего. */
function budgetFor(budgets, m) {
  const k = Object.keys(budgets||{}).filter(x=>x<=m).sort().pop();
  return k ? budgets[k] : null;
}

/* Регулярные доходы, срок которых наступил, но они не подтверждены и не пропущены. */
function pending(recurring, ops, now) {
  const have = new Set(ops.map(o=>o.id)), out=[];
  for (const r of recurring||[]) {
    if (!r.active) continue;
    for (let m=month(r.from), i=0; m<=month(now) && i<600; m=addMonths(m,1), i++) {
      const date = m+'-'+String(Math.min(r.day,monthDays(m))).padStart(2,'0');
      const id = `rec_${r.id}_${m}`;
      if (date>=r.from && date<=now && !have.has(id) && !(r.skipped||[]).includes(m)) out.push({r,date,id,m});
    }
  }
  return out.sort((a,b)=>a.date<b.date?-1:1);
}

function csv(ops, cats) {
  const cell = v => { let s=String(v??''); if (/^[=+\-@\t\r]/.test(s)) s="'"+s; return '"'+s.replace(/"/g,'""')+'"'; };
  const num = c => (c/100).toFixed(2).replace('.',',');
  const rows=[['Дата','Тип','Название','Сумма, RUB','Категория','Магазин','Способ оплаты','Комментарий']];
  [...ops].sort((a,b)=>a.date<b.date?-1:1).forEach(o=>rows.push([o.date,o.type==='income'?'Доход':'Расход',o.name,null,(cats.find(c=>c.id===o.cat)||{}).name||'',o.store||'',o.pay||'',o.note||'',o.cents]));
  return '\ufeff'+rows.map((r,i)=>r.slice(0,8).map((v,j)=>i&&j===3?num(r[8]):cell(v)).join(';')).join('\r\n');
}

/* Проверка операции (форма и восстановление из копии). */
function validOp(o) {
  const str=(v,n)=>v===undefined||(typeof v==='string'&&v.length<=n);
  return !!o && typeof o.id==='string' && /^[A-Za-z0-9_\-]{1,80}$/.test(o.id) && (o.type==='expense'||o.type==='income')
    && typeof o.name==='string' && !!o.name.trim() && o.name.length<=120
    && Number.isInteger(o.cents) && o.cents>0 && o.cents<=99999999999
    && validDate(o.date) && typeof o.cat==='string' && str(o.store,120) && str(o.pay,40) && str(o.note,500);
}

g.Calc={TZ,EXP_CATS,INC_CATS,today,addDays,daysBetween,month,addMonths,monthDays,monthEnd,weekStart,validDate,parseMoney,fmt,sum,inRange,ofType,pct,groupSum,balanceAt,prevRange,summary,repeats,insights,budgetFor,pending,csv,validOp};
})(typeof window!=='undefined'?window:globalThis);

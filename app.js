(function () {
'use strict';
const C=Calc, S=Store.S, $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f=C.fmt;
const uid=()=>(Date.now().toString(36)+Math.random().toString(36).slice(2,10));
const VIEWS=[['home','Обзор'],['history','Операции'],['income','Доходы'],['budget','Бюджет'],['analytics','Аналитика'],['reports','Отчёты'],['settings','Данные']];
const PAY=['Карта','Наличные','Банковский перевод','Онлайн-кошелёк','Другое'];
const ui={view:'home', q:'', type:'', cat:'', from:'', to:'', sort:'date-desc', limit:100,
  period:'month', anchor:C.today(), cfrom:'', cto:'', bm:C.month(C.today())};
let downloads=null;

const cats=()=>[...C.EXP_CATS,...S.settings.cats].map(c=>({...c, optional: S.settings.optional[c.id] ?? c.optional}));
const allCats=()=>[...cats(),...C.INC_CATS];
const catName=id=>(allCats().find(c=>c.id===id)||{name:'Без категории'}).name;
const monthName=m=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z')).replace(' г.','');
const dateName=d=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z')).replace(' г.','');

function toast(msg,bad){ const t=$('#toast'); t.textContent=msg; t.className=bad?'bad':''; t.hidden=false; clearTimeout(t._h); t._h=setTimeout(()=>t.hidden=true, bad?7000:2500); }
const errText=e=>({quota_exceeded:'Хранилище заполнено.',not_ready:'Данные ещё не загружены.',invalid_argument:'Нет права на запись или запись слишком большая.'}[e&&e.code])||'Не удалось сохранить. Проверь соединение и попробуй ещё раз.';

/* ---------- блоки ---------- */
const card=(title,body,cls='')=>`<section class="card ${cls}">${title?`<h2>${title}</h2>`:''}${body}</section>`;
const stat=(label,value,sub='',cls='')=>`<div class="stat"><span>${label}</span><b class="${cls}">${value}</b><small>${sub}</small></div>`;
const empty=t=>`<p class="empty">${t}</p>`;

function lineChart(points){
  if(points.length<2) return empty('График появится, когда будут данные минимум за два дня.');
  const W=340,H=150,vals=points.map(p=>p[1]); let lo=Math.min(...vals),hi=Math.max(...vals); if(lo===hi){lo-=100;hi+=100;}
  const x=i=>4+i*(W-8)/(points.length-1), y=v=>10+(hi-v)*(H-20)/(hi-lo);
  const d=points.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(p[1]).toFixed(1)).join('');
  const zero=lo<0&&hi>0?`<line class="grid" x1="4" x2="${W-4}" y1="${y(0)}" y2="${y(0)}"/>`:'';
  const hit=points.map((p,i)=>`<rect class="hit" x="${x(i)-(W/points.length)/2}" y="0" width="${W/points.length}" height="${H}" data-tip="${esc(dateName(p[0])+': '+f(p[1]))}"/>`).join('');
  return `<div class="chart"><div class="range"><span>макс. ${f(hi)}</span><span>мин. ${f(lo)}</span></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График баланса">${zero}<path class="line" d="${d}"/><circle class="dot" cx="${x(points.length-1)}" cy="${y(vals.at(-1))}" r="3.5"/>${hit}</svg><div class="range"><span>${dateName(points[0][0])}</span><span>${dateName(points.at(-1)[0])}</span></div><output>Нажми на график, чтобы увидеть значение</output></div>`;
}
function barChart(items){
  if(!items.some(i=>i[1]>0)) return empty('Расходов за это время нет.');
  const W=340,H=120,max=Math.max(...items.map(i=>i[1])),w=W/items.length;
  return `<div class="chart"><div class="range"><span>макс. ${f(max)}</span></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Расходы по периодам">${items.map(([l,v],i)=>`<rect class="bar" x="${i*w+w*.15}" y="${H-v/max*(H-4)}" width="${w*.7}" height="${v/max*(H-4)}"/><rect class="hit" x="${i*w}" y="0" width="${w}" height="${H}" data-tip="${esc(l+': '+f(v))}"/>`).join('')}</svg><div class="range"><span>${esc(items[0][0])}</span><span>${esc(items.at(-1)[0])}</span></div><output>Нажми на столбец, чтобы увидеть сумму</output></div>`;
}
function catBars(exp){
  const g=C.groupSum(exp,o=>o.cat), total=C.sum(exp);
  if(!g.length) return empty('Расходов нет.');
  return g.map(([id,v])=>`<div class="meter"><div><span>${esc(catName(id))}</span><span>${f(v)} · ${C.pct(v,total)}%</span></div><i style="--w:${v/total*100}%"></i></div>`).join('');
}
const opRow=o=>`<button class="op" data-op="${esc(o.id)}"><span><b>${esc(o.name)}</b><small>${dateName(o.date)} · ${esc(catName(o.cat))}${o.store?' · '+esc(o.store):''}</small></span><em class="${o.type}">${o.type==='income'?'+':'−'}${f(o.cents)}</em></button>`;
const newest=a=>[...a].sort((x,y)=>y.date.localeCompare(x.date)||(y.created||0)-(x.created||0));
const insightList=a=>`<ul class="insights">${a.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`;

function buckets(from,to){
  const n=C.daysBetween(from,to), exp=C.ofType(S.ops,'expense'), out=[];
  if(n<=31){ for(let d=from;d<=to;d=C.addDays(d,1)) out.push([dateName(d),C.sum(C.inRange(exp,d,d))]); }
  else for(let m=C.month(from),i=0;m<=C.month(to)&&i<60;m=C.addMonths(m,1),i++) out.push([monthName(m),C.sum(C.inRange(exp,from>m+'-01'?from:m+'-01',to<C.monthEnd(m)?to:C.monthEnd(m)))]);
  return out;
}
function balanceSeries(from,to){
  const st=S.settings.start; let a=from; const first=st?st.date:newest(S.ops).at(-1)?.date;
  if(!first) return [];
  if(a<first) a=first;
  const n=a<=to?C.daysBetween(a,to):0, step=Math.max(1,Math.ceil(n/90)), pts=[];
  for(let d=a;d<to;d=C.addDays(d,step)) pts.push([d,C.balanceAt(S.ops,st,d)]);
  if(n) pts.push([to,C.balanceAt(S.ops,st,to)]);
  return pts;
}

function pendingCard(){
  const p=C.pending(S.settings.recurring,S.ops,C.today());
  if(!p.length) return '';
  return card('Ожидают подтверждения', p.map(x=>`<div class="pend"><span>${esc(x.r.name)}<small>${dateName(x.date)} · ${f(x.r.cents)}</small></span><button class="btn primary" data-act="got" data-id="${x.id}">Получено</button><button class="btn" data-act="skip" data-id="${x.id}">Пропустить</button></div>`).join(''),'wide attention');
}

/* ---------- страницы ---------- */
const views={
home(){
  const now=C.today(), m=C.month(now), s=C.summary(S.ops,m+'-01',C.monthEnd(m),now);
  const p=C.prevRange(m+'-01',C.monthEnd(m),'month',now), prev=C.sum(C.ofType(C.inRange(S.ops,p.from,p.to),'expense'));
  const bal=C.balanceAt(S.ops,S.settings.start,now);
  const diff=prev?`${s.expense>=prev?'+':'−'}${f(Math.abs(s.expense-prev))}`:'нет данных';
  const b=C.budgetFor(S.settings.budgets,m);
  return pendingCard()
  +`<div class="hero"><span>${S.settings.start?'Текущий баланс':'Баланс по записанным операциям'}</span><b class="${bal<0?'expense':''}">${f(bal)}</b>${S.settings.start?'':'<button class="link" data-go="settings">Указать начальный остаток</button>'}</div>
  <div class="stats">${stat('Доходы за месяц',f(s.income),'','income')}${stat('Расходы за месяц',f(s.expense),'','expense')}${stat('Осталось от доходов',f(s.net),s.savings===null?'доходов нет':`${s.savings}% дохода`)}${stat('Покупок',s.count,monthName(m))}${stat('В среднем за день',f(s.perDay),s.days?`за ${s.days} дн.`:'')}${stat('К прошлому месяцу',diff,prev?`было ${f(prev)} за 1–${+p.to.slice(8)} число`:'за те же дни расходов нет')}</div>`
  +(b?.total?card('Бюджет месяца',meter('Потрачено',s.expense,b.total),'wide'):'')
  +card('Баланс за 90 дней',lineChart(balanceSeries(C.addDays(now,-89),now)))
  +card('Расходы по категориям',catBars(s.exp))
  +card('Выводы за месяц',insightList(C.insights(S.ops,m+'-01',C.monthEnd(m),'month',cats(),now)))
  +card('Последние операции',newest(S.ops).slice(0,6).map(opRow).join('')||empty('Пока пусто. Нажми «Расход» или «Доход», чтобы добавить первую операцию.'));
},
history(){
  return card('',`<div class="filters">
   <input id="q" type="search" placeholder="Поиск по названию" aria-label="Поиск по названию" value="${esc(ui.q)}">
   <select id="type" aria-label="Тип">${opts([['','Доходы и расходы'],['expense','Расходы'],['income','Доходы']],ui.type)}</select>
   <select id="cat" aria-label="Категория">${opts([['','Все категории'],...allCats().map(c=>[c.id,c.name])],ui.cat)}</select>
   <label>С<input id="from" type="date" value="${ui.from}"></label><label>По<input id="to" type="date" value="${ui.to}"></label>
   <select id="sort" aria-label="Сортировка">${opts([['date-desc','Сначала новые'],['date-asc','Сначала старые'],['sum-desc','Сумма по убыванию'],['sum-asc','Сумма по возрастанию']],ui.sort)}</select>
  </div><div id="list">${historyList()}</div>`,'wide');
},
income(){
  const m=C.month(C.today()), inc=C.ofType(S.ops,'income');
  const month=C.inRange(inc,m+'-01',C.today());
  return pendingCard()+`<div class="stats">${stat('Доходы за месяц',f(C.sum(month)),monthName(m),'income')}${stat('Доходы за всё время',f(C.sum(inc)),`операций: ${inc.length}`)}</div>`
  +card('Регулярные доходы',(S.settings.recurring.map(r=>`<div class="pend"><span>${esc(r.name)}<small>${f(r.cents)} · ${r.day}-го числа${r.active?'':' · на паузе'}</small></span><button class="btn" data-act="pause" data-id="${esc(r.id)}">${r.active?'Пауза':'Возобновить'}</button><button class="btn" data-act="delrec" data-id="${esc(r.id)}">Удалить</button></div>`).join('')||empty('Здесь можно завести зарплату и другие ежемесячные поступления. В нужный день приложение попросит подтвердить, что деньги пришли.'))+`<button class="btn" data-act="newrec">Добавить регулярный доход</button>`)
  +card('Источники',catBars(inc))
  +card('Все доходы',newest(inc).slice(0,100).map(opRow).join('')||empty('Доходов пока нет.'),'wide');
},
budget(){
  const m=ui.bm, now=C.today(), b=C.budgetFor(S.settings.budgets,m)||{total:0,cats:{}};
  const exp=C.ofType(C.inRange(S.ops,m+'-01',C.monthEnd(m)),'expense'), by=new Map(C.groupSum(exp,o=>o.cat)), spent=C.sum(exp);
  const limits=Object.entries(b.cats||{});
  const warn=[b.total?['Общий бюджет',spent,b.total]:null,...limits.map(([c,l])=>[catName(c),by.get(c)||0,l])].filter(x=>x&&x[1]>=x[2]*.8)
    .map(([n,v,l])=>`<p class="alert ${v>l?'over':''}">${esc(n)}: ${v>l?`превышение на ${f(v-l)}`:v===l?'лимит израсходован полностью':`использовано ${C.pct(v,l)}%, осталось ${f(l-v)}`}</p>`).join('');
  const months=[...new Set([...S.ops.map(o=>C.month(o.date)),C.month(now)])].filter(x=>x<=C.month(now)&&C.budgetFor(S.settings.budgets,x)?.total).sort().reverse();
  return card('',`<div class="nav-period"><button class="btn" data-act="bm" data-n="-1" aria-label="Предыдущий месяц">←</button><b>${monthName(m)}</b><button class="btn" data-act="bm" data-n="1" aria-label="Следующий месяц">→</button></div>${warn}
    ${b.total?meter('Общий бюджет',spent,b.total):empty('Общий бюджет на этот месяц не задан.')}
    ${limits.map(([c,l])=>meter(catName(c),by.get(c)||0,l)).join('')}`,'wide')
  +card('Настроить лимиты',`<form id="budgetForm" class="form"><label>Бюджет на месяц, €<input name="total" inputmode="decimal" value="${money(b.total)}"></label>${cats().map(c=>`<label>${esc(c.name)}<input name="c_${esc(c.id)}" inputmode="decimal" placeholder="без лимита" value="${money(b.cats?.[c.id])}"></label>`).join('')}<button class="btn primary">Сохранить бюджет</button><small>Действует с этого месяца и переносится на следующие, пока ты его не изменишь.</small></form>`)
  +card('История соблюдения',months.length?`<div class="scroll"><table><tr><th>Месяц</th><th>Бюджет</th><th>Расходы</th><th>%</th><th>Итог</th></tr>${months.map(x=>{const t=C.budgetFor(S.settings.budgets,x).total, v=C.sum(C.ofType(C.inRange(S.ops,x+'-01',C.monthEnd(x)),'expense'));return `<tr><td>${monthName(x)}</td><td>${f(t)}</td><td>${f(v)}</td><td>${C.pct(v,t)}</td><td class="${v>t?'expense':'income'}">${v>t?'превышен':x===C.month(now)?'идёт':'соблюдён'}</td></tr>`}).join('')}</table></div>`:empty('История появится после того, как будет задан бюджет.'));
},
analytics(){
  const now=C.today(), m=C.month(now), s=C.summary(S.ops,m+'-01',C.monthEnd(m),now);
  const all=C.ofType(S.ops,'expense').filter(o=>o.date<=now);
  const year=C.summary(S.ops,C.addDays(now,-364),now,now);
  const rep=C.repeats(year.exp);
  const months=[]; for(let i=11;i>=0;i--){const x=C.addMonths(m,-i); months.push([monthName(x),C.sum(C.inRange(all,x+'-01',C.monthEnd(x)))]);}
  const weeks=[]; for(let i=11;i>=0;i--){const a=C.addDays(C.weekStart(now),-7*i); weeks.push(['с '+dateName(a),C.sum(C.inRange(all,a,C.addDays(a,6)))]);}
  const p=C.prevRange(m+'-01',C.monthEnd(m),'month',now), prev=C.ofType(C.inRange(S.ops,p.from,p.to),'expense');
  const cur=new Map(C.groupSum(s.exp,o=>o.cat)), pr=new Map(C.groupSum(prev,o=>o.cat));
  const ids=[...new Set([...cur.keys(),...pr.keys()])];
  return `<div class="stats">${stat('В среднем в день',year.days>=1?f(year.perDay):'—',`по ${year.days} дн. учёта`)}${stat('В неделю',year.days>=7?f(Math.round(year.expense/year.days*7)):'—',year.days>=7?'в среднем':'нужно 7 дней учёта')}${stat('В месяц',year.days>=30?f(Math.round(year.expense/year.days*30.4375)):'—',year.days>=30?'в среднем':'нужно 30 дней учёта')}${stat('Доля сбережений',s.savings===null?'—':s.savings+'%','за этот месяц')}</div>`
  +card('По дням, этот месяц',barChart(buckets(m+'-01',now)))+card('По неделям',barChart(weeks))+card('По месяцам',barChart(months))
  +card('Этот и прошлый месяц',ids.length?`<small>Прошлый месяц: ${dateName(p.from)} — ${dateName(p.to)}</small><div class="scroll"><table><tr><th>Категория</th><th>Сейчас</th><th>Раньше</th><th>Разница</th></tr>${ids.map(i=>{const a=cur.get(i)||0,b=pr.get(i)||0;return `<tr><td>${esc(catName(i))}</td><td>${f(a)}</td><td>${f(b)}</td><td>${a>b?'+':''}${f(a-b)}</td></tr>`}).join('')}</table></div>`:empty('Пока нечего сравнивать.'))
  +card('Крупнейшие покупки месяца',[...s.exp].sort((a,b)=>b.cents-a.cents).slice(0,5).map(o=>`<div class="meter"><div><span>${esc(o.name)}</span><span>${f(o.cents)} · ${C.pct(o.cents,s.expense)}%</span></div><i style="--w:${o.cents/s.expense*100}%"></i></div>`).join('')||empty('Расходов нет.'))
  +card('Повторяющиеся покупки',rep.length?rep.slice(0,10).map(r=>`<div class="meter"><div><span>${esc(r.name)} × ${r.times}</span><span>${f(r.total)}</span></div></div>`).join('')+'<small>За последние 365 дней: одинаковое название не меньше 3 раз.</small>':empty('Повторов пока нет. Нужно минимум 3 покупки с одинаковым названием.'))
  +card('Выводы',insightList(C.insights(S.ops,m+'-01',C.monthEnd(m),'month',cats(),now)),'wide');
},
reports(){
  const [from,to,title]=range(), now=C.today(), valid=from&&to&&from<=to;
  const head=card('',`<div class="seg">${[['week','Неделя'],['month','Месяц'],['year','Год'],['custom','Период']].map(([k,n])=>`<button data-act="period" data-p="${k}" class="${ui.period===k?'on':''}">${n}</button>`).join('')}</div>
   ${ui.period==='custom'?`<div class="filters"><label>С<input id="cfrom" type="date" value="${ui.cfrom}"></label><label>По<input id="cto" type="date" value="${ui.cto}"></label></div>`:`<div class="nav-period"><button class="btn" data-act="shift" data-n="-1" aria-label="Назад">←</button><b>${title}</b><button class="btn" data-act="shift" data-n="1" aria-label="Вперёд">→</button></div>`}
   ${valid&&downloads?'<button class="btn" data-act="csv">Скачать CSV за период</button>':''}`,'wide');
  if(!valid) return head+card('',empty('Выбери даты начала и конца, начало не позже конца.'),'wide');
  const s=C.summary(S.ops,from,to,now), g=C.groupSum(s.exp,o=>o.cat);
  return head+`<div class="stats">${stat('Доходы',f(s.income),'','income')}${stat('Расходы',f(s.expense),'','expense')}${stat('Итог',f(s.net),s.savings===null?'':`${s.savings}% дохода`)}${stat('Покупок',s.count,`${f(s.perDay)} в день`)}</div>`
   +card('Расходы во времени',barChart(buckets(from,to)))+card('Категории',catBars(s.exp))
   +card('Баланс',lineChart(balanceSeries(from,to<now?to:now)))
   +card('Выводы',insightList(C.insights(S.ops,from,to,ui.period,cats(),now)))
   +card('Таблица категорий',g.length?`<div class="scroll"><table><tr><th>Категория</th><th>Покупок</th><th>Сумма</th></tr>${g.map(([c,v])=>`<tr><td>${esc(catName(c))}</td><td>${s.exp.filter(o=>o.cat===c).length}</td><td>${f(v)}</td></tr>`).join('')}</table></div>`:empty('Расходов нет.'),'wide')
   +card('Операции',newest(s.list).slice(0,200).map(opRow).join('')||empty('Операций нет.'),'wide');
},
settings(){
  const st=S.settings.start, lb=S.settings.lastBackup;
  return card('Начальный остаток',`<form id="startForm" class="form"><label>Сколько денег было, €<input name="cents" inputmode="decimal" required value="${st?money(st.cents,true):''}"></label><label>На начало дня<input name="date" type="date" required value="${st?st.date:C.today()}" max="${C.today()}"></label><button class="btn primary">Сохранить остаток</button><small>Баланс = этот остаток + доходы − расходы начиная с этой даты. Более ранние операции видны в аналитике, но баланс не меняют.</small></form>`)
  +card('Категории расходов',`<div class="catlist">${cats().map(c=>`<label class="check"><input type="checkbox" data-optional="${esc(c.id)}" ${c.optional?'checked':''}>${esc(c.name)}</label>`).join('')}</div><small>Отмеченные категории считаются необязательными расходами.</small><form id="catForm" class="row"><input name="name" maxlength="40" required placeholder="Новая категория" aria-label="Новая категория"><button class="btn">Добавить</button></form>`)
  +card('Резервная копия',`<p>${lb?'Последняя копия: '+dateName(lb):'Копия ещё не скачивалась.'}</p>${downloads?'<button class="btn primary" data-act="backup">Скачать копию</button><button class="btn" data-act="csvall">Все операции в CSV</button>':'<p class="empty">Скачивание файлов в этом окне недоступно.</p>'}<label class="file">Восстановить из файла<input type="file" id="restore" accept=".json,application/json"></label>`)
  +card('Синхронизация',window.Sync?Sync.card():'')
  +card('Приватность','<p>Записи хранятся в этом браузере, а при включённой синхронизации ещё и в твоём приватном репозитории GitHub. Токен лежит в браузере, поэтому не подключай чужие устройства. Пароля на самой странице нет.</p>');
}};

const opts=(a,v)=>a.map(([k,n])=>`<option value="${esc(k)}" ${k===v?'selected':''}>${esc(n)}</option>`).join('');
const money=(c,z)=>c||(z&&c===0)?(c/100).toFixed(2).replace('.',','):'';
function meter(n,v,l){const p=C.pct(v,l);return `<div class="meter ${v>l?'over':p>=80?'near':''}"><div><span>${esc(n)}</span><span>${f(v)} из ${f(l)} · ${p}%</span></div><i style="--w:${Math.min(100,p)}%"></i><small>${v>l?'превышение '+f(v-l):'осталось '+f(l-v)}</small></div>`;}
function historyList(){
  const q=ui.q.trim().toLowerCase();
  const list=newest(S.ops).filter(o=>(!q||o.name.toLowerCase().includes(q))&&(!ui.type||o.type===ui.type)&&(!ui.cat||o.cat===ui.cat)&&(!ui.from||o.date>=ui.from)&&(!ui.to||o.date<=ui.to));
  if(ui.sort==='date-asc') list.reverse();
  if(ui.sort==='sum-desc') list.sort((a,b)=>b.cents-a.cents);
  if(ui.sort==='sum-asc') list.sort((a,b)=>a.cents-b.cents);
  const inc=C.sum(C.ofType(list,'income')), ex=C.sum(C.ofType(list,'expense'));
  return `<p class="total">Найдено: ${list.length} · доходы ${f(inc)} · расходы ${f(ex)}</p>`+(list.slice(0,ui.limit).map(opRow).join('')||empty('Ничего не найдено.'))+(list.length>ui.limit?'<button class="btn" data-act="more">Показать ещё</button>':'');
}
function range(){
  const a=ui.anchor;
  if(ui.period==='week'){const s=C.weekStart(a),e=C.addDays(s,6);return [s,e,`${dateName(s)} — ${dateName(e)}`];}
  if(ui.period==='month'){const m=C.month(a);return [m+'-01',C.monthEnd(m),monthName(m)];}
  if(ui.period==='year'){const y=a.slice(0,4);return [y+'-01-01',y+'-12-31',y];}
  return [C.validDate(ui.cfrom)?ui.cfrom:'',C.validDate(ui.cto)?ui.cto:'',''];
}

function render(){
  $('#banner').hidden=!S.error; $('#banner').textContent=S.error||'';
  document.querySelectorAll('[data-add]').forEach(b=>b.disabled=!S.ready);
  $('#tabs').innerHTML=VIEWS.map(([k,n])=>`<button data-go="${k}" ${ui.view===k?'aria-current="page"':''}>${n}</button>`).join('');
  $('#title').textContent=VIEWS.find(v=>v[0]===ui.view)[1];
  $('#view').innerHTML=S.ready?views[ui.view]():card('',empty(S.error?'Данные не загружены.':'Загружаю твои записи…'),'wide');
}
/* не перерисовываем форму, пока человек в ней печатает */
let dirty=false;
function onData(){ const a=document.activeElement; if(a&&$('#view').contains(a)&&/INPUT|SELECT/.test(a.tagName)){dirty=true; $('#banner').hidden=!S.error; $('#banner').textContent=S.error||''; return;} render(); }

/* ---------- диалоги ---------- */
const dlg=()=>$('#dlg');
function open(html){ dlg().innerHTML=html; if(!dlg().open) dlg().showModal(); }
const close=()=>dlg().close();
const field=(label,input)=>`<label>${label}${input}</label>`;

function opForm(type, op){
  const isNew=!op, id=op?op.id:uid(), list=type==='income'?C.INC_CATS:cats();
  const stores=[...new Set(S.ops.map(o=>o.store).filter(Boolean))].slice(0,100);
  open(`<form id="opForm" class="form" novalidate><h2>${isNew?(type==='income'?'Новый доход':'Новый расход'):'Изменить операцию'}</h2>
  ${field(type==='income'?'Источник дохода':'Что купил',`<input name="name" maxlength="120" value="${esc(op?.name)}">`)}
  ${field('Сумма, €',`<input name="sum" inputmode="decimal" value="${money(op?.cents)}">`)}
  ${field('Дата',`<input name="date" type="date" max="${C.today()}" value="${op?.date||C.today()}">`)}
  ${field('Категория',`<select name="cat">${opts(list.map(c=>[c.id,c.name]),op?.cat||list[0].id)}</select>`)}
  ${type==='expense'?field('Магазин или место',`<input name="store" list="stores" maxlength="120" value="${esc(op?.store)}"><datalist id="stores">${stores.map(s=>`<option value="${esc(s)}">`).join('')}</datalist>`)+field('Способ оплаты',`<select name="pay">${opts(PAY.map(p=>[p,p]),op?.pay||PAY[0])}</select>`):''}
  ${field('Комментарий (необязательно)',`<input name="note" maxlength="500" value="${esc(op?.note)}">`)}
  <p class="err" role="alert"></p><div class="row"><button class="btn primary">Сохранить</button><button type="button" class="btn" data-act="close">Отмена</button></div></form>`);
  const form=$('#opForm'); let busy=false;
  form.onsubmit=async e=>{
    e.preventDefault(); if(busy) return;
    const v=Object.fromEntries(new FormData(form)), err=m=>form.querySelector('.err').textContent=m;
    const cents=C.parseMoney(v.sum);
    if(!v.name.trim()) return err('Введи название.');
    if(cents===null) return err('Сумма должна быть больше нуля, например 12,50.');
    if(!C.validDate(v.date)||v.date>C.today()) return err('Укажи дату не позже сегодняшней.');
    const next={id,type,name:v.name.trim(),cents,date:v.date,cat:v.cat,store:(v.store||'').trim(),pay:v.pay||'',note:v.note.trim(),created:op?.created||Date.now()};
    const twin=isNew&&S.ops.find(o=>o.id!==id&&o.type===type&&o.cents===cents&&o.date===next.date&&o.name.toLowerCase()===next.name.toLowerCase());
    if(twin&&!form.dataset.twin){form.dataset.twin=1; return err('Такая операция уже есть. Если это вторая такая же, нажми «Сохранить» ещё раз.');}
    busy=true; err('');
    try{ await Store.saveOp(next,op?.date); close(); toast('Сохранено'); }catch(x){ err(errText(x)); } finally{busy=false;}
  };
}
function details(o){
  const rows=[['Тип',o.type==='income'?'Доход':'Расход'],['Сумма',f(o.cents)],['Дата',dateName(o.date)],['Категория',catName(o.cat)],['Магазин',o.store],['Оплата',o.pay],['Комментарий',o.note]].filter(r=>r[1]);
  open(`<div class="form"><h2>${esc(o.name)}</h2><dl>${rows.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl><div class="row"><button class="btn primary" data-act="edit" data-id="${esc(o.id)}">Изменить</button><button class="btn danger" data-act="askdel" data-id="${esc(o.id)}">Удалить</button><button class="btn" data-act="close">Закрыть</button></div></div>`);
}
function confirmBox(text,label,fn){
  open(`<div class="form"><h2>${esc(text)}</h2><div class="row"><button class="btn danger" id="yes">${esc(label)}</button><button class="btn" data-act="close">Отмена</button></div></div>`);
  $('#yes').onclick=async()=>{ $('#yes').disabled=true; try{await fn(); close(); toast('Готово');}catch(x){close(); toast(errText(x),true);} };
}
function recForm(){
  const id=uid();
  open(`<form id="recForm" class="form" novalidate><h2>Регулярный доход</h2>${field('Источник','<input name="name" maxlength="120">')}${field('Сумма, €','<input name="sum" inputmode="decimal">')}${field('Категория',`<select name="cat">${opts(C.INC_CATS.map(c=>[c.id,c.name]),'salary')}</select>`)}${field('День месяца','<input name="day" type="number" min="1" max="31" value="1">')}${field('Начиная с даты',`<input name="from" type="date" value="${C.today()}">`)}<p class="err" role="alert"></p><div class="row"><button class="btn primary">Сохранить</button><button type="button" class="btn" data-act="close">Отмена</button></div></form>`);
  $('#recForm').onsubmit=e=>{e.preventDefault(); const v=Object.fromEntries(new FormData(e.target)), cents=C.parseMoney(v.sum), day=+v.day;
    if(!v.name.trim()||cents===null||!Number.isInteger(day)||day<1||day>31||!C.validDate(v.from)) return e.target.querySelector('.err').textContent='Проверь название, сумму, день (1–31) и дату.';
    act(()=>Store.saveSettings(s=>{if(!s.recurring.some(r=>r.id===id)) s.recurring.push({id,name:v.name.trim(),cents,cat:v.cat,day,from:v.from,active:true,skipped:[]});}),'Сохранено').then(ok=>ok&&close());
  };
}
async function act(fn,msg){ try{await fn(); if(msg)toast(msg); if(dirty){dirty=false;} render(); return true;}catch(x){toast(errText(x),true); return false;} }
async function save(filename,data){ try{await downloads.save({filename,data}); return true;}catch(x){ if(x.code!=='declined') toast('Файл не сохранён: '+x.code,true); return false;} }

function readBackup(text){
  const d=JSON.parse(text);
  if(d.app!=='finance-cabinet'||d.version!==1||!Array.isArray(d.ops)||!d.settings) throw new Error('Это не резервная копия этого кабинета.');
  if(!d.ops.every(C.validOp)) throw new Error('В копии есть повреждённые операции, восстановление отменено.');
  if(new Set(d.ops.map(o=>o.id)).size!==d.ops.length) throw new Error('В копии есть операции с одинаковым номером.');
  const s={...Store.EMPTY(),...d.settings}, int=n=>Number.isInteger(n);
  const ok=Array.isArray(s.cats)&&s.cats.every(c=>typeof c.id==='string'&&typeof c.name==='string')&&Array.isArray(s.recurring)&&s.recurring.every(r=>typeof r.id==='string'&&/^[a-z0-9]+$/.test(r.id)&&typeof r.name==='string'&&int(r.cents)&&int(r.day)&&C.validDate(r.from))
    &&(!s.start||(int(s.start.cents)&&C.validDate(s.start.date)))&&Object.values(s.budgets).every(b=>int(b.total)&&Object.values(b.cats||{}).every(int));
  if(!ok) throw new Error('Настройки в копии повреждены.');
  return {ops:d.ops,settings:s};
}

/* ---------- события ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-tip],[data-go],[data-add],[data-op],[data-act]'); if(!t) return;
  const d=t.dataset;
  if(d.tip){t.closest('.chart').querySelector('output').textContent=d.tip; return;}
  if(d.go){ui.view=d.go; try{localStorage.setItem('view',d.go)}catch{} render(); scrollTo(0,0); return;}
  if(d.add) return opForm(d.add);
  if(d.op){const o=S.ops.find(o=>o.id===d.op); return o&&details(o);}
  const op=S.ops.find(o=>o.id===d.id);
  const due=()=>C.pending(S.settings.recurring,S.ops,C.today()).find(x=>x.id===d.id);
  switch(d.act){
    case 'close': return close();
    case 'edit': return op&&opForm(op.type,op);
    case 'askdel': return op&&confirmBox(`Удалить «${op.name}» на ${f(op.cents)}?`,'Удалить',()=>Store.deleteOp(op));
    case 'got': {const x=due(); t.disabled=true; return x&&act(()=>Store.saveOp({id:x.id,type:'income',name:x.r.name,cents:x.r.cents,date:x.date,cat:x.r.cat,store:'',pay:'',note:'Регулярный доход',created:Date.now()}),'Доход записан');}
    case 'skip': {const x=due(); return x&&confirmBox(`Пропустить «${x.r.name}» за ${monthName(x.m)}?`,'Пропустить',()=>Store.saveSettings(s=>{const r=s.recurring.find(r=>r.id===x.r.id); r&&(r.skipped||=[]).push(x.m);}));}
    case 'newrec': return recForm();
    case 'pause': return act(()=>Store.saveSettings(s=>{const r=s.recurring.find(r=>r.id===d.id); if(r) r.active=!r.active;}));
    case 'delrec': return confirmBox('Удалить регулярный доход? Уже записанные поступления останутся.','Удалить',()=>Store.saveSettings(s=>{s.recurring=s.recurring.filter(r=>r.id!==d.id);}));
    case 'bm': ui.bm=C.addMonths(ui.bm,+d.n); return render();
    case 'period': ui.period=d.p; ui.anchor=C.today(); return render();
    case 'shift': {const n=+d.n, a=ui.anchor; ui.anchor=ui.period==='week'?C.addDays(a,7*n):ui.period==='month'?C.addMonths(C.month(a),n)+'-01':(+a.slice(0,4)+n)+'-01-01'; return render();}
    case 'more': ui.limit+=100; return $('#list').innerHTML=historyList();
    case 'csv': {const [a,b]=range(); return save(`finance_${a}_${b}.csv`,C.csv(C.inRange(S.ops,a,b),allCats()));}
    case 'csvall': return save(`finance_all_${C.today()}.csv`,C.csv(S.ops,allCats()));
    case 'backup': return save(`finance_backup_${C.today()}.json`,JSON.stringify({app:'finance-cabinet',version:1,date:C.today(),ops:S.ops,settings:S.settings},null,1)).then(ok=>ok&&act(()=>Store.saveSettings(s=>{s.lastBackup=C.today();}),'Копия сохранена'));
  }
});
document.addEventListener('input',e=>{ if(['q','type','cat','from','to','sort'].includes(e.target.id)){ui[e.target.id]=e.target.value; ui.limit=100; $('#list').innerHTML=historyList();} });
document.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='cfrom'||t.id==='cto'){ui[t.id]=t.value; t.blur(); return render();}
  if(t.dataset.optional) return act(()=>Store.saveSettings(s=>{s.optional[t.dataset.optional]=t.checked;}));
  if(t.id==='restore'&&t.files[0]){
    let data; try{ if(t.files[0].size>8e6) throw new Error('Файл слишком большой.'); data=readBackup(await t.files[0].text()); }catch(x){ t.value=''; return toast(x instanceof SyntaxError?'Файл повреждён.':x.message,true); }
    t.value='';
    const fresh=data.ops.filter(o=>!S.ops.some(x=>x.id===o.id)).length;
    open(`<div class="form"><h2>Восстановление</h2><p>В копии операций: ${data.ops.length}, из них новых: ${fresh}. Сейчас в кабинете: ${S.ops.length}.</p><button class="btn primary" data-mode="merge">Добавить недостающее</button><button class="btn danger" data-mode="replace">Заменить всё копией</button><button class="btn" data-act="close">Отмена</button></div>`);
    dlg().querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
      const run=async()=>{ await Store.restore(data,b.dataset.mode); };
      if(b.dataset.mode==='replace') return confirmBox('Текущие записи будут заменены копией. Продолжить?','Заменить',run);
      close(); act(run,'Восстановлено');
    });
  }
});
document.addEventListener('submit',e=>{
  const form=e.target; if(!['budgetForm','startForm','catForm'].includes(form.id)) return;
  e.preventDefault(); const v=Object.fromEntries(new FormData(form)); document.activeElement.blur();
  if(form.id==='startForm'){
    const cents=C.parseMoney(v.cents,{negative:true,zero:true});
    if(cents===null||!C.validDate(v.date)||v.date>C.today()) return toast('Проверь сумму и дату.',true);
    return act(()=>Store.saveSettings(s=>{s.start={cents,date:v.date};}),'Остаток сохранён');
  }
  if(form.id==='catForm'){
    const name=v.name.trim();
    if(!name||cats().some(c=>c.name.toLowerCase()===name.toLowerCase())) return toast('Такая категория уже есть или название пустое.',true);
    const id='c_'+uid(); return act(()=>Store.saveSettings(s=>{s.cats.push({id,name,optional:false});}),'Категория добавлена');
  }
  const b={total:0,cats:{}};
  for(const [k,raw] of Object.entries(v)){
    if(!raw.trim()) continue;
    const c=C.parseMoney(raw); if(c===null) return toast('Лимит должен быть положительной суммой или пустым.',true);
    if(k==='total') b.total=c; else b.cats[k.slice(2)]=c;
  }
  const m=ui.bm; act(()=>Store.saveSettings(s=>{
    /* следующий месяц с собственным бюджетом не меняется */
    s.budgets[m]=b;
  }),'Бюджет сохранён');
});
document.addEventListener('focusout',()=>setTimeout(()=>{ const a=document.activeElement; if(dirty&&!(a&&$('#view').contains(a)&&/INPUT|SELECT|BUTTON/.test(a.tagName))){dirty=false; render();} },200));

try{const v=localStorage.getItem('view'); if(VIEWS.some(x=>x[0]===v)) ui.view=v;}catch{}
render();
Store.init(onData);
if(window.claude) claude.use('downloads').then(d=>{downloads=d; onData();});
})();

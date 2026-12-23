/* Касса и Склад — локальное CRM-приложение (PWA) */
(function(){
'use strict';

// ---------- Хранилище ----------
const KEY='kassa-sklad-v1';
let mem=null;
const store={
  get(){try{const r=localStorage.getItem(KEY);return r?JSON.parse(r):null}catch(e){return mem}},
  set(v){try{localStorage.setItem(KEY,JSON.stringify(v))}catch(e){mem=v}}
};
const defaults=()=>({settings:{currency:'₽',shop:'',lowStock:3},days:[],categories:[],products:[],moves:[]});
let S=Object.assign(defaults(),store.get()||{});
S.settings=Object.assign(defaults().settings,S.settings||{});
const save=()=>store.set(S);

// ---------- Утилиты ----------
const $=s=>document.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const n=v=>{const x=parseFloat(String(v??'').replace(',','.').replace(/\s/g,''));return isFinite(x)?x:0};
const r2=v=>Math.round(v*100)/100;
const fmt=v=>{const x=r2(v);return x.toLocaleString('ru-RU',{minimumFractionDigits:x%1?2:0,maximumFractionDigits:2})};
const money=v=>fmt(v)+' '+S.settings.currency;
const pct=v=>isFinite(v)?(Math.round(v*10)/10).toLocaleString('ru-RU')+'%':'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayISO=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10)};
const ruDate=iso=>{if(!iso)return'';const[y,m,d]=iso.split('-');return `${d}.${m}.${y}`};
const WD=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
const wd=iso=>WD[new Date(iso+'T12:00:00').getDay()];
const MONTHS=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const monthLabel=ym=>{const[y,m]=ym.split('-');return MONTHS[+m-1]+' '+y};
const catName=id=>(S.categories.find(c=>c.id===id)||{}).name||'Без категории';
const prodById=id=>S.products.find(p=>p.id===id);

function toast(msg){const t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toast._t);toast._t=setTimeout(()=>t.hidden=true,2200)}

// ---------- Модальное окно ----------
function openModal(html,onMount){
  $('#modal').innerHTML=html;$('#modalBack').hidden=false;
  document.body.style.overflow='hidden';
  onMount&&onMount($('#modal'));
  const f=$('#modal').querySelector('input:not([type=date]),select');f&&setTimeout(()=>f.isConnected&&f.focus(),60);
}
function closeModal(){$('#modalBack').hidden=true;$('#modal').innerHTML='';document.body.style.overflow=''}
$('#modalBack').addEventListener('click',e=>{if(e.target.id==='modalBack')closeModal()});
function confirmDlg(text,okLabel,onOk){
  openModal(`<h3>${esc(text)}</h3><div class="actions"><button class="btn btn-ghost" data-x>Отмена</button><button class="btn btn-danger" data-ok>${esc(okLabel||'Удалить')}</button></div>`,m=>{
    m.querySelector('[data-x]').onclick=closeModal;
    m.querySelector('[data-ok]').onclick=()=>{closeModal();onOk()};
  });
}

// ---------- Расчёты ----------
const dayIncome=d=>n(d.cash)+n(d.card)+n(d.qr);
const dayExpenses=d=>Array.isArray(d.expenses)?d.expenses:legacyExpenses(d);
const legacyExpenses=d=>{const a=[];if(n(d.expCash))a.push({id:'legacy-cash',title:'Расходы по старой записи (наличные)',amount:n(d.expCash)});if(n(d.expCard))a.push({id:'legacy-card',title:'Расходы по старой записи (безналичные)',amount:n(d.expCard)});return a};
S.days=(S.days||[]).map(d=>{if(!Array.isArray(d.expenses))d.expenses=legacyExpenses(d);return d});
const dayExp=d=>dayExpenses(d).reduce((a,x)=>a+n(x.amount),0);
const margin=p=>{const c=n(p.cost),pr=n(p.price);return{abs:pr-c,pct:pr?((pr-c)/pr*100):NaN,markup:c?((pr-c)/c*100):NaN}};
function sumDays(list){
  const t={cash:0,card:0,qr:0,exp:0};
  list.forEach(d=>{t.cash+=n(d.cash);t.card+=n(d.card);t.qr+=n(d.qr);t.exp+=dayExp(d)});
  t.income=t.cash+t.card+t.qr;t.net=t.income-t.exp;
  return t;
}
const months=()=>{const set=new Set(S.days.map(d=>d.date.slice(0,7)));set.add(todayISO().slice(0,7));return[...set].sort().reverse()};

// ---------- Навигация ----------
let tab='cash';
let ui={month:todayISO().slice(0,7),cat:'all',q:'',moveFilter:'all',repMonth:todayISO().slice(0,7)};
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));render();window.scrollTo(0,0)});

function render(){
  $('#brandSub').textContent=S.settings.shop||'Учёт выручки, расходов и товара';
  ({cash:renderCash,stock:renderStock,moves:renderMoves,stats:renderStats,report:renderReport})[tab]();
}

// ================= КАССА =================
function renderCash(){
  const list=S.days.filter(d=>ui.month==='all'||d.date.startsWith(ui.month)).sort((a,b)=>b.date.localeCompare(a.date));
  const t=sumDays(list);
  const opts=`<option value="all"${ui.month==='all'?' selected':''}>Все месяцы</option>`+months().map(m=>`<option value="${m}"${m===ui.month?' selected':''}>${monthLabel(m)}</option>`).join('');
  $('#view').innerHTML=`
  <div class="section-head"><h2>Касса по дням</h2></div>
  <div class="filter"><select id="monthSel" aria-label="Период">${opts}</select></div>
  <div class="kpis">
    <div class="kpi dark"><div class="l">Приход</div><div class="v">${money(t.income)}</div></div>
    <div class="kpi"><div class="l">Расходы</div><div class="v neg">${money(t.exp)}</div></div>
    <div class="kpi"><div class="l">Чистыми</div><div class="v ${t.net>=0?'pos':'neg'}">${money(t.net)}</div></div>
    <div class="kpi"><div class="l">Дней в учёте</div><div class="v">${list.length}</div></div>
  </div>
  <div class="card">
    <h3>Разбивка за период</h3>
    <div class="table-wrap"><table class="rep">
      <thead><tr><th>Источник выручки</th><th>Сумма</th></tr></thead>
      <tbody>
        <tr><td>Наличные</td><td><b>${fmt(t.cash)}</b></td></tr>
        <tr><td>Банковская карта</td><td><b>${fmt(t.card)}</b></td></tr>
        <tr><td>QR / переводы</td><td><b>${fmt(t.qr)}</b></td></tr>
        <tr><td><b>Всего выручка</b></td><td><b>${fmt(t.income)}</b></td></tr>
      </tbody>
    </table></div>
  </div>
  <div id="dayList">${list.length?list.map(dayCard).join(''):`<div class="empty"><b>Записей пока нет</b>Нажмите «+ День», чтобы внести выручку и расходы за сегодня.</div>`}</div>
  <button class="fab" id="addDay">+ День</button>`;
  $('#monthSel').onchange=e=>{ui.month=e.target.value;render()};
  $('#addDay').onclick=()=>dayForm();
  document.querySelectorAll('[data-edit-day]').forEach(b=>b.onclick=()=>dayForm(S.days.find(d=>d.id===b.dataset.editDay)));
}
function dayCard(d){
  const inc=dayIncome(d),ex=dayExp(d),net=inc-ex;
  return `<div class="day">
    <div class="day-head"><div><span class="day-date">${ruDate(d.date)}</span><span class="day-wd">${wd(d.date)}</span></div>
    <div class="day-net ${net>=0?'pos':'neg'}">${net>=0?'+':''}${money(net)}</div></div>
    <div class="day-grid">
      <div class="c"><div class="l">Наличные</div><div class="v">${fmt(d.cash)}</div></div>
      <div class="c"><div class="l">Безнал</div><div class="v">${fmt(d.card)}</div></div>
      <div class="c"><div class="l">QR/перевод</div><div class="v">${fmt(d.qr)}</div></div>
      <div class="c"><div class="l">Выручка всего</div><div class="v">${fmt(inc)}</div></div>
      <div class="c"><div class="l">Расходы</div><div class="v neg">${fmt(ex)}</div></div>
      <div class="c"><div class="l">Чистый итог</div><div class="v ${net>=0?'pos':'neg'}">${fmt(net)}</div></div>
    </div>
    ${d.note?`<div class="day-note">${esc(d.note)}</div>`:''}
    <div class="day-foot"><span class="num">Расходы: <b class="neg">${money(ex)}</b></span><button class="btn btn-ghost btn-sm" data-edit-day="${d.id}">Изменить</button></div>
  </div>`;
}
function dayForm(d){
  const isNew=!d;d=d||{date:todayISO(),expenses:[]};
  const expenses=dayExpenses(d).map(x=>({...x}));
  openModal(`<h3>${isNew?'Новый день':'День '+ruDate(d.date)}</h3>
  <div class="form-grid">
    <label class="f full">Дата<input type="date" id="fDate" value="${d.date}"></label>
    <div class="group-label">Выручка</div>
    <label class="f">Наличные<input inputmode="decimal" id="fCash" value="${d.cash||''}" placeholder="0"></label>
    <label class="f">Банковская карта<input inputmode="decimal" id="fCard" value="${d.card||''}" placeholder="0"></label>
    <label class="f full">QR / переводы<input inputmode="decimal" id="fQr" value="${d.qr||''}" placeholder="0"></label>
    <div class="group-label">Расходы за день</div>
    <div class="full" id="expenseList"></div>
    <label class="f">Название расхода<input id="newExpenseTitle" placeholder="Например, закупка товара"></label>
    <label class="f">Сумма, ₽<input inputmode="decimal" id="newExpenseAmount" placeholder="0"></label>
    <div class="full"><button type="button" class="btn btn-ghost btn-block" id="addExpense">+ Добавить расход</button></div>
    <label class="f full">Комментарий к дню<textarea id="fNote" placeholder="Дополнительная информация">${esc(d.note||'')}</textarea></label>
  </div>
  <div class="calc" id="dayCalc"></div>
  <div class="actions">
    ${isNew?'<button class="btn btn-ghost" data-x>Отмена</button>':'<button class="btn btn-danger" data-del>Удалить день</button>'}
    <button class="btn btn-primary" data-save>Сохранить</button>
  </div>`,m=>{
    const drawExpenses=()=>{const el=$('#expenseList');el.innerHTML=expenses.length?expenses.map((x,i)=>`<div class="expense-row"><div><b>${esc(x.title)}</b><div class="hint">${money(n(x.amount))}</div></div><div class="expense-actions"><button class="btn btn-ghost btn-sm" data-exp-edit="${i}">Изм.</button><button class="btn btn-danger btn-sm" data-exp-del="${i}">✕</button></div></div>`).join(''):'<div class="empty" style="padding:14px">Пока расходов нет</div>';
      el.querySelectorAll('[data-exp-del]').forEach(b=>b.onclick=()=>{expenses.splice(+b.dataset.expDel,1);drawExpenses();upd()});
      el.querySelectorAll('[data-exp-edit]').forEach(b=>b.onclick=()=>{const i=+b.dataset.expEdit,x=expenses[i];$('#newExpenseTitle').value=x.title;$('#newExpenseAmount').value=x.amount;expenses.splice(i,1);drawExpenses();upd();$('#newExpenseTitle').focus()});};
    const upd=()=>{const inc=n($('#fCash').value)+n($('#fCard').value)+n($('#fQr').value),ex=expenses.reduce((a,x)=>a+n(x.amount),0);$('#dayCalc').innerHTML=`<div><div class="l">Выручка</div><div class="v">${money(inc)}</div></div><div><div class="l">Расходы</div><div class="v neg">${money(ex)}</div></div><div><div class="l">Чистый итог</div><div class="v ${inc-ex>=0?'pos':'neg'}">${money(inc-ex)}</div></div>`};
    drawExpenses();['fCash','fCard','fQr'].forEach(i=>$('#'+i).addEventListener('input',upd));
    $('#addExpense').onclick=()=>{const title=$('#newExpenseTitle').value.trim(),amount=n($('#newExpenseAmount').value);if(!title){toast('Укажите название расхода');return}if(amount<=0){toast('Укажите сумму больше нуля');return}expenses.push({id:uid(),title,amount});$('#newExpenseTitle').value='';$('#newExpenseAmount').value='';drawExpenses();upd()};upd();
    const x=m.querySelector('[data-x]');x&&(x.onclick=closeModal);
    const del=m.querySelector('[data-del]');del&&(del.onclick=()=>confirmDlg('Удалить запись за '+ruDate(d.date)+'?','Удалить',()=>{S.days=S.days.filter(z=>z.id!==d.id);save();render();toast('Запись удалена')}));
    m.querySelector('[data-save]').onclick=()=>{const date=$('#fDate').value;if(!date){toast('Укажите дату');return}const rec={id:d.id||uid(),date,cash:n($('#fCash').value),card:n($('#fCard').value),qr:n($('#fQr').value),expenses,note:$('#fNote').value.trim()};const dup=S.days.find(z=>z.date===date&&z.id!==rec.id);if(dup){confirmDlg('За '+ruDate(date)+' уже есть запись. Заменить её?','Заменить',()=>{S.days=S.days.filter(z=>z.id!==dup.id&&z.id!==rec.id);S.days.push(rec);save();ui.month=date.slice(0,7);render();toast('Сохранено')});return}S.days=S.days.filter(z=>z.id!==rec.id);S.days.push(rec);save();closeModal();ui.month=date.slice(0,7);render();toast('Сохранено')};
  });
}

// ================= ТОВАРНЫЙ ОСТАТОК =================
function renderStock(){
  const q=ui.q.toLowerCase();
  const list=S.products.filter(p=>(ui.cat==='all'||p.catId===ui.cat)&&(!q||p.name.toLowerCase().includes(q))).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  let costSum=0,retailSum=0,units=0;
  list.forEach(p=>{costSum+=n(p.qty)*n(p.cost);retailSum+=n(p.qty)*n(p.price);units+=n(p.qty)});
  const avgM=retailSum?((retailSum-costSum)/retailSum*100):NaN;
  const chips=`<button class="chip ${ui.cat==='all'?'active':''}" data-cat="all">Все (${S.products.length})</button>`+
    S.categories.map(c=>`<button class="chip ${ui.cat===c.id?'active':''}" data-cat="${c.id}">${esc(c.name)} (${S.products.filter(p=>p.catId===c.id).length})</button>`).join('')+
    `<button class="chip add" id="manageCats">+ Категория</button>`;
  $('#view').innerHTML=`
  <div class="section-head"><h2>Товарный остаток</h2></div>
  <div class="kpis">
    <div class="kpi dark"><div class="l">По себестоимости</div><div class="v">${money(costSum)}</div></div>
    <div class="kpi"><div class="l">По цене витрины</div><div class="v">${money(retailSum)}</div></div>
    <div class="kpi"><div class="l">Потенц. прибыль</div><div class="v pos">${money(retailSum-costSum)}</div></div>
    <div class="kpi"><div class="l">Ср. маржинальность</div><div class="v">${pct(avgM)}</div></div>
  </div>
  <div class="chips">${chips}</div>
  <div class="filter"><input id="search" type="search" placeholder="Поиск товара" value="${esc(ui.q)}"></div>
  <div id="prodList">${list.length?list.map(prodCard).join(''):`<div class="empty"><b>${S.products.length?'Ничего не найдено':'Товаров пока нет'}</b>${S.categories.length?'Нажмите «+ Товар», чтобы добавить позицию.':'Сначала создайте категорию, затем добавьте товары.'}</div>`}</div>
  <button class="fab" id="addProd">+ Товар</button>`;
  document.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{ui.cat=b.dataset.cat;render()});
  $('#manageCats').onclick=catManager;
  $('#search').oninput=e=>{ui.q=e.target.value;const pos=e.target.selectionStart;render();const s=$('#search');s.focus();s.setSelectionRange(pos,pos)};
  $('#addProd').onclick=()=>prodForm();
  document.querySelectorAll('[data-edit-prod]').forEach(b=>b.onclick=()=>prodForm(prodById(b.dataset.editProd)));
  document.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>moveForm(prodById(b.dataset.id),b.dataset.move));
}
function prodCard(p){
  const m=margin(p);const low=n(p.qty)<=n(S.settings.lowStock);
  const cls=!isFinite(m.pct)?'mid':m.pct<0?'neg':m.pct<20?'mid':'pos';
  return `<div class="prod">
    <div class="prod-head"><div><div class="prod-name">${esc(p.name)}</div><div class="prod-cat">${esc(catName(p.catId))}${p.sku?' · '+esc(p.sku):''}</div></div>
    <div class="qty ${low?'low':''}">${fmt(p.qty)} <small>${esc(p.unit||'шт')}</small></div></div>
    <div class="prod-grid">
      <div><div class="l">Себестоим.</div><div class="v">${fmt(p.cost)}</div></div>
      <div><div class="l">Витрина</div><div class="v">${fmt(p.price)}</div></div>
      <div><div class="l">Маржа</div><div class="v ${m.abs>=0?'pos':'neg'}">${fmt(m.abs)}</div></div>
      <div><div class="l">Маржин.</div><div class="v"><span class="badge ${cls}">${pct(m.pct)}</span></div></div>
    </div>
    <div class="prod-actions">
      <button class="btn btn-ghost btn-sm" data-move="in" data-id="${p.id}">+ Приход</button>
      <button class="btn btn-ghost btn-sm" data-move="out" data-id="${p.id}">− Расход</button>
      <button class="btn btn-ghost btn-sm" data-edit-prod="${p.id}" aria-label="Изменить">Изм.</button>
    </div>
  </div>`;
}
function catManager(){
  const draw=()=>`<h3>Категории</h3>
    <div class="row" style="flex-wrap:nowrap"><input id="newCat" placeholder="Название категории"><button class="btn btn-primary" id="addCat" style="flex:none">Добавить</button></div>
    <ul class="list-plain" style="margin-top:10px">${S.categories.map(c=>`<li><span>${esc(c.name)} <span class="prod-cat">· ${S.products.filter(p=>p.catId===c.id).length} тов.</span></span><span class="row" style="flex-wrap:nowrap"><button class="btn btn-ghost btn-sm" data-ren="${c.id}">Переим.</button><button class="btn btn-danger btn-sm" data-delc="${c.id}">Удалить</button></span></li>`).join('')||'<li class="prod-cat">Категорий пока нет</li>'}</ul>
    <div class="actions"><button class="btn btn-ghost" data-x>Готово</button></div>`;
  const mount=m=>{
    m.querySelector('[data-x]').onclick=()=>{closeModal();render()};
    const add=()=>{const v=$('#newCat').value.trim();if(!v)return;if(S.categories.some(c=>c.name.toLowerCase()===v.toLowerCase())){toast('Такая категория уже есть');return}S.categories.push({id:uid(),name:v});save();openModal(draw(),mount);render();};
    $('#addCat').onclick=add;$('#newCat').onkeydown=e=>{if(e.key==='Enter')add()};
    m.querySelectorAll('[data-ren]').forEach(b=>b.onclick=()=>{const c=S.categories.find(x=>x.id===b.dataset.ren);
      openModal(`<h3>Переименовать</h3><input id="renV" value="${esc(c.name)}"><div class="actions"><button class="btn btn-ghost" data-x>Отмена</button><button class="btn btn-primary" data-ok>Сохранить</button></div>`,mm=>{
        mm.querySelector('[data-x]').onclick=()=>openModal(draw(),mount);
        mm.querySelector('[data-ok]').onclick=()=>{const v=$('#renV').value.trim();if(v){c.name=v;save();render()}openModal(draw(),mount)};
      })});
    m.querySelectorAll('[data-delc]').forEach(b=>b.onclick=()=>{const c=S.categories.find(x=>x.id===b.dataset.delc);const cnt=S.products.filter(p=>p.catId===c.id).length;
      confirmDlg(`Удалить категорию «${c.name}»?${cnt?' Товары ('+cnt+') останутся без категории.':''}`,'Удалить',()=>{S.categories=S.categories.filter(x=>x.id!==c.id);S.products.forEach(p=>{if(p.catId===c.id)p.catId=''});if(ui.cat===c.id)ui.cat='all';save();render();openModal(draw(),mount)})});
  };
  openModal(draw(),mount);
}
function prodForm(p){
  const isNew=!p;p=p||{catId:ui.cat!=='all'?ui.cat:(S.categories[0]||{}).id||'',unit:'шт',qty:0};
  const catOpts=`<option value="">Без категории</option>`+S.categories.map(c=>`<option value="${c.id}"${c.id===p.catId?' selected':''}>${esc(c.name)}</option>`).join('');
  const v=k=>p[k]!=null&&p[k]!==''?p[k]:'';
  openModal(`<h3>${isNew?'Новый товар':'Товар'}</h3>
  <div class="form-grid">
    <label class="f full">Наименование<input id="pName" value="${esc(v('name'))}" placeholder="Например: Кофе зерно 1 кг"></label>
    <label class="f">Категория<select id="pCat">${catOpts}</select></label>
    <label class="f">Артикул (необяз.)<input id="pSku" value="${esc(v('sku'))}"></label>
    <label class="f">Количество в наличии<input inputmode="decimal" id="pQty" value="${v('qty')}" placeholder="0"></label>
    <label class="f">Ед. изм.<select id="pUnit">${['шт','кг','г','л','м','уп','пара','комп'].map(u=>`<option${u===p.unit?' selected':''}>${u}</option>`).join('')}</select></label>
    <label class="f">Себестоимость (за ед.)<input inputmode="decimal" id="pCost" value="${v('cost')}" placeholder="0"></label>
    <label class="f">Цена на витрине<input inputmode="decimal" id="pPrice" value="${v('price')}" placeholder="0"></label>
  </div>
  <div class="calc" id="pCalc"></div>
  ${isNew?'':'<p class="hint">Совет: для поступления или продажи используйте кнопки «Приход» и «Расход» — так сохранится история движения.</p>'}
  <div class="actions">
    ${isNew?'<button class="btn btn-ghost" data-x>Отмена</button>':'<button class="btn btn-danger" data-del>Удалить</button>'}
    <button class="btn btn-primary" data-save>Сохранить</button>
  </div>`,m=>{
    const upd=()=>{const mm=margin({cost:$('#pCost').value,price:$('#pPrice').value});const q=n($('#pQty').value);
      $('#pCalc').innerHTML=`<div><div class="l">Маржа за ед.</div><div class="v ${mm.abs>=0?'pos':'neg'}">${money(mm.abs)}</div></div><div><div class="l">Маржинальность</div><div class="v">${pct(mm.pct)}</div></div><div><div class="l">Наценка</div><div class="v">${pct(mm.markup)}</div></div>
      <div><div class="l">Остаток по себест.</div><div class="v">${money(q*n($('#pCost').value))}</div></div><div><div class="l">Остаток по витрине</div><div class="v">${money(q*n($('#pPrice').value))}</div></div><div><div class="l">Прибыль с остатка</div><div class="v pos">${money(q*mm.abs)}</div></div>`};
    ['pCost','pPrice','pQty'].forEach(i=>$('#'+i).addEventListener('input',upd));upd();
    const x=m.querySelector('[data-x]');x&&(x.onclick=closeModal);
    const del=m.querySelector('[data-del]');del&&(del.onclick=()=>confirmDlg(`Удалить товар «${p.name}»?`,'Удалить',()=>{S.products=S.products.filter(z=>z.id!==p.id);save();render();toast('Товар удалён')}));
    m.querySelector('[data-save]').onclick=()=>{
      const name=$('#pName').value.trim();if(!name){toast('Введите наименование');return}
      const rec=Object.assign({},p,{id:p.id||uid(),name,catId:$('#pCat').value,sku:$('#pSku').value.trim(),qty:n($('#pQty').value),unit:$('#pUnit').value,cost:n($('#pCost').value),price:n($('#pPrice').value)});
      if(isNew&&rec.qty>0)S.moves.push({id:uid(),date:todayISO(),productId:rec.id,type:'in',qty:rec.qty,price:rec.cost,note:'Начальный остаток'});
      else if(!isNew&&n(p.qty)!==rec.qty){const diff=rec.qty-n(p.qty);S.moves.push({id:uid(),date:todayISO(),productId:rec.id,type:diff>0?'in':'out',qty:Math.abs(diff),price:diff>0?rec.cost:rec.price,note:'Корректировка остатка'})}
      S.products=S.products.filter(z=>z.id!==rec.id);S.products.push(rec);save();closeModal();render();toast('Сохранено');
    };
  });
}
function moveForm(p,type){
  const isIn=type==='in';
  openModal(`<h3>${isIn?'Приход товара':'Расход товара'}</h3>
  <p class="prod-cat" style="margin:-8px 0 12px">${esc(p.name)} · сейчас ${fmt(p.qty)} ${esc(p.unit||'шт')}</p>
  <div class="form-grid">
    <label class="f">Дата<input type="date" id="mDate" value="${todayISO()}"></label>
    <label class="f">Количество<input inputmode="decimal" id="mQty" placeholder="0"></label>
    <label class="f">${isIn?'Закупочная цена за ед.':'Цена продажи за ед.'}<input inputmode="decimal" id="mPrice" value="${isIn?p.cost:p.price}"></label>
    <label class="f">${isIn?'Тип':'Причина'}<select id="mReason">${(isIn?['Поступление','Возврат от клиента','Инвентаризация']:['Продажа','Списание / брак','Возврат поставщику','Инвентаризация']).map(r=>`<option>${r}</option>`).join('')}</select></label>
    <label class="f full">Комментарий<input id="mNote" placeholder="Поставщик, номер накладной…"></label>
    ${isIn?'<label class="f full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="mUpd" style="width:20px;min-height:20px"> Обновить себестоимость товара на эту цену</label>':''}
  </div>
  <div class="calc" id="mCalc"></div>
  <div class="actions"><button class="btn btn-ghost" data-x>Отмена</button><button class="btn ${isIn?'btn-primary':'btn-accent'}" data-save>${isIn?'Оприходовать':'Списать'}</button></div>`,m=>{
    const upd=()=>{const q=n($('#mQty').value),pr=n($('#mPrice').value);const after=n(p.qty)+(isIn?q:-q);
      $('#mCalc').innerHTML=`<div><div class="l">Сумма</div><div class="v">${money(q*pr)}</div></div><div><div class="l">${isIn?'':'Прибыль'}</div><div class="v pos">${isIn?'':money(q*(pr-n(p.cost)))}</div></div><div><div class="l">Остаток после</div><div class="v ${after<0?'neg':''}">${fmt(after)} ${esc(p.unit||'шт')}</div></div>`};
    ['mQty','mPrice'].forEach(i=>$('#'+i).addEventListener('input',upd));upd();
    setTimeout(()=>{const q=$('#mQty');q&&q.focus()},60);
    m.querySelector('[data-x]').onclick=closeModal;
    m.querySelector('[data-save]').onclick=()=>{
      const q=n($('#mQty').value);if(q<=0){toast('Укажите количество');return}
      const reason=$('#mReason').value,note=$('#mNote').value.trim();
      S.moves.push({id:uid(),date:$('#mDate').value||todayISO(),productId:p.id,type,qty:q,price:n($('#mPrice').value),costAt:n(p.cost),note:[reason,note].filter(Boolean).join(' · ')});
      p.qty=r2(n(p.qty)+(isIn?q:-q));
      if(isIn&&$('#mUpd')&&$('#mUpd').checked)p.cost=n($('#mPrice').value);
      save();closeModal();render();toast(isIn?'Приход записан':'Расход записан');
    };
  });
}

// ================= ДВИЖЕНИЕ =================
function renderMoves(){
  const list=S.moves.filter(m=>(ui.moveFilter==='all'||m.type===ui.moveFilter)&&(ui.month==='all'||m.date.startsWith(ui.month))).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
  let inQ=0,inS=0,outQ=0,outS=0,profit=0;
  list.forEach(m=>{const s=n(m.qty)*n(m.price);if(m.type==='in'){inQ+=n(m.qty);inS+=s}else{outQ+=n(m.qty);outS+=s;const p=prodById(m.productId);const c=m.costAt!=null?n(m.costAt):(p?n(p.cost):0);profit+=n(m.qty)*(n(m.price)-c)}});
  const opts=`<option value="all"${ui.month==='all'?' selected':''}>Все месяцы</option>`+months().map(m=>`<option value="${m}"${m===ui.month?' selected':''}>${monthLabel(m)}</option>`).join('');
  $('#view').innerHTML=`
  <div class="section-head"><h2>Приход и расход товара</h2></div>
  <div class="filter"><select id="mvMonth">${opts}</select><select id="mvType"><option value="all">Все операции</option><option value="in"${ui.moveFilter==='in'?' selected':''}>Только приход</option><option value="out"${ui.moveFilter==='out'?' selected':''}>Только расход</option></select></div>
  <div class="kpis">
    <div class="kpi"><div class="l">Приход, сумма</div><div class="v">${money(inS)}</div></div>
    <div class="kpi"><div class="l">Расход, сумма</div><div class="v">${money(outS)}</div></div>
    <div class="kpi"><div class="l">Приход / расход, ед.</div><div class="v">${fmt(inQ)} / ${fmt(outQ)}</div></div>
    <div class="kpi dark"><div class="l">Прибыль с расхода</div><div class="v pos">${money(profit)}</div></div>
  </div>
  <div class="card">${list.length?list.map(m=>{const p=prodById(m.productId);return `<div class="move"><div><div class="t">${esc(p?p.name:'Удалённый товар')}</div><div class="s">${ruDate(m.date)} · ${esc(m.note||'')}</div></div><div class="q ${m.type==='in'?'pos':'neg'}">${m.type==='in'?'+':'−'}${fmt(m.qty)} ${esc(p?p.unit||'шт':'')}<div class="s">${money(n(m.qty)*n(m.price))}</div></div><button class="btn btn-ghost btn-sm" data-delm="${m.id}" aria-label="Отменить">✕</button></div>`}).join(''):`<div class="empty" style="border:0"><b>Операций нет</b>Используйте кнопки «Приход» и «Расход» во вкладке «Товарный остаток».</div>`}</div>`;
  $('#mvMonth').onchange=e=>{ui.month=e.target.value;render()};
  $('#mvType').onchange=e=>{ui.moveFilter=e.target.value;render()};
  document.querySelectorAll('[data-delm]').forEach(b=>b.onclick=()=>{const mv=S.moves.find(x=>x.id===b.dataset.delm);
    confirmDlg('Отменить эту операцию? Остаток товара будет пересчитан.','Отменить операцию',()=>{const p=prodById(mv.productId);if(p)p.qty=r2(n(p.qty)+(mv.type==='in'?-n(mv.qty):n(mv.qty)));S.moves=S.moves.filter(x=>x.id!==mv.id);save();render();toast('Операция отменена')})});
}

// ================= СТАТИСТИКА =================
function moveCost(m){const p=prodById(m.productId);return m.costAt!=null?n(m.costAt):(p?n(p.cost):n(m.price))}
function calcStats(period){
  const inP=d=>period==='all'||d.startsWith(period);
  const days=S.days.filter(d=>inP(d.date));const t=sumDays(days);
  const mv=S.moves.filter(m=>inP(m.date));
  const r={income:t.income,exp:t.exp,inQ:0,inS:0,outQ:0,outCost:0,outSale:0,stockQ:0,stockCost:0,stockRetail:0,days:days.length};
  mv.forEach(m=>{const q=n(m.qty);if(m.type==='in'){r.inQ+=q;r.inS+=q*n(m.price)}else{r.outQ+=q;r.outCost+=q*moveCost(m);r.outSale+=q*n(m.price)}});
  S.products.forEach(p=>{const q=n(p.qty);r.stockQ+=q;r.stockCost+=q*n(p.cost);r.stockRetail+=q*n(p.price)});
  r.revenue=r.income-r.outCost;r.profit=r.revenue-r.exp;
  return r;
}
function renderStats(){
  const per=ui.statMonth||ui.month;
  const opts=`<option value="all"${per==='all'?' selected':''}>Весь период</option>`+months().map(m=>`<option value="${m}"${m===per?' selected':''}>${monthLabel(m)}</option>`).join('');
  const r=calcStats(per);
  const sign=v=>v>=0?'pos':'neg';
  const ms=[...new Set([...S.days.map(d=>d.date.slice(0,7)),...S.moves.map(m=>m.date.slice(0,7))])].sort().reverse();
  $('#view').innerHTML=`
  <div class="section-head"><h2>Статистика</h2></div>
  <div class="filter"><select id="stMonth" aria-label="Период">${opts}</select></div>

  <div class="stat-group">Финансы</div>
  <div class="stat-big ${r.profit>=0?'':'is-neg'}">
    <div class="l">Прибыль</div><div class="v num">${money(r.profit)}</div>
    <div class="f">Выручка ${money(r.revenue)} − расходы ${money(r.exp)}</div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="l">Выручка</div><div class="v ${sign(r.revenue)}">${money(r.revenue)}</div><div class="kf">Доходы − себестоимость расхода товара</div></div>
    <div class="kpi"><div class="l">Расходы</div><div class="v neg">${money(r.exp)}</div><div class="kf">Сумма всех записей расходов</div></div>
    <div class="kpi"><div class="l">Доходы (касса)</div><div class="v">${money(r.income)}</div><div class="kf">Нал + безнал + QR · ${r.days} дн.</div></div>
    <div class="kpi"><div class="l">Себестоимость расхода</div><div class="v">${money(r.outCost)}</div><div class="kf">Стоимость ушедшего товара</div></div>
  </div>

  <div class="stat-group">Товар</div>
  <div class="card stat-rows">
    <div class="sr"><div><div class="t">Товарный остаток</div><div class="s">сейчас на складе · по витрине ${money(r.stockRetail)}</div></div><div class="q"><b>${fmt(r.stockQ)} шт</b><span>${money(r.stockCost)}</span></div></div>
    <div class="sr"><div><div class="t">Приход товара</div><div class="s">за период, по закупочной цене</div></div><div class="q"><b class="pos">+${fmt(r.inQ)} шт</b><span>${money(r.inS)}</span></div></div>
    <div class="sr"><div><div class="t">Расход товара</div><div class="s">за период · по цене продажи ${money(r.outSale)}</div></div><div class="q"><b class="neg">−${fmt(r.outQ)} шт</b><span>${money(r.outCost)}</span></div></div>
  </div>

  <div class="card">
    <h3>По месяцам</h3>
    ${ms.length?`<div class="table-wrap"><table class="rep"><thead><tr><th>Месяц</th><th>Доходы</th><th>Выручка</th><th>Расходы</th><th>Прибыль</th></tr></thead><tbody>
    ${ms.map(m=>{const x=calcStats(m);return `<tr><td>${monthLabel(m)}</td><td>${fmt(x.income)}</td><td>${fmt(x.revenue)}</td><td class="neg">${fmt(x.exp)}</td><td class="${sign(x.profit)}"><b>${fmt(x.profit)}</b></td></tr>`}).join('')}
    </tbody></table></div>`:'<div class="empty" style="border:0">Данных пока нет</div>'}
  </div>
  <p class="hint">Расход товара учитывается по кнопке «− Расход» во вкладке «Товарный остаток». Остаток всегда показан на текущий момент.</p>`;
  $('#stMonth').onchange=e=>{ui.statMonth=e.target.value;render()};
}

// ================= ОТЧЁТ / ЭКСПОРТ =================
function renderReport(){
  const ms=months();
  const rows=ms.map(m=>({m,t:sumDays(S.days.filter(d=>d.date.startsWith(m))),c:S.days.filter(d=>d.date.startsWith(m)).length})).filter(r=>r.c);
  const all=sumDays(S.days);
  $('#view').innerHTML=`
  <div class="section-head"><h2>Отчёт и экспорт</h2></div>
  <div class="card">
    <h3>Экспорт в Excel</h3>
    <div class="filter"><select id="expPeriod"><option value="all">Весь период</option>${ms.map(m=>`<option value="${m}">${monthLabel(m)}</option>`).join('')}</select></div>
    <button class="btn btn-primary btn-block" id="expXlsx">Скачать файл Excel (.xlsx)</button>
    <p class="hint">В файле есть отдельный лист расходов с детализацией по каждой записи, а также касса, итоги по месяцам, статистика и склад.</p>
  </div>
  <div class="card">
    <h3>Итоги по месяцам</h3>
    ${rows.length?`<div class="table-wrap"><table class="rep"><thead><tr><th>Месяц</th><th>Нал</th><th>Безнал</th><th>QR</th><th>Расходы</th><th>Чистыми</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${monthLabel(r.m)}</td><td>${fmt(r.t.cash)}</td><td>${fmt(r.t.card)}</td><td>${fmt(r.t.qr)}</td><td class="neg">${fmt(r.t.exp)}</td><td class="${r.t.net>=0?'pos':'neg'}"><b>${fmt(r.t.net)}</b></td></tr>`).join('')}
    <tr><td><b>Всего</b></td><td><b>${fmt(all.cash)}</b></td><td><b>${fmt(all.card)}</b></td><td><b>${fmt(all.qr)}</b></td><td class="neg"><b>${fmt(all.exp)}</b></td><td class="${all.net>=0?'pos':'neg'}"><b>${fmt(all.net)}</b></td></tr>
    </tbody></table></div>`:'<div class="empty" style="border:0">Данных пока нет</div>'}
  </div>
  <div class="card">
    <h3>Настройки</h3>
    <div class="form-grid">
      <label class="f full">Название магазина<input id="sShop" value="${esc(S.settings.shop)}" placeholder="Мой магазин"></label>
      <label class="f">Валюта<select id="sCur">${['€','₽','$','₸','₴','BYN','zł'].map(c=>`<option${c===S.settings.currency?' selected':''}>${c}</option>`).join('')}</select></label>
      <label class="f">Мало на складе, если ≤<input inputmode="decimal" id="sLow" value="${S.settings.lowStock}"></label>
    </div>
  </div>
  <div class="card">
    <h3>Резервная копия</h3>
    <p class="hint" style="margin-top:0">Данные хранятся только на этом телефоне. Делайте копию регулярно, чтобы перенести на другое устройство или восстановить.</p>
    <div class="row"><button class="btn btn-ghost" id="bkSave">Сохранить копию</button><button class="btn btn-ghost" id="bkLoad">Восстановить</button></div>
    <input type="file" id="bkFile" accept=".json,application/json" hidden>
    <div class="row" style="margin-top:8px"><button class="btn btn-danger" id="wipe">Очистить все данные</button></div>
  </div>`;
  $('#expXlsx').onclick=()=>exportXlsx($('#expPeriod').value);
  $('#sShop').onchange=e=>{S.settings.shop=e.target.value.trim();save();render()};
  $('#sCur').onchange=e=>{S.settings.currency=e.target.value;save();render()};
  $('#sLow').onchange=e=>{S.settings.lowStock=n(e.target.value);save()};
  $('#bkSave').onclick=()=>download(new Blob([JSON.stringify(S,null,1)],{type:'application/json'}),`kassa-backup-${todayISO()}.json`);
  $('#bkLoad').onclick=()=>$('#bkFile').click();
  $('#bkFile').onchange=e=>{const f=e.target.files[0];if(!f)return;const rd=new FileReader();rd.onload=()=>{try{const d=JSON.parse(rd.result);if(!Array.isArray(d.days)||!Array.isArray(d.products))throw 0;
    confirmDlg('Заменить текущие данные данными из копии?','Восстановить',()=>{S=Object.assign(defaults(),d);S.settings=Object.assign(defaults().settings,d.settings||{});S.days=(S.days||[]).map(x=>{if(!Array.isArray(x.expenses))x.expenses=legacyExpenses(x);return x});save();render();toast('Данные восстановлены')})}catch(err){toast('Файл не подходит')}};rd.readAsText(f)};
  $('#wipe').onclick=()=>confirmDlg('Удалить все записи, товары и категории? Это нельзя отменить.','Удалить всё',()=>{S=defaults();save();render();toast('Данные очищены')});
}

function download(blob,name){
  if(window.AndroidBridge){const rd=new FileReader();rd.onload=()=>{const b64=String(rd.result).split(',')[1];const res=window.AndroidBridge.saveFile(name,blob.type||'application/octet-stream',b64);toast(res)};rd.readAsDataURL(blob);return}
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function sheet(aoa,widths){const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!cols']=widths.map(w=>({wch:w}));return ws}
function exportXlsx(period){
  if(typeof XLSX==='undefined'){toast('Модуль Excel не загружен');return}
  const inP=d=>period==='all'||d.startsWith(period);
  const cur=S.settings.currency;
  const wb=XLSX.utils.book_new();
  // Касса
  const days=S.days.filter(d=>inP(d.date)).sort((a,b)=>a.date.localeCompare(b.date));
  const k=[['Дата','День','Наличные','Банковская карта','QR / переводы','Выручка всего','Расходы всего','Чистый итог','Комментарий']];
  days.forEach(d=>k.push([ruDate(d.date),wd(d.date),n(d.cash),n(d.card),n(d.qr),r2(dayIncome(d)),r2(dayExp(d)),r2(dayIncome(d)-dayExp(d)),d.note||'']));
  const t=sumDays(days);
  k.push([]);k.push(['ИТОГО','',r2(t.cash),r2(t.card),r2(t.qr),r2(t.income),r2(t.exp),r2(t.net),'']);
  XLSX.utils.book_append_sheet(wb,sheet(k,[12,6,16,18,14,14,14,14,30]),'Касса');
  const ex=[['Дата','Название расхода','Сумма']];days.forEach(d=>dayExpenses(d).forEach(x=>ex.push([ruDate(d.date),x.title,n(x.amount)])));XLSX.utils.book_append_sheet(wb,sheet(ex,[14,38,14]),'Расходы');
  // Итоги по месяцам
  const mm=[['Месяц','Дней','Наличные','Банковская карта','QR / переводы','Выручка','Расходы','Чистыми']];
  [...new Set(days.map(d=>d.date.slice(0,7)))].sort().forEach(m=>{const x=sumDays(days.filter(d=>d.date.startsWith(m)));mm.push([monthLabel(m),days.filter(d=>d.date.startsWith(m)).length,r2(x.cash),r2(x.card),r2(x.qr),r2(x.income),r2(x.exp),r2(x.net)])});
  XLSX.utils.book_append_sheet(wb,sheet(mm,[16,6,12,17,13,12,12,12]),'Итоги по месяцам');
  // Товарный остаток
  const pr=[['Категория','Наименование','Артикул','Ед.','Количество','Себестоимость за ед.','Цена на витрине','Маржа за ед.','Маржинальность, %','Наценка, %','Остаток по себестоимости','Остаток по витрине','Потенциальная прибыль']];
  let cs=0,rs=0;
  [...S.products].sort((a,b)=>catName(a.catId).localeCompare(catName(b.catId),'ru')||a.name.localeCompare(b.name,'ru')).forEach(p=>{const m=margin(p);const q=n(p.qty);cs+=q*n(p.cost);rs+=q*n(p.price);
    pr.push([catName(p.catId),p.name,p.sku||'',p.unit||'шт',q,n(p.cost),n(p.price),r2(m.abs),isFinite(m.pct)?r2(m.pct):'',isFinite(m.markup)?r2(m.markup):'',r2(q*n(p.cost)),r2(q*n(p.price)),r2(q*m.abs)])});
  pr.push([]);pr.push(['ИТОГО','','','','','','','',rs?r2((rs-cs)/rs*100):'','',r2(cs),r2(rs),r2(rs-cs)]);
  XLSX.utils.book_append_sheet(wb,sheet(pr,[16,28,10,5,11,18,15,12,17,11,22,18,20]),'Товарный остаток');
  // Движение
  const mv=[['Дата','Операция','Категория','Наименование','Количество','Ед.','Цена за ед.','Сумма','Комментарий']];
  S.moves.filter(m=>inP(m.date)).sort((a,b)=>a.date.localeCompare(b.date)).forEach(m=>{const p=prodById(m.productId);mv.push([ruDate(m.date),m.type==='in'?'Приход':'Расход',p?catName(p.catId):'',p?p.name:'Удалённый товар',n(m.qty),p?p.unit||'шт':'',n(m.price),r2(n(m.qty)*n(m.price)),m.note||''])});
  XLSX.utils.book_append_sheet(wb,sheet(mv,[12,10,16,28,11,5,12,12,30]),'Движение товара');
  // Категории
  const ct=[['Категория','Позиций','Единиц на складе','Остаток по себестоимости','Остаток по витрине','Маржинальность, %']];
  [{id:'',name:'Без категории'},...S.categories].forEach(c=>{const ps=S.products.filter(p=>(p.catId||'')===c.id);if(!ps.length&&c.id==='')return;let a=0,b=0,u=0;ps.forEach(p=>{a+=n(p.qty)*n(p.cost);b+=n(p.qty)*n(p.price);u+=n(p.qty)});ct.push([c.name,ps.length,u,r2(a),r2(b),b?r2((b-a)/b*100):''])});
  XLSX.utils.book_append_sheet(wb,sheet(ct,[20,9,16,24,18,18]),'Категории');
  const st=calcStats(period);
  const sa=[['Показатель','Шт','Сумма','Пояснение'],
    ['Товарный остаток',r2(st.stockQ),r2(st.stockCost),'На текущий момент, по себестоимости (по витрине: '+r2(st.stockRetail)+')'],
    ['Приход товара',r2(st.inQ),r2(st.inS),'По закупочной цене'],
    ['Расход товара',r2(st.outQ),r2(st.outCost),'По себестоимости (по цене продажи: '+r2(st.outSale)+')'],
    [],
    ['Доходы (касса)','',r2(st.income),'Наличные + безнал + QR'],
    ['Выручка','',r2(st.revenue),'Доходы − себестоимость расхода товара'],
    ['Расходы','',r2(st.exp),'Сумма отдельных записей расходов'],
    ['Прибыль','',r2(st.profit),'Выручка − расходы']];
  XLSX.utils.book_append_sheet(wb,sheet(sa,[20,10,14,50]),'Статистика');
  wb.SheetNames.unshift(wb.SheetNames.pop());
  const out=XLSX.write(wb,{bookType:'xlsx',type:'array'});
  download(new Blob([out],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),`Касса-и-склад_${period==='all'?'весь-период':period}_${todayISO()}.xlsx`);
  if(!window.AndroidBridge)toast('Файл Excel сохранён в «Загрузки»');
}

// ---------- Установка PWA ----------
let deferred=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;$('#installBtn').hidden=false});
$('#installBtn').onclick=async()=>{if(!deferred)return;deferred.prompt();await deferred.userChoice;deferred=null;$('#installBtn').hidden=true};
if('serviceWorker' in navigator){try{navigator.serviceWorker.register('sw.js').catch(()=>{})}catch(e){}}

window.__back=()=>{if(!$('#modalBack').hidden){closeModal();return true}if(tab!=='cash'){document.querySelector('[data-tab=cash]').click();return true}return false};
render();
})();

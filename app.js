/* SVYSTAK Garden Plants CMS v1.0 — client-side app */
const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat('uk-UA',{style:'currency',currency:'UAH',maximumFractionDigits:2}).format(Number(n)||0);
const today = () => new Date().toISOString().slice(0,10);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-'+Date.now()+'-'+Math.random().toString(16).slice(2));
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dbKey='svystak_garden_plants_v1';
let state={items:[],clients:[],sales:[],movements:[]};
let sb=null, session=null, mode='local', activeSale=null;

function toast(msg){const t=$('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800)}
function saveLocal(){localStorage.setItem(dbKey,JSON.stringify(state))}
function loadLocal(){try{state={...state,...JSON.parse(localStorage.getItem(dbKey)||'{}')}}catch(e){}}
function setConnection(online,label){$('connection-dot').parentElement.classList.toggle('online',!!online);$('connection-label').textContent=label;$('user-label').textContent=session?.user?.email||'Локальний облік'}
function fmtDate(d){if(!d)return '—';return new Date(d+'T00:00:00').toLocaleDateString('uk-UA')}
function allUnits(){return state.items.reduce((s,x)=>s+Number(x.qty||0),0)}
function saleUnits(s){return (s.lines||[]).reduce((n,l)=>n+Number(l.qty||0),0)}
function saleTotal(s){return (s.lines||[]).reduce((n,l)=>n+Number(l.qty||0)*Number(l.price||0),0)}
function monthSales(){const m=today().slice(0,7);return state.sales.filter(s=>(s.date||'').slice(0,7)===m)}
function itemById(id){return state.items.find(x=>x.id===id)}
function itemLabel(x){return `${x.name}${x.pot?' · '+x.pot:''}${x.height?' · '+x.height:''} (${x.location})`}
function persist(){if(mode==='local')saveLocal();else syncAll().catch(e=>toast('Помилка синхронізації: '+e.message));render()}
async function syncAll(){
  if(!sb||!session)return;
  const [a,b,c,d]=await Promise.all([
    sb.from('plant_items').select('*').order('created_at',{ascending:false}),
    sb.from('customers').select('*').order('created_at',{ascending:false}),
    sb.from('sales').select('*, sale_lines(*)').order('created_at',{ascending:false}),
    sb.from('stock_movements').select('*').order('created_at',{ascending:false}).limit(300)
  ]);
  for(const r of [a,b,c,d])if(r.error)throw r.error;
  state.items=(a.data||[]).map(x=>({id:x.id,name:x.name,latin:x.latin_name,group:x.plant_group,location:x.location,pot:x.container,height:x.height,qty:x.quantity,price:x.sale_price,note:x.note}));
  state.clients=(b.data||[]).map(x=>({id:x.id,number:x.customer_number,name:x.full_name,phone:x.phone,email:x.email,note:x.note}));
  state.sales=(c.data||[]).map(x=>({id:x.id,number:x.invoice_number,date:x.sale_date,clientId:x.customer_id,customer:x.customer_name,phone:x.customer_phone,clientNumber:x.customer_number,ttn:x.ttn,note:x.note,lines:(x.sale_lines||[]).map(l=>({itemId:l.plant_item_id,name:l.plant_name,qty:l.quantity,price:l.unit_price}))}));
  state.movements=(d.data||[]).map(x=>({id:x.id,date:x.movement_date,type:x.movement_type,itemId:x.plant_item_id,itemName:x.plant_name,delta:x.quantity_delta,balance:x.balance_after,note:x.note}));
}
async function saveItemRemote(x){
  const row={name:x.name,latin_name:x.latin,plant_group:x.group,location:x.location,container:x.pot,height:x.height,quantity:x.qty,sale_price:x.price,note:x.note};
  if(x.id){const r=await sb.from('plant_items').update(row).eq('id',x.id);if(r.error)throw r.error}
  else{const r=await sb.from('plant_items').insert(row);if(r.error)throw r.error}
}
async function saveClientRemote(x){
  const row={customer_number:x.number,full_name:x.name,phone:x.phone,email:x.email,note:x.note};
  if(x.id){const r=await sb.from('customers').update(row).eq('id',x.id);if(r.error)throw r.error}
  else{const r=await sb.from('customers').insert(row);if(r.error)throw r.error}
}
function nav(page){document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-'+page));document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===page));const names={dashboard:'Огляд',inventory:'Асортимент',sales:'Продажі',clients:'Клієнти',movements:'Рух залишків',reports:'Звіти',settings:'Налаштування'};$('page-title').textContent=names[page]||'Огляд';$('sidebar').classList.remove('open');render()}
function render(){renderDashboard();renderInventory();renderSales();renderClients();renderMovements();renderReports()}
function renderDashboard(){
 $('stat-items').textContent=state.items.length;$('stat-plants').textContent=allUnits().toLocaleString('uk-UA');
 const ms=monthSales(),rev=ms.reduce((n,s)=>n+saleTotal(s),0),units=ms.reduce((n,s)=>n+saleUnits(s),0);
 $('stat-revenue').textContent=money(rev);$('stat-average').textContent=money(units?rev/units:0);
 $('recent-movements').innerHTML=state.movements.slice(0,6).map(m=>`<tr><td>${fmtDate(m.date)}</td><td>${esc(typeName(m.type))}</td><td>${esc(m.itemName||itemById(m.itemId)?.name||'—')}</td><td>${m.delta>0?'+':''}${m.delta}</td><td>${esc(m.note||'—')}</td></tr>`).join('')||'<tr><td colspan="5" class="empty-state">Операцій ще немає</td></tr>';
}
function renderInventory(){
 const q=$('inventory-search').value.toLowerCase(),loc=$('filter-location').value,grp=$('filter-group').value;
 const rows=state.items.filter(x=>(!q||(x.name+' '+x.latin).toLowerCase().includes(q))&&(!loc||x.location===loc)&&(!grp||x.group===grp));
 $('inventory-body').innerHTML=rows.map(x=>`<tr><td><div class="plant-name">${esc(x.name)}</div><div class="latin">${esc(x.latin||'')}</div></td><td>${esc(x.group)}</td><td>${esc(x.location)}</td><td>${esc(x.pot||'—')}</td><td>${esc(x.height||'—')}</td><td class="qty">${Number(x.qty||0).toLocaleString('uk-UA')}</td><td class="price">${money(x.price)}</td><td><div class="row-actions"><button class="mini-btn" data-edit-item="${x.id}">Змінити</button><button class="mini-btn danger" data-delete-item="${x.id}">×</button></div></td></tr>`).join('');
 $('inventory-empty').classList.toggle('hidden',rows.length>0);
}
function renderSales(){
 const units=state.sales.reduce((n,s)=>n+saleUnits(s),0),total=state.sales.reduce((n,s)=>n+saleTotal(s),0);
 $('sales-count').textContent=state.sales.length;$('sales-units').textContent=units;$('sales-total').textContent=money(total);$('sales-unit-average').textContent=money(units?total/units:0);
 $('sales-body').innerHTML=state.sales.map(s=>`<tr><td><b>${esc(s.number||'—')}</b></td><td>${fmtDate(s.date)}</td><td>${esc(s.customer||'Разовий клієнт')}</td><td>${esc(s.ttn||'—')}</td><td>${saleUnits(s)}</td><td class="price">${money(saleTotal(s))}</td><td><button class="mini-btn" data-view-sale="${s.id}">Переглянути</button></td></tr>`).join('')||'<tr><td colspan="7" class="empty-state">Продажів поки немає</td></tr>';
}
function renderClients(){
 $('clients-body').innerHTML=state.clients.map(c=>`<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.phone||'—')}</td><td>${esc(c.email||'—')}</td><td>${esc(c.number||'—')}</td><td>${state.sales.filter(s=>s.clientId===c.id).length}</td><td><button class="mini-btn" data-edit-client="${c.id}">Змінити</button></td></tr>`).join('')||'<tr><td colspan="6" class="empty-state">Клієнтів поки немає</td></tr>';
}
function typeName(t){return ({inventory:'Інвентаризація',in:'Надходження',out:'Списання',adjust:'Коригування',sale:'Продаж'})[t]||t}
function renderMovements(){
 $('movements-body').innerHTML=state.movements.map(m=>`<tr><td>${fmtDate(m.date)}</td><td>${esc(typeName(m.type))}</td><td>${esc(m.itemName||itemById(m.itemId)?.name||'—')}</td><td class="qty">${m.delta>0?'+':''}${m.delta}</td><td>${m.balance??'—'}</td><td>${esc(m.note||'—')}</td></tr>`).join('')||'<tr><td colspan="6" class="empty-state">Історія операцій порожня</td></tr>';
}
function renderReports(){
 const units=state.sales.reduce((n,s)=>n+saleUnits(s),0),rev=state.sales.reduce((n,s)=>n+saleTotal(s),0);
 $('report-revenue').textContent=money(rev);$('report-units').textContent=units;$('report-average').textContent=money(units?rev/units:0);$('report-clients').textContent=state.clients.length;
 const locs=['Поле','Майданчик','Теплиця'],max=Math.max(1,...locs.map(l=>state.items.filter(x=>x.location===l).reduce((n,x)=>n+Number(x.qty||0),0)));
 $('location-report').innerHTML=locs.map(l=>{const n=state.items.filter(x=>x.location===l).reduce((a,x)=>a+Number(x.qty||0),0);return `<div class="bar-row"><span>${l}</span><div class="bar-track"><div class="bar-fill" style="width:${n/max*100}%"></div></div><b>${n}</b></div>`}).join('');
 const months={};state.sales.forEach(s=>{const k=(s.date||'').slice(0,7);if(k)months[k]=(months[k]||0)+saleTotal(s)});const entries=Object.entries(months).sort().slice(-6),mmax=Math.max(1,...entries.map(x=>x[1]));
 $('monthly-report').innerHTML=entries.map(([m,n])=>`<div class="bar-row"><span>${m}</span><div class="bar-track"><div class="bar-fill" style="width:${n/mmax*100}%"></div></div><b>${money(n)}</b></div>`).join('')||'<p class="muted">Продажів для звіту ще немає.</p>';
}
function openItem(x=null){$('item-form').reset();$('item-id').value=x?.id||'';$('item-dialog-title').textContent=x?'Редагувати позицію':'Нова позиція';$('item-name').value=x?.name||'';$('item-latin').value=x?.latin||'';$('item-group').value=x?.group||'Хвойні';$('item-location').value=x?.location||'Майданчик';$('item-pot').value=x?.pot||'';$('item-height').value=x?.height||'';$('item-qty').value=x?.qty??0;$('item-price').value=x?.price??0;$('item-note').value=x?.note||'';$('item-dialog').showModal()}
$('item-form').addEventListener('submit',async e=>{e.preventDefault();const id=$('item-id').value;const x={id:id||uid(),name:$('item-name').value.trim(),latin:$('item-latin').value.trim(),group:$('item-group').value,location:$('item-location').value,pot:$('item-pot').value.trim(),height:$('item-height').value.trim(),qty:Number($('item-qty').value),price:Number($('item-price').value),note:$('item-note').value.trim()};try{if(mode==='remote'){await saveItemRemote(x);await syncAll()}else{if(!id)state.items.unshift(x);else state.items=state.items.map(a=>a.id===id?x:a);if(!id)state.movements.unshift({id:uid(),date:today(),type:'in',itemId:x.id,itemName:x.name,delta:x.qty,balance:x.qty,note:'Початковий залишок позиції'});saveLocal()}$('item-dialog').close();render();toast('Позицію збережено')}catch(err){toast(err.message)}});
async function deleteItem(id){if(!confirm('Видалити позицію з каталогу?'))return;try{if(mode==='remote'){const r=await sb.from('plant_items').delete().eq('id',id);if(r.error)throw r.error;await syncAll()}else{state.items=state.items.filter(x=>x.id!==id);saveLocal()}render();toast('Позицію видалено')}catch(e){toast(e.message)}}
function refreshClientOptions(){ $('sale-client').innerHTML='<option value="">Новий / разовий клієнт</option>'+state.clients.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}
function addSaleLine(itemId=''){const wrap=document.createElement('div');wrap.className='sale-line';wrap.innerHTML=`<label><span>Рослина / позиція</span><select class="line-item"><option value="">Оберіть позицію</option>${state.items.map(x=>`<option value="${x.id}" ${x.id===itemId?'selected':''}>${esc(itemLabel(x))} · ${money(x.price)} · залишок ${x.qty}</option>`).join('')}</select></label><label><span>Кількість</span><input class="line-qty" type="number" min="1" step="1" value="1"></label><label><span>Ціна, ₴</span><input class="line-price" type="number" min="0" step=".01" value="0"></label><label><span>Сума</span><input class="line-total" readonly value="0 ₴"></label><button type="button" class="remove-line">×</button>`;$('sale-lines').append(wrap);const sel=wrap.querySelector('.line-item'),price=wrap.querySelector('.line-price');if(itemId){const x=itemById(itemId);if(x)price.value=x.price}sel.addEventListener('change',()=>{const x=itemById(sel.value);price.value=x?.price||0;updateSaleSummary()});wrap.querySelectorAll('input').forEach(i=>i.addEventListener('input',updateSaleSummary));wrap.querySelector('.remove-line').onclick=()=>{wrap.remove();updateSaleSummary()};updateSaleSummary()}
function updateSaleSummary(){let q=0,t=0;document.querySelectorAll('.sale-line').forEach(r=>{const qty=Number(r.querySelector('.line-qty').value)||0,p=Number(r.querySelector('.line-price').value)||0;q+=qty;t+=qty*p;r.querySelector('.line-total').value=money(qty*p)});$('sale-qty-total').textContent=q;$('sale-grand-total').textContent=money(t)}
function openSale(){if(!state.items.length){toast('Спочатку додайте позиції до асортименту');return} $('sale-form').reset();$('sale-date').value=today();refreshClientOptions();$('sale-lines').innerHTML='';addSaleLine();$('sale-dialog').showModal()}
$('sale-client').addEventListener('change',()=>{const c=state.clients.find(x=>x.id===$('sale-client').value);if(c){$('sale-customer').value=c.name;$('sale-phone').value=c.phone||'';$('sale-client-number').value=c.number||''}});
$('add-sale-line').onclick=()=>addSaleLine();
$('sale-form').addEventListener('submit',async e=>{e.preventDefault();const lines=[...document.querySelectorAll('.sale-line')].map(r=>({itemId:r.querySelector('.line-item').value,qty:Number(r.querySelector('.line-qty').value),price:Number(r.querySelector('.line-price').value)})).filter(l=>l.itemId&&l.qty>0);if(!lines.length){toast('Додайте хоча б одну позицію');return}
 for(const l of lines){const x=itemById(l.itemId);if(!x){toast('Позицію не знайдено');return}if(l.qty>x.qty){toast(`Недостатній залишок: ${x.name}. Є ${x.qty} шт.`);return}}
 const customer=$('sale-customer').value.trim(),clientId=$('sale-client').value||null,number='SGP-'+today().replaceAll('-','')+'-'+String(state.sales.length+1).padStart(3,'0');
 const sale={id:uid(),number,date:$('sale-date').value,clientId,customer,clientNumber:$('sale-client-number').value,phone:$('sale-phone').value,ttn:$('sale-ttn').value,note:$('sale-note').value,lines:lines.map(l=>({...l,name:itemById(l.itemId).name}))};
 try{
  if(mode==='remote'){
    const {data,error}=await sb.rpc('create_sale',{p_invoice_number:number,p_sale_date:sale.date,p_customer_id:clientId,p_customer_name:customer,p_customer_number:sale.clientNumber,p_customer_phone:sale.phone,p_ttn:sale.ttn,p_note:sale.note,p_lines:lines.map(l=>({plant_item_id:l.itemId,quantity:l.qty,unit_price:l.price}))});
    if(error)throw error;await syncAll();
  }else{
    lines.forEach(l=>{const x=itemById(l.itemId);x.qty-=l.qty;state.movements.unshift({id:uid(),date:sale.date,type:'sale',itemId:x.id,itemName:x.name,delta:-l.qty,balance:x.qty,note:`Продаж ${number}`})});
    state.sales.unshift(sale);saveLocal();
  }
  $('sale-dialog').close();render();toast('Продаж оформлено, залишки списано');showSale(sale.id);
 }catch(err){toast('Не вдалося оформити продаж: '+err.message)}
});
async function addMovement(){if(!state.items.length){toast('Спочатку додайте позиції');return}$('movement-item').innerHTML=state.items.map(x=>`<option value="${x.id}">${esc(itemLabel(x))} · залишок ${x.qty}</option>`).join('');$('movement-type').value='inventory';$('movement-qty').value='';$('movement-note').value='';updateMovementLabel();$('movement-dialog').showModal()}
function updateMovementLabel(){const t=$('movement-type').value;$('movement-qty-label').firstChild.textContent=t==='inventory'?'Фактична кількість, шт.':t==='in'?'Кількість надходження, шт.':t==='out'?'Кількість списання, шт.':'Зміна (+ / −), шт.';$('movement-qty').min=t==='adjust'?'-999999':'0'}
$('movement-type').onchange=updateMovementLabel;
$('movement-form').addEventListener('submit',async e=>{e.preventDefault();const x=itemById($('movement-item').value),t=$('movement-type').value,v=Number($('movement-qty').value);if(!x)return;let delta=t==='inventory'?v-x.qty:t==='out'?-v:v;if(t==='adjust')delta=v;const next=x.qty+delta;if(next<0){toast('Залишок не може бути від’ємним');return}const note=$('movement-note').value.trim();try{if(mode==='remote'){const {error}=await sb.rpc('adjust_stock',{p_item_id:x.id,p_movement_type:t,p_quantity_value:v,p_note:note});if(error)throw error;await syncAll()}else{x.qty=next;state.movements.unshift({id:uid(),date:today(),type:t,itemId:x.id,itemName:x.name,delta,balance:next,note});saveLocal()}$('movement-dialog').close();render();toast('Залишки оновлено')}catch(err){toast(err.message)}});
function openClient(c=null){$('client-form').reset();$('client-number').value=c?.number||'';$('client-name').value=c?.name||'';$('client-phone').value=c?.phone||'';$('client-email').value=c?.email||'';$('client-note').value=c?.note||'';$('client-form').dataset.id=c?.id||'';$('client-dialog').showModal()}
$('client-form').addEventListener('submit',async e=>{e.preventDefault();const id=e.currentTarget.dataset.id;const c={id:id||uid(),number:$('client-number').value,name:$('client-name').value.trim(),phone:$('client-phone').value,email:$('client-email').value,note:$('client-note').value};try{if(mode==='remote'){await saveClientRemote(c);await syncAll()}else{if(id)state.clients=state.clients.map(x=>x.id===id?c:x);else state.clients.unshift(c);saveLocal()}$('client-dialog').close();render();toast('Клієнта збережено')}catch(err){toast(err.message)}});
function showSale(id){const s=state.sales.find(x=>x.id===id);if(!s)return;activeSale=s;$('sale-detail').innerHTML=`<div class="print-only"><h2>SVYSTAK Garden Plants</h2><p>Накладна ${esc(s.number)}</p></div><p><b>Накладна:</b> ${esc(s.number)}　 <b>Дата:</b> ${fmtDate(s.date)}</p><p><b>Клієнт:</b> ${esc(s.customer||'Разовий клієнт')}　 <b>Телефон:</b> ${esc(s.phone||'—')}</p><p><b>ТТН:</b> ${esc(s.ttn||'—')}　 <b>№ клієнта:</b> ${esc(s.clientNumber||'—')}</p><div class="table-wrap"><table><thead><tr><th>Назва</th><th>Кількість</th><th>Ціна</th><th>Сума</th></tr></thead><tbody>${s.lines.map(l=>`<tr><td>${esc(l.name||itemById(l.itemId)?.name||'')}</td><td>${l.qty}</td><td>${money(l.price)}</td><td>${money(l.qty*l.price)}</td></tr>`).join('')}</tbody></table></div><h3 style="text-align:right;color:var(--green-dark)">Разом: ${money(saleTotal(s))} · ${saleUnits(s)} шт.</h3><p class="muted">${esc(s.note||'')}</p>`;$('detail-dialog').showModal()}
$('print-sale').onclick=()=>window.print();
function download(name,content,type='text/plain'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type}));a.href=url;a.download=name;a.click();URL.revokeObjectURL(url)}
function csv(rows){return '\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(';')).join('\n')}
$('export-inventory').onclick=()=>download('svystak_inventory.csv',csv([['Назва','Латинська назва','Група','Локація','Контейнер','Висота','Кількість','Ціна UAH'],...state.items.map(x=>[x.name,x.latin,x.group,x.location,x.pot,x.height,x.qty,x.price])]),'text/csv;charset=utf-8');
$('export-sales').onclick=()=>download('svystak_sales.csv',csv([['Накладна','Дата','Клієнт','ТТН','Рослина','Кількість','Ціна','Сума'],...state.sales.flatMap(s=>s.lines.map(l=>[s.number,s.date,s.customer,s.ttn,l.name||itemById(l.itemId)?.name,l.qty,l.price,l.qty*l.price]))]),'text/csv;charset=utf-8');
$('backup-json').onclick=()=>download('svystak_backup_'+today()+'.json',JSON.stringify({version:1,exported_at:new Date().toISOString(),data:state},null,2),'application/json');
$('restore-json').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const d=JSON.parse(await f.text());if(!d.data?.items)throw Error('Неправильний формат резервної копії');if(!confirm('Замінити поточні локальні дані даними з файлу?'))return;state=d.data;saveLocal();render();toast('Резервну копію відновлено')}catch(err){toast(err.message)}e.target.value=''};
$('seed-demo').onclick=()=>{if(!confirm('Додати приклади сортів і розмірів?'))return;const demo=[{name:'Туя західна Смарагд',latin:"Thuja occidentalis 'Smaragd'",group:'Хвойні',location:'Майданчик',pot:'C3',height:'60–80 см',qty:120,price:320,note:'Демонстраційні дані'},{name:'Туя західна Смарагд',latin:"Thuja occidentalis 'Smaragd'",group:'Хвойні',location:'Майданчик',pot:'C5',height:'80–100 см',qty:75,price:380,note:'Демонстраційні дані'},{name:'Туя західна Брабант',latin:"Thuja occidentalis 'Brabant'",group:'Хвойні',location:'Поле',pot:'Відкритий ґрунт',height:'120–140 см',qty:250,price:420,note:'Демонстраційні дані'},{name:'Туя західна Смарагд',latin:"Thuja occidentalis 'Smaragd'",group:'Хвойні',location:'Теплиця',pot:'Мультипалета',height:'20–30 см',qty:360,price:95,note:'Демонстраційні дані'}];if(mode==='remote'){toast('Для спільної бази додайте демонстраційні позиції вручну або імпортуйте після налаштування.');return}state.items.push(...demo.map(x=>({id:uid(),...x})));saveLocal();render();toast('Демонстраційні позиції додано')};
async function connect(){
 const url=$('supabase-url').value.trim(),key=$('supabase-key').value.trim();if(!url||!key){toast('Вкажіть Supabase URL та anon key');return}
 try{sb=window.supabase.createClient(url,key);localStorage.setItem('svystak_sb_url',url);localStorage.setItem('svystak_sb_key',key);const {data,error}=await sb.auth.getSession();if(error)throw error;session=data.session;mode='remote';$('supabase-status').textContent='Supabase підключено. Увійдіть або створіть акаунт.';setConnection(false,'Очікує входу');if(session){await syncAll();setConnection(true,'Спільна база');$('auth-screen').classList.add('hidden');render()}else $('auth-screen').classList.remove('hidden');sb.auth.onAuthStateChange(async(_event,s)=>{session=s;if(s){try{await syncAll();$('auth-screen').classList.add('hidden');setConnection(true,'Спільна база');render()}catch(e){toast(e.message)}}else{$('auth-screen').classList.remove('hidden');setConnection(false,'Не авторизовано')}});toast('Підключення до Supabase налаштовано')}catch(e){toast('Помилка підключення: '+e.message);mode='local';sb=null}
}
$('connect-supabase').onclick=connect;
$('disconnect-supabase').onclick=()=>{sb=null;session=null;mode='local';loadLocal();localStorage.removeItem('svystak_sb_url');localStorage.removeItem('svystak_sb_key');$('auth-screen').classList.add('hidden');$('supabase-status').textContent='Відключено. Працює локальна база браузера.';setConnection(false,'Локальний режим');render();toast('Повернулись до локального режиму')};
$('login-btn').onclick=async()=>{const {error}=await sb.auth.signInWithPassword({email:$('auth-email').value,password:$('auth-password').value});if(error)toast(error.message)};
$('signup-btn').onclick=async()=>{const {error}=await sb.auth.signUp({email:$('auth-email').value,password:$('auth-password').value});if(error)toast(error.message);else toast('Перевірте пошту для підтвердження реєстрації, якщо це ввімкнено.')};
document.querySelectorAll('.nav-item').forEach(b=>b.onclick=()=>nav(b.dataset.page));document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>nav(b.dataset.go));
$('add-item').onclick=()=>openItem();$('new-sale').onclick=$('quick-sale').onclick=openSale;$('add-client').onclick=()=>openClient();$('add-movement').onclick=addMovement;
$('inventory-search').oninput=renderInventory;$('filter-location').onchange=renderInventory;$('filter-group').onchange=renderInventory;
$('mobile-menu').onclick=()=>$('sidebar').classList.toggle('open');
document.addEventListener('click',e=>{const t=e.target;if(t.dataset.close)$(t.dataset.close).close();if(t.dataset.editItem)openItem(itemById(t.dataset.editItem));if(t.dataset.deleteItem)deleteItem(t.dataset.deleteItem);if(t.dataset.viewSale)showSale(t.dataset.viewSale);if(t.dataset.editClient)openClient(state.clients.find(c=>c.id===t.dataset.editClient))});
$('today-label').textContent=new Date().toLocaleDateString('uk-UA',{weekday:'long',day:'numeric',month:'long'}).toUpperCase();
$('supabase-url').value=localStorage.getItem('svystak_sb_url')||'';$('supabase-key').value=localStorage.getItem('svystak_sb_key')||'';
loadLocal();setConnection(false,'Локальний режим');
if($('supabase-url').value&&$('supabase-key').value){connect()}else render();

const loginView=document.querySelector('#login-view');
const adminView=document.querySelector('#admin-view');
const logoutButton=document.querySelector('#logout');
const toast=document.querySelector('#toast');
let toastTimer;

const api=async(url,options={})=>{
  const response=await fetch(url,{headers:{'content-type':'application/json',...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Ошибка запроса');
  return data;
};
const notify=message=>{toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2500)};
function showLogin(){loginView.classList.remove('hidden');adminView.classList.add('hidden');logoutButton.classList.add('hidden')}
function showAdmin(){loginView.classList.add('hidden');adminView.classList.remove('hidden');logoutButton.classList.remove('hidden')}
const $=id=>document.getElementById(id)
let rev,saved=[],draft=[],spins=[],seq=0,dirty=false
const clean=s=>s.trim().replace(/\s+/g,' ')
const payload=rows=>rows.map(({name,enabled})=>({name:clean(name),enabled}))
const form=$('settings-form')
function historyList(items){
 spins=items
 $('history-list').replaceChildren(...items.map(x=>{
 const p=document.createElement('p')
 p.textContent=new Date(x.at).toLocaleString('ru')+' · № '+x.num+' · '+x.name
 return p
 }))
}
async function refresh(){
 const d=await api('/api/admin/data')
 rev=d.rev
 saved=d.rows.map(p=>({...p,id:++seq}))
 draft=structuredClone(saved)
 for(const [k,v] of Object.entries({...d.settings,...d.options})){
 const el=form.elements[k]
 if(el)el[typeof v==='boolean'?'checked':'value']=v
 }
 historyList(d.spins)
 render()
}
function status(){
 const keys=draft.map(p=>clean(p.name).toLowerCase())
 const duplicates=new Set(keys.filter((n,i)=>n&&keys.indexOf(n)!==i))
 dirty=JSON.stringify(draft)!==JSON.stringify(saved)
 $('draw').disabled=dirty||!saved.some(p=>p.enabled)
 $('count').textContent=draft.length+' / 500 · В игре '+draft.filter(p=>p.enabled).length
 $('status').textContent=(dirty?'Есть несохранённые изменения. ':'Список сохранён. ')+(duplicates.size?'Повторяющиеся ФИО выделены. Проверьте однофамильцев.':'')
 const query=$('search').value.toLowerCase()
 const previous=new Map(saved.map(p=>[p.id,p]))
 Array.from($('people').children).forEach((row,i)=>{
 const p=draft[i],old=previous.get(p.id)
 row.style.display=keys[i].includes(query)?'':'none'
 row.classList.toggle('dup',duplicates.has(keys[i]))
 row.classList.toggle('changed',!old||old.name!==p.name||old.enabled!==p.enabled)
 })
}
function render(){
 $('people').replaceChildren(...draft.map((p,i)=>{
 const row=document.createElement('div')
 row.className='person'
 row.innerHTML='<span></span><input type="text" maxlength="160" placeholder="ФИО"><label><input type="checkbox">В игре</label><button>Сохранить</button><button aria-label="Удалить">×</button>'
 row.firstChild.textContent=i+1
 const [name,on]=row.querySelectorAll('input'),[one,del]=row.querySelectorAll('button')
 name.value=p.name;on.checked=p.enabled
 name.oninput=()=>{p.name=name.value;status()}
 on.onchange=()=>{p.enabled=on.checked;status()}
 one.onclick=()=>commit(p)
 del.onclick=()=>{draft.splice(i,1);render();notify('Для удаления нажмите «Сохранить всех»')}
 return row
 }))
 status()
}
function add(names){
 if(names.length+draft.length>500||names.some(n=>n.length>160)){
 $('status').textContent='Лимит 500 участников, до 160 символов в строке. Исправьте список.'
 return
 }
 $('bulk').value='';$('search').value=''
 draft.push(...names.map(name=>({id:++seq,name,enabled:true})))
 render()
}
function splitText(){
 add($('bulk').value.split(/[\r\n;]+/).map(clean).filter(Boolean))
}
$('bulk').oninput=e=>{if(e.inputType==='insertFromPaste')splitText()}
$('bulk').onpaste=e=>{
 const text=e.clipboardData?.getData('text')
 if(!text)return
 e.preventDefault()
 $('bulk').setRangeText(text,$('bulk').selectionStart,$('bulk').selectionEnd,'end')
 splitText()
}
$('split').onclick=splitText
$('add').onclick=()=>{if(draft.length<500){add(['']);$('people').lastChild.querySelector('input').focus()}else notify('Лимит 500 участников')}
$('search').oninput=status
$('clear').onclick=()=>{if(confirm('Убрать всех из списка? Для записи нажмите «Сохранить всех».')){draft=[];render()}}
window.onbeforeunload=e=>{if(dirty||$('bulk').value){e.preventDefault();e.returnValue=''}}
async function commit(p){
 let next=draft
 if(p){
 next=saved.map(x=>x.id===p.id?p:x)
 if(!saved.some(x=>x.id===p.id)){
 const ids=new Set([...saved.map(x=>x.id),p.id])
 const ordered=draft.filter(x=>ids.has(x.id))
 next=ordered.map(x=>saved.find(y=>y.id===x.id)||p)
 for(const [i,x] of saved.entries())if(!draft.some(y=>y.id===x.id))next.splice(i,0,x)
 }
 }
 const rows=payload(next)
 if(rows.some(x=>!x.name))return notify('Заполните пустые ФИО')
 if(new Set(rows.map(x=>x.name.toLowerCase())).size<rows.length&&!confirm('Есть одинаковые ФИО. Сохранить как разных участников?'))return
 $('admin-view').inert=true
 try{
 const d=await api('/api/admin/list',{method:'PUT',body:JSON.stringify({rev,rows})})
 rev=d.rev;saved=d.rows.map((x,i)=>({...x,id:next[i].id}))
 if(p)p.name=clean(p.name);else draft=structuredClone(saved)
 render();notify(p?'Участник сохранён':'Все участники сохранены')
 }catch(e){notify(e.message)}finally{$('admin-view').inert=false}
}
$('save').onclick=()=>commit()
$('draw').onclick=async()=>{
 $('draw').disabled=true
 try{
 const d=await api('/api/spin',{method:'POST',body:JSON.stringify({rev})})
 $('outcome').textContent='Колесо вращается…'
 setTimeout(async()=>{
 $('outcome').textContent='Победитель № '+d.winner.num+' · '+d.winner.name
 if(!dirty)await reloadRows();else status()
 },d.end-d.winner.at+100)
 }catch(e){notify(e.message);status()}
}
async function reloadRows(){
 const d=await api('/api/admin/data')
 if(dirty)return
 rev=d.rev;saved=d.rows.map(p=>({...p,id:++seq}));draft=structuredClone(saved)
 historyList(d.spins);render()
}
$('csv').onclick=()=>{
 const lines=spins.map(x=>[new Date(x.at).toISOString(),x.num,'"'+x.name.replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'].join(';'))
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\uFEFFДата UTC;Номер;ФИО\r\n'+lines.join('\r\n')],{type:'text/csv'}))
 a.download='winners.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
let mode,choice,known=false
function loginMode(next){
  mode=next
  choice=null
  $('password').value=''
  $('password').disabled=mode==='quick'
  $('pass-label').classList.toggle('hidden',mode==='quick')
  $('enter').classList.toggle('hidden',mode==='quick')
  $('shapes').classList.toggle('hidden',mode==='password')
  $('prompt').textContent={
    quick:'Нажмите свою фигуру для входа.',
    setup:'Выберите фигуру и один раз введите пароль. На этом устройстве можно будет входить по фигуре в течение 30 дней.',
    password:'Вход по паролю без настройки фигуры.'
  }[mode]
  $('enter').textContent=mode==='setup'?'Запомнить фигуру и войти ↗':'Войти ↗'
  $('switch').textContent=mode==='password'?'Настроить фигуру':'Войти по паролю'
  document.querySelectorAll('[data-shape]').forEach(el=>el.setAttribute('aria-pressed','false'))
}
$('switch').onclick=()=>{loginMode(mode==='password'?'setup':'password');$('login-error').textContent=''}
document.querySelectorAll('[data-shape]').forEach(el=>el.onclick=()=>{
  choice=el.dataset.shape
  document.querySelectorAll('[data-shape]').forEach(x=>x.setAttribute('aria-pressed',String(x===el)))
  if(mode==='quick')$('login-form').requestSubmit()
  else $('password').focus()
})
$('login-form').onsubmit=async e=>{
  e.preventDefault()
  if(mode!=='password'&&!choice){$('login-error').textContent='Выберите одну из трёх фигур';return}
  const body=mode==='quick'?{}:{password:$('password').value}
  if(mode!=='password')body.shape=choice
  $('login-form').inert=true
  try{
    await api('/api/admin/login',{method:'POST',body:JSON.stringify(body)})
    await refresh()
    $('password').value=''
    showAdmin()
  }catch(err){
    if(mode==='quick')loginMode('setup')
    $('login-error').textContent=err.message
  }finally{$('login-form').inert=false}
}
$('forget').onclick=async()=>{
  if(!confirm('Забыть фигуру на этом устройстве и выйти?'))return
  await api('/api/admin/forget',{method:'POST',body:'{}'})
  dirty=false
  location.reload()
}
document.querySelector('#settings-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));
  try{await api('/api/admin/settings',{method:'PUT',body:JSON.stringify(values)});document.querySelector('#settings-note').textContent='Сохранено. Публичная страница уже обновлена.';notify('Настройки сохранены');}
  catch(e){notify(e.message);}
});
document.querySelector('#clear-history').addEventListener('click',async()=>{
  if(!confirm('Очистить всю историю вращений?'))return;
  try{await api('/api/admin/spins',{method:'DELETE'}); historyList([]);notify('История очищена');}catch(e){notify(e.message);}
});
logoutButton.addEventListener('click',async()=>{await api('/api/admin/logout',{method:'POST',body:'{}'});dirty=false;location.reload();});
(async()=>{try{await refresh();showAdmin();$('password').value='';}catch{
  known=await api('/api/device').then(d=>d.trusted).catch(()=>false)
  loginMode(known?'quick':'setup')
  showLogin()
  if(!window.isSecureContext){
    $('login-form').inert=true
    $('login-error').textContent='Для входа откройте сайт через HTTPS или защищённый SSH-туннель.'
  }
}})();
function nav(){
 const section=['history','prizes','settings'].find(k=>$(k).getBoundingClientRect().top<160)||'settings'
 document.querySelectorAll('.nav-item').forEach(a=>a.classList.toggle('active',a.hash==='#'+section))
}
window.addEventListener('scroll',nav)

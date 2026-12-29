const loginView=document.querySelector('#login-view');
const adminView=document.querySelector('#admin-view');
const logoutButton=document.querySelector('#logout');
const toast=document.querySelector('#toast');
let toastTimer;
let currentPrizes=[];
const api=async(url,options={})=>{
  const response=await fetch(url,{headers:{'content-type':'application/json',...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Ошибка запроса');
  return data;
};
const notify=message=>{toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2500)};
function showLogin(){loginView.classList.remove('hidden');adminView.classList.add('hidden');logoutButton.classList.add('hidden')}
function showAdmin(){loginView.classList.add('hidden');adminView.classList.remove('hidden');logoutButton.classList.remove('hidden')}
function fillSettings(settings){const form=document.querySelector('#settings-form');for(const key of ['title','subtitle','button_label'])form.elements[key].value=settings[key]||''}
function makeInput(labelText,type,value,name,attrs={}){
  const label=document.createElement('label');label.textContent=labelText;
  const input=document.createElement('input');input.name=name;input.type=type;input.value=value;
  for(const [k,v] of Object.entries(attrs))input.setAttribute(k,v);
  label.append(input);return {label,input};
}
function renderPrizes(prizes){
  currentPrizes=prizes;const list=document.querySelector('#prize-list');list.replaceChildren();
  document.querySelector('#prize-count').textContent=`${prizes.length} секторов`;
  prizes.forEach(prize=>{
    const row=document.createElement('div');row.className='prize-row';row.dataset.id=prize.id;
    const swatch=document.createElement('span');swatch.className='prize-swatch';swatch.style.background=prize.color;row.append(swatch);
    const fields=document.createElement('div');fields.className='prize-fields';
    const n=makeInput('Название','text',prize.name,'name',{maxlength:'80',required:'required'});
    const w=makeInput('Вес','number',prize.weight,'weight',{min:'0',max:'100000',step:'1',required:'required'});
    const c=makeInput('Цвет','color',prize.color,'color');
    fields.append(n.label,w.label,c.label);row.append(fields);
    const toggleLabel=document.createElement('label');toggleLabel.className='prize-toggle';
    const enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=prize.enabled;
    toggleLabel.append(enabled,document.createTextNode('На колесе'));row.append(toggleLabel);
    const save=document.createElement('button');save.className='save-prize';save.type='button';save.textContent='Сохранить';
    save.addEventListener('click',async()=>{
      try{await api(`/api/admin/prizes/${prize.id}`,{method:'PUT',body:JSON.stringify({name:n.input.value,color:c.input.value,weight:Number(w.input.value),enabled:enabled.checked,sort_order:prize.sort_order})});await refresh();notify('Приз сохранён');}
      catch(e){notify(e.message);}
    });
    const del=document.createElement('button');del.className='delete-prize';del.type='button';del.textContent='Удалить';
    del.addEventListener('click',async()=>{
      if(!confirm(`Удалить приз «${prize.name}»?`))return;
      try{await api(`/api/admin/prizes/${prize.id}`,{method:'DELETE'});await refresh();notify('Приз удалён');}catch(e){notify(e.message);}
    });
    row.append(save,del);list.append(row);
  });
}
function renderHistory(spins){
  const list=document.querySelector('#history-list');list.replaceChildren();
  if(!spins.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='Пока нет вращений';list.append(empty);return;}
  spins.forEach((spin,i)=>{
    const row=document.createElement('div');row.className='history-row';
    const no=document.createElement('span');no.className='history-number';no.textContent=String(i+1).padStart(2,'0');
    const result=document.createElement('span');result.textContent=spin.prize_name;
    const date=document.createElement('time');date.className='history-time';date.dateTime=spin.created_at;date.textContent=new Date(spin.created_at).toLocaleString('ru-RU');
    row.append(no,result,date);list.append(row);
  });
}
async function refresh(){
  const data=await api('/api/admin/data');
  fillSettings(data.settings);renderPrizes(data.prizes);renderHistory(data.spins);
}
document.querySelector('#login-form').addEventListener('submit',async event=>{
  event.preventDefault();const error=document.querySelector('#login-error');error.textContent='';
  try{await api('/api/admin/login',{method:'POST',body:JSON.stringify({password:document.querySelector('#password').value})});await refresh();showAdmin();}
  catch(e){error.textContent=e.message;}
});
document.querySelector('#settings-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));
  try{await api('/api/admin/settings',{method:'PUT',body:JSON.stringify(values)});document.querySelector('#settings-note').textContent='Сохранено. Публичная страница уже обновлена.';notify('Настройки сохранены');}
  catch(e){notify(e.message);}
});
document.querySelector('#add-prize-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));values.weight=Number(values.weight);
  try{await api('/api/admin/prizes',{method:'POST',body:JSON.stringify(values)});form.reset();form.elements.weight.value=1;form.elements.color.value='#0142e8';await refresh();notify('Приз добавлен');}
  catch(e){notify(e.message);}
});
document.querySelector('#clear-history').addEventListener('click',async()=>{
  if(!confirm('Очистить всю историю вращений?'))return;
  try{await api('/api/admin/spins',{method:'DELETE'});await refresh();notify('История очищена');}catch(e){notify(e.message);}
});
logoutButton.addEventListener('click',async()=>{await api('/api/admin/logout',{method:'POST',body:'{}'});showLogin();});
(async()=>{try{await refresh();showAdmin();}catch{showLogin();}})();

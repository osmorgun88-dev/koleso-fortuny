const wheel = document.querySelector('#wheel');
const spinButton = document.querySelector('#spin');
const toast = document.querySelector('#toast');
const dialog = document.querySelector('#result');

let rotation = 0;
let busy = false;
let toastTimer;

async function request(url, options={}) {
  const response = await fetch(url, { headers: { 'content-type':'application/json', ...(options.headers||{}) }, ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Не удалось выполнить запрос');
  return body;
}
function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}
function paintWheel(items) {

  if (!items.length) {
    wheel.replaceChildren();
    spinButton.disabled = true;
    return;
  }
  spinButton.disabled = false;
  const canvas = document.createElement('canvas');
  const size = 700;
  canvas.width = size * devicePixelRatio;
  canvas.height = size * devicePixelRatio;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  const ctx = canvas.getContext('2d');
  ctx.scale(devicePixelRatio, devicePixelRatio);
  const center = size/2, radius = center-5;
  const slice = Math.PI*2/items.length;
  items.forEach((prize,i) => {
    const start = -Math.PI/2 + i*slice;
    const end = start + slice;
    ctx.beginPath(); ctx.moveTo(center,center); ctx.arc(center,center,radius,start,end); ctx.closePath();
    ctx.fillStyle = prize.color; ctx.fill();
    ctx.strokeStyle = '#0d0d0d'; ctx.lineWidth=items.length>20?1:3; ctx.stroke();
    const angle = start + slice/2;
    ctx.save();
    const leftSide = Math.cos(angle) < 0;
    ctx.translate(center,center);
    ctx.rotate(angle + (leftSide ? Math.PI : 0));
    ctx.textAlign=leftSide?'right':'left';
    ctx.textBaseline='middle';
    const hex=String(prize.color).replace('#','');
    const channels=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    const luminance=.2126*channels[0]+.7152*channels[1]+.0722*channels[2];
    ctx.fillStyle=luminance>.36?'#0d0d0d':'#fff'; ctx.shadowColor=luminance>.36?'#ffffff66':'#0008'; ctx.shadowBlur=5;
    let sizePx = items.length > 8 ? 19 : 23;
    const maxWidth=radius*.48;
    const words=String(prize.name).split(/\s+/);
    let lines=[''];
    for(const word of words){
      const candidate=lines[lines.length-1] ? lines[lines.length-1]+' '+word : word;
      ctx.font=`700 ${sizePx}px Overused, Arial`;
      if(ctx.measureText(candidate).width>maxWidth && lines[lines.length-1])lines.push(word);
      else lines[lines.length-1]=candidate;
    }
    while(lines.length>2 && sizePx>14){
      sizePx--;
      lines=[''];
      for(const word of words){
        const candidate=lines[lines.length-1] ? lines[lines.length-1]+' '+word : word;
        ctx.font=`700 ${sizePx}px Overused, Arial`;
        if(ctx.measureText(candidate).width>maxWidth && lines[lines.length-1])lines.push(word);
        else lines[lines.length-1]=candidate;
      }
    }
    ctx.font=`700 ${sizePx}px Overused, Arial`;
    const anchor=leftSide ? -radius*.41 : radius*.41;
    const lineHeight=sizePx*1.08;
    lines.slice(0,2).forEach((line,index)=>ctx.fillText(line,anchor,(index-(Math.min(lines.length,2)-1)/2)*lineHeight,maxWidth));
    ctx.restore();
  });
  wheel.replaceChildren(canvas);
  wheel.setAttribute('aria-label', 'Колесо участников: ' + items.map(x=>x.name).join(', '));
}
function renderTitle(text) {
  const el=document.querySelector('#title');
  let pieces=String(text||'Колесо Фортуны').split('\n');
  if(pieces.length===1){const words=pieces[0].trim().split(/\s+/);if(words.length>1)pieces=[words.slice(0,-1).join(' '),words.at(-1)];}
  el.replaceChildren();
  pieces.forEach((piece,i)=>{
    if(i) el.append(document.createElement('br'));
    const node=document.createElement(i===pieces.length-1?'em':'span');
    node.textContent=piece; el.append(node);
  });
}
const $=id=>document.getElementById(id)
const hub=document.querySelector('.wheel-center'),original=hub.innerHTML
let last=0,key='',rev,options,admin,ctx
function draw(list,visible){
 const large=list.length>60
 const colors=['#0142e8','#00be78','#ff5100','#0142e8','#00be78','#0d0d0d']
 const items=large||!visible||!list.length?Array.from({length:6},()=>({name:''})):list
 paintWheel(items.map((p,i)=>{
 const [first,...other]=p.name.split(' ')
 return {color:colors[i%6],name:!visible||large?'':!admin||items.length>20?'№ '+p.num:first+' '+other.map(w=>w[0]+'.').join(' ')}
 }))
}
function celebrate(){
 if(options.sound&&ctx){
 const o=ctx.createOscillator(),g=ctx.createGain()
 o.connect(g);g.connect(ctx.destination);g.gain.value=.08
 o.frequency.exponentialRampToValueAtTime(1100,ctx.currentTime+.22);o.start();o.stop(ctx.currentTime+.24)
 }
 if(options.confetti&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
 for(let i=0;i<70;i++){
 const piece=document.createElement('i')
 piece.style.cssText='position:absolute;top:0;width:7px;height:12px;pointer-events:none;left:'+Math.random()*100+'%;background:'+['#0142e8','#00be78','#ff5100'][i%3]
 dialog.append(piece)
 piece.animate([{transform:'translateY(-20px)'},{transform:'translateY(65vh) rotate(540deg)'}],{duration:1200+Math.random()*1400,fill:'forwards'}).finished.then(()=>piece.remove())
 }
}
function animate(e,now){
 last=e.at;busy=true;dialog.close();spinButton.disabled=true;options=e.options
 const large=e.active.length>60,n=large?6:e.active.length
 draw(e.active,true)
 const duration=Math.max(50,e.end-now)
 let timer
 if(large){
 hub.classList.add('live')
 timer=setInterval(()=>hub.textContent=e.active[Math.floor(Math.random()*e.active.length)].name,90)
 }
 const stop=360-(e.index%n+.5)*360/n
 rotation+=2160+(stop-rotation%360+360)%360
 wheel.style.transitionDuration=duration+'ms'
 wheel.style.transform='rotate('+rotation+'deg)'
 setTimeout(()=>{
 clearInterval(timer)
 hub.classList.remove('live');hub.innerHTML=original
 const winner=e.active[e.index]
 $('result-title').textContent=winner.name
 $('result-text').textContent='Участник № '+winner.num+' · Поздравляем!'
 dialog.dataset.private=String(admin);dialog.showModal();busy=false;key='';celebrate()
 },duration+30)
}
async function load(){
 if(busy)return
 try{
 const d=await request('/api/config')
 if(busy)return
 admin=d.admin;rev=d.rev;options=d.options
 if(!admin&&dialog.open&&dialog.dataset.private==='true')dialog.close()
 if(d.event&&d.event.at!==last&&d.event.end>d.now)return animate(d.event,d.now)
 if(dialog.open)return
 const next=JSON.stringify([admin,rev,options,d.settings])
 if(next===key)return
 key=next;renderTitle(d.settings.title)
 $('subtitle').textContent=d.settings.subtitle
 $('total').textContent=options.counter?'В игре · '+d.count:''
 draw(d.active,admin)
 spinButton.disabled=!admin||!d.count
 $('button-label').textContent=!admin?'Ожидание ведущего':d.count?d.settings.button_label:'Нет участников'
 document.querySelector('.plays-note').textContent=admin?'Равные шансы':'Для запуска войдите в админ-панель'
 }catch(e){showToast(e.message)}
}
spinButton.onclick=async()=>{
 if(busy||spinButton.disabled)return
 spinButton.disabled=true
 try{
 if(options.sound)ctx??=new AudioContext()
 await request('/api/spin',{method:'POST',body:JSON.stringify({rev})})
 }catch(e){showToast(e.message);key=''}
 load()
}
$('full').onclick=()=>{if(options?.sound)ctx??=new AudioContext();if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.()}
document.querySelector('.close-dialog').onclick=$('again').onclick=()=>dialog.close()
dialog.onclose=load
load();setInterval(load,900)

const wheel = document.querySelector('#wheel');
const spinButton = document.querySelector('#spin');
const toast = document.querySelector('#toast');
const dialog = document.querySelector('#result');
let prizes = [];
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
  prizes = items;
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
    ctx.strokeStyle = '#0d0d0d'; ctx.lineWidth=4; ctx.stroke();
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
    const anchor=leftSide ? -radius*.28 : radius*.28;
    const lineHeight=sizePx*1.08;
    lines.slice(0,2).forEach((line,index)=>ctx.fillText(line,anchor,(index-(Math.min(lines.length,2)-1)/2)*lineHeight,maxWidth));
    ctx.restore();
  });
  wheel.replaceChildren(canvas);
  wheel.setAttribute('aria-label', 'Колесо с призами: ' + items.map(x=>x.name).join(', '));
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
async function load() {
  try {
    const data=await request('/api/config');
    renderTitle(data.settings.title);
    document.querySelector('#subtitle').textContent=data.settings.subtitle;
    document.querySelector('#button-label').textContent=data.settings.button_label;
    paintWheel(data.prizes);
  } catch(error) { showToast(error.message); }
}
spinButton.addEventListener('click', async () => {
  if(busy || !prizes.length) return;
  busy=true; spinButton.disabled=true;
  try {
    const result=await request('/api/spin',{method:'POST',body:'{}'});
    const slice=360/result.count;
    const center=-90+result.index*slice+slice/2;
    const current=((rotation%360)+360)%360;
    const target=(((-center)-current)%360+360)%360;
    rotation += 360*6 + target;
    wheel.style.transform=`rotate(${rotation}deg)`;
    setTimeout(()=>{
      document.querySelector('#result-title').textContent=result.prize.name;
      dialog.showModal();
      busy=false;spinButton.disabled=false;
    },5100);
  } catch(error){showToast(error.message);busy=false;spinButton.disabled=false;}
});
document.querySelector('.close-dialog').addEventListener('click',()=>dialog.close());
document.querySelector('#again').addEventListener('click',()=>dialog.close());
load();

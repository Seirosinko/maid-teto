/* Everything the page does. The page itself (words, look) is index.html; 3D Teto is teto.js. */
{
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const key=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=k=>{const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d)};
const MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const SAMPLE=[['Drink a glass of water','08:00'],['Walk 30 minutes','12:30'],['Study 1 hour','19:00'],['Read 20 pages','21:00']];
const LS='habit-tracker-v1';
let state={habits:[],done:{}};
let view='today',monthOff=0;
let lastWritten=localStorage.getItem(LS+'-base')||''; /* the list as the server had it: what you changed since then is what gets saved */
/* When you pressed "I'm awake" each day (minutes after midnight), from the server. 60 minutes or more after the wake time counts as late */
let WOKE={};const LATE=60;
const toMin=t=>{const[a,b]=t.split(':').map(Number);return a*60+b};
const wokeLate=(h,k)=>h.wake&&h.time&&WOKE[k]!=null&&WOKE[k]-toMin(h.time)>=LATE;
const hhmm=m=>pad(Math.floor(m/60))+':'+pad(m%60);
const lateTxt=m=>m>=60?Math.floor(m/60)+'h '+pad(m%60)+'m':m+' min';
try{const s=JSON.parse(localStorage.getItem(LS)||'null');if(s&&Array.isArray(s.habits))state=s}catch(e){}
/* The clock: your server's time zone (timezone in config.js), not this device's, so the app and Discord agree on what "today" is */
let TZ=localStorage.getItem(LS+'-tz')||'';
function clockNow(){if(TZ){try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,Number(x.value)]));return new Date(p.year,p.month-1,p.day,p.hour,p.minute,p.second)}catch(e){}}return new Date()}

const today=()=>key(clockNow());
const sorted=()=>[...state.habits].sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));
const isDone=(id,k)=>(state.done[k]||[]).includes(id);
function status(h,k){const t=today();if(k<h.created||k>t)return'none';if(isDone(h.id,k))return wokeLate(h,k)?'late':'done';return k===t?'wait':'miss'}

let popped=null; /* the habit you just ticked, so only its tick bounces */
/* Days in a row, counted like streak() in src/habits.js: a late wake-up breaks it */
function streak(h){const t=today();let k=isDone(h.id,t)?t:addD(t,-1),n=0;while(k>=h.created&&isDone(h.id,k)&&!wokeLate(h,k)){n++;k=addD(k,-1)}return n}
function toggle(id,k){
  const list=new Set(state.done[k]||[]);list.has(id)?list.delete(id):list.add(id);
  if(list.size)state.done[k]=[...list];else delete state.done[k];
  popped=list.has(id)?id:null;save();render();popped=null;updateBadge();
  if(k===today())tellTeto(list.has(id)?'done':'undo',id);
}
/* Teto (teto.js) listens for these and reacts */
function tellTeto(type,id){const k=today(),h=state.habits.find(x=>x.id===id);if(h)dispatchEvent(new CustomEvent('habit',{detail:{type,name:h.name,all:state.habits.every(x=>isDone(x.id,k))}}))}

function renderHeader(){
  document.body.dataset.view=view;$('.wrap').classList.toggle('duo',view==='today'||view==='modes');
  const k=today(),hs=state.habits,n=hs.filter(h=>isDone(h.id,k)).length;
  const d=clockNow();
  $('#title').textContent=view==='month'?'Monthly record':view==='modes'?(session?modes[session.mode].name+' mode':'Modes'):view==='progress'?'Your progress':view==='habits'?'Your habits':DAYS[d.getDay()]+', '+d.getDate()+' '+MON[d.getMonth()];
  $('#sub').textContent=hs.length?(n===hs.length?'All '+hs.length+' habits done today. Nice work.':n+' of '+hs.length+' done today'):'Add your first habit to begin';
  $('#pct').textContent=n+'/'+hs.length;
}
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="bx" d="M3.500 4.200c5.500-.5 11-.4 16.800-.1.300 5.300.2 10.700-.1 16-5.600.3-11.100.3-16.600 0C3.300 14.800 3.300 9.500 3.700 4"/><path class="tk" pathLength="1" d="M7 11.500c1.600 1.500 2.900 3.200 4 5.200C13.500 11 17.500 5.500 23 1.500"/></svg>';
function renderToday(){
  const k=today(),now=clockNow(),hm=pad(now.getHours())+':'+pad(now.getMinutes());
  if(!state.habits.length){$('#v-today').innerHTML='<div class="empty"><p>No habits yet. Add your own on the Habits tab, or start with four examples you can edit later.</p><div><button class="pri" id="sample">Add example habits</button><button id="own">Add my own</button></div></div>';$('#sample').onclick=addSample;$('#own').onclick=()=>{location.hash='habits'};return}
  const next=sorted().find(h=>!isDone(h.id,k)&&h.time>hm);
  $('#v-today').innerHTML='<ul class="list">'+sorted().map(h=>{const d=isDone(h.id,k),late=!d&&h.time&&h.time<=hm,n=streak(h);
    const say=d&&h.wake&&WOKE[k]!=null?(wokeLate(h,k)?'woke '+hhmm(WOKE[k])+', '+lateTxt(WOKE[k]-toMin(h.time))+' late':'woke '+hhmm(WOKE[k])+', on time'):late?'not done yet':h===next?'up next':n>1?n+' days in a row':'';
    return`<li class="row${d?' is-done':late?' is-late':h===next?' is-next':''}"><span class="t${h.time?'':' any'}">${h.time?esc(h.time):'any time'}</span><button class="chk${h.id===popped?' pop':''}" data-id="${esc(h.id)}" aria-pressed="${d}" aria-label="${d?'Undo':'Mark done'}: ${esc(h.name)}">${CHECK}</button><div class="n">${esc(h.name)}</div><div class="st">${say}</div></li>`}).join('')+'</ul><a class="write" href="#habits">Write a new habit…</a><div class="blank" aria-hidden="true"></div>';
  for(const b of document.querySelectorAll('.chk'))b.onclick=()=>toggle(b.dataset.id,k);
}
function renderMonth(){
  const base=clockNow();base.setDate(1);base.setMonth(base.getMonth()+monthOff);
  const y=base.getFullYear(),m=base.getMonth(),days=new Date(y,m+1,0).getDate();
  const ks=Array.from({length:days},(_,i)=>key(new Date(y,m,i+1)));
  let html=`<div class="mhead"><button id="prev" aria-label="Previous month">‹</button><h2>${MON[m]} ${y}</h2><button id="next" aria-label="Next month" ${monthOff>=0?'disabled':''}>›</button></div>`;
  if(!state.habits.length){$('#v-month').innerHTML=html+'<div class="empty">Your record fills in here once you add habits.</div>';bindMonth();return}
  html+='<div class="gridbox"><div class="scroll"><table class="grid"><thead><tr><th class="hn">Habit</th>'+ks.map(k=>{const d=parse(k),we=d.getDay()%6===0;return`<th class="${we?'we':''}" title="${DOW[d.getDay()]}">${d.getDate()}</th>`}).join('')+'</tr></thead><tbody>';
  const sums=[];
  for(const h of sorted()){
    let done=0,count=0;const missed=[],late=[],ontime=[];
    html+=`<tr><th class="hn" title="${esc(h.name)}">${esc(h.name)}</th>`+ks.map(k=>{const s=status(h,k);
      if(s==='done'){done++;count++;if(h.wake&&WOKE[k]!=null)ontime.push(parse(k).getDate()+' '+MON[m].slice(0,3)+' ('+hhmm(WOKE[k])+')')}if(s==='late'){count++;late.push(parse(k).getDate()+' '+MON[m].slice(0,3)+' ('+hhmm(WOKE[k])+')')}if(s==='miss'){count++;missed.push(parse(k).getDate())}if(s==='wait')count++;
      const lbl=`${esc(h.name)}, ${parse(k).getDate()} ${MON[m]}: ${s==='done'?(h.wake&&WOKE[k]!=null?'woke up on time, at '+hhmm(WOKE[k]):'done'):s==='late'?'woke up late, at '+hhmm(WOKE[k]):s==='miss'?'missed':s==='wait'?'today, not done yet':'not tracked'}`;
      return s==='none'?`<td><span class="cell c-none" title="${lbl}"></span></td>`:`<td><button class="cell c-${s}" data-id="${esc(h.id)}" data-k="${k}" title="${lbl}. Click to change" aria-label="${lbl}"></button></td>`}).join('')+'</tr>';
    sums.push({h,done,count,missed,late,ontime});
  }
  html+='</tbody></table></div></div><div class="key"><span><i class="c-done"></i>Done</span><span><i class="c-late"></i>Woke up late</span><span><i class="c-miss"></i>Missed</span><span><i class="c-wait"></i>Today, still open</span><span><i class="c-none"></i>Before the habit started, or future</span></div><div class="sum">';
  html+=sums.map(({h,done,count,missed,late,ontime})=>{const p=count?Math.round(done/count*100):0;return`<div class="card"><h3>${esc(h.name)}<span>${p}%</span></h3><div class="bar"><i style="width:${p}%"></i></div><div class="missed">${done} of ${count} days done${h.wake?' on time':''}. ${ontime.length?'On time: '+ontime.join(', ')+'. ':''}${late.length?'Late on <b>'+late.join(', ')+'</b>. ':''}${missed.length?'Missed on <b>'+missed.map(d=>d+' '+MON[m].slice(0,3)).join(', ')+'</b>':'No missed days this month.'}</div></div>`}).join('')+'</div>';
  html+='<p class="note">Forgot to tick something? Click any square to switch it between done and missed.</p>';
  $('#v-month').innerHTML=html;bindMonth();
  for(const b of document.querySelectorAll('button.cell'))b.onclick=()=>toggle(b.dataset.id,b.dataset.k);
}
function bindMonth(){$('#prev').onclick=()=>{monthOff--;render()};$('#next').onclick=()=>{if(monthOff<0){monthOff++;render()}}}
function renderHabits(){
  let html='<form class="add" id="addf"><input id="an" placeholder="New habit, e.g. Stretch 10 minutes" required maxlength="60" aria-label="Habit name"><select id="aw" aria-label="When"><option value="any">Any time today</option><option value="at" selected>At a set time</option></select><input id="at" type="time" value="09:00" aria-label="Reminder time"><button class="pri">Add habit</button></form>';
  html+=state.habits.length?sorted().map(h=>`<div class="hrow" data-id="${esc(h.id)}"><input class="en" value="${esc(h.name)}" maxlength="60" aria-label="Name"><select class="ew" aria-label="When"><option value="any"${h.time?"":" selected"}>Any time today</option><option value="at"${h.time?" selected":""}>At a set time</option></select><input class="et" type="time" value="${esc(h.time||"09:00")}" ${h.time?"":"disabled"} aria-label="Reminder time"><div class="acts"><button class="del">Delete</button></div></div>`).join(''):'<div class="empty">No habits yet. Add one above.</div>';
  html+='<p class="note">Each habit counts from the day you add it, so earlier days never show as missed. Deleting a habit also removes its history.</p>';
  $('#v-habits').innerHTML=html;
  $('#aw').onchange=e=>{$('#at').disabled=e.target.value==='any'};
  $('#addf').onsubmit=e=>{e.preventDefault();const n=$('#an').value.trim();if(!n)return;state.habits.push({id:'h'+Date.now().toString(36),name:n,time:$('#aw').value==='any'?'':($('#at').value||'09:00'),created:today()});save();render();$('#an').focus()};
  for(const r of document.querySelectorAll('.hrow')){
    const h=state.habits.find(x=>x.id===r.dataset.id);
    r.querySelector('.en').onchange=e=>{const v=e.target.value.trim();if(v){h.name=v;save();renderHeader()}};
    const et=r.querySelector('.et');et.onchange=e=>{if(e.target.value){h.time=e.target.value;save()}};
    r.querySelector('.ew').onchange=e=>{const any=e.target.value==='any';et.disabled=any;h.time=any?'':(et.value||'09:00');save();renderHeader()};
    const del=r.querySelector('.del');
    del.onclick=()=>{if(del.dataset.sure){state.habits=state.habits.filter(x=>x!==h);for(const k in state.done){state.done[k]=state.done[k].filter(i=>i!==h.id);if(!state.done[k].length)delete state.done[k]}save();render()}else{del.dataset.sure=1;del.textContent='Tap again to delete';setTimeout(()=>{if(del.isConnected){delete del.dataset.sure;del.textContent='Delete'}},4000)}};
  }
}

/* Progress: how your habits grow, week by week (Monday to Sunday) */
const addD=(k,n)=>{const d=parse(k);d.setDate(d.getDate()+n);return key(d)};
const monday=k=>{const d=parse(k);return addD(k,-((d.getDay()+6)%7))};
const shortDate=k=>{const d=parse(k);return d.getDate()+' '+MON[d.getMonth()].slice(0,3)};
function weekScore(hs,start){let done=0,total=0;for(const h of hs)for(let i=0;i<7;i++){const s=status(h,addD(start,i));if(s==='done'){done++;total++}else if(s==='late'||s==='miss')total++}return total?{done,total,pct:Math.round(done/total*100)}:null}
const chartW=()=>Math.max(320,Math.min(1148,($('#v-progress').clientWidth||640)));
function lineChart(points,{w=chartW(),h=200,yMax=100,fmt=v=>v+'%',label}){
  const L=34,R=10,T=10,B=24,iw=w-L-R,ih=h-T-B,n=points.length,x=i=>L+(n<2?iw/2:i*iw/(n-1)),y=v=>T+ih-(v/yMax)*ih;
  let g='';for(const v of[0,50,100])g+=`<line class="gl" x1="${L}" x2="${w-R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end">${v}%</text>`;
  const pts=points.map((p,i)=>p.v==null?null:[x(i),y(p.v)]);let d='',pen=false;pts.forEach(p=>{if(!p){pen=false;return}d+=(pen?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1);pen=true});
  let marks='';points.forEach((p,i)=>{const step=Math.max(1,Math.ceil(n/(w<500?4:7)));if((n-1-i)%step===0)g+=`<text x="${x(i)}" y="${h-6}" text-anchor="middle">${esc(p.label)}</text>`;if(p.v==null)return;
    marks+=`<rect class="hit" x="${x(i)-iw/n/2}" y="${T}" width="${iw/n}" height="${ih}" tabindex="0" data-tip="${esc(p.tip)}"/><circle class="dot" cx="${x(i)}" cy="${y(p.v)}" r="4"/>`});
  return`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${g}<path class="ln" d="${d}"/>${marks}</svg>`}
function barMini(points){
  const w=220,h=56,n=points.length,gap=2,bw=(w-gap*(n-1))/n;let s='';
  points.forEach((p,i)=>{const bh=p.v==null?0:Math.max(2,p.v/100*(h-4)),x=i*(bw+gap);
    s+=`<rect class="hit" x="${x}" y="0" width="${bw+gap}" height="${h}" tabindex="0" data-tip="${esc(p.tip)}"/>`+(p.v==null?`<rect x="${x}" y="${h-1}" width="${bw}" height="1" fill="var(--line)"/>`:`<path class="bar" d="M${x} ${h}V${h-bh+Math.min(4,bh)}q0 -${Math.min(4,bh)} ${Math.min(4,bw/2)} -${Math.min(4,bh)}H${x+bw-Math.min(4,bw/2)}q${Math.min(4,bw/2)} 0 ${Math.min(4,bw/2)} ${Math.min(4,bh)}V${h}Z"/>`)});
  return`<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="height:56px" aria-hidden="true">${s}</svg>`}
function wakeChart(wake){
  const days=Array.from({length:30},(_,i)=>addD(today(),i-29)),got=days.filter(k=>WOKE[k]!=null);
  if(!got.length)return'<p class="cap">No wake-up check-ins yet. Press "I\'m awake" in Discord, or tick Wake up here.</p>';
  const goal=toMin(wake.time),vals=got.map(k=>WOKE[k]),lo=Math.floor(Math.min(goal-30,...vals)/60)*60,hi=Math.ceil(Math.max(goal+90,...vals)/60)*60;
  const w=chartW(),h=220,L=44,R=10,T=10,B=24,iw=w-L-R,ih=h-T-B,x=i=>L+i*iw/29,y=m=>T+(m-lo)/(hi-lo)*ih;
  let g='';for(let m=lo;m<=hi;m+=60)g+=`<line class="gl" x1="${L}" x2="${w-R}" y1="${y(m)}" y2="${y(m)}"/><text x="${L-6}" y="${y(m)+4}" text-anchor="end">${hhmm(m)}</text>`;
  g+=`<line class="goal" x1="${L}" x2="${w-R}" y1="${y(goal)}" y2="${y(goal)}"/><text x="${w-R}" y="${y(goal)-5}" text-anchor="end">wake time ${esc(wake.time)}</text>`;
  g+=`<line class="goal" x1="${L}" x2="${w-R}" y1="${y(goal+LATE)}" y2="${y(goal+LATE)}"/><text x="${w-R}" y="${y(goal+LATE)-5}" text-anchor="end">late from ${hhmm(goal+LATE)}</text>`;
  days.forEach((k,i)=>{if(i%(w<500?10:5)===(w<500?9:4))g+=`<text x="${x(i)}" y="${h-6}" text-anchor="middle">${shortDate(k)}</text>`});
  let m='';days.forEach((k,i)=>{if(WOKE[k]==null)return;const late=WOKE[k]-goal>=LATE,diff=WOKE[k]-goal;
    m+=`<rect class="hit" x="${x(i)-iw/60}" y="${T}" width="${iw/30}" height="${ih}" tabindex="0" data-tip="${shortDate(k)}: woke at ${hhmm(WOKE[k])}, ${late?lateTxt(diff)+' late':'on time'}"/><circle class="dot${late?' late':''}" cx="${x(i)}" cy="${y(WOKE[k])}" r="5"/>`});
  const lates=got.filter(k=>WOKE[k]-goal>=LATE).length,avg=Math.round(vals.reduce((a,b)=>a+b,0)/vals.length);
  return`<p class="cap">Last 30 days: ${got.length} check-ins, ${lates} late. Average wake-up ${hhmm(avg)}. Earlier is higher.</p><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Wake-up times, last 30 days">${g}${m}</svg><div class="legend"><span><i style="background:var(--done)"></i>On time</span><span><i style="background:var(--late)"></i>Late (${LATE} min or more)</span></div>`}
function dayScore(hs,k){let done=0,total=0;for(const h of hs){const s=status(h,k);if(s==='done'){done++;total++}else if(s==='late'||s==='miss')total++}return total?{done,total,pct:Math.round(done/total*100)}:null}
/* Timeframe, like a trading chart: D = one point per day, W = one point per week (Monday to Sunday). Remembered on this device. */
let TF=localStorage.getItem(LS+'-tf')==='D'?'D':'W';
const FRAMES={
  D:{n:30,unit:'day',span:7,start:i=>addD(today(),i-30),score:(hs,k)=>dayScore(hs,k),name:k=>DOW[parse(k).getDay()]+' '+shortDate(k),
     now:'Yesterday',vs:'the day before',avg:'Last 7 days',cap:'Share of habits done each day, last 30 days (today is left out until it ends).'},
  W:{n:12,unit:'week',span:4,start:i=>addD(monday(today()),(i-11)*7),score:(hs,k)=>weekScore(hs,k),name:k=>'Week of '+shortDate(k),
     now:'This week so far',vs:'last week',avg:'Last 4 weeks',cap:'Share of habit-days done each week. Late wake-ups count as not done.'}};
function renderProgress(){
  const hs=state.habits;if(!hs.length){$('#v-progress').innerHTML='<div class="empty">Your progress shows up here once you add habits.</div>';return}
  const F=FRAMES[TF],ks=Array.from({length:F.n},(_,i)=>F.start(i)),all=ks.map(k=>({k,sc:F.score(hs,k)}));
  const pool=a=>{const v=a.map(x=>x.sc).filter(Boolean),t=v.reduce((s,x)=>s+x.total,0);return t?Math.round(v.reduce((s,x)=>s+x.done,0)/t*100):null};
  const cur=all[F.n-1].sc,prev=all[F.n-2].sc,avgN=pool(all.slice(-F.span)),change=cur&&prev?cur.pct-prev.pct:null;
  let html=`<div class="tf" role="group" aria-label="Timeframe"><span>Timeframe</span>${['D','W'].map(t=>`<button data-tf="${t}" aria-pressed="${t===TF}">${t==='D'?'Days':'Weeks'}</button>`).join('')}</div>`;
  html+=`<div class="stats"><div class="stat"><b>${cur?cur.pct+'%':'–'}</b><span>${F.now}</span></div><div class="stat"><b>${change==null?'–':(change>0?'+':'')+change}</b><span>${change==null?'Nothing to compare yet':`Points vs ${F.vs} (${prev.pct}%)`}</span></div><div class="stat"><b>${avgN==null?'–':avgN+'%'}</b><span>${F.avg}</span></div></div>`;
  html+=`<div class="chart"><h3>All habits</h3><p class="cap">${F.cap}</p>`+
    lineChart(all.map(({k,sc})=>({v:sc?sc.pct:null,label:shortDate(k),tip:sc?`${F.name(k)}: ${sc.pct}% (${sc.done} of ${sc.total})`:''})),{label:`Completion by ${F.unit}`})+`</div>`;
  html+=`<div class="chart"><h3>Each habit</h3><p class="cap">The number is the ${F.avg.toLowerCase()}, with the change from the ${F.span} ${F.unit}s before.</p><div class="minis">`+sorted().map(h=>{
    const ws=ks.map(k=>({k,sc:F.score([h],k)})),now=pool(ws.slice(-F.span)),was=pool(ws.slice(-2*F.span,-F.span)),dlt=now!=null&&was!=null?now-was:null;
    return`<div class="mini"><h4>${esc(h.name)}<span>${now==null?'–':now+'%'}${dlt==null?'':' ('+(dlt>0?'+':'')+dlt+')'}</span></h4>`+barMini(ws.map(({k,sc})=>({v:sc?sc.pct:null,tip:`${h.name}, ${F.name(k)}: `+(sc?(TF==='D'?(sc.done?'done':(status(h,k)==='late'?'woke up late':'missed')):`${sc.done} of ${sc.total} days`):'not tracked')})))+`</div>`}).join('')+`</div></div>`;
  const wake=hs.find(h=>h.wake&&h.time);if(wake)html+=`<div class="chart"><h3>Wake-up times</h3>${wakeChart(wake)}</div>`;
  html+=`<details class="tbl"><summary>Show as a table</summary><table><tr><th>${TF==='D'?'Day':'Week of'}</th>${sorted().map(h=>`<th>${esc(h.name)}</th>`).join('')}<th>All</th></tr>`+all.slice().reverse().map(({k,sc})=>`<tr><td>${TF==='D'?F.name(k):shortDate(k)}</td>${sorted().map(h=>{const x=F.score([h],k);return`<td>${x?x.done+'/'+x.total:'–'}</td>`}).join('')}<td>${sc?sc.pct+'%':'–'}</td></tr>`).join('')+`</table></details>`;
  $('#v-progress').innerHTML=html;
  for(const b of document.querySelectorAll('[data-tf]'))b.onclick=()=>{TF=b.dataset.tf;try{localStorage.setItem(LS+'-tf',TF)}catch(e){}renderProgress()};
}
let rsT;addEventListener('resize',()=>{clearTimeout(rsT);rsT=setTimeout(()=>{if(view==='progress')renderProgress()},200)});
/* Hover or focus a chart point to read its value */
const tip=$('#tip');
function showTip(e){const t=e.target.closest?.('[data-tip]');if(!t||!t.dataset.tip){tip.hidden=true;return}tip.textContent=t.dataset.tip;tip.hidden=false;const r=t.getBoundingClientRect(),x=e.clientX??(r.left+r.width/2),y=e.clientY??r.top;tip.style.left=Math.min(innerWidth-tip.offsetWidth-8,Math.max(8,x-tip.offsetWidth/2))+'px';tip.style.top=Math.max(8,y-tip.offsetHeight-12)+'px'}
addEventListener('pointermove',e=>{if(view==='progress')showTip(e)});addEventListener('focusin',e=>{if(view==='progress')showTip(e)});addEventListener('scroll',()=>{tip.hidden=true},{passive:true});
function addSample(){const t=today();SAMPLE.forEach(([n,tm],i)=>state.habits.push({id:'h'+Date.now().toString(36)+i,name:n,time:tm,created:t}));save();render()}
function render(){
  for(const a of document.querySelectorAll('nav a'))a.dataset.v===view?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current');
  for(const v of['today','modes','month','progress','habits'])$('#v-'+v).hidden=v!==view;$('#alarmset').hidden=view!=='habits';
  /* Ticked anywhere (list, banner, Discord) or deleted: its reminder goes away too */
  dropReminders(x=>isDone(x.id,today())||!state.habits.some(h=>h.id===x.id));
  renderHeader();({today:renderToday,modes:renderModes,month:renderMonth,progress:renderProgress,habits:renderHabits})[view]();
}
function route(){const h=location.hash.slice(1);view=['today','modes','month','progress','habits'].includes(h)?h:'today';render()}
addEventListener('hashchange',route);

/* Reminders: checked every 15 seconds while the app is open */
/* Reminders waiting for an answer, oldest first. The banner shows the first one */
let due=[],ringT=null,actx=null;
const dayStore=n=>LS+'-'+n+'-'+today();
const getJ=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch(e){return d}};
const setJ=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
let soundOn=getJ(LS+'-sound',true),tone=getJ(LS+'-tone','chime'),vol=getJ(LS+'-vol',70),dur=getJ(LS+'-dur',60),customUrl=null,customAudio=null;
$('#sound').checked=soundOn;$('#tone').value=tone;$('#vol').value=vol;$('#volv').textContent=vol+'%';$('#dur').value=String(dur);$('#customrow').hidden=tone!=='custom';
$('#sound').onchange=e=>{soundOn=e.target.checked;setJ(LS+'-sound',soundOn);if(soundOn)preview()};
$('#tone').onchange=e=>{tone=e.target.value;setJ(LS+'-tone',tone);$('#customrow').hidden=tone!=='custom';preview()};
$('#vol').oninput=e=>{vol=+e.target.value;$('#volv').textContent=vol+'%';if(customAudio)customAudio.volume=vol/100};
$('#vol').onchange=()=>{setJ(LS+'-vol',vol);preview()};
$('#dur').onchange=e=>{dur=+e.target.value;setJ(LS+'-dur',dur)};
$('#preview').onclick=()=>{if(ringT||(customAudio&&!customAudio.paused)){stopRing();return}preview()};
function preview(){stopRing();unlock();playOnce();$('#preview').textContent='Stop';setTimeout(()=>{if(!ringT)stopSound()},tone==='custom'?8000:2000)}
/* own sound file, kept in this browser's IndexedDB */
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open('habit-tracker',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function idbPut(k,v){const d=await idb();return new Promise((res,rej)=>{const t=d.transaction('files','readwrite');t.objectStore('files').put(v,k);t.oncomplete=res;t.onerror=()=>rej(t.error)})}
async function idbGet(k){const d=await idb();return new Promise((res,rej)=>{const q=d.transaction('files').objectStore('files').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
function useBlob(blob,name){if(customUrl)URL.revokeObjectURL(customUrl);customUrl=URL.createObjectURL(blob);$('#fname').textContent=name}
idbGet('ringtone').then(r=>{if(r&&r.blob)useBlob(r.blob,r.name)}).catch(()=>{});
$('#file').onchange=async e=>{const f=e.target.files[0];if(!f)return;
  if(f.size>80e6){$('#fname').textContent='That file is over 80 MB; pick a shorter sound.';return}
  useBlob(f,f.name);try{await idbPut('ringtone',{blob:f,name:f.name})}catch(err){$('#fname').textContent=f.name+' (works now, but this browser could not keep it for next time)'}
  tone='custom';setJ(LS+'-tone',tone);$('#tone').value='custom';preview()};
function unlock(){try{actx=actx||new (window.AudioContext||window.webkitAudioContext)();if(actx.state==='suspended')actx.resume()}catch(e){}}
addEventListener('pointerdown',unlock,{once:true});
function note(t0,freq,len,type,peak,slideTo){const g=actx.createGain(),o=actx.createOscillator();o.type=type;o.frequency.setValueAtTime(freq,t0);
  if(slideTo)o.frequency.linearRampToValueAtTime(slideTo,t0+len);const v=Math.max(.0001,peak*vol/100);
  g.gain.setValueAtTime(.0001,t0);g.gain.linearRampToValueAtTime(v,t0+.015);g.gain.exponentialRampToValueAtTime(.0001,t0+len);
  o.connect(g).connect(actx.destination);o.start(t0);o.stop(t0+len+.02)}
const TONES={
  chime:t=>[[0,880],[.18,880],[.36,1175]].forEach(([o,f])=>note(t+o,f,.16,'sine',.4)),
  digital:t=>[0,.12,.24,.36,.6,.72,.84,.96].forEach(o=>note(t+o,1000,.08,'square',.12)),
  bell:t=>{note(t,660,1.6,'sine',.4);note(t,1320,1.0,'sine',.15);note(t,1980,.6,'sine',.08)},
  marimba:t=>[[0,523],[.15,659],[.3,784],[.45,1047]].forEach(([o,f])=>note(t+o,f,.35,'triangle',.45)),
  siren:t=>{note(t,600,.8,'sawtooth',.12,1200);note(t+.85,1200,.8,'sawtooth',.12,600)}
};
function playOnce(){
  if(tone==='custom'&&customUrl){if(!customAudio){customAudio=new Audio();customAudio.loop=true}
    if(customAudio.src!==customUrl)customAudio.src=customUrl;customAudio.volume=vol/100;customAudio.currentTime=0;customAudio.play().catch(()=>{});return true}
  if(!actx)unlock();if(!actx)return false;(TONES[tone]||TONES.chime)(actx.currentTime);return false}
function stopSound(){if(customAudio){customAudio.pause()}$('#preview').textContent='Play'}
let ringEnd=null;
function startRing(){stopRing();if(!soundOn)return;const looping=playOnce();ringEnd=setTimeout(stopRing,dur*1000);
  if(!looping)ringT=setInterval(()=>playOnce(),2000);else ringT=true;$('#preview').textContent='Stop'}
function stopRing(){if(ringT&&ringT!==true)clearInterval(ringT);ringT=null;clearTimeout(ringEnd);stopSound();$('#banner').classList.remove('ring-on')}
function tick(){
  const k=today(),now=clockNow(),mins=now.getHours()*60+now.getMinutes();
  const r=getJ(dayStore('reminded'),[]),sn=getJ(dayStore('snooze'),{});
  for(const h of sorted()){
    if(!h.time||k<h.created||isDone(h.id,k))continue;
    const[hh,mm]=h.time.split(':').map(Number),at=hh*60+mm;
    if(sn[h.id]!=null){if(mins>=sn[h.id]){delete sn[h.id];setJ(dayStore('snooze'),sn);notify(h);break}continue}
    if(!r.includes(h.id)&&mins>=at&&mins-at<60){r.push(h.id);setJ(dayStore('reminded'),r);notify(h);break}
  }
  if(view==='today'&&!document.activeElement?.closest('.list'))renderToday();
}
function notify(h){
  if(!due.some(x=>x.id===h.id))due.push({id:h.id,name:h.name,time:h.time});
  showReminder();startRing();$('#banner').classList.add('ring-on');tellTeto('remind',h.id);
  try{if(window.Notification&&Notification.permission==='granted')navigator.serviceWorker?.ready.then(r=>r.showNotification('Habit reminder',{body:'Time for: '+h.name})).catch(()=>new Notification('Habit reminder',{body:'Time for: '+h.name}))}catch(e){}
}
function showReminder(){const h=due[0];$('#banner').classList.toggle('on',!!h);if(h)$('#bannerText').textContent='Reminder, '+h.time+': '+h.name+(due.length>1?' (+'+(due.length-1)+' more)':'')}
/* Take reminders off the list, stop the alarm and show the next one, if any */
function dropReminders(gone){const left=due.filter(h=>!gone(h));if(left.length===due.length)return;due=left;stopRing();showReminder()}
$('#bannerDone').onclick=()=>{const h=due[0];if(h&&!isDone(h.id,today()))toggle(h.id,today());dropReminders(x=>x===h)};
$('#bannerSnooze').onclick=()=>{const h=due[0];if(h){const sn=getJ(dayStore('snooze'),{}),n=clockNow();sn[h.id]=n.getHours()*60+n.getMinutes()+10;setJ(dayStore('snooze'),sn)}dropReminders(x=>x===h)};
$('#bannerClose').onclick=()=>dropReminders(x=>x===due[0]);
function updateBadge(){}

/* Saving: your habits live on your own Cloudflare Worker (/api/state), protected by your passcode.
   The passcode is only sent once, to log in; after that the browser has a cookie this page can't read (src/login.js) */
const JSON_TYPE={'Content-Type':'application/json'};
let inside=getJ(LS+'-in',false),saveT=null,edits=0;
let pending=Boolean(lastWritten)&&JSON.stringify(state)!==lastWritten; /* changes that didn't reach the server before the page closed */
const setBase=body=>{lastWritten=body;try{localStorage.setItem(LS+'-base',body)}catch(e){}};
/* Keep room for Teto and her chat from the start, so the list doesn't jump when she arrives. Given back if we can't connect */
let met=false; /* have we reached the server since the page opened? */
const tetoRoom=on=>{if(!met)$('#teto').hidden=$('#chat').hidden=!on};
if(inside)tetoRoom(true);
/* 3D Teto: her code is big, so it's only fetched when you uploaded her model */
function loadTeto(){$('#teto').hidden=false;
  window.tetoModel=fetch('/api/teto-model?v=1').then(r=>{if(!r.ok)throw new Error('model '+r.status);return r});
  window.tetoModel.then(()=>import('/teto.js')).catch(()=>{$('#teto').hidden=true})}
async function api(method,body){
  const r=await fetch('/api/state',{method,headers:JSON_TYPE,body:body?JSON.stringify(body):undefined});
  if(r.status===401){askPass();throw new Error('auth')}
  if(!r.ok)throw new Error('http '+r.status);return r.json()}
function save(){edits++;try{localStorage.setItem(LS,JSON.stringify(state))}catch(e){}pending=true;clearTimeout(saveT);saveT=setTimeout(push,600)}
async function push(){const body=JSON.stringify(state),mine=edits;
  try{const d=await api('PUT',{...state,base:lastWritten?JSON.parse(lastWritten):null});
    if(edits!==mine)setBase(body); /* you changed more meanwhile: that is saved next */
    else{const got=JSON.stringify({habits:d.habits,done:d.done||{}});setBase(got);pending=false;if(got!==body){state=JSON.parse(got);try{localStorage.setItem(LS,got)}catch(e){}render()}}
    setTimeout(pull,1500);$('#sync').textContent='Saved to your server. Discord reminders skip anything you tick here.'}
  catch(e){if(e.message!=='auth')$('#sync').textContent='Could not reach your server; kept on this device and will retry.';setTimeout(()=>{if(pending)push()},15000)}}
async function pull(){if(pending||!inside)return;const mine=edits;
  try{const d=await api('GET');takeModes(d.modes);if(d.name)MASTER=d.name;$('#logout').hidden=false;if(!met){met=true;pullReadings();loadTeto()}$('#chat').hidden=false;if(d&&d.wakelog&&JSON.stringify(d.wakelog)!==JSON.stringify(WOKE)){WOKE=d.wakelog;render()}if(d&&d.tz&&d.tz!==TZ){TZ=d.tz;try{localStorage.setItem(LS+'-tz',TZ)}catch(e){}lastDay=today();render()}
    if(edits!==mine)return; /* you ticked something while this was on its way: that gets saved, not overwritten */
    if(d&&Array.isArray(d.habits)){
      if(!d.habits.length&&state.habits.length&&!lastWritten){save();return} /* habits from before you connected */
      const body=JSON.stringify({habits:d.habits,done:d.done||{}});if(body!==lastWritten){state=JSON.parse(body);setBase(body);try{localStorage.setItem(LS,body)}catch(e){}render()}}
    $('#sync').textContent='Saved to your server. Discord reminders skip anything you tick here.'}
  catch(e){tetoRoom(false);if(e.message!=='auth')$('#sync').textContent='Could not reach your server; showing the copy on this device.'}}
function askPass(why=''){inside=false;try{localStorage.removeItem(LS+'-in')}catch(e){}
  const f=$('#v-pass'),was=f.hidden;f.hidden=false;$('#logout').hidden=true;$('#sync').textContent='Enter your passcode to connect.';
  if(why||was)f.querySelector('.missed').textContent=why||'This is the passcode you chose in config.js. It keeps your habits private.';if(was)$('#passin').focus()}
async function login(passcode){
  try{const r=await fetch('/api/login',{method:'POST',headers:JSON_TYPE,body:JSON.stringify({passcode})});
    if(r.ok){inside=true;setJ(LS+'-in',true);$('#v-pass').hidden=true;$('#passin').value='';if(pending&&lastWritten)await push();else pending=false;await pull();return}
    const j=await r.json().catch(()=>({}));askPass(r.status===401?'That passcode didn\'t match the one in config.js. Type it again exactly, capitals included.':j.error||'That didn\'t work. Try again in a moment.')}
  catch(e){askPass('Could not reach your server. Check your connection and try again.')}}
/* Log out on this device: your habits stay on the server, the copy here goes */
async function logout(){if(pending){clearTimeout(saveT);await push()}
  if(pending&&!confirm('Your last change isn\'t saved yet and would be lost. Log out anyway?'))return;
  await fetch('/api/logout',{method:'POST'}).catch(()=>{});
  try{for(const k of['','-base','-in','-readings','-modes','-session'])localStorage.removeItem(LS+k);sessionStorage.removeItem(LS+'-talk')}catch(e){}location.reload()}
$('#v-pass').onsubmit=async e=>{e.preventDefault();const b=$('#v-pass button');if(b.disabled)return;b.disabled=true;await login($('#passin').value.trim());b.disabled=false};
addEventListener('visibilitychange',()=>{if(!document.hidden)pull()});
setInterval(pull,60000);

/* Modes: a focus timer with breaks, plus your pages for it. Study is the first one; add more in src/modes.js.
   Minutes and pages are kept on your server, the running timer on this device, so it survives a reload */
const MODE_LOOK={study:{icon:'📚',
  start:{mood:'proud',text:"Study time. I'm keeping an eye on the clock, so just focus.",move:{name:'salute'}},
  rest:{mood:'happy',text:'Time! Stand up, drink some water. You earned this break.',move:{name:'stretch'}},
  ready:{mood:'annoyed',text:"Break's over. Come on, one more round.",move:{name:'handsonhips'}},
  end:{mood:'gentle',text:'Good work today. Now rest a little, okay?'}},
 reading:{icon:'📖',
  start:{mood:'proud',text:"Go on, read. I'll keep your place, and I'll write it down for you after.",move:{name:'nod'}},
  proof:{mood:'happy',text:'Done? Tell me what it was about and I\'ll save it.',move:{name:'nod'}},
  saved:{mood:'proud',text:'Saved in your journal. One more chapter in your head, not bad.',move:{name:'clap'}},
  end:{mood:'gentle',text:'Okay, the book will wait for you.'}}};
const SK=LS+'-session';
let modes=getJ(LS+'-modes',null)||{},modesBusy=0,modeTip='';
/* Modes this page knows, also before the server has answered */
modes={study:{name:'Study',focus:25,rest:5,pages:[]},reading:{name:'Reading',book:true,focus:25,rest:5,pages:[]},...modes};
/* session: { mode, phase: focus | rest | ready, endsAt, focus, rest, paused: ms left or null, round } */
let session=getJ(SK,null);if(session&&(!modes[session.mode]||!modes[session.mode].book&&Date.now()-session.endsAt>12*36e5&&session.paused==null))session=null;
const leftMs=()=>session.phase==='ready'?0:session.paused??Math.max(0,session.endsAt-Date.now());
const mmss=ms=>{const s=Math.ceil(ms/1000);return pad(Math.floor(s/60))+':'+pad(s%60)};
const lookOf=id=>MODE_LOOK[id]||MODE_LOOK.study;
function setSession(s){session=s;setJ(SK,s);runTimer();if(view==='modes'){renderHeader();renderModes()}showLeft()}
/* Browsers slow down normal timers in a background tab by up to a minute; a worker keeps the time right while you study in another tab */
let ticker=null;
function runTimer(){
  const on=!!session&&session.paused==null&&session.phase!=='ready'&&session.phase!=='proof';
  if(on&&!ticker){try{const url=URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'],{type:'text/javascript'})),w=new Worker(url);w.onmessage=timerTick;ticker={stop:()=>{w.terminate();URL.revokeObjectURL(url)}}}
    catch(e){const i=setInterval(timerTick,500);ticker={stop:()=>clearInterval(i)}}}
  if(!on&&ticker){ticker.stop();ticker=null}}
function timerTick(){
  if(!session||session.paused!=null||session.phase==='ready')return;
  if(bookOn()||Date.now()<session.endsAt){showLeft();return}
  const s=session,restEnd=s.endsAt+s.rest*60000;
  /* The laptop may have slept through the break, so check where we really are */
  const next=s.phase==='focus'&&s.rest&&Date.now()<restEnd?'rest':'ready',look=lookOf(s.mode);
  setSession({...s,phase:next,endsAt:next==='rest'?restEnd:s.endsAt});
  const line=s.phase==='focus'&&next==='ready'&&!s.rest?{mood:'happy',text:'Time! That was a full round. Not bad.'}:look[next];
  chime();tetoFace(line);
  try{if(window.Notification&&Notification.permission==='granted')navigator.serviceWorker?.ready.then(r=>r.showNotification('Teto',{body:line.text})).catch(()=>{})}catch(e){}
}
const phaseText=s=>s.paused!=null?'Paused':s.phase==='rest'?'Break':s.phase==='ready'?'Ready for round '+(s.round+1):'Focus, round '+s.round;
const TITLE=document.title;
function showLeft(){
  if(bookOn()){document.title='📖 '+session.title;const c=$('#mclock');if(c)c.textContent=mmss(Math.floor((Date.now()-session.startedAt)/1000)*1000);return}
  document.title=session?(session.phase==='ready'?'Ready':mmss(leftMs()))+' · '+modes[session.mode].name:TITLE;
  const c=$('#mclock');if(!c||!session)return;c.textContent=mmss(leftMs());
  const full=(session.phase==='rest'?session.rest:session.focus)*60000;$('#mbar').style.width=(session.phase==='ready'?100:Math.min(100,100-leftMs()/full*100))+'%'}
/* Your ringtone, three times, without the long reminder alarm. Never cuts off a habit reminder that is ringing */
function chime(){if(!soundOn||ringT)return;
  if(tone==='custom'&&customUrl){playOnce();setTimeout(()=>{if(!ringT)stopSound()},8000);return}
  unlock();if(actx)for(const o of[0,2,4])(TONES[tone]||TONES.chime)(actx.currentTime+o)}
function startMode(id,mins,quiet){
  const m=modes[id];if(!m||session)return;if(m.book){openReadForm();return}
  unlock();modeTip='';readForm=null;
  const focus=mins||m.focus;
  setSession({mode:id,phase:'focus',focus,rest:m.rest,endsAt:Date.now()+focus*60000,paused:null,round:1});
  if(view!=='modes')location.hash='modes';
  if(!quiet)tetoFace(lookOf(id).start);
  /* Browsers let one click open one page unless you allow pop-ups for this site; the buttons on the card are always there */
  const blocked=m.pages.filter(p=>{const w=window.open(p.url,'_blank');if(w)try{w.opener=null}catch(e){}return !w});
  if(blocked.length){modeTip='Your browser blocked '+(blocked.length===m.pages.length?'your pages':'some pages')+'. Open them with the buttons above, or allow pop-ups for this site and they all open by themselves next time.';if(view==='modes')renderModes()}}
function stopMode(quiet){if(!session)return;const look=lookOf(session.mode);modeTip='';setSession(null);if(!quiet)tetoFace(look.end)}
const pauseMode=()=>setSession(session.paused!=null?{...session,endsAt:Date.now()+session.paused,paused:null}:{...session,paused:leftMs()});
const nextRound=()=>{unlock();setSession({...session,phase:'focus',endsAt:Date.now()+session.focus*60000,paused:null,round:session.round+1})};
async function saveModes(){setJ(LS+'-modes',modes);modesBusy++;const note=$('#msaved');
  try{const r=await fetch('/api/modes',{method:'PUT',headers:JSON_TYPE,body:JSON.stringify(modes)});if(r.status===401)askPass();if(!r.ok)throw new Error('http '+r.status);if(note)note.textContent='Saved.'}
  catch(e){if(note)note.textContent='Could not save this to your server. Check your connection and change it again.'}
  modesBusy--}
function takeModes(m){if(!m||modesBusy||JSON.stringify(m)===JSON.stringify(modes))return;modes=m;setJ(LS+'-modes',m);
  if(view==='modes'&&!document.activeElement?.closest('.mset,.mode'))renderModes()}
function pageUrl(text){try{const u=new URL(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)?text:'https://'+text);return/^https?:$/.test(u.protocol)&&u.hostname.includes('.')?u:null}catch(e){return null}}
/* Reading mode. session: { mode, phase: read | proof, title, volume, chapter, tidy: the name was tidied or you changed it, startedAt, minutes, text: your draft } */
let readings=getJ(LS+'-readings',[]),readForm=null,allReads=false,checking=false,nameForm=null;
/* The same as placeOf() in src/books.js: ["Vol 26","Ch 12"] */
const placeOf=e=>[['Vol',e.volume],['Ch',e.chapter]].filter(([,v])=>v).map(([l,v])=>/^\d/.test(v)?l+' '+v:v);
const bookOn=()=>!!session&&!!modes[session.mode].book;
const api2=(method,path,body)=>fetch(path,{method,headers:JSON_TYPE,body:body?JSON.stringify(body):undefined}).then(r=>{if(r.status===401)askPass();if(!r.ok)throw new Error('http '+r.status);return r.json()});
function setReadings(list){readings=list;setJ(LS+'-readings',list);if(view==='modes'&&!session)renderModes()}
const pullReadings=()=>api2('GET','/api/readings').then(l=>{if(JSON.stringify(l)!==JSON.stringify(readings))setReadings(l)}).catch(()=>{});
/* Opens the "what are you reading?" form, filled in with the last book */
function openReadForm(){if(session)return;readForm={title:readings[0]?.title||'',chapter:''};if(view!=='modes')location.hash='modes';else renderModes();$('#rtitle')?.focus()}
function startReading(title,chapter,quiet){
  if(session)return;readForm=null;modeTip='';
  nameForm=null;setSession({mode:'reading',phase:'read',title,volume:'',chapter:chapter||'',startedAt:Date.now(),endsAt:Date.now(),paused:null,text:''});
  if(view!=='modes')location.hash='modes';if(!quiet)tetoFace(MODE_LOOK.reading.start);tidyName()}
/* Teto tidies the name while you read: volume and chapter apart, typos fixed. If this fails, it happens when you save */
async function tidyName(){const at=session.startedAt;
  try{const b=await api2('POST','/api/readings/tidy',{title:session.title,chapter:session.chapter});
    if(bookOn()&&session.startedAt===at&&!session.tidy&&!nameForm&&!checking)setSession({...session,...b,tidy:true})}catch(e){}}
const readMins=()=>session.minutes??Math.floor((Date.now()-session.startedAt)/60000);
function toProof(quiet){if(!bookOn()||session.phase!=='read')return;setSession({...session,phase:'proof',minutes:readMins()});if(!quiet)tetoFace(MODE_LOOK.reading.proof);$('#rtext')?.focus()}
async function sendProof(){
  if(checking||!session)return;if(!session.text.trim()){$('#rtext').focus();return}const s=session;checking=true;modeTip='';renderModes();
  try{
    if(pending){clearTimeout(saveT);await push()}
    const r=await api2('POST','/api/readings',{title:s.title,volume:s.volume,chapter:s.chapter,tidy:!!s.tidy,text:s.text,minutes:s.minutes});
    checking=false;setSession(null);setReadings(r.readings);tetoFace({...MODE_LOOK.reading.saved,...(r.reply?{text:r.reply}:{})});showNotes(r.notes);if(r.changes)doChanges(r.changes);
  }catch(e){checking=false;modeTip='Couldn\'t save it. Your text is kept here, so check your connection and press Save again.';tetoFace({mood:'worried',text:'It didn\'t save. Try again?'});renderModes()}}
function readCard(){
  const s=session,where=esc([s.title,...placeOf(s)].join(' / '));
  const name=nameForm?`<form id="rname"><div class="rfields"><label>Book<input id="nt" required maxlength="120" list="rbooks" autocomplete="off" value="${esc(nameForm.title)}"></label><label>Volume<input id="nv" maxlength="20" autocomplete="off" value="${esc(nameForm.volume)}"></label><label>Chapter or pages<input id="nc" maxlength="60" autocomplete="off" value="${esc(nameForm.chapter)}"></label></div>${bookList()}<div class="acts"><button class="pri">Use this name</button><button type="button" id="ncancel">Cancel</button></div></form>`:`<button type="button" class="rname" id="rename"${checking?' disabled':''}>Change the name</button>`;
  if(s.phase==='read')return`<div class="card mode"><div class="top"><h2>📖 ${where}</h2></div>${name}<div class="clock" id="mclock" role="timer"></div><p class="tipline">Take your time. When you're done, write what it was about and Teto saves it to Notion.</p><div class="acts" style="margin-top:16px"><button class="pri" id="rdone">I'm done reading</button><button id="mstop">Leave without saving</button></div></div>`;
  return`<div class="card mode"><div class="top"><h2>📖 ${where}</h2></div>${name}<label class="rlabel" for="rtext">What did you just read? Teto saves it to your Notion.</label><textarea id="rtext" rows="7" maxlength="3000" placeholder="What happened, who was in it, what idea stood out…"${checking?' readonly':''}>${esc(s.text)}</textarea><div class="acts"><button class="pri" id="rsend"${checking?' disabled':''}>${checking?'Saving…':'Save'}</button><button id="rback"${checking?' disabled':''}>Keep reading</button><button id="mstop"${checking?' disabled':''}>Leave without saving</button></div>${modeTip?`<p class="tipline">${modeTip}</p>`:''}</div>`}
const bookList=()=>`<datalist id="rbooks">${[...new Set(readings.map(r=>r.title))].slice(0,50).map(b=>`<option value="${esc(b)}">`).join('')}</datalist>`;
function readFormHtml(){
  return`<form class="card mode" id="rform"><div class="top"><h2>📖 What are you reading?</h2></div><div class="rfields"><label>Title<input id="rtitle" required maxlength="120" list="rbooks" autocomplete="off" value="${esc(readForm.title)}"></label><label>Volume, chapter or pages (optional)<input id="rchap" maxlength="60" autocomplete="off" placeholder="e.g. vol 26 ch 12" value="${esc(readForm.chapter)}"></label></div>${bookList()}<div class="acts"><button class="pri">Start reading</button><button type="button" id="rcancel">Cancel</button></div></form>`}
function readLogHtml(){if(!readings.length)return'';const books=Object.entries(Object.groupBy(readings,r=>'b '+r.title)),list=allReads?books:books.slice(0,5);
  return`<div class="rlog"><h3>Reading log</h3>${list.map(([k,rs],i)=>`<details class="rbook"${i?'':' open'}><summary><b>${esc(rs[0].title)}</b><small>${rs.length} reading${rs.length===1?'':'s'}</small></summary>${rs.map(r=>`<details><summary>${esc(placeOf(r).join(' / ')||'No chapter given')}<small>${shortDate(r.date)}${r.minutes?', '+r.minutes+' min':''}${r.notion?'':', waiting for Notion'}</small></summary><p>${esc(r.text)}</p>${r.notion?`<a class="rnot" href="https://www.notion.so/${esc(r.notion.replace(/-/g,''))}" target="_blank" rel="noopener noreferrer">Open in Notion</a>`:''}<button class="rdel" data-rdel="${esc(r.id)}">Remove</button></details>`).join('')}</details>`).join('')}${books.length>5&&!allReads?`<button id="rall">Show all ${books.length} books</button>`:''}</div>`}
function bindReading(){
  const on=(id,f)=>{const e=$(id);if(e)e.onclick=f};
  on('#rdone',()=>toProof());on('#rsend',sendProof);on('#rcancel',()=>{readForm=null;renderModes()});on('#rall',()=>{allReads=true;renderModes()});
  on('#rback',()=>setSession({...session,phase:'read',startedAt:Date.now()-session.minutes*60000,minutes:undefined}));
  on('#rename',()=>{nameForm={title:session.title,volume:session.volume||'',chapter:session.chapter};renderModes();$('#nt').focus()});on('#ncancel',()=>{nameForm=null;renderModes()});
  if($('#rname')){for(const[id,k]of[['#nt','title'],['#nv','volume'],['#nc','chapter']])$(id).oninput=e=>{nameForm[k]=e.target.value};
    $('#rname').onsubmit=e=>{e.preventDefault();const n=nameForm;if(!n.title.trim())return;nameForm=null;setSession({...session,title:n.title.trim(),volume:n.volume.trim(),chapter:n.chapter.trim(),tidy:true})}}
  if($('#rtext'))$('#rtext').oninput=e=>{session.text=e.target.value;setJ(SK,session)};
  if($('#rform')){$('#rtitle').oninput=e=>{readForm.title=e.target.value};$('#rchap').oninput=e=>{readForm.chapter=e.target.value};
    $('#rform').onsubmit=e=>{e.preventDefault();const t=readForm.title.trim();if(t)startReading(t,readForm.chapter.trim())}}
  for(const b of document.querySelectorAll('[data-rdel]'))b.onclick=()=>{if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Tap again to remove';return}
    b.disabled=true;api2('DELETE','/api/readings?id='+encodeURIComponent(b.dataset.rdel)).then(setReadings).catch(()=>{b.disabled=false;b.textContent='Couldn\'t remove, try again'})}}
let setOpen={}; /* which settings you left open */
function renderModes(){
  /* Keep your place if the page redraws while you type */
  const at=document.activeElement,typing=['rtext','rtitle','rchap','nt','nv','nc'].includes(at?.id)&&{id:at.id,a:at.selectionStart,b:at.selectionEnd};
  let html='';
  if(bookOn())html=readCard();
  else if(session){
    /* She is in a mode: only that mode shows until you leave it */
    const m=modes[session.mode],look=lookOf(session.mode);
    html=`<div class="card mode"><div class="top"><h2>${look.icon} ${phaseText(session)}</h2></div><div class="clock" id="mclock" role="timer">${mmss(leftMs())}</div><div class="bar"><i id="mbar"></i></div><div class="acts">${session.phase==='ready'?'<button class="pri" id="mnext">Start next round</button>':`<button id="mpause">${session.paused!=null?'Resume':'Pause'}</button>`}<button id="mstop">Leave ${esc(m.name)} mode</button></div>`+
      (m.pages.length?`<div class="pages">${m.pages.map(p=>`<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}</a>`).join('')}</div>`:'')+(modeTip?`<p class="tipline">${modeTip}</p>`:'')+`</div>`;
  }else{
    const list=Object.entries(modes);
    html=`<div class="picker" role="group" aria-label="Choose a mode">${list.map(([id,m])=>`<button data-start="${esc(id)}"><i aria-hidden="true">${lookOf(id).icon}</i><b>${esc(m.name)}</b><span>${m.book?'Teto saves your notes':m.focus+' min focus'+(m.rest?', '+m.rest+' min break':'')}</span></button>`).join('')}</div><p class="tipline">Pick a mode and Teto joins you. You can also just tell her “I’m going to study” or “I’m going to read”.</p>`+(readForm?readFormHtml():'')+readLogHtml()+
    list.filter(([,m])=>!m.book).map(([id,m])=>`<details class="mset" data-mode="${esc(id)}"${setOpen[id]?' open':''}><summary>${esc(m.name)} settings</summary><div class="mins"><label>Focus, minutes<input class="mf" type="number" inputmode="numeric" min="1" max="240" value="${m.focus}"></label><label>Break, minutes (0 = none)<input class="mr" type="number" inputmode="numeric" min="0" max="60" value="${m.rest}"></label></div><h3>Pages to open</h3>`+
      (m.pages.length?m.pages.map((p,i)=>`<div class="prow"><span>${esc(p.name)}<small>${esc(p.url)}</small></span><button data-del="${i}" aria-label="Remove ${esc(p.name)}">Remove</button></div>`).join(''):'<p class="missed">None yet. Add the pages you use for this, like your notes or your course.</p>')+
      `<form class="padd"><input class="pn" maxlength="40" placeholder="Name, e.g. Notes" aria-label="Page name"><input class="pu" required placeholder="Address, e.g. notion.so" aria-label="Page address" inputmode="url" autocapitalize="off" autocomplete="off"><button>Add page</button></form><p class="note" id="msaved" role="status"></p></details>`).join('')}
  $('#v-modes').innerHTML=html;showLeft();bindReading();
  if(typing){const e=$('#'+typing.id);if(e){e.focus();e.setSelectionRange(typing.a,typing.b)}}
  for(const b of document.querySelectorAll('[data-start]'))b.onclick=()=>startMode(b.dataset.start);
  if(session&&$('#mstop')){$('#mstop').onclick=()=>stopMode();if($('#mpause'))$('#mpause').onclick=pauseMode;if($('#mnext'))$('#mnext').onclick=nextRound}
  for(const s of document.querySelectorAll('.mset')){const m=modes[s.dataset.mode];
    const num=(cls,k,min,max)=>s.querySelector(cls).onchange=e=>{const v=Math.round(e.target.valueAsNumber);if(!Number.isFinite(v)){e.target.value=m[k];return}m[k]=Math.min(max,Math.max(min,v));e.target.value=m[k];saveModes();$('[data-start="'+s.dataset.mode+'"] span').textContent=m.focus+' min focus'+(m.rest?', '+m.rest+' min break':'')};s.ontoggle=()=>{setOpen[s.dataset.mode]=s.open};
    num('.mf','focus',1,240);num('.mr','rest',0,60);
    for(const b of s.querySelectorAll('[data-del]'))b.onclick=()=>{m.pages.splice(+b.dataset.del,1);renderModes();saveModes()};
    s.querySelector('.padd').onsubmit=e=>{e.preventDefault();const u=pageUrl(s.querySelector('.pu').value.trim()),say=t=>{s.querySelector('#msaved').textContent=t};
      if(!u){say('That doesn\'t look like a web address. Try something like notion.so.');return}
      if(m.pages.length>=8){say('Eight pages is the most for one mode. Remove one first.');return}
      m.pages.push({name:s.querySelector('.pn').value.trim()||u.hostname.replace(/^www\./,''),url:u.href});renderModes();saveModes();$('#v-modes .pn').focus()}}
}
addEventListener('storage',e=>{if(e.key===SK){session=getJ(SK,null);runTimer();if(view==='modes')renderModes();showLeft()}});

/* Chat with Teto. She can tick, remind, log money and start modes from here. She answers in her speech bubble (teto.js); the History button shows the whole chat.
   It lives only in this tab (sessionStorage): close the tab and it's gone. The conversation itself is never saved on the server */
let MASTER='You'; /* your name in the history: yourName in config.js */
let talk=[];try{talk=JSON.parse(sessionStorage.getItem(LS+'-talk')||'[]')}catch(e){}
const tetoFace=detail=>dispatchEvent(new CustomEvent('teto-chat',{detail}));
/* She only gets the last 10 messages; the history keeps everything said in this tab */
async function askTeto(message){const r=await fetch('/api/chat',{method:'POST',headers:JSON_TYPE,body:JSON.stringify({message,history:talk.slice(-10),...(session?{session:{mode:session.mode,phase:session.phase,...(bookOn()?{title:session.title,chapter:placeOf(session).join(', '),left:readMins()}:{left:Math.ceil(leftMs()/60000)})}}:{})})});
  if(r.status===401)askPass();if(!r.ok)throw new Error('http '+r.status);return r.json()}
function showHistory(open,extra=[]){
  const log=$('#chatlog');log.hidden=!open;$('#chathist').setAttribute('aria-expanded',open);if(!open)return;
  const rows=[...talk,...extra].map(m=>{const p=document.createElement('p'),b=document.createElement('b');
    p.className=m.role==='user'?'me':'her';b.textContent=m.role==='user'?MASTER:'Teto';p.append(b,m.content);if(m.notes){const n=document.createElement('small');n.textContent=m.notes.join('\n');p.append(n)}return p});
  log.replaceChildren(...(rows.length?rows:['No messages yet. This chat disappears when you close the tab.']));log.scrollTop=log.scrollHeight}
/* Do what she decided, the same way as when you tap it yourself: it saves, and Discord hears about it */
function doChanges(list){for(const c of list){
  if(c.add&&!state.habits.some(h=>h.id===c.add.id))state.habits.push(c.add);
  else if(c.habit&&state.habits.some(h=>h.id===c.habit)&&isDone(c.habit,today())!==c.done){const k=today(),l=new Set(state.done[k]||[]);c.done?l.add(c.habit):l.delete(c.habit);if(l.size)state.done[k]=[...l];else delete state.done[k]}}
  save();render()}
/* Under the chat: what she just did, with Undo for money */
function showNotes(notes=[],logged=[]){const box=$('#chatnote');box.replaceChildren(...notes.map(t=>{const s=document.createElement('span');s.textContent=t;return s}),
  ...logged.map(x=>{const b=document.createElement('button');b.type='button';b.textContent='Undo '+x.label;b.onclick=async()=>{b.disabled=true;
    try{const r=await fetch('/api/undo-money',{method:'POST',headers:JSON_TYPE,body:JSON.stringify({id:x.id})});if(!r.ok)throw new Error('http '+r.status);
      const last=talk.findLast(m=>m.logged?.includes(x.id));if(last){last.notes=[...last.notes,'↩️ Removed '+x.label];keepTalk()}box.replaceChildren('↩️ Removed '+x.label+' from your money tracker')}
    catch(e){b.disabled=false;b.textContent='Couldn\'t undo, try again'}};return b}))}
const keepTalk=()=>{try{sessionStorage.setItem(LS+'-talk',JSON.stringify(talk))}catch(e){}};
$('#chathist').onclick=()=>showHistory($('#chatlog').hidden);
$('#chatf').onsubmit=async e=>{e.preventDefault();
  const box=$('#chatin'),send=$('#chatsend'),text=box.value.trim();if(!text||send.disabled)return;
  const mine={role:'user',content:text};
  /* If 3D Teto couldn't load there is no bubble, so her answers show in the history instead */
  const show=extra=>showHistory(!$('#chatlog').hidden||$('#teto').hidden,extra);
  send.disabled=true;box.value='';showNotes();tetoFace({thinking:true});show([mine]);
  try{
    /* A tick you just made has to reach the server first, so she sees it */
    if(pending){clearTimeout(saveT);await push()}
    const r=await askTeto(text);
    if(r.notes)r.notes=r.notes.map(n=>n.replace(/\*\*/g,''));
    if(r.mode?.start&&modes[r.mode.start]&&(!modes[r.mode.start].book||r.mode.title))r.notes=[...(r.notes||[]),lookOf(r.mode.start).icon+' Started '+modes[r.mode.start].name+' mode'];
    talk=[...talk,mine,{role:'assistant',content:r.reply,...(r.move?{move:r.move}:{}),...(r.notes?{notes:r.notes}:{}),...(r.logged?{logged:r.logged.map(x=>x.id)}:{})}].slice(-200);keepTalk();
    tetoFace({mood:r.mood,move:r.move||(r.mode?.start&&!session?lookOf(r.mode.start).start.move:undefined),zoom:r.zoom,text:r.reply});show();showNotes(r.notes,r.logged);
    if(r.changes)doChanges(r.changes);if(r.readings)setReadings(r.readings);
    if(r.mode?.start&&r.mode.title)startReading(r.mode.title,r.mode.chapter,true);else if(r.mode?.start)startMode(r.mode.start,r.mode.minutes,true);
    else if(r.mode?.stop){if(bookOn())toProof(true);else stopMode(true)}
  }catch(err){const sorry='I couldn\'t hear you. Check your connection and send it again.';
    box.value=box.value||text;tetoFace({mood:'worried',text:sorry});show([{role:'assistant',content:sorry}])}
  send.disabled=false;
  if(matchMedia('(hover:hover)').matches&&!document.activeElement?.closest('#v-modes'))box.focus()};

/* Notifications from the browser while the app is open, and install as an app */
function setupWeb(){
  const tools=$('#tools');tools.innerHTML='';
  const btn=(t,f,pri)=>{const b=document.createElement('button');if(pri)b.className='pri';b.textContent=t;b.onclick=f;tools.append(b);return b};
  if(window.Notification&&Notification.permission==='default'){const b=btn('Allow notifications',()=>Notification.requestPermission().then(()=>b.remove(),()=>{}),true)}
  btn('Test reminder',()=>{unlock();const h=sorted()[0];if(h)notify({...h,time:h.time||'now'})});
  btn('Send a test to Discord',async b=>{const el=b.currentTarget;el.disabled=true;
    try{const r=await fetch('/api/test-discord',{method:'POST'});if(r.status===401)askPass();const j=await r.json().catch(()=>({}));el.textContent=r.ok?'Sent. Check Discord':r.status===401?'Log in first, above':'Discord failed: '+(j.error||r.status)}catch(e){el.textContent='Failed'}setTimeout(()=>{el.disabled=false;el.textContent='Send a test to Discord'},4000)});
  Object.assign(btn('Log out',logout),{id:'logout',hidden:true});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
}

runTimer();showLeft();
route();
setInterval(tick,15000);setTimeout(tick,1500);
let lastDay=today();setInterval(()=>{if(today()!==lastDay){lastDay=today();render();updateBadge()}},60000);
setupWeb();
/* Before v1.7 the passcode itself was kept here: use it one last time, then forget it */
const oldPass=getJ(LS+'-pass','');try{localStorage.removeItem(LS+'-pass')}catch(e){}
if(oldPass)login(oldPass);else if(inside)pending?push().then(pull):pull();else askPass();
}

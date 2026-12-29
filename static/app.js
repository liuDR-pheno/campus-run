'use strict';
const host=document.querySelector('#app');
const out=document.querySelector('#notice');
const authStorage=window.CampusAndroid?localStorage:sessionStorage;
let token=authStorage.getItem('campus-token')||sessionStorage.getItem('campus-token'), me, view='home', draft, rule, run, timer, historyPage=1, noticeTimer;
const statuses={pending:'待认定',waiting:'待认定',counted:'已计入',rejected:'未计入'};
const dateTime=s=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const km=m=>(m/1000).toFixed(2);
const duration=s=>[Math.floor(s/60),Math.floor(s%60)].map(v=>String(v).padStart(2,'0')).join(':');
function newId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}
const runCacheKey=owner=>'campus-pending-'+owner;
function notify(s){out.textContent=s;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>out.textContent='',4200)}
function confirmAction(title,message,label){
 if(document.querySelector('#action-confirm'))return Promise.resolve(false);
 const previous=document.activeElement;
 const dialog=document.createElement('dialog');
 dialog.id='action-confirm';
 dialog.setAttribute('aria-labelledby','action-title');
 dialog.innerHTML=`<form method="dialog"><h2 id="action-title">${esc(title)}</h2><p>${esc(message)}</p><div class="row"><button value="cancel" autofocus>取消</button><button class="primary" value="accept">${esc(label)}</button></div></form>`;
 document.body.append(dialog);
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{
   const accepted=dialog.returnValue==='accept';
   dialog.remove();
   if(previous?.isConnected)previous.focus();
   resolve(accepted);
  },{once:true});
  dialog.showModal();
 });
}
let cachedHome=false;
const offlineReads=new Set(['/me','/progress','/rules']);
function offlineCacheKey(session,path){
 return 'campus-cache-'+session+path;
}
async function api(path,data,session=token){
 const headers=session?{Authorization:'Bearer '+session}:{};
 if(data!==undefined)headers['Content-Type']='application/json';
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),['/plan/ocr','/plan/assistant'].includes(path)?30000:12000);
 let r,payload;
 try {
  r=await fetch('/api'+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal});
  payload=await r.json();
  if(r.ok&&session===token&&session&&data===undefined&&offlineReads.has(path)){
   try {localStorage.setItem(offlineCacheKey(session,path),JSON.stringify(payload));}catch{}
  }
 } catch(error){
  if(session===token&&session&&data===undefined&&offlineReads.has(path)){
   try {
    const saved=localStorage.getItem(offlineCacheKey(session,path));
    if(saved){cachedHome=true;return JSON.parse(saved);}
   }catch{}
  }
  if(error.name==='AbortError')throw new Error(path==='/records'?'提交超时，记录仍在本机，可重试。':'服务响应超时，请重试。');
  throw error;
 } finally {clearTimeout(timeout);}

 if(!r.ok)throw Object.assign(new Error(payload.error),{status:r.status});
 return payload;
}
function renderHeader(title,sub='',nav=true){
 const items=me?.role==='admin'?{admin:'规则与复核'}:{home:'首页',history:'跑步历史',plan:'智能计划'};
 return `<header><div class="top"><span class="app-brand"><i aria-hidden="true"></i>中国矿业大学</span>${me?'<button class="quiet" onclick="act(signout)">退出</button>':''}</div><h1>${title}</h1>${sub?`<p class="page-subtitle">${esc(sub)}</p>`:''}</header>${nav?'<nav>'+Object.entries(items).map(([k,v])=>`<button class="${view===k?'active':''}" ${view===k?'aria-current="page"':''} onclick="go('${k}')">${v}</button>`).join('')+'</nav>':''}`;
}
function set(html,cls=''){if(cls!=='run-mode')clearInterval(runClock);destroyCampusMap();host.className=cls;host.innerHTML=html}
function login(){
 set(renderHeader('校园跑','',false)+`<section><h2>登录</h2>
  <form onsubmit="act(()=>accountForm(event, false))">
   <label>学号或账号<input name="id" autocomplete="username" autocapitalize="none" required></label>
   <label>密码<input name="password" type="password" autocomplete="current-password" required></label>
   <button class="primary">登录</button>
   <button class="quiet" type="button" onclick="register()">注册学生账号</button>
  </form>
 </section>`);
}
function register(){
 set(renderHeader('学生注册','',false)+`<section><form onsubmit="act(()=>accountForm(event, true))">
  <label>学号<input name="id" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="username" placeholder="8 位学号" required></label>
  <label>姓名<input name="name" autocomplete="name" maxlength="40" required></label>
  <label>入学年份<select name="grade" required><option value="">请选择</option><option>2024</option><option>2025</option><option>2026</option></select></label>
  <label>计分组别<select name="sex" required><option value="">请选择</option><option value="male">男生组</option><option value="female">女生组</option></select></label>
  <label>密码<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="至少 8 个字符" required></label>
  <label>确认密码<input name="confirmation" type="password" autocomplete="new-password" required></label>
  <button class="primary">注册并登录</button>
  <button class="quiet" type="button" onclick="login()">返回登录</button>
 </form></section>`);
}
async function accountForm(event, registering){
 event.preventDefault();
 const form=event.target;
 const button=form.querySelector('.primary');
 if(button.disabled)return;
 const {confirmation,...fields}=Object.fromEntries(new FormData(form));
 if(registering&&fields.password!==confirmation)throw new Error('两次输入的密码不一致');
 fields.id=fields.id.trim();
 button.disabled=true;
 try {
  const result=await api(registering?'/register':'/login',fields);
  token=result.token;
  authStorage.setItem('campus-token',token);
  await start();
 } finally {
  button.disabled=false;
 }
}
function signout(){
 const endingSession=token;
 finishLocationQuery('');
 const active=run||localRun();
 if(active?.gps&&nativeCapture()&&me){
  window.CampusAndroid.stopCapture(me.id,active.payload.id);
  if(run)syncNativeCapture(false);
 }
 stopPosition();
 clearInterval(timer);
 if(run&&me)saveRun(run);
 run=null;
 draft=null;
 resetPlanConversation();
 historyPage=1;
 token=null;
 me=null;
 authStorage.removeItem('campus-token');sessionStorage.removeItem('campus-token');
 if(endingSession)for(const path of offlineReads)localStorage.removeItem(offlineCacheKey(endingSession,path));
 login();
 if(endingSession)void api('/logout',{},endingSession).catch(()=>{});
}
async function act(fn){try{await fn()}catch(e){if(e.status===401&&token){resetPlanConversation();token=null;me=null;authStorage.removeItem('campus-token');sessionStorage.removeItem('campus-token');login()}notify(e.message==='Failed to fetch'?'服务暂时无法连接，待提交记录仍保存在此设备。':e.message)}}
async function start(){
 cachedHome=false;
 if(!token)return login();
 try {
  me=await api('/me');
  const pending=localRun();
  if(pending?.gps&&!pending.complete&&nativeCapture()&&
     ['running','gps-off'].includes(nativeCaptureState(pending)))return recover();
  await render(me.role==='admin'?'admin':'home');
 }catch(error){
  if(error.status===401)throw error;
  if(!me)login();
  else set(renderHeader('校园跑',me.name,false)+(me.role==='student'?pendingCard():'')+
   '<section><p>后端暂时无法连接。</p><button onclick="act(start)">重新连接</button></section>');
  notify('后端暂时无法连接。');
 }
}
function go(p){finishLocationQuery('');act(()=>render(p))}
async function render(p){
 view=p;
 if(me.role==='admin')return admin();
 if(!me.course){set(renderHeader('绑定课程',me.name,false)+`<section><p>${esc(me.availableCourse)}</p><button class="primary" onclick="act(bindCourse)">绑定本学期课程</button></section>`);return}
 if(p==='home')return home();
 if(p==='history')return showHistory();
 if(p==='plan')return plan();
}
async function bindCourse(){await api('/bind',{course:me.availableCourse});await start()}
function runSnapshot(owner){
 const key=runCacheKey(owner), android=window.CampusAndroid;
 if(typeof android?.readRunDraft!=='function')return localStorage.getItem(key);
 const snapshot=android.readRunDraft(owner);
 if(typeof snapshot==='string')return snapshot==='null'?null:snapshot;
 const legacy=localStorage.getItem(key);
 if(legacy!==null)writeRunSnapshot(owner,legacy);
 return legacy;
}
function writeRunSnapshot(owner,snapshot){
 const key=runCacheKey(owner), android=window.CampusAndroid;
 if(typeof android?.saveRunDraft!=='function'){
  localStorage.setItem(key,snapshot);
  return;
 }
 try {android.saveRunDraft(owner,snapshot);}
 catch {throw new Error('暂时无法保存跑步记录，请检查手机存储空间后重试。');}
 try {localStorage.removeItem(key);}catch{}
}
function removeRunSnapshot(owner,snapshot){
 if(snapshot===null)return;
 const android=window.CampusAndroid, key=runCacheKey(owner);
 if(typeof android?.clearRunDraft==='function')android.clearRunDraft(owner,snapshot);
 else if(localStorage.getItem(key)===snapshot)localStorage.removeItem(key);
}
function localRun(){
 if(!me)return null;
 const snapshot=runSnapshot(me.id);
 try {return JSON.parse(snapshot);}catch{return null;}
}
function pendingCard(){
 const snapshot=runSnapshot(me.id);
 if(snapshot===null)return '';
 let item;
 try {item=JSON.parse(snapshot);}catch{}
 if(!item||!item.payload){
  return '<section class="warm"><p>这条本地记录无法读取。</p><button onclick="discard()">清除损坏记录</button></section>';
 }
 const capturing=item.gps&&nativeCapture()&&['running','gps-off'].includes(nativeCaptureState(item));
 return `<section class="warm"><h2>${item.complete?'有一条待提交记录':capturing?'跑步记录进行中':'发现未结束的运动'}</h2><div class="row"><button onclick="act(recover)">${item.complete?'重试提交':capturing?'返回跑步':item.gps?'查看中断记录':'继续回放'}</button><button class="quiet" onclick="discard()">清除</button></div></section>`;
}
async function home(){
 let p,config;
 try {[p,config]=await Promise.all([api('/progress'),api('/rules')]);}
 catch(error){
  if(error.status===401||runSnapshot(me.id)===null)throw error;
  set(renderHeader('校园跑',me.name)+pendingCard()+'<p class="muted">服务暂时不可用。记录已保存在此设备。</p><button onclick="go(\'home\')">刷新</button>');
  return;
 }
 const week=Math.min(100,p.week/p.weekTarget*100);
 set(renderHeader('校园跑',me.name+'　'+me.course)+`
 ${cachedHome?'<section class="warm"><p>当前离线，显示上次同步的进度。</p><button onclick="act(start)">重新连接</button></section>':''}
 ${pendingCard()}
 <div class="home-grid">
  <section class="start-panel">
   <h2>准备跑步</h2>
   <label>跑区<select id="zone"><option value="a">速度跑 A 区</option><option value="b">距离跑 B 区</option></select></label>
   <p id="zone-target" class="muted"></p>
   <div class="stack"><button class="primary" onclick="act(beginGps)">开始 GPS 跑步</button><button class="secondary" onclick="locateOnce()">查询我的位置</button></div>
   <p id="gps-status" role="status"></p>
  </section>
  <section class="progress-panel">
   <h2>达标进度</h2>
   <div class="progress-week"><small>本周跑步</small><div class="number">${p.week}<span> / ${p.weekTarget} 次</span></div>
    <div class="bar" aria-hidden="true"><div style="width:${week}%"></div></div>
    <small>${p.week>=p.weekTarget?'已达成周目标':'还差 '+(p.weekTarget-p.week)+' 次'}</small>
   </div>
   <div class="progress-term"><div><small>学期进度</small><div class="bold">${p.total} / ${p.target} 次</div></div><button class="quiet" onclick="go('history')">查看历史</button></div>
  </section>
 </div>
 ${me.demo?'<button onclick="act(beginRun)">开始模拟跑步</button>':''}`,'home-page');
 const zone=document.querySelector('#zone');
 const updateTarget=()=>{
  document.querySelector('#zone-target').textContent=`计分跑至少 ${km(config[zone.value+'_'+me.sex])} 公里，需到访 1 个必经点和 2 个途经点。规则版本 ${config.version}。`;
 };
 zone.addEventListener('change',updateTarget);
 updateTarget();
}
function routeSamples(points,zone){
 const paths=points.map(p=>[...p]);
 const [lat,lon]=paths[0], a=zone==='a'?.008:.010;
 const vertices=[[lat,lon-a],...paths,[paths.at(-1)[0],lon+a],[lat,lon+a],[lat,lon]];
 const result=[];
 for(let j=1;j<vertices.length;j++)for(let k=0;k<12;k++){
  const r=k/12, p=vertices[j-1],q=vertices[j];result.push([p[0]+(q[0]-p[0])*r,p[1]+(q[1]-p[1])*r]);
 }
 result.push(vertices.at(-1));
 return result;
}
function distance(a,b){
 const rad=x=>x*Math.PI/180;
 const h=Math.sin(rad(a[0]-b[0])/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(rad(a[1]-b[1])/2)**2;
 return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}
// Confirm movement across two fixes before adding it to the route.
const RUN_MAX_GPS_ERROR=25;
function filterRunFix(state, lat, lon, time, accuracy, reset=false){
 if(!Number.isFinite(accuracy)||accuracy<=0||accuracy>RUN_MAX_GPS_ERROR)return null;
 const point=[lat,lon,time];
 if(reset||!state.anchor){
  state.anchor={point,accuracy};
  state.candidate=null;
  return point;
 }
 const anchor=state.anchor;
 const stationary=[anchor.point[0],anchor.point[1],time];
 const moved=distance(anchor.point,point);
 const uncertainty=Math.max(6,Math.min(32,(anchor.accuracy+accuracy)*.7));
 if(moved<uncertainty){
  state.candidate=null;
  return stationary;
 }
 const elapsed=(Date.parse(time)-Date.parse(anchor.point[2]))/1000;
 if(elapsed<=0||moved>elapsed*10+uncertainty){
  state.candidate=null;
  return stationary;
 }
 const candidate=state.candidate;
 state.candidate={point,accuracy};
 if(!candidate){state.confirming=1;return stationary;}
 const sinceCandidate=(Date.parse(time)-Date.parse(candidate.point[2]))/1000;
 if(sinceCandidate<=0||sinceCandidate>12)return stationary;
 const direction=distance(anchor.point,candidate.point);
 const separation=distance(candidate.point,point);
 // Reject reversals and isolated jumps rather than summing their path length.
 if(separation**2>=moved**2+direction**2||separation>sinceCandidate*10+uncertainty){state.confirming=1;return stationary;}
 if(Math.max(accuracy,anchor.accuracy)>15&&(state.confirming=(state.confirming||1)+1)<3)return stationary;
 state.anchor={point,accuracy};
 state.candidate=null;
 return point;
}
async function beginRun(){
 if(runSnapshot(me.id)!==null)throw new Error('请先处理已有记录');
 rule=await api('/rules');
 const zone=document.querySelector('#zone').value;
 const id=newId();
 const assigned=rule.pointPools?await api('/run/start',{id,zone}):null;
 const config=assigned?.points||rule[zone+'_points'];
 const coords=routeSamples(config,zone), base=new Date(me.clock).getTime();
 run={index:1,complete:false,sim:coords.map((p,i)=>[...p,new Date(base+i*1200000/(coords.length-1)).toISOString()]),
  assigned:!!assigned,limits:assigned?.limits||{distance:rule[zone+'_'+me.sex],minSeconds:0,maxSeconds:Infinity},config,radius:assigned?.radius||rule.radius,payload:{id,version:assigned?.version||rule.version,zone,mode:'score',cadence:155,paused:false,completed:true}};
 saveRun(run);play();
}
function saveRun(value){writeRunSnapshot(me.id,JSON.stringify(value))}
let runClock;
function play(){
 clearInterval(timer);
 clearInterval(runClock);
 if(run.restUntil&&Date.now()>=run.restUntil)return resumeRun();
 drawRun();
 runClock=setInterval(()=>{
  if(run?.restUntil&&Date.now()>=run.restUntil){resumeRun();return;}
  if(run?.gps&&nativeCapture())syncNativeCapture();
  updateRunClock();
 },1000);
 if(run.restUntil)return;
 if(run.gps){
  if(run.index<1000&&!run.captureInterrupted)startPosition();
  return;
 }
 timer=setInterval(()=>{
  if(run.index<run.sim.length)run.index++;
  saveRun(run);drawRun();
  if(run.index===run.sim.length)clearInterval(timer);
 },110);
}
function elapsedRun(){
 const activeSince=run.activeSince;
 return (run.activeMs||0)+(activeSince?Math.max(0,Date.now()-activeSince):0);
}
function runSpeed(points){
 if(run.restUntil||points.length<2)return null;
 const last=Date.parse(points.at(-1)[2]);
 if(run.gps&&Date.now()-last>10000)return null;
 let start=points.length-1,meters=0;
 while(start>0&&(!run.gps||Date.parse(points[start-1][2])>=last-12000)&&!(run.breaks||[]).includes(start)){
  meters+=distance(points[start-1],points[start]);start--;
  if(!run.gps)break;
 }
 const seconds=(last-Date.parse(points[start][2]))/1000;
 return seconds>0?meters/seconds*3.6:null;
}
function updateRunClock(){
 const display=document.querySelector('#run-duration');
 if(!run||run.complete||!display){clearInterval(runClock);return;}
 const points=run.sim.slice(0,run.index);
 display.textContent=duration(Math.floor(run.gps?elapsedRun()/1000:runMetrics(points).secs));
 const speed=runSpeed(points);
 document.querySelector('#run-speed').textContent=speed===null?'—':speed.toFixed(1);
 const rest=document.querySelector('#run-rest');
 rest.textContent=run.restUntil?`休息剩余 ${duration(Math.ceil((run.restUntil-Date.now())/1000))}`:'';
 const pause=document.querySelector('#run-pause');
 pause.textContent=run.restUntil?'继续跑步':'暂停休息';
 pause.disabled=points.length===0;
}
async function pauseRun(){
 if(run?.restUntil){resumeRun();return;}
 const active=run;
 if(!active||!await confirmAction('暂停休息','可以休息最多 2 分钟。按当前规则，暂停过的记录不计分。','开始休息'))return;
 if(run!==active||run.complete)return;
 if(run.gps&&nativeCapture()){
  window.CampusAndroid.pauseCapture(me.id,run.payload.id,120000);
  syncNativeCapture(false);
 }
 if(run.gps)run.activeMs=elapsedRun();
 run.activeSince=null;
 run.payload.paused=true;
 run.restUntil=Date.now()+120000;
 if(!run.gps||!nativeCapture())stopPosition();
 clearInterval(timer);
 saveRun(run);
 updateRunClock();
}
function resumeRun(){
 if(!run?.restUntil)return;
 run.restUntil=null;
 if(run.gps)run.breakOnNext=true;
 if(run.gps&&nativeCapture())window.CampusAndroid.pauseCapture(me.id,run.payload.id,0);
 saveRun(run);
 play();
}
function drawRun(){
 const points=run.sim.slice(0,run.index);
 if(!document.querySelector('#run-distance')){
  set(renderHeader('跑步中',run.gps?'真机定位':'模拟轨迹回放',false)+mapPanel()+`
   <div class="metric"><div><div id="run-distance" class="number">0.00</div><small>公里</small></div><div><div id="run-duration" class="bold">00:00</div><small>运动用时</small></div><div><div id="run-speed" class="bold">—</div><small>公里/小时</small></div></div>
   <p id="run-target"></p><p id="run-checks"></p><ul class="list" id="run-points"></ul><p id="run-rest" role="status"></p><div class="stack"><button id="run-pause" class="secondary" onclick="act(pauseRun)">暂停休息</button><button id="run-finish" class="primary" onclick="act(finishRun)">结束并提交</button><button onclick="exitRun()">返回首页</button></div>`,'run-mode');
 }
 showCampusMap(points,run.config,run.radius,true,run.assigned ? ['必经点','途经点 1','途经点 2'] : []);
 const checked=run.config.filter(cp=>points.some(p=>distance(cp,p)<=run.radius)).length;
 const {meters,secs}=runMetrics(points);
 const target=document.querySelector('#run-target');
 if(run.limits)target.textContent=meters<run.limits.distance
   ? `距离目标 ${km(run.limits.distance)} 公里，还差 ${km(run.limits.distance-meters)} 公里`
   : `距离已达到 ${km(run.limits.distance)} 公里`;
 document.querySelector('#run-distance').textContent=km(meters);
 updateRunClock();
 document.querySelector('#run-checks').textContent=(points.length===0?'正在等待精确定位…':`已到访 ${checked} / ${run.config.length} 个考勤点`)
  +(run.captureInterrupted?' · 采集已中断，已保留定位':run.gpsOff?' · GPS 已关闭':run.locationGap?' · 存在定位缺口':'');
 if(run.assigned) document.querySelector('#run-points').innerHTML=run.config.map((cp,i)=>
  `<li><i class="checkpoint-dot ${i===0?'required':'via'}" aria-hidden="true"></i>${i===0?'必经点':'途经点 '+i} · ${points.some(p=>distance(cp,p)<=run.radius)?'已到访':'未到访'}</li>`).join('');
 document.querySelector('#run-finish').disabled=run.gps?run.index<2:run.index<run.sim.length;
}
function runMetrics(points){
 const meters=points.slice(1).reduce((sum,p,i)=>{
  const previous=points[i];
  return sum+(run.gps&&((run.breaks||[]).includes(i+1)||Date.parse(p[2])-Date.parse(previous[2])>30000)?0:distance(previous,p));
 },0);
 const secs=points.length>1?(Date.parse(points.at(-1)[2])-Date.parse(points[0][2]))/1000:0;
 return {meters,secs};
}
async function exitRun(){
 if(run.index>=2){act(finishRun);return;}
 if(!await confirmAction('结束运动','尚未取得足够定位点。结束本次运动并返回首页？','结束运动'))return;
 if(run.gps&&nativeCapture())window.CampusAndroid.clearCapture(me.id,run.payload.id);
 stopPosition();clearInterval(timer);removeRunSnapshot(me.id,runSnapshot(me.id));run=null;go('home');
}
async function discard(){
 const owner=me.id, snapshot=runSnapshot(owner), pending=localRun();
 if(await confirmAction('清除本地记录','清除后将无法重试提交这条记录。','确认清除')){
  if(me?.id!==owner||runSnapshot(owner)!==snapshot)return;
  removeRunSnapshot(owner,snapshot);
  if(pending?.gps&&nativeCapture())window.CampusAndroid.clearCapture(owner,pending.payload.id);
  go('home');
 }
}
function recover(){
 run=localRun();
 if(!run)return;
 if(run.complete)return submitRun();
 if(!run.gps)return play();
 if(nativeCapture()){
  syncNativeCapture(false);
  if(['running','gps-off'].includes(nativeCaptureState(run))||run.index>=1000)return play();
 }
 if(run.index<2)return exitRun();
 return finishRun(true);
}
async function finishRun(interrupted=false){
 if(run.gps&&nativeCapture())syncNativeCapture();
 interrupted=interrupted||!!run.captureInterrupted||!!run.gpsOff;
 const points=run.sim.slice(0,run.index);
 if(points.length<2)return;
 const {meters,secs}=runMetrics(points);
 const issues=[];
 if(interrupted)issues.push('定位已中断，本次按未完成记录保存');
 if(run.payload.paused)issues.push('本次使用了暂停');
 if(run.limits){
  if(meters<run.limits.distance)issues.push(`距离还差 ${km(run.limits.distance-meters)} 公里`);
  if(secs<run.limits.minSeconds)issues.push(`最低用时还差 ${duration(Math.ceil(run.limits.minSeconds-secs))}`);
  if(secs>run.limits.maxSeconds)issues.push('已超过该跑区最长用时');
 }
 const missing=run.config.filter(cp=>!points.some(p=>distance(cp,p)<=run.radius)).length;
 if(missing)issues.push(`还有 ${missing} 个考勤点未到访`);
 const message=issues.length
  ? issues.join('。')+'。现在结束可保存记录，但本次不会计入。确定结束？'
  : '确定结束并保存本次跑步？计分结果以系统认定为准。';
 const active=run;
 if(!await confirmAction('结束跑步',message,'结束并保存')){if(interrupted)run=null;return;}
 if(run!==active||run.complete)return;
 if(run.gps&&nativeCapture()){
  window.CampusAndroid.stopCapture(me.id,run.payload.id);
  syncNativeCapture(false,true);
 }
 const finalPoints=run.sim.slice(0,run.index);
 const finalMetrics=runMetrics(finalPoints);
 const clearlyIncomplete=interrupted||(run.limits&&finalMetrics.meters<run.limits.distance);
 const payload={...run.payload,points:finalPoints,completed:!clearlyIncomplete};
 if(run.gps){
  payload.gpsCapture=true;
  if(run.breaks?.length)payload.pauseBreaks=run.breaks;
  payload.cadence=run.steps>=0&&finalMetrics.secs>0?Math.round(run.steps/(finalMetrics.secs/60)):null;
 }
 const completed={...run,complete:true,payload};
 saveRun(completed);
 run=completed;
 stopPosition();clearInterval(timer);
 if(run.gps&&nativeCapture())window.CampusAndroid.clearCapture(me.id,run.payload.id);
 return submitRun();
}
async function submitRun(){
 const submitting=run, session=token, owner=me.id, snapshot=JSON.stringify(run);
 let r;
 try {r=await api('/records',submitting.payload,session);}
 catch(error){if(token===session){run=null;go('home');throw error;}return;}
 removeRunSnapshot(owner,snapshot);
 if(token!==session||run!==submitting)return;
 run=null;
 set(renderHeader('跑步已提交','查看记录保存状态',false)+`<section class="receipt"><h2>${r.status==='pending'?'已保存，待认定':statuses[r.status]}</h2><p>${esc(r.reason||"记录已保存，可在跑步历史查看结果。")}</p></section>
 <section class="row"><div><small>距离</small><div class="bold">${km(r.distance)} km</div></div><div><small>用时</small><div class="bold">${duration(r.duration)}</div></div></section>
 <div class="stack"><button class="primary" onclick="go('history')">查看跑步历史</button><button onclick="go('home')">返回首页</button></div>`);
}
async function showHistory(){
 const items=await api('/records?page='+historyPage);
 set(renderHeader('跑步历史','认定结果由系统按规则更新')+`<section><ul class="list">${items.map(r=>`<li><div class="row"><strong>${km(r.distance)} km　${duration(r.duration)}</strong><span class="chip">${statuses[r.status]}</span></div><small>${dateTime(r.ended)} · ${esc(r.reason)}</small><button class="quiet" data-id="${esc(r.id)}" onclick="act(()=>detail(this.dataset.id))">详情</button></li>`).join('')||'<li>暂无记录</li>'}</ul></section>
 <div class="row"><button ${historyPage<=1?'disabled':''} onclick="historyPage--;go('history')">上一页</button><button onclick="go('history')">刷新</button><button ${items.length<20?'disabled':''} onclick="historyPage++;go('history')">下一页</button></div>`);
}
async function detail(id){
 const r=await api('/records/'+encodeURIComponent(id));
 set(renderHeader('跑步详情',dateTime(r.ended),false)+mapPanel()+`<section><h2>${statuses[r.status]}</h2><p>${esc(r.reason)}</p><small>规则版本 ${r.version} · 认定修订 ${r.revision}</small></section><button onclick="go('history')">返回历史</button>`);
 showCampusMap(r.facts.points,r.checkpoints,r.radius,false,r.facts.assignedPoints ? ['必经点','途经点 1','途经点 2'] : []);
}
let planMessages=[], planQuestion=null;
function resetPlanConversation(){
 draft=null;
 planMessages=[];
 planQuestion=null;
}
async function plan(){
 const session=token;
 const [p,saved]=await Promise.all([api('/progress'),api('/plan')]);
 if(session!==token||view!=='plan')return;
 set(renderHeader('智能计划','')+`<section><small>学期已计入 ${p.total} / ${p.target} 次 · 本周 ${p.week} / ${p.weekTarget} 次</small></section>
 <section class="schedule-composer"><h2>告诉我你的日程，我来帮你规划。</h2>
 <div id="plan-messages" class="plan-messages" aria-label="计划对话"></div>
 <div id="plan-reply" role="status"></div><div id="plan-choices" class="plan-choices"></div>
 <form onsubmit="act(()=>generate(event))"><label class="schedule-input"><textarea name="schedule" aria-label="你的日程" maxlength="3000" placeholder="周三下午有课，周五晚上有空…"></textarea></label>
 <div class="schedule-actions"><label class="schedule-upload">上传课表<input type="file" aria-label="上传课表" accept="image/jpeg,image/png,image/webp" onchange="act(()=>readScheduleImage(this))"></label><button class="primary">发送</button></div>
 </form></section>
 <div id="plan-preview"></div>
 <details id="manual-plan"><summary>手动调整</summary><form onsubmit="act(()=>manualAdjustment(event))">
 <label>不能跑的日期<input name="blocked" type="date"></label><label>有空的日期<input name="day" type="date"></label>
 <label>空闲开始<input name="from" type="time"></label><label>空闲结束<input name="to" type="time"></label>
 <button>预览调整</button></form></details>
 <section><h2>当前计划</h2>${saved.items.length?showSlots(saved.items,saved.reasons):'<p class="muted">还没有生效计划。</p>'}</section>`);
 renderPlanConversation();
 showPlanDraft();
 if(saved.items.length&&!draft)void hydrateRunWeather();
}
function renderPlanConversation(){
 document.querySelector('#plan-messages').innerHTML=planMessages.map(message=>
  `<p class="plan-message ${message.user?'plan-message-user':''}">${esc(message.text)}</p>`).join('');
 document.querySelector('#plan-choices').replaceChildren(...(planQuestion?.options||[]).map(value=>{
  const button=document.createElement('button');
  button.type='button';
  button.className='quiet';
  button.textContent=value;
  button.onclick=()=>{
   const form=document.querySelector('.schedule-composer form');
   form.elements.schedule.value=value;
   form.requestSubmit();
  };
  return button;
 }));
}
function showSlots(items,reasons){
 if(!items.length)return '<p class="muted">暂无安排。</p>';
 return '<ul class="list scroll">'+items.map(slot=>`<li><strong>${dateTime(slot)}</strong>
  ${reasons?`<p class="slot-reason">${esc(reasons[slot]||'')} </p><small class="slot-weather" data-run-weather="${esc(slot)}">正在查询南湖校区天气…</small>`:''}</li>`).join('')+'</ul>';
}
function runningWeather(hours,slot){
 const minute=Number(slot.slice(14,16));
 const next=new Date(Date.parse(slot)+3600000);
 const nextHour=new Date(next.getTime()+8*3600000).toISOString().slice(0,13)+':00';
 const keys=[slot.slice(0,13)+':00'];
 if(minute+50>60)keys.push(nextHour);
 const samples=keys.map(key=>hours[key]);
 if(samples.some(sample=>!sample))return '该时段暂无完整预报，临跑前再查看天气。';
 const start=samples[0];
 const rain=Math.round(Math.max(...samples.map(sample=>sample.rain)));
 let advice='先热身，按舒服的节奏跑。';
 if(samples.some(sample=>sample.code>=95))advice='预报有雷暴，建议改天跑。';
 else if(samples.some(sample=>sample.code>=71&&sample.code<=77))advice='预报有雪，路面可能湿滑，建议改期。';
 else if(rain>=60||samples.some(sample=>sample.code>=51))advice='可能下雨，避开积水路段，雨势明显时改期。';
 else if(start.temperature<=5)advice='气温较低，先走几分钟热身，出门可加一层轻便外套。';
 else if(start.temperature>=30)advice='气温偏高，可以改到更凉快的时段，随身带水。';
 return `约 ${Math.round(start.temperature)}°C · 降水概率 ${rain}%。${advice}`;
}
async function hydrateRunWeather(){
 const targets=[...document.querySelectorAll('[data-run-weather]')];
 if(!targets.length)return;
 try{
  const forecast=await api('/plan/weather');
  for(const target of targets)if(target.isConnected){
   target.textContent=forecast.status==='available'?runningWeather(forecast.hours,target.dataset.runWeather):'暂时无法获取南湖校区预报。';
  }
 }catch{
  for(const target of targets)if(target.isConnected)target.textContent='暂时无法获取南湖校区预报。';
 }
}
async function readScheduleImage(input){
 const file=input.files[0];
 if(!file||input.form.dataset.busy)return;
 await sendSchedule(input.form,input.form.elements.schedule.value.trim(),file);
 input.value='';
}
async function encodeScheduleImage(file){
 const bitmap=await createImageBitmap(file);
 try {
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [.86,.72,.58,.44]){
   const image=canvas.toDataURL('image/jpeg',quality).split(',')[1];
   if(image.length<=230000)return image;
  }
  throw new Error('图片内容较多，请裁剪课表后重试。');
 } finally {bitmap.close();}
}
async function generate(event){
 event.preventDefault();
 const form=event.target;
 const message=form.elements.schedule.value.trim();
 if(message&&!form.dataset.busy)await sendSchedule(form,message);
}
async function sendSchedule(form,message,file){
 const reply=document.querySelector('#plan-reply');
 const session=token;
 const request={message,draft:draft?.id};
 if(!file&&planQuestion?.resume){
  request.message=planQuestion.message;
  request.source=message;
 }
 form.dataset.busy='true';
 const buttons=[...form.querySelectorAll('button,input,textarea'),...document.querySelectorAll('#plan-choices button,#plan-preview button')];
 buttons.forEach(button=>button.disabled=true);
 reply.textContent=file?'正在读取课表…':'正在找合适的时间…';
 try {
  if(file)request.image=await encodeScheduleImage(file);
  const result=await api('/plan/assistant',request,session);
  if(session!==token||!form.isConnected)return;
  form.elements.schedule.value='';
  const sent=file?(message?'课表 · '+message:'上传了课表'):message;
  planMessages=[...planMessages,{user:true,text:sent}].slice(-6);
  planQuestion=null;
  reply.textContent='';
  if(result.status==='draft'){
   draft=result;
   form.elements.schedule.placeholder='想调整？比如：周五不行，换周六';
  }else{
   planMessages=[...planMessages,{text:result.message||result.reason}].slice(-6);
   if(result.status==='clarify')planQuestion={...result,message:request.message};
  }
  renderPlanConversation();
  if(result.status==='draft')showPlanDraft();
 }catch(error){
  if(!form.isConnected)return;
  if(error.status===401)throw error;
  if(error.status===409&&draft){
   draft=null;
   planQuestion=null;
   showPlanDraft();
   renderPlanConversation();
  }
  reply.textContent=error.message;
 }finally{
  delete form.dataset.busy;
  buttons.forEach(button=>button.disabled=false);
 }
}
async function manualAdjustment(e){
 e.preventDefault();
 const {blocked,day,from,to}=Object.fromEntries(new FormData(e.target));
 const reply=document.querySelector('#plan-reply');
 if((day||from||to)&&!(day&&from&&to&&from<to)){
  reply.textContent='请填写空闲日期和完整的起止时间。';return;
 }
 if(!blocked&&!day){reply.textContent='请填写不能跑的日期或有空的时间。';return;}
 try {
  const result=await api('/plan/draft',{adjustment:true,blocked:blocked?[blocked]:[],schedule:day?day+' '+from+'–'+to+' 有空':''});
  if(result.status==='unreachable'){reply.textContent=result.reason;return;}
  draft=result;
  showPlanDraft();
 }catch(error){reply.textContent=error.message;}
}
function showPlanDraft(){
 const preview=document.querySelector('#plan-preview');
 if(!preview)return;
 if(!draft){preview.replaceChildren();return;}
 const removed=draft.previous.filter(v=>!draft.items.includes(v));
 const added=draft.items.filter(v=>!draft.previous.includes(v));
 preview.innerHTML=`<section class="warm plan-draft"><h2>计划预览</h2>
 <p>拟安排 ${draft.items.length} 次 · 确认后生效</p>${draft.note?`<p class="muted">${esc(draft.note)}</p>`:''}
 ${draft.adjustment?`<h3>调整明细</h3>${removed.length?'<p>移除 '+removed.map(dateTime).map(esc).join('、')+'</p>':''}
 ${added.length?'<p>新增 '+added.map(dateTime).map(esc).join('、')+'</p>':''}`:''}
 ${showSlots(draft.items,draft.reasons||{})}
 <div class="row"><button class="primary" onclick="act(savePlan)">确认保存</button><button onclick="act(cancelPlan)">取消</button></div></section>`;
 void hydrateRunWeather();
}
async function finishPlan(action){
 const form=document.querySelector('.schedule-composer form');
 if(!draft||!form||form.dataset.busy)return;
 form.dataset.busy='true';
 const controls=[...form.elements,...document.querySelectorAll('#plan-preview button,#plan-choices button')];
 controls.forEach(control=>control.disabled=true);
 try {
  await api('/plan/'+action,{id:draft.id});
  if(!form.isConnected)return;
  resetPlanConversation();
  if(action==='confirm')notify('计划已保存');
  showPlanDraft();
  await render('plan');
 }finally{
  delete form.dataset.busy;
  controls.forEach(control=>control.disabled=false);
 }
}
function savePlan(){return finishPlan('confirm')}
function cancelPlan(){return finishPlan('cancel')}
let adminFilter={}, adminPage=1;
function searchAdmin(e){e.preventDefault();adminFilter=Object.fromEntries(new FormData(e.target));adminPage=1;go('admin');}
async function admin(){
 const [r,items]=await Promise.all([api('/admin/rules'),api('/admin/records?'+new URLSearchParams({...adminFilter,page:adminPage}))]);
 const json={...r};delete json.version;
 set(renderHeader('运营管理',me.name)+`<section><div class="row"><h2>跑步规则</h2><span class="chip">版本 ${r.version}</span></div>
 <form onsubmit="act(()=>publish(event,${r.version}))"><details><summary>编辑距离、年级目标与考勤点</summary><label>地图选点<select name="mapZone"><option value="a">速度跑 A 区</option><option value="b">距离跑 B 区</option></select></label><button type="button" onclick="act(()=>editCheckpoints(this.form))">打开选点地图</button><label>点位类型<select name="pointKind"><option value="required">必经点池</option><option value="via">途经点池</option></select></label><div id="point-picker"></div><label>规则配置<textarea name="config" rows="12" required>${esc(JSON.stringify(json,null,2))}</textarea></label><button class="primary">发布新版本</button></details></form>
 <form onsubmit="act(()=>oldRule(event))"><div class="row"><label>历史版本<input type="number" min="1" name="version" required></label><button>查询</button></div></form><pre id="oldRule"></pre></section>
 <section><h2>校园跑记录</h2><form onsubmit="searchAdmin(event)"><div class="row">
 <label>学号<input name="student" value="${esc(adminFilter.student)}" placeholder="按学号查询"></label>
 <label>姓名<input name="name" value="${esc(adminFilter.name)}" placeholder="按姓名查询"></label>
 <label>日期<input name="day" type="date" value="${esc(adminFilter.day)}"></label>
 <label>状态<select name="status">${Object.entries({'':'全部',...statuses}).filter(([key])=>key!=='waiting').map(([value,label])=>`<option value="${value}" ${adminFilter.status===value?'selected':''}>${label}</option>`).join('')}</select></label>
 <button>查询</button></div></form>
 <ul class="list">${items.map(r=>`<li><div class="row"><strong>${esc(r.uid)} · ${km(r.distance)} km</strong><span class="chip">${statuses[r.status]}</span></div>
 <small>${dateTime(r.ended)} · ${esc(r.reason)} · 规则 ${r.version}</small><details><summary>发起复核</summary>
 <form data-student="${esc(r.uid)}" data-record="${esc(r.id)}" data-revision="${r.revision}" onsubmit="act(()=>review(event))"><label>决定<select name="action"><option value="valid">复核通过</option><option value="invalid">复核不通过</option><option value="cheat">校方核实作弊 · 清零</option></select></label><label>理由<input name="reason" maxlength="500" required></label><button>提交复核决定</button></form></details></li>`).join('')||'<li>暂无记录</li>'}</ul>
 <div class="row"><button ${adminPage<=1?'disabled':''} onclick="adminPage--;go('admin')">上一页</button><button ${items.length<20?'disabled':''} onclick="adminPage++;go('admin')">下一页</button></div></section>
 <section><h2>操作审计</h2><button onclick="act(audits)">查看最近操作</button><ul class="list" id="audit"></ul></section>`,'admin');
}
async function oldRule(e){e.preventDefault();const version=new FormData(e.target).get('version');document.querySelector('#oldRule').textContent=JSON.stringify(await api('/admin/rules?version='+encodeURIComponent(version)),null,2)}
async function publish(e,version){e.preventDefault();const data=JSON.parse(new FormData(e.target).get('config'));const r=await api('/admin/rules',{...data,version});notify('已发布规则版本 '+r.version);await admin()}
async function review(e){
 e.preventDefault();const f=e.target, fd=new FormData(f);
 if(fd.get('action')==='cheat'&&!await confirmAction('确认清零','确认校方已核实作弊，并清零该学生本学期次数？','确认清零'))return;
 f.dataset.key||=newId();
 await api('/admin/review',{id:f.dataset.key,student:f.dataset.student,record:f.dataset.record,revision:Number(f.dataset.revision),action:fd.get('action'),reason:fd.get('reason')});
 notify('复核已生效');await admin();
}
async function audits(){const list=await api('/admin/audit');document.querySelector('#audit').innerHTML=list.map(r=>'<li>'+esc(r.actor)+' · '+esc(r.action)+' · '+dateTime(r.created)+'<pre>'+esc(r.detail)+'</pre></li>').join('')||'<li>暂无操作</li>'}
let browserWatch;
function nativeCapture(){return typeof window.CampusAndroid?.startCapture==='function'}
function nativeCaptureState(item){return window.CampusAndroid.captureState(me.id,item.payload.id)}
function syncNativeCapture(redraw=true,stopping=false){
 if(!me||!run?.gps||run.complete||!nativeCapture())return;
 const previousIndex=run.index, previousInterrupted=run.captureInterrupted, previousGpsOff=run.gpsOff;
 const previousConnected=run.captureConnected;
 if(!run.restUntil){
  const previous=run.sim.at(-1);
  const after=previous?Date.parse(previous[2]):0;
  const samples=JSON.parse(window.CampusAndroid.captureSamples(me.id,run.payload.id,after));
  for(const [millis,lat,lon,steps,accuracy] of samples){
   acceptRunFix(Number(lat),Number(lon),new Date(millis).toISOString(),steps,Number(accuracy),true);
  }
 }
 if(!stopping){
  const state=nativeCaptureState(run);
  run.gpsOff=state==='gps-off';
  if(state==='running'||run.gpsOff)run.captureConnected=true;
  if(run.index<1000&&(state==='error'||state==='stopped'&&run.captureConnected))run.captureInterrupted=true;
 }
 if(run.index!==previousIndex||previousInterrupted!==run.captureInterrupted||
    previousGpsOff!==run.gpsOff||previousConnected!==run.captureConnected){
  saveRun(run);
  if(redraw)drawRun();
  if(run.index===1000&&previousIndex<1000)notify('已达到记录的 1000 点上限，请结束并保存。');
 }
}
window.campusCaptureChanged=()=>act(()=>syncNativeCapture());
function startPosition() {
 if(!locationQueryTimer&&run?.gps&&nativeCapture()){
  window.CampusAndroid.startCapture(me.id,run.payload.id);
  return;
 }
 if(window.CampusAndroid){window.CampusAndroid.startRun();return;}
 if(browserWatch!==undefined)return;
 if(!window.isSecureContext||!navigator.geolocation){
  window.campusGpsError('浏览器定位需要 HTTPS 或本机地址。');return;
 }
 browserWatch=navigator.geolocation.watchPosition(({coords,timestamp})=>{
  if(!locationQueryTimer&&coords.accuracy>RUN_MAX_GPS_ERROR){
   const label=document.querySelector('#run-checks');
   if(label)label.textContent=`当前定位误差约 ${Math.round(coords.accuracy)} 米。跑步记录需在 25 米以内。`;
   return;
  }
  if(run?.gps&&run.index&&timestamp-Date.parse(run.sim.at(-1)[2])<3000)return;
  window.campusGpsPoint(coords.latitude,coords.longitude,new Date(timestamp).toISOString(),-1,coords.accuracy);
 },error=>window.campusGpsError({1:'位置权限被拒绝。请在浏览器站点设置和系统定位设置中允许访问。',2:'设备未提供位置。请打开系统定位和 Wi-Fi，再试一次。',3:'定位超时。请确认系统定位已开启，或换到开阔处重试。'}[error.code]||'暂时无法取得位置。'),
 {enableHighAccuracy:!locationQueryTimer,maximumAge:locationQueryTimer?30000:0,timeout:20000});
}
function stopPosition() {
 window.CampusAndroid?.stopRun();
 if(browserWatch!==undefined){
  navigator.geolocation.clearWatch(browserWatch);
  browserWatch=undefined;
 }
}
let locationQueryTimer;
function finishLocationQuery(message) {
 if(!locationQueryTimer)return;
 clearTimeout(locationQueryTimer);
 locationQueryTimer=null;
 stopPosition();
 const status=document.querySelector('#gps-status');
 if(status)status.textContent=message;
}
function locationAvailable() {
 if(window.CampusAndroid||window.isSecureContext&&navigator.geolocation)return true;
 const message='此浏览窗口未开放定位。请在 Chrome 或 Safari 中打开 http://127.0.0.1:8765 ，并允许位置访问。';
 document.querySelector('#gps-status').textContent=message;
 return false;
}
async function describeLocationTimeout(){
 const status=document.querySelector('#gps-status');
 if(!status)return;
 let permission;
 try {permission=(await navigator.permissions?.query({name:'geolocation'}))?.state;}catch{}
 if(!status.isConnected||!status.textContent.includes('超时'))return;
 if(permission==='granted')status.textContent='浏览器已获定位权限，但设备未返回位置。请检查 Mac 的定位服务与 Wi-Fi。';
 else if(permission==='denied')status.textContent='浏览器已拒绝位置权限，请在站点设置中改为允许。';
}
function locateOnce() {
 if(!locationAvailable())return;
 if(locationQueryTimer||run)return;
 document.querySelector('#gps-status').textContent='正在查询位置…';
 locationQueryTimer=setTimeout(()=>{finishLocationQuery('查询超时，请检查系统定位和浏览器位置权限。');void describeLocationTimeout();},22000);
 startPosition();
}
let preparingGps=false;
async function beginGps(){
 if(preparingGps||!locationAvailable())return;
 if(runSnapshot(me.id)!==null)throw new Error('请先处理已有记录');
 finishLocationQuery('正在分配本次点位…');
 preparingGps=true;
 try {
  const id=newId(),zone=document.querySelector('#zone').value;
  const assigned=await api('/run/start',{id,zone});
  run={index:0,complete:false,gps:true,assigned:true,sim:[],steps:-1,config:assigned.points,radius:assigned.radius,limits:assigned.limits,
   payload:{id,version:assigned.version,zone,mode:'score',cadence:null,paused:false,completed:true}};
  saveRun(run);play();
 } finally {preparingGps=false;}
}
window.campusGpsPoint=(lat,lon,time,steps,accuracy)=>{
 if(locationQueryTimer){
  finishLocationQuery(`纬度 ${lat.toFixed(6)}，经度 ${lon.toFixed(6)}${Number.isFinite(accuracy)?`，定位精度约 ${Math.round(accuracy)} 米`:''}。${accuracy>RUN_MAX_GPS_ERROR?" 当前位置可供查看，精度暂不足以记录跑步。":""}`);
  return;
 }
 if(!acceptRunFix(lat,lon,time,steps,accuracy,false))return;
 saveRun(run);drawRun();
 if(run.index===1000){stopPosition();notify('已达到记录的 1000 点上限，请结束并保存。')}
};
function acceptRunFix(lat,lon,time,steps,accuracy,replayed){
 if(!run?.gps||run.complete||run.restUntil||run.index>=1000)return false;
 if(run.index&&Date.parse(time)<=Date.parse(run.sim.at(-1)[2]))return;
 if(!replayed&&Math.abs(Date.now()-Date.parse(time))>15000)return false;
 const gap=run.index&&Date.parse(time)-Date.parse(run.sim.at(-1)[2])>30000&&!run.breakOnNext;
 run.gpsFilter??={};
 const point=filterRunFix(run.gpsFilter,lat,lon,time,accuracy,run.breakOnNext||gap);
 if(!point){
  const status=document.querySelector('#run-checks');
  if(status)status.textContent=Number.isFinite(accuracy)?`当前位置误差约 ${Math.round(accuracy)} 米，超过 25 米，暂不累计距离。`:'尚未获得 GPS 精度，暂不累计距离。';
  return false;
 }
 if(gap)run.locationGap=true;
 if(!run.activeSince)run.activeSince=Date.parse(time);
 if(run.breakOnNext){(run.breaks??=[]).push(run.index);run.breakOnNext=false;}
 run.sim.push(point);run.index=run.sim.length;run.steps=steps;
 return true;
}
window.campusGpsError=message=>{
 stopPosition();
 if(locationQueryTimer){finishLocationQuery(message);if(message.includes('超时'))void describeLocationTimeout();return;}
 notify(message);
 if(run?.gps){if(run.index===0)removeRunSnapshot(me.id,runSnapshot(me.id));run=null;go('home');}
};
window.addEventListener('beforeunload',event=>{
 if(run?.gps&&!run.complete&&run.index>0){event.preventDefault();event.returnValue='';}
});
window.campusGpsPaused=()=>{if(run?.gps&&!run.complete&&!run.restUntil){run.payload.paused=run.index>0;saveRun(run);notify('定位已中断。回到首页可结束并保存未完成记录。');run=null;go('home')}};
act(start);

function editCheckpoints(form) {
 const read=()=>JSON.parse(form.elements.config.value);
 const zone=()=>form.elements.mapZone.value;
 const kind=()=>form.elements.pointKind.value;
 const pools=cfg=>cfg.pointPools??={a:{required:[],via:[]},b:{required:[],via:[]}};
 const picker=document.querySelector('#point-picker');
 destroyCampusMap();
 picker.innerHTML=mapPanel()+'<p id="point-action">点击地图添加演示点或实测点。</p><button type="button" id="undo-checkpoint">删除当前类型最后一点</button><ul id="point-list" class="list"></ul>';
 const redraw=()=>{
  const cfg=read();
  const pool=pools(cfg)[zone()];
  showCampusMap([],[...pool.required,...pool.via],Number(cfg.radius)||35,false,[...pool.required.map(()=> '必经点候选'),...pool.via.map(()=> '途经点候选')]);
  const list=document.querySelector('#point-list');
  list.replaceChildren(...pool[kind()].map((point,i)=>{
   const row=document.createElement('li');
   row.className='row';
   const coordinate=document.createElement('span');
   coordinate.textContent=point.join('，');
   const remove=document.createElement('button');
   remove.type='button';
   remove.textContent='移除';
   remove.setAttribute('aria-label','移除点 '+(i+1));
   remove.onclick=()=>change(points=>points.splice(i,1));
   row.append(coordinate,remove);
   return row;
  }));
  document.querySelector('#point-action').textContent=`当前跑区有 ${pool.required.length} 个必经候选点和 ${pool.via.length} 个途经候选点。选定类型后点击地图添加。`;
 };
 const change=fn=>act(()=>{
  const cfg=read();
  fn(pools(cfg)[zone()][kind()]);
  form.elements.config.value=JSON.stringify(cfg,null,2);
  redraw();
 });
 redraw();
 campusMap?.map?.on('click',e=>{
  if(campusMap.map.getLayer('run-points')&&campusMap.map.queryRenderedFeatures(e.point,{layers:['run-points']}).length)return;
  change(points=>{
   if(points.length>=20)throw new Error('每个跑区最多配置 20 个考勤点');
   points.push([+e.lngLat.lat.toFixed(6),+e.lngLat.lng.toFixed(6)]);
  });
 });
 document.querySelector('#undo-checkpoint').onclick=()=>change(points=>points.pop());
 form.elements.mapZone.onchange=()=>act(redraw);
 form.elements.pointKind.onchange=()=>act(redraw);
}

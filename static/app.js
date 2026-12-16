'use strict';
const host=document.querySelector('#app');
const out=document.querySelector('#notice');
let token=sessionStorage.getItem('campus-token'), me, view='home', draft, rule, run, timer, historyPage=1, noticeTimer;
const statuses={pending:'待认定',waiting:'待认定',counted:'已计入',rejected:'未计入'};
const dateTime=s=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const km=m=>(m/1000).toFixed(2);
const duration=s=>[Math.floor(s/60),Math.floor(s%60)].map(v=>String(v).padStart(2,'0')).join(':');
function newId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}
const cacheKey=()=> 'campus-pending-'+me.id;
function notify(s){out.textContent=s;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>out.textContent='',4200)}
async function api(path,data){
 const headers=token?{Authorization:'Bearer '+token}:{};
 if(data!==undefined)headers['Content-Type']='application/json';
 const r=await fetch('/api'+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data)});
 const payload=await r.json();
 if(!r.ok)throw Object.assign(new Error(payload.error),{status:r.status});
 return payload;
}
function renderHeader(title,sub='',nav=true){
 const items=me?.role==='admin'?{admin:'规则与复核'}:{home:'首页',history:'跑步历史',plan:'智能计划'};
 return `<header><div class="top"><small>中国矿业大学</small>${me?'<button class="quiet" onclick="act(signout)">退出</button>':''}</div><h1>${title}</h1><small>${esc(sub)}</small></header>${nav?'<nav>'+Object.entries(items).map(([k,v])=>`<button class="${view===k?'active':''}" onclick="go('${k}')">${v}</button>`).join('')+'</nav>':''}`;
}
function set(html,cls=''){destroyCampusMap();host.className=cls;host.innerHTML=html}
function login(){
 set(renderHeader('校园跑','本机联调环境',false)+`<section><h2>登录</h2><form onsubmit="act(()=>loginForm(event))"><label>账号<input name="id" autocomplete="username" required></label><label>密码<input name="password" type="password" autocomplete="current-password" required></label><button class="primary">登录</button></form></section><p class="muted">本机演示账号</p><div class="row"><button onclick="fillLogin('student')">学生</button><button onclick="fillLogin('admin')">管理员</button></div>`);
}
function fillLogin(id){const f=host.querySelector('form');f.elements.namedItem('id').value=id;f.elements.namedItem('password').value=id==='admin'?'ManageDemo2026':'RunDemo2026'}
async function loginForm(e){e.preventDefault();const b=Object.fromEntries(new FormData(e.target));const r=await api('/login',b);token=r.token;sessionStorage.setItem('campus-token',token);await start()}
async function signout(){finishLocationQuery('');scheduleText='';historyPage=1;if(run){stopPosition();saveRun(run);clearInterval(timer);run=null}await api('/logout',{});sessionStorage.removeItem('campus-token');token=null;me=null;draft=null;login()}
async function act(fn){try{await fn()}catch(e){if(e.status===401&&token){token=null;me=null;sessionStorage.removeItem('campus-token');login()}notify(e.message==='Failed to fetch'?'服务暂时无法连接，待提交记录仍保存在此设备。':e.message)}}
async function start(){if(!token)return login();me=await api('/me');await render(me.role==='admin'?'admin':'home')}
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
function pendingCard(){
 const raw=localStorage.getItem(cacheKey());
 if(!raw)return '';
 const item=JSON.parse(raw);
 return `<section class="warm"><h2>${item.complete?'有一条待提交记录':'发现未结束的运动'}</h2><div class="row"><button onclick="act(recover)">${item.complete?'重试提交':item.gps?'结束中断记录':'继续回放'}</button><button class="quiet" onclick="discard()">清除</button></div></section>`;
}
async function home(){
 const [p,config]=await Promise.all([api('/progress'),api('/rules')]);
 set(renderHeader('校园跑',me.name+'　'+me.course)+` ${pendingCard()}<section><h2>准备跑步</h2><label>跑区<select id="zone"><option value="a">速度跑 A 区</option><option value="b">距离跑 B 区</option></select></label><p id="zone-target"></p>
 <div class="stack"><button class="primary" onclick="act(beginGps)">开始 GPS 跑步</button><button onclick="locateOnce()">查询我的位置</button></div><p id="gps-status" role="status"></p></section><section class="dark"><small>本周有效跑步</small><div class="number">${p.week} / ${p.weekTarget}</div><div class="bar"><div style="width:${Math.min(100,p.week/p.weekTarget*100)}%"></div></div><small>${p.week>=p.weekTarget?'已达成周目标':'本周还差 '+(p.weekTarget-p.week)+' 次'}</small></section>
 <section><small>学期进度</small><div class="row"><span class="bold">${p.total} / ${p.target} 次</span><button class="quiet" onclick="go('history')">查看历史</button></div></section>

 <button onclick="go('plan')">智能计划</button>${me.demo?'<button onclick="act(beginRun)">开始模拟跑步</button>':''}`);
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
async function beginRun(){
 if(localStorage.getItem(cacheKey()))throw new Error('请先处理已有记录');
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
function saveRun(value){localStorage.setItem(cacheKey(),JSON.stringify(value))}
function play(){if(run.gps){drawRun();startPosition();return}clearInterval(timer);drawRun();timer=setInterval(()=>{if(run.index<run.sim.length)run.index++;saveRun(run);drawRun();if(run.index===run.sim.length)clearInterval(timer)},110)}
function drawRun(){
 const points=run.sim.slice(0,run.index);
 if(!document.querySelector('#run-distance')){
  set(renderHeader('跑步中',run.gps?'真机定位':'模拟轨迹回放',false)+mapPanel()+`
   <div class="metric"><div><div id="run-distance" class="number">0.00</div><small>公里</small></div><div><div id="run-duration" class="bold">00:00</div><small>用时</small></div></div>
   <p id="run-target"></p><p id="run-checks"></p><ul class="list" id="run-points"></ul><div class="stack"><button id="run-finish" class="primary" onclick="act(finishRun)">结束并提交</button><button onclick="exitRun()">返回首页</button></div>`,'run-mode');
 }
 showCampusMap(points,run.config,run.radius,true,run.assigned ? ['必经点','途经点 1','途经点 2'] : []);
 const checked=run.config.filter(cp=>points.some(p=>distance(cp,p)<=run.radius)).length;
 const {meters,secs}=runMetrics(points);
 const target=document.querySelector('#run-target');
 if(run.limits)target.textContent=meters<run.limits.distance
   ? `距离目标 ${km(run.limits.distance)} 公里，还差 ${km(run.limits.distance-meters)} 公里`
   : `距离已达到 ${km(run.limits.distance)} 公里`;
 document.querySelector('#run-distance').textContent=km(meters);
 document.querySelector('#run-duration').textContent=duration(secs);
 document.querySelector('#run-checks').textContent=points.length===0?'正在等待精确定位…':`已到访 ${checked} / ${run.config.length} 个考勤点`;
 if(run.assigned) document.querySelector('#run-points').innerHTML=run.config.map((cp,i)=>
  `<li>${i===0?'必经点':'途经点 '+i} · ${points.some(p=>distance(cp,p)<=run.radius)?'已到访':'未到访'}</li>`).join('');
 document.querySelector('#run-finish').disabled=run.gps?run.index<2:run.index<run.sim.length;
}
function runMetrics(points){
 const meters=points.slice(1).reduce((sum,p,i)=>{
  const previous=points[i];
  return sum+(run.gps&&Date.parse(p[2])-Date.parse(previous[2])>30000?0:distance(previous,p));
 },0);
 const secs=points.length>1?(Date.parse(points.at(-1)[2])-Date.parse(points[0][2]))/1000:0;
 return {meters,secs};
}
function exitRun(){
 if(run.index>=2){act(finishRun);return;}
 if(!confirm('尚未取得足够定位点。结束本次运动并返回首页？'))return;
 stopPosition();clearInterval(timer);localStorage.removeItem(cacheKey());run=null;go('home');
}
function discard(){if(confirm('清除这条本地记录？')){localStorage.removeItem(cacheKey());go('home')}}
function recover(){
 run=JSON.parse(localStorage.getItem(cacheKey()));
 if(run.complete)return submitRun();
 if(!run.gps)return play();
 if(run.index<2)return exitRun();
 return finishRun(true);
}
function finishRun(interrupted=false){
 const points=run.sim.slice(0,run.index);
 if(points.length<2)return;
 const {meters,secs}=runMetrics(points);
 const issues=[];
 if(interrupted)issues.push('定位已中断，本次按未完成记录保存');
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
 if(!confirm(message)){if(interrupted)run=null;return;}
 stopPosition();clearInterval(timer);run.complete=true;run.payload.points=points;
 const clearlyIncomplete=interrupted||(run.limits&&meters<run.limits.distance);
 run.payload.completed=!clearlyIncomplete;
 if(run.gps){
  run.payload.gpsCapture=true;
  run.payload.cadence=run.steps>=0&&secs>0?Math.round(run.steps/(secs/60)):null;
 }
 saveRun(run);return submitRun();
}
async function submitRun(){
 const r=await api('/records',run.payload);localStorage.removeItem(cacheKey());run=null;
 set(renderHeader('跑步已提交','查看记录保存状态',false)+`<section class="warm"><h2>${r.status==='pending'?'已接收，待认定':statuses[r.status]}</h2><p>记录已保存。可以在历史中查看计分结果和原因。</p></section>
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
let scheduleText='';
async function plan(){
 const [p,saved]=await Promise.all([api('/progress'),api('/plan')]);
 set(renderHeader('智能计划','根据你的日程和校园跑规则排期')+`<section><small>学期已计入 ${p.total} / ${p.target} 次 · 本周 ${p.week} / ${p.weekTarget} 次</small></section>
 <section class="schedule-composer"><h2>告诉我你的日程，我来帮你规划。</h2><form onsubmit="act(()=>generate(event))"><label class="schedule-input"><textarea name="schedule" aria-label="你的日程" maxlength="3000" placeholder="周三下午有课，周五晚上有空…">${esc(scheduleText)}</textarea></label>
 <div class="schedule-actions"><label class="schedule-upload">上传课表<input type="file" aria-label="上传课表" accept="image/jpeg,image/png,image/webp" onchange="act(()=>readScheduleImage(this))"></label><button class="primary">发送</button></div>
 <details id="ocr-review" hidden><summary>查看图片识别原文</summary><pre id="ocr-text"></pre></details>
 </form><div id="plan-reply" role="status"></div></section>
 <section><h2>当前计划</h2>${saved.items.length?showSlots(saved.items):'<p class="muted">还没有生效计划。</p>'}</section>`);
}
function showSlots(items){return '<ul class="list scroll">'+items.map(s=>'<li>'+dateTime(s)+'</li>').join('')+'</ul>'}
async function readScheduleImage(input){
 const file=input.files[0];
 if(!file)return;
 const form=input.form;
 const reply=document.querySelector('#plan-reply');
 reply.textContent='正在读取课表图片…';
 input.disabled=true;
 let bitmap;
 try{
  bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  let image;
  for(const quality of [.86,.72,.58,.44]){
   image=canvas.toDataURL('image/jpeg',quality).split(',')[1];
   if(image.length<=230000)break;
  }
  if(image.length>230000)throw new Error('图片内容较多，请裁剪课表后重试。');
  const result=await api('/plan/ocr',{image});
  document.querySelector('#ocr-review').hidden=false;
  document.querySelector('#ocr-text').textContent=result.recognized;
  if(result.schedule){
   const field=form.elements.schedule;
   field.value=[field.value.trim(),result.schedule].filter(Boolean).join('\n');
   scheduleText=field.value;
   reply.textContent='已提取可配对的上课时间。先核对输入框里的日期和时间，再发送排期。';
  }else{
   reply.textContent='已读出图片文字，但未能配对星期和具体时刻。可展开查看原文，并补充节次作息或实际时间。';
  }
 }catch(error){
  reply.textContent=error.message;
 }finally{
  bitmap?.close();
  input.disabled=false;
  input.value='';
 }
}
async function generate(e){
 e.preventDefault();
 scheduleText=String(new FormData(e.target).get('schedule')).trim();
 const reply=document.querySelector('#plan-reply');
 if(!scheduleText){reply.textContent='写一句日程，或上传课表。';return;}
 reply.textContent='正在核对时段…';
 try {draft=await api('/plan/draft',{schedule:scheduleText});}
 catch(error){reply.textContent=error.message;throw error;}
 if(draft.status==='unreachable'){
  reply.textContent=draft.reason;return;
 }
 const removed=draft.previous.filter(v=>!draft.items.includes(v));
 const added=draft.items.filter(v=>!draft.previous.includes(v));
 set(renderHeader('计划预览','确认后生效',false)+`<section class="warm"><h2>拟安排 ${draft.items.length} 次</h2><p>${esc(draft.note||"安排在可用日，每天最多 1 次。")}</p></section>
 ${removed.length?'<section><h2>移除</h2>'+showSlots(removed)+'</section>':''}
 <section><h2>${draft.previous.length?'新增':'跑步安排'}</h2>${showSlots(added)}</section>
 <div class="stack"><button class="primary" onclick="act(savePlan)">确认保存</button><button onclick="act(cancelPlan)">取消</button></div>`);
}
async function savePlan(){await api('/plan/confirm',{id:draft.id});draft=null;notify('计划已保存');await render('plan')}
async function cancelPlan(){await api('/plan/cancel',{id:draft.id});draft=null;await render('plan')}
let adminFilter='', adminPage=1;
async function admin(){
 const [r,items]=await Promise.all([api('/admin/rules'),api('/admin/records?student='+encodeURIComponent(adminFilter)+'&page='+adminPage)]);
 const json={...r};delete json.version;
 set(renderHeader('运营管理',me.name)+`<section><div class="row"><h2>跑步规则</h2><span class="chip">版本 ${r.version}</span></div>
 <form onsubmit="act(()=>publish(event,${r.version}))"><details><summary>编辑距离、年级目标与考勤点</summary><label>地图选点<select name="mapZone"><option value="a">速度跑 A 区</option><option value="b">距离跑 B 区</option></select></label><button type="button" onclick="act(()=>editCheckpoints(this.form))">打开选点地图</button><label>点位类型<select name="pointKind"><option value="required">必经点池</option><option value="via">途经点池</option></select></label><div id="point-picker"></div><label>规则配置<textarea name="config" rows="12" required>${esc(JSON.stringify(json,null,2))}</textarea></label><button class="primary">发布新版本</button></details></form>
 <form onsubmit="act(()=>oldRule(event))"><div class="row"><label>历史版本<input type="number" min="1" name="version" required></label><button>查询</button></div></form><pre id="oldRule"></pre></section>
 <section><h2>校园跑记录</h2><form onsubmit="event.preventDefault();adminFilter=this.student.value;adminPage=1;go('admin')" class="row"><input name="student" value="${esc(adminFilter)}" aria-label="学号" placeholder="按学号查询"><button>查询</button></form>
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
 if(fd.get('action')==='cheat'&&!confirm('确认校方已核实作弊，并清零该学生本学期次数？'))return;
 f.dataset.key||=newId();
 await api('/admin/review',{id:f.dataset.key,student:f.dataset.student,record:f.dataset.record,revision:Number(f.dataset.revision),action:fd.get('action'),reason:fd.get('reason')});
 notify('复核已生效');await admin();
}
async function audits(){const list=await api('/admin/audit');document.querySelector('#audit').innerHTML=list.map(r=>'<li>'+esc(r.actor)+' · '+esc(r.action)+' · '+dateTime(r.created)+'<pre>'+esc(r.detail)+'</pre></li>').join('')||'<li>暂无操作</li>'}
let browserWatch;
function startPosition() {
 if(window.CampusAndroid){window.CampusAndroid.startRun();return;}
 if(browserWatch!==undefined)return;
 if(!window.isSecureContext||!navigator.geolocation){
  window.campusGpsError('浏览器定位需要 HTTPS 或本机地址。');return;
 }
 browserWatch=navigator.geolocation.watchPosition(({coords,timestamp})=>{
  if(!locationQueryTimer&&coords.accuracy>35){
   const label=document.querySelector('#run-checks');
   if(label)label.textContent=`当前定位误差约 ${Math.round(coords.accuracy)} 米。跑步记录需在 35 米以内。`;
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
 if(localStorage.getItem(cacheKey()))throw new Error('请先处理已有记录');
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
  finishLocationQuery(`纬度 ${lat.toFixed(6)}，经度 ${lon.toFixed(6)}${Number.isFinite(accuracy)?`，定位精度约 ${Math.round(accuracy)} 米`:''}。${accuracy>35?" 当前位置可供查看，精度暂不足以记录跑步。":""}`);
  return;
 }
 if(!run?.gps||run.complete||run.index>=1000)return;
 if(run.index&&Date.parse(time)<=Date.parse(run.sim.at(-1)[2]))return;
 if(Date.now()-Date.parse(time)>15000)return;
 run.sim.push([lat,lon,time]);run.index=run.sim.length;run.steps=steps;saveRun(run);drawRun();
 if(run.index===1000){stopPosition();notify('已达到记录的 1000 点上限，请结束并保存。')}
};
window.campusGpsError=message=>{
 stopPosition();
 if(locationQueryTimer){finishLocationQuery(message);if(message.includes('超时'))void describeLocationTimeout();return;}
 notify(message);
 if(run?.gps){if(run.index===0)localStorage.removeItem(cacheKey());run=null;go('home');}
};
window.addEventListener('beforeunload',event=>{
 if(run?.gps&&!run.complete&&run.index>0){event.preventDefault();event.returnValue='';}
});
window.campusGpsPaused=()=>{if(run?.gps&&!run.complete){run.payload.paused=run.index>0;saveRun(run);notify('定位已中断。回到首页可结束并保存未完成记录。');run=null;go('home')}};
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

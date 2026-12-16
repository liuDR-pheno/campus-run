'use strict';

let scoreRequest = 0;
const shortDate = value => value.slice(5).replace('-', '.');
function shiftDay(value, offset) {
 const day = new Date(value + 'T00:00:00Z');
 day.setUTCDate(day.getUTCDate() + offset);
 return day.toISOString().slice(0, 10);
}

function termCard(p) {
 const goal = p.target ? ' / '+p.target+' 次' : ' 次';
 const hint = p.message || (p.termMet ? '学期目标已达成' : '距达标还差 '+(p.target-p.total)+' 次');
 return `<section class="score-hero">
  <div><h2>学期有效跑步</h2>
   <div class="score-total"><b>${p.total}</b>${goal}</div>
   <p>${esc(hint)}</p></div>
  <div class="score-ring" style="--angle:${(p.percent ?? 0)*3.6}deg">
   <strong>${p.percent == null ? '—' : p.percent+'%'}</strong><span>完成度</span>
  </div></section>`;
}

function weekCard(p) {
 const today = p.asOf.slice(0,10);
 const current = today >= p.weekStart && today <= p.weekEnd;
 const label = !p.weekTarget ? '无需达标' : p.weekMet ? '已达标' : '还差 '+(p.weekTarget-p.week)+' 次';
 const days = p.days.map((day,i) => {
  const classes = [day.counted?'done':'',day.active?'':'outside',day.date===today?'today':''].join(' ');
  return `<div class="${classes}" aria-label="${day.date} ${!day.active?'学期外':day.counted?'已计入':'未计入'}">
   <span>${'一二三四五六日'[i]}</span><b>${Number(day.date.slice(8))}</b><i></i></div>`;
 }).join('');
 return `<section class="score-week">
  <div class="row"><h2>${current?'本周':'所选周'}有效次数</h2><span class="score-label">${label}</span></div>
  <div class="score-count"><b>${p.week}</b> / ${p.weekTarget ?? '—'} 次</div>
  <div class="row week-switch">
   <button aria-label="上一周" ${p.weekStart<=p.start?'disabled':''} onclick="act(()=>showProgress('${shiftDay(p.weekStart,-1)}'))">‹</button>
   <strong>${shortDate(p.weekStart)} – ${shortDate(p.weekEnd)}</strong>
   <button aria-label="下一周" ${p.weekEnd>=p.end?'disabled':''} onclick="act(()=>showProgress('${shiftDay(p.weekEnd,1)}'))">›</button>
  </div><div class="score-days">${days}</div>
  <small>带勾日期已计入，每天最多计入一次</small></section>`;
}

function scoreRow(r, week) {
 return `<li><button class="score-record" data-id="${esc(r.id)}" onclick="act(()=>detail(this.dataset.id,'${week}'))">
  <span class="row"><strong>${km(r.distance)} km</strong><span class="score-state ${r.status}">${statuses[r.status]}</span></span>
  <small>${dateTime(r.ended)} · 用时 ${duration(r.duration)}</small>
  <span class="score-reason">${esc(r.reason)}</span></button></li>`;
}

async function showProgress(week='') {
 const request = ++scoreRequest;
 view = 'progress';
 const header = renderHeader('计分进度', me.course);
 set(header+'<section role="status">正在读取进度…</section>', 'score-page');
 let p;
 try {
  p = await api('/progress'+(week?'?week='+encodeURIComponent(week):''));
 } catch (error) {
  if (request !== scoreRequest) return;
  if (error.status===401) throw error;
  set(header+`<section role="alert"><p>进度加载失败，请检查网络后重试。</p>
   <button onclick="act(()=>showProgress('${week}'))">重新加载</button></section>`,'score-page');
  return;
 }
 if (request !== scoreRequest) return;
 const records = p.records.map(r=>scoreRow(r,p.weekStart)).join('');
 set(header+termCard(p)+weekCard(p)+`<section class="score-list">
  <div class="row"><h2>该周认定明细</h2><button class="quiet" onclick="act(()=>showProgress('${p.weekStart}'))">刷新</button></div>
  <ul>${records || '<li class="score-empty">这一周还没有提交跑步记录</li>'}</ul>
  <button class="score-link" onclick="go('history')">查看全部跑步历史 ›</button></section>`,'score-page');
 window.scrollTo(0,0);
}

async function detail(id, week='') {
 const request = ++scoreRequest;
 const r = await api('/records/'+encodeURIComponent(id));
 if (request !== scoreRequest) return;
 view = 'detail';
 const pace = r.distance ? duration(Math.round(r.duration*1000/r.distance)) : '—';
 const back = week ? `<button onclick="act(()=>showProgress('${week}'))">返回计分进度</button>`
                   : '<button onclick="go(\'history\')">返回历史</button>';
 const reasons = r.reason.split('；').map(reason=>`<li>${esc(reason)}</li>`).join('');
 set(renderHeader('跑步详情',dateTime(r.ended),false)+`
  <section class="score-detail">
   <div class="row"><h2 class="score-state ${r.status}">${statuses[r.status]}</h2>
   <button class="quiet" data-id="${esc(id)}" onclick="act(()=>detail(this.dataset.id,'${week}'))">刷新认定</button></div>
   <ul>${reasons}</ul>${r.review_reason?`<p>复核意见 · ${esc(r.review_reason)}</p>`:''}
   <small>规则版本 ${r.version} · 认定修订 ${r.revision}</small>
  </section>
  <section class="score-metrics">
   <div><small>距离 km</small><strong>${km(r.distance)}</strong></div>
   <div><small>用时</small><strong>${duration(r.duration)}</strong></div>
   <div><small>配速 /km</small><strong>${pace}</strong></div>
  </section>`+mapPanel()+`<div class="stack">${back}</div>`,'score-page');
 window.scrollTo(0,0);
 showCampusMap(r.facts.points,r.checkpoints,r.radius,false,r.facts.assignedPoints ? ['必经点','途经点 1','途经点 2'] : []);
}

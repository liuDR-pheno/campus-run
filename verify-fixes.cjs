const {chromium}=require(process.env.CAMPUS_PLAYWRIGHT || 'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.CAMPUS_URL;
if(!base)throw Error('Set CAMPUS_URL to the isolated service');
const output=process.env.CAMPUS_CAPTURE;
(async()=>{
 const executablePath=process.env.CAMPUS_CHROME;
 const browser=await chromium.launch({headless:true,executablePath});
 try {
  const context=await browser.newContext({viewport:{width:460,height:850}});
  const page=await context.newPage();
  const errors=[];

  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/plan/weather',route=>route.fulfill({json:{status:'unavailable'}}));
  const capture=key=>output && page.screenshot({path:path.join(output,key+'.png'),fullPage:true});
  const request=async (p,token,data,status=200)=>{
   const response=await context.request.fetch(base+'/api'+p,{
    method:data===undefined?'GET':'POST',data,headers:token?{Authorization:'Bearer '+token}:{}
   });
   assert.equal(response.status(),status,p);
   return response.json();
  };
  await page.goto(base);
  await page.getByRole('button',{name:'学生',exact:true}).click();
  const credentials={id:await page.getByLabel('账号').inputValue(),password:await page.getByLabel('密码').inputValue()};
  for(let i=1;i<=5;i++)await request('/login',null,{...credentials,password:'test-invalid'},i===5?429:401);
  await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByText(/账号暂时锁定/).waitFor();
  await capture('retest-01');
  const {token}=await request('/login',null,{...credentials,id:'student2'});
  const profile=await request('/me',token);
  await request('/bind',token,{course:profile.availableCourse});
  const stamp=Date.parse(profile.clock);
  const coords=[[34.215,117.131],[34.215,117.139],[34.220,117.139],[34.220,117.147],[34.215,117.147]];
  const payload={id:'qa09-missing',version:1,zone:'a',mode:'score',paused:false,completed:true,cadence:null,
   points:coords.map(([x,y],i)=>[x,y,new Date(stamp+240000*i).toISOString()])};
  const first=await request('/records',token,payload);
  assert.equal(first.status,'pending');
  assert.equal((await request('/progress',token)).total,0);
  await page.getByLabel('账号').fill('student2');
  await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByRole('button',{name:'跑步历史',exact:true}).click();
  await page.getByText('待认定',{exact:true}).waitFor();
  await page.getByText(/缺少步频/).waitFor();
  await page.waitForFunction(()=>!document.querySelector('#notice').textContent);
  await capture('retest-02');
  const filled={...payload,cadence:155};
  assert.equal((await request('/records',token,filled)).status,'counted');
  assert.equal((await request('/records',token,filled)).status,'counted');
  assert.equal((await request('/progress',token)).total,1);
  assert.equal((await request('/records',token)).length,1);
  await request('/records',token,{...filled,cadence:160},409);
  await page.getByRole('button',{name:'刷新',exact:true}).click();
  await page.getByText('已计入',{exact:true}).waitFor();
  await capture('retest-02-complete');
  await page.getByRole('button',{name:'智能计划',exact:true}).click();
  await page.getByLabel('你的日程').fill('周五晚上有空，周六下午有空');
  await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.getByRole('heading',{name:'计划预览'}).waitFor();
  await page.getByRole('button',{name:'确认保存'}).click();
  await page.getByText('计划已保存',{exact:true}).waitFor();
  const before=await request('/plan',token);
  await page.getByLabel('你的日程').fill('今天没跑，周四也没空，周六下午可以，帮我调整。');
  await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.getByRole('heading',{name:'调整明细'}).waitFor();
  assert.deepEqual(await request('/plan',token),before);
  await page.waitForFunction(()=>!document.querySelector('#notice').textContent);
  await capture('retest-04');
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByRole('heading',{name:'当前计划'}).waitFor();
  assert.deepEqual(await request('/plan',token),before);
  await page.getByText('手动调整',{exact:true}).click();
  await page.getByLabel('不能跑的日期').fill('2026-09-25');
  await page.getByLabel('有空的日期').fill('2026-09-27');
  await page.getByLabel('空闲开始').fill('16:00');
  await page.getByLabel('空闲结束').fill('18:00');
  await page.getByRole('button',{name:'预览调整'}).click();
  await page.getByRole('heading',{name:'调整明细'}).waitFor();
  await capture('retest-04-form');
  await page.getByRole('button',{name:'确认保存'}).click();
  await page.getByText('计划已保存',{exact:true}).waitFor();
  const after=await request('/plan',token);

  assert.equal(after.version,before.version+1);
  assert(!after.items.some(s=>s.startsWith('2026-09-25')));
  assert(after.items.some(s=>s.startsWith('2026-09-27')));
  for(let i=1;i<=4;i++){
   const points=payload.points.map(([x,y,t])=>[x,y,new Date(Date.parse(t)+86400000*i).toISOString()]);
   await request('/records',token,{...filled,id:'search-'+i,points});
  }
  await page.getByRole('button',{name:'退出',exact:true}).click();
  await page.getByRole('button',{name:'管理员',exact:true}).click();
  const admin={id:await page.getByLabel('账号').inputValue(),password:await page.getByLabel('密码').inputValue()};
  await page.getByRole('button',{name:'登录',exact:true}).click();
  const block=page.locator('section').filter({has:page.getByRole('heading',{name:'校园跑记录'})});
  await block.getByRole("heading",{name:"校园跑记录"}).waitFor();

  assert.equal(await block.getByText(/student2 ·/).count(),5);
  const {token:at}=await request('/login',null,admin);
  assert.equal((await request('/admin/records?name=NONEXISTENT',at)).length,0);
  assert.equal((await request('/admin/records?name='+encodeURIComponent(profile.name),at)).length,5);
  assert.equal((await request('/admin/records?student=student&name='+encodeURIComponent(profile.name),at)).length,0);
  await block.getByLabel('姓名',{exact:true}).fill('NONEXISTENT');
  await block.getByRole('button',{name:'查询',exact:true}).click();
  await block.getByText('暂无记录',{exact:true}).waitFor();
  await capture('retest-03');
  assert.deepEqual(errors,[]);
  console.log('PASS BUG-01: four 401, fifth 429, correct sixth blocked; other student can log in');
  console.log('PASS BUG-02: pending with zero contribution; same ID supplemented and replayed once; conflicting cadence rejected');
  console.log('PASS BUG-03: five source records, absent name returns zero, matched name five, conflicting student/name zero');
  console.log('PASS BUG-04: original sentence generates preview, cancel preserves original, form adjustment saves only after confirmation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

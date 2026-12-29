const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const saved=new Map();
const element={textContent:'',innerHTML:''};
const points=[];
let state='running';
const now=Date.now();
const bridge={
 startCapture(){},
 captureState(owner,id){
  assert.equal(owner,'student');
  assert.equal(id,'background-run');
  return state;
 },
 captureSamples(owner,id,after){
  assert.equal(owner,'student');
  assert.equal(id,'background-run');
  return JSON.stringify(points.filter(([time])=>time>after));
 },
};
const context=vm.createContext({
 window:{CampusAndroid:bridge,addEventListener(){}},
 document:{querySelector(){return element;}},
 localStorage:{getItem(key){return saved.get(key)||null;},setItem(key,value){saved.set(key,value);}},
 sessionStorage:{getItem(){return null;}},
 destroyCampusMap(){},clearInterval(){},clearTimeout(){},setTimeout(){},
});
vm.runInContext(fs.readFileSync(path.join(__dirname,'static/app.js'),'utf8'),context);
const app=command=>vm.runInContext(command,context);
app(`me={id:'student'}; run={gps:true,index:0,sim:[],payload:{id:'background-run'}};`);

// The first two fixes were captured well before the WebView resumed.
points.push([now-120000,34.215,117.139,1,4],[now-117000,34.2151,117.139,6,4]);
app('syncNativeCapture(false)');
assert.equal(app('run.index'),2);
assert.equal(app('run.steps'),6);
assert.equal(app('run.activeSince'),now-120000);
app('syncNativeCapture(false)');
assert.equal(app('run.index'),2,'Replaying the same batch must not append duplicates');

// After the gap the filter starts from the next fix and distance excludes the gap.
points.push([now-50000,34.22,117.14,7,4]);
const before=app('runMetrics(run.sim).meters');
app('syncNativeCapture(false)');
assert.equal(app('run.locationGap'),true);
assert.equal(app('runMetrics(run.sim).meters'),before);

// Rest keeps samples off the active route and resume keeps a segment boundary.
app('run.restUntil=Date.now()+1000');
points.push([now-47000,34.2201,117.14,9,4]);
app('syncNativeCapture(false)');
assert.equal(app('run.index'),3);
app('run.restUntil=null;run.breakOnNext=true;syncNativeCapture(false);');
assert.equal(app('run.breaks.at(-1)'),3);

// A normal final read after explicitly stopping must not mimic a process failure.
state='stopped';
app('syncNativeCapture(false,true)');
assert.equal(app('!!run.captureInterrupted'),false);
app('syncNativeCapture(false)');
assert.equal(app('localRun().captureInterrupted'),true);
assert.equal(app('localRun().index'),4);
console.log('Background replay, idempotency, pause boundary and interrupted draft verified.');

'use strict';

// OpenStreetMap campus center in WGS84, also used by Android GPS.
const CAMPUS_CENTER = [117.14013, 34.21487];
let campusMap;

function mapPanel() {
 return `<section class="map-panel"><div id="campus-map" aria-label="校园地图与跑步轨迹"></div>
 <div class="map-tools"><button type="button" id="map-focus">查看全程</button>
 <span class="map-key"><i></i>跑步轨迹</span><span class="map-key required"><i></i>必经点</span><span class="map-key via"><i></i>途经点</span></div>
 <small id="map-status" role="status"></small></section>`;
}

function destroyCampusMap() {
 if(campusMap?.map)campusMap.map.remove();
 campusMap=null;
}

const feature=(type,coordinates,properties={})=>({type:'Feature',geometry:{type,coordinates},properties});
const lngLat=p=>[p[1],p[0]];
function rangeRing(p,radius) {
 const lat=p[0]*Math.PI/180;
 const y=radius/111195;
 const x=y/Math.max(.001,Math.cos(lat));
 return Array.from({length:41},(_,i)=>{
  const angle=(i%40)*Math.PI/20;
  return [p[1]+x*Math.cos(angle),p[0]+y*Math.sin(angle)];
 });
}
function mapFeatures(model) {
 const {points,checks,radius,live}=model;
 const positions=points.map(lngLat);
 const hits=checks.map(p=>points.some(v=>distance(p,v)<=radius));
 const features=checks.flatMap((p,i)=>[
  feature('Polygon',[rangeRing(p,radius)],{kind:'range',hit:hits[i],required:model.labels[i]==='必经点'}),
  feature('Point',lngLat(p),{kind:'checkpoint',hit:hits[i],required:model.labels[i]==='必经点',label:(model.labels[i]||'考勤点 '+(i+1))+(hits[i]?' · 已到访':' · 未到访')})
 ]);
 if(positions.length>1)features.push(feature('LineString',positions,{kind:'route'}));
 if(positions.length) {
  if(!live)features.push(feature('Point',positions[0],{kind:'start',label:'起点'}));
  features.push(feature('Point',positions.at(-1),{kind:'end',label:live?'当前位置':'终点'}));
 }
 return {type:'FeatureCollection',features};
}
function focusMap(model,full=false) {
 const {map,points,checks,live}=model;
 if(!full&&live&&points.length) {
  map.jumpTo({center:lngLat(points.at(-1)),zoom:Math.max(17,map.getZoom())});
  return;
 }
 const locations=[...checks,...points].map(lngLat);
 if(locations.length===1)map.jumpTo({center:locations[0],zoom:17});
 else if(locations.length>1) {
  const bounds=locations.reduce((b,p)=>b.extend(p),new maplibregl.LngLatBounds());
  map.fitBounds(bounds,{padding:38,maxZoom:17,duration:0});
 }
}
function mountOverlay(model) {
 const m=model.map;
 m.addSource('run-data',{type:'geojson',data:mapFeatures(model)});
 const color=['case',['boolean',['get','required'],false],'#aa3516','#2256a6'];
 const kind=name=>['==',['get','kind'],name];
 m.addLayer({id:'check-range',type:'fill',source:'run-data',filter:kind('range'),paint:{'fill-color':color,'fill-opacity':.19}});
 m.addLayer({id:'check-outline',type:'line',source:'run-data',filter:kind('range'),paint:{'line-color':color,'line-width':1.5}});
 m.addLayer({id:'running-line',type:'line',source:'run-data',filter:kind('route'),layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#bc3d1a','line-width':5}});
 m.addLayer({id:'run-points',type:'circle',source:'run-data',filter:['==',['geometry-type'],'Point'],paint:{
  'circle-radius':7,'circle-color':['match',['get','kind'],'checkpoint',color,'start','#197443','#bc3d1a'],
  'circle-stroke-width':['case',['boolean',['get','hit'],false],4,2],'circle-stroke-color':['case',['boolean',['get','hit'],false],'#197443','#ffffff']
 }});
 m.on('click','run-points',event=>{
  const item=event.features[0];
  new maplibregl.Popup({closeButton:false}).setLngLat(item.geometry.coordinates).setText(item.properties.label).addTo(m);
 });
 focusMap(model,true);
}
function showCampusMap(points,checks,radius,live=false,labels=[]) {
 if(!campusMap) {
  const status=document.querySelector('#map-status');
  const model={points,checks,radius,live,labels,map:null};
  campusMap=model;
  status.textContent='正在加载校园底图…';
  try {
   model.map=new maplibregl.Map({
    container:'campus-map',center:CAMPUS_CENTER,zoom:16,maxZoom:19,style:'/campus-style.json',
    attributionControl:{compact:false,customAttribution:' <a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>'}
   });
  } catch(error) {
   status.textContent='此设备无法显示地图，跑步数据仍可记录。';
   return;
  }
  const m=model.map;
  const focus=document.querySelector('#map-focus');
  focus.textContent=live?(run?.gps?'定位到我':'回到当前位置'):'查看全程';
  focus.addEventListener('click',()=>focusMap(model));
  m.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
  m.on('style.load',()=>mountOverlay(model));
  m.on('sourcedata',e=>{
   if(e.sourceId==='openmaptiles'&&e.tile&&e.isSourceLoaded)status.textContent='';
  });
  m.on('error',e=>{
   if(e.sourceId==='openmaptiles'||!m.getSource('run-data'))
    status.textContent='在线底图暂不可用，仍可记录跑步并查看轨迹。';
  });
  m.on('load',()=>{
   if(status.textContent.startsWith('正在'))status.textContent='';
  });
 } else {
  const model=campusMap;
  const first=live&&model.points.length===0&&points.length>0;
  model.points=points;
  model.checks=checks;
  model.labels=labels;
  model.radius=radius;
  model.map?.getSource('run-data')?.setData(mapFeatures(model));
  if(first&&model.map&&!model.map.getBounds().contains(lngLat(points[0])))focusMap(model);
 }
}

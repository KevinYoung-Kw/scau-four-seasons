// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const el=id=>document.getElementById(id);
const canvas=document.querySelector('canvas');
const buttons=[...document.querySelectorAll('nav button')];
const V=(x,y,z)=>new THREE.Vector3(x,z,-y);
const deg=THREE.MathUtils.degToRad;
const scene=new THREE.Scene();
// Allow the section plane to clear the top of the roof mast.
const fullHeight=22;
el('cut').max=fullHeight;
const clip=new THREE.Plane(new THREE.Vector3(0,-1,0),fullHeight);
const renderer=new THREE.WebGLRenderer({canvas,logarithmicDepthBuffer:!!config.detail,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate=false;
renderer.clippingPlanes=[clip];
scene.background=new THREE.Color(0xf0f0ea);
const sky=new THREE.HemisphereLight(0xfffdf7,0xe8e3da,2.16);
const sun=new THREE.DirectionalLight(0xfff3de,1.53);
const center=V(19,39,2);
sun.position.copy(center).add(V(48,-45,86));sun.target.position.copy(center);
sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-66,right:66,top:66,bottom:-66,near:5,far:211});
sun.shadow.normalBias=.038;sun.shadow.bias=-.00009;
scene.add(sky,sun,sun.target);
const pad=new THREE.Mesh(new THREE.PlaneGeometry(1800,1800),new THREE.ShadowMaterial({color:0x525944,opacity:.22}));
pad.rotation.x=-Math.PI/2;pad.position.y=-5.29;pad.receiveShadow=true;
scene.add(pad);
const grid=new THREE.GridHelper(230,46,0xd4d6cc,0xd4d6cc);
grid.material.transparent=true;grid.material.opacity=.52;grid.position.set(20,-5.32,-40);scene.add(grid);
const poses={
 firstPlan:'一楼平面 · 档口与卡座',wcPlan:'一楼洗手台 · 左右分流',courtPlan:'一楼广场 · 湖侧与大台阶',plantPlan:'二楼广场 · 车道边绿化',

 notchPlan:'三楼 · 自选餐内凹转角',returnPlan:'三楼室内 · 回收凹位俯视',trayPlan:'三楼露天 · 梯口回收台俯视',topPlan:'顶层 · 地图方向',rearPlan:'顶层 · 从临街侧看退台',junctionPlan:'路网 · 标注角度',campusPlan:'路网 · 地图方向',sidePlan:'门右短阶 · 临街人行道',reviewPlan:'路口 · 正门与梯口',slopePlan:'大楼梯 · 下段斜展',slopeSidePlan:'大楼梯 · 从湖边看',roofPlan:'弧檐 · 接入梯塔侧墙',shopNotePlan:'打菜窗口 · 铺面调整',axisPlan:'正门 · 对准打菜窗口转角',thirdPlan:'三楼平面 · 进门路线',roadPlan:'上三楼入口 · 临街俯视',
 smoothPlan:'完整外沿 · 俯视',towerPhoto:'弧檐与三楼入口',towerHoods:'三楼灯箱上方 · 双层弧檐',sketchPlan:'二楼右侧 · 红线视角',insidePlan:'二楼入口 · 剖切平面',leftTrays:'进门左手 · 回收台',leftSeats:'进门左手 · 弧窗桌椅',rightCounter:'进门右手 · 售餐窗口',rightKiosk:'进门右手 · 烧烤档与小卖部',
 lakeLeft:'湖侧 · 茶餐厅与大台阶',lakeFront:'湖侧 · 一楼正门',lakeOblique:'湖侧 · 沿窗看向大台阶',lakeSteps:'湖侧 · 大台阶正面',plazaStair:'广场 · 三楼梯口',
 awningPlan:'三楼露台 · 雨棚转角',approachPlan:'广场来路与楼梯入口',approachPhoto:'二楼正门 · 广场正对',gatePlan:'二楼正门 · 剖切平面',gateCutPlan:'二楼正门 · 斜俯剖面',streetPhoto:'二楼正门与右端三楼梯口',sinkPhoto:'二楼门外 · 柱子和洗手池',rightPlan:'一楼右门与小卖部 · 俯视',rightDoor:'一楼右门 · 进门右转',shopWall:'一楼店内 · 左墙货架',rightShop:'一楼 · 从大厅看店面与右门',
 recess:'一楼茶餐厅 · 内收门廊',entrancePlan:'一楼门廊 · 进深俯视',junction:'一楼台阶与弧窗接缝',
 posters:'二楼正门 · 斜摆广告牌',stairHead:'大台阶上口看正门',rightHall:'一楼长桌与西北风味',rightWindow:'水饺甜品与窗边座位',leftHall:'茶餐厅侧厅与窗边卡座',
 terrain:'地形总览',sitePlan:'绿坡与路口 · 俯视',outsideSteps:'大台阶与右侧绿坡',footpath:'路边小台阶与老树',roadway:'沿上坡路看小台阶',porch:'二楼正门左侧洗手池',porchPlan:'正门洗手池 · 摆向对照',angle:'阳台右门 · 向弧窗看',lakePlan:'湖侧斜门 · 两版对照',bend:'湖侧弧形转角',outside:'湖侧正视',bow:'沿弧窗与外檐',shopPlan:'小卖部与寄存柜 · 两版对照',comparison:'寄存柜与小卖部',locker:'寄存柜与一号窗口',teaDoor:'一楼茶餐厅入口',tea:'茶餐厅 · 绿卡座',stalls:'一楼窗口与吊灯',service:'门内回收台',straight:'二层正门 · 正视',grill:'门旁冰柜与烧烤炉',vent:'排烟口 · 室外',align1:'一层对齐线 · 俯视',align2:'二层对齐线 · 俯视',head:'临街楼梯间上盖',round:'圆桌与花坛',west:'西端打菜窗口',match:'照片视角 · 联排座椅',hall:'二层联排桌椅',aisle:'二层横通道',rows:'望向小卖部',line:'窗口排队区',central:'售餐窗口',windows:'沿窗座位',entry:'从餐区看正门',shop:'二楼 · 小卖部正面',kiosk:'二楼 · 小卖部入口',shelves:'二楼 · 货架',stock:'二楼 · 堆货区',pair:'双侧长凳',balcony:'二层阳台',wash:'湖侧二楼长洗手台与女厕',wash1:'一层洗手台与共用入口',street:'临路正门',roof:'屋顶与遮阳网',lake:'湖侧外立面',court:'湖侧门庭',dining:'一层侧厅',flight:'玻璃楼梯',landing:'弧窗平台',lobby:'临街楼梯入口',steps:'第一跑 · 贴左墙',return:'第一处右后折返',halfturn:'第二处右后折返',exit:'三层出口',stage:'讲台与屏幕',deck:'露台座位',third:'三楼大厅',four:'三层洗手台',arcade:'临街窗带'};
// Photo stations
// Derive the station and view direction from the two actual jambs.
function plazaCamera(dist,z,pitch,lens){
 const [a,b]=config.door.portal;
 const tx=b[0]-a[0],ty=b[1]-a[1],len=Math.hypot(tx,ty);
 return [(a[0]+b[0])/2+dist*ty/len,(a[1]+b[1])/2-dist*tx/len,z,Math.atan2(-ty,tx)*180/Math.PI,pitch,lens];
}
const stations={
 boothServe:['一楼 · 花槽与窗口',10.52,15.38,-3.14,-20.5,2.5,16],
 boothStreet:['一楼 · 木桌与长桌',39.26,10.45,-3.13,14.5,2.8,15.27],
 teaDrinks:['一楼 · 茶餐厅档口',11.21,17.73,-3.13,27.5,4,15.5],
 glassBooth:['一楼 · 沿窗卡座',18.89,4.65,-3.13,-68,6,16.5],
 teaTables:['一楼 · 卡座与花槽',16.26,6.79,-3.13,-55,3.4,17],
 firstRows:['一楼 · 右厅长桌',27.54,19.21,-3.165,81,4.8,15.4],
 dumpling:['一楼 · 水饺档到玻璃',32.51,13.81,-3.18,57.32,3.9,16.01],
 wash1:['一楼 · 水台右侧入口',-7.53,8.14,-3.1,-86,2.65,15.4],
"diningEnd":["二楼最里 · 花槽与炒粉档",-5.69,15.57,1.743,-62.9,5.94,14.74],"frontRight":["广场右侧 · 两个入口",86.96,13.70,1.48,-58.76,4.65,32.55],"stairFront":["三楼灯箱 · 正面与右侧短阶",...plazaCamera(10.837,1.6,12.25,30.10)],"stairApron":["梯口 · 台阶和停车带",...plazaCamera(18.91,6.32,15.35,38.0)],"stairInside":["梯口内 · 左侧首跑",62.48,33.12,1.58,-50.1,1.5,17.85],"landingBasins":["三楼平台 · 五个洗手盆",55.01,38.65,6.52,11.5,7.1,15.9],"parasols":["连廊 · 露台伞座",52.0206,36.8852,6.55,-161.3,3.7,16.8],"trayDeck":["三楼露天 · 梯口回收台",49.0184,35.7272,6.56,108.7,8.6,12.2],"hallEntry":["三楼大厅 · 临窗卡座",44.29,38.596,6.55,-82,1.6,15.4],"cornerShops":["三楼梯口侧 · 馄饨档",32,38.28,6.53,48,3,17.1],"teaCorner":["三楼转角 · 饮品档",43.32,41.04,6.55,82,-3,15.8],"hallGlass":["三楼大厅 · 就餐区",25.13,39.04,6.56,-97,2.64,14.7],"spicyAisle":["三楼档口 · 麻辣烫",27.49,39.14,6.54,-78,3,16.6],"deskAisle":["三楼主通道",21.3,39.45,6.54,-87,2,17.2],"serviceDesk":["三楼服务台与自选餐",15.5,39.41,6.55,-61,1.8,18.8],"returnBay":["三楼室内 · 回收凹位",-4.41,37.94,6.605,-76.1,1.55,18.95],"burgerEnd":["近露台 · 汉堡与烧腊",-2.77,37.02,6.55,-129,1,16],"stageSide":["露台 · 舞台",-7.6,19.86,6.58,-136,2,17],"stageGate":["舞台旁 · 栅门",-7.1,19.6,6.57,-157,2,30],"deckWide":["网架下 · 连体桌椅",-8.1,19.16,6.56,86,5,18.7],"tentFront":["露台 · 伸缩篷",8.45,23.26,6.56,121,2,22.6],"tentDoors":["玻璃门外 · 篷下座区",8.76,26.54,6.58,98,1,19],"enterHall":["三楼进门 · 蜜雪与转角档口",47.93,35.13,6.59,-31.9,-4.2,12.8],"hallBend":["往左前方 · 转弯看其余窗口",42.22,39.33,6.55,-78,-1,15],"roadside":["临街外墙 · 窗带",48.653,57.741,2.28,-66,-9.4,32.7],"curbside":["人行道 · 沿街",53.496,53.053,2.35,-59.5,-2.6,24.6]};
if(config.v11){
 const nav=document.querySelector('nav');
 const bar=document.createDocumentFragment();
 for(const {key,title,pose} of config.detailViews)stations['v11_'+key]=['渲染 · '+title,...pose];
 for(const {key,label,title,pose} of config.extraViews){
   const id='v11_'+key;
   stations[id]=[title,...pose];
   const button=document.createElement('button');
   button.textContent=label;button.dataset.key=id;
   buttons.push(button);bar.appendChild(button);
 }
 nav.prepend(bar);
}
for(const [key,[title,...pose]] of Object.entries(stations)){poses[key]=title;config.poses[key]=pose}
// The glass and porch both
// move with the arrival axis, independently of the road behind the trees.
const entryAngle=config.door.bearing,ex=Math.cos(entryAngle),ey=Math.sin(entryAngle);
const onEntry=(d,z,pitch,f)=>[config.door.X+d*ex,config.door.mid+d*ey,z,-90-entryAngle*180/Math.PI,pitch,f];
Object.assign(config.poses,{
 leftTrays:[53.18, 17.41, 1.462, 126.8, 5.61, 33.7],
 leftSeats:[55.564, 10.181, 1.599, -159.618, 3.995, 22.728],
 rightCounter:[53.41, 17.15, 1.58, -42, 1.3, 27.05],
 rightKiosk:[59.49, 21.43, 1.6, -28.2, 6.1, 16.53],
 lakeLeft:[8.32,-15.49,-3.49,16.84,-7.55,15.63],
 lakeFront:[29.67,-18.26,-3.49,7.85,-3.38,16.84],
 lakeOblique:[29.78,-8.38,-3.52,66.45,-5.1,15.29],
 lakeSteps:[61.93,-17.57,-3.454,-1.25,-14.65,15.29],
 plazaStair:[83.12,16.47,1.56,-60.62,1.05,51],
 towerHoods:[93.044,3.722,1.6,-48.307,-11.4,108],
 towerPhoto:[85.709,15.882,1.613,-55.882,-3.292,75.581],
 approachPhoto:[98.87,7.852,1.503,-72.649,-.115,44.582],
 streetPhoto:[108.055,6.384,1.516,-75.66,-.756,46.544],
 sinkPhoto:[69.19,20.21,1.631,-122.1,2.35,50.2],
 porch:[64.25,17.98,1.54,-130,5.6,27],
 straight:onEntry(18,1.62,-3.1,21.25),
 street:onEntry(25,1.52,-3.1,19.7),
 posters:onEntry(14,3.26,9.2,16.4),
 stairHead:[68.84,8.19,1.62,-34,1.2,20.6],
 lobby:[68.59,39.62,1.57,-135.5,-4.8,20]
});
for(const k of ['outsideSteps','footpath','roadway','terrain']){
 const pose=config.poses[k];
 pose[0]+=7.45;pose[1]-=.35;
}
if(new URLSearchParams(location.search).has('inspect')){
 for(const node of document.querySelectorAll('header,footer,#info'))node.style.display='none';
}
config.poses.shopWall=[32.08,1.7,-3.18,70,10,17.8];
config.poses.rightDoor=[30.01,-.61,-3.18,37,2,14.4];
config.poses.rightShop=[22.67,2.13,-3.22,80,-3.1,18.75];
if(config.detail){
 scene.background.setHex(0xdce3eb);
 sky.color.setHex(0xf7fbff);sky.groundColor.setHex(0xd1c8bc);
 sun.shadow.mapSize.set(4096,4096);sun.shadow.normalBias=.016;
 // A diffuse horizon and soft cloud layer give glass a sky reflection offline.
 const data=new Uint8Array(256*128*4);
 for(let y=0;y<128;y++)for(let x=0;x<256;x++){
    const i=(x+256*y)*4;
    const v=y<62?32+y*.38:149+Math.sin(x*.14+y*.22)*12+Math.cos(x*.32-y*.18)*8;
    data.set([v*.925,v,v*1.064,255],i);
 }
 const env=new THREE.DataTexture(data,256,128);
 env.mapping=THREE.EquirectangularReflectionMapping;env.needsUpdate=true;
 scene.environment=env;scene.environmentIntensity=.44;
}
if(config.white){
 scene.background.setHex(0xe7e9ec);
 sun.color.setHex(0xffffff);sky.color.setHex(0xffffff);sky.groundColor.setHex(0xe3e4e6);
 sun.position.copy(center).add(V(-44,-69,66));
 sun.shadow.normalBias=.004;sun.shadow.bias=-.00046;
}
for(const [key,label] of Object.entries(poses))el('pose').add(new Option(label,key));
let camera,controls,building,current='overall',isClose=false,dims=true,picking=false,measured=[],down,raf=0;
let treeLayer;
function setTrees(show){
 if(!treeLayer)return;
 treeLayer.visible=show;
 el('trees').classList.toggle('on',show);
 el('trees').setAttribute('aria-pressed',String(show));
 renderer.shadowMap.needsUpdate=true;
 measured=[];draw();
}
el('trees').onclick=()=>setTrees(!treeLayer.visible);
const defaults='拖动旋转　·　滚轮缩放　·　右键平移　·　双击聚焦';
function render(){
 raf=0;if(!camera||!building)return;
 renderer.render(scene,camera);
 const ax=innerWidth*.5,ay=innerHeight*.5;
 const screen=p=>{const s=p.clone().project(camera);return [(1+s.x)*ax,(1-s.y)*ay,s.z]};
 let html='';
 const line=(a,b,c,w=1,dash='')=>'<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" stroke="'+c+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>';
 const marker=(p,c,r=4)=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+r+'" fill="'+c+'" stroke="white" stroke-width="1.3"/>';
 function tag(a,b,label,c){
   let x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
   const w=Array.from(label).reduce((n,c)=>n+(c.charCodeAt(0)>255?14:8),20);
   return '<g transform="translate('+x+' '+y+') scale('+(innerWidth<640?.73:1)+')"><rect x="'+(-w*.5)+'" y="-13" rx="6" width="'+w+'" height="26" fill="'+c+'"/><text text-anchor="middle" y="5" fill="#fff" font-size="14" font-weight="600" font-family="Consolas, sans-serif">'+label+'</text></g>';
 }
 if(dims&&(current==='topPlan'||current==='rearPlan')){
   const rear=config.upper.slice(7),xy=(p,z=10.89)=>screen(V(...p,z)),green='#175b50';
   if(current==='topPlan'){
     const bow=config.edge.map(p=>xy(p,5.1).slice(0,2).join(','));
     html+='<polyline points="'+bow.join(' ')+'" fill="none" stroke="'+green+'" stroke-linejoin="round" stroke-width="2.6"/>';
   }
   for(let i=1;i<rear.length;i++)html+=line(xy(rear[i-1]),xy(rear[i]),green,3);
   for(const p of rear)html+=marker(xy(p),green,3.6);
   for(const [p,z,label,c] of [[[22,62],5.03,'二楼屋面','#a14c2c'],[[-.5,74],10.14,'三楼后翼',green]]){
     const a=xy(p,z);html+=tag(a,a,label,c);
   }
 }else if(dims&&(current==='junctionPlan'||current==='campusPlan')){
   const {paths,apron,nodes}=config.site.network;
   const xy=p=>screen(V(...p)),ink='#175b50',clay='#a84d30';
   const stroke=(points,c,w)=>{html+='<polyline points="'+points.map(p=>xy(p).slice(0,2).join(',')).join(' ')+'" fill="none" stroke="'+c+'" stroke-linejoin="round" stroke-linecap="round" stroke-width="'+w+'"/>'};
   for(const path of paths)stroke(path,ink,2.15);
   const walk=apron[0].map((p,i)=>p.map((x,k)=>(x+apron[1][i][k])/2));
   stroke(walk,clay,2.5);
   for(const p of nodes)html+=marker(xy(p),ink,4.6);
   const call=(p,q,name,c=ink)=>{html+=tag(xy(p),xy(q),name,c)};
   call(...paths[0],'临街路');
   call(...walk,'正门通道',clay);
   call(nodes[0],nodes[1],'斜坡');
   call(paths[3][0],paths[3].at(-1),'湖边路');
   call(paths[7][0],paths[7].at(-1),'西侧步道');
 }else if(dims&&current==='axisPlan'){
   const {origin,counter,store,lockerStart,lockerEnd}=config.room;
   const {X,mid,turn,guide,l,r,firstBay}=config.door;
   const xy=p=>screen(V(p[0],p[1],1)),ink='#185d51',hot='#ab442c',grey='#4b5968';
   const local=p=>[p[0]+origin[0],p[1]+origin[1]];
   const stroke=(ps,c,w)=>{for(let i=1;i<ps.length;i++)html+=line(xy(ps[i-1]),xy(ps[i]),c,w)};
   stroke([...counter.slice(7),lockerStart,lockerEnd].map(local),ink,2.7);
   stroke([...store,store[0]].map(local),grey,1.8);
   stroke(guide,ink,2);
   stroke(guide.slice(Math.round((l-firstBay)/.285),1+Math.round((r-firstBay)/.285)),hot,3.6);
   const a=xy([X,mid]),b=xy(turn),p=xy([X+20*ex,mid+20*ey]);
   html+=line(p,b,hot,2.2,'8 5')+marker(a,hot,4.8)+marker(b,hot,4.8);
   const pin=(q,dx,dy,t,c)=>{
     const v=[q[0]+dx,q[1]+dy];html+=line(q,v,c,1.4)+tag(v,v,t,c);
   };
   const k=innerWidth<560?.7:1;
   pin(b,-113*k,36,'打菜窗口转角',ink);
   pin(a,95*k,33,'二楼正门',hot);
   pin(xy(local(store[0])),70*k,-37,'小卖部',grey);
   pin(p,-80*k,-6,'广场来向',hot);
 }else if(dims&&current==='sidePlan'){
   const {front,near,far,inner,landing}=config.site.network.streetAccess;
   const a=config.door.stair[0],r=config.door.stair[1],t=r.map((x,i)=>(x-a[i])/5.15);
   const xy=(u,d,h)=>screen(V(a[0]+(u-front)*t[0]+d*t[1],a[1]+(u-front)*t[1]-d*t[0],h));
   const ink='#155e55',hot='#aa4831';
   const start=xy((near+far)/2,inner,.01),stop=xy((near+far)/2,landing,.78);
   html+=line(start,stop,hot,3)+marker(start,hot,3)+marker(stop,hot,3)+tag(start,stop,'五级台阶',hot);
   const q=xy(front+4.7,4.62,.79);html+=tag(q,q,'人行道',ink);
   const g=xy(front+3.6,2.45,.79);html+=tag(g,g,'停车带',ink);
   const p=xy(front,-2.57,.05);html+=tag(p,p,'三楼入口',ink);
 }else if(dims&&['slopePlan','slopeSidePlan'].includes(current)){
   const {sections,road}=config.site,ink='#175b50',clay='#a84d30';
   const xy=(p,z)=>screen(V(p[0],p[1],z));
   for(const i of [0,1]){
     const points=sections.map((row,j)=>xy(row[i],-5*j/(sections.length-1)).slice(0,2).join(','));
     html+='<polyline points="'+points.join(' ')+'" fill="none" stroke="'+ink+'" stroke-width="2.2"/>';
   }
   for(const [row,z,t] of [[sections[0],0,'广场上口'],[sections.at(-1),-5,'湖侧下口']]){
     const [p,q]=row.map(a=>xy(a,z));html+=line(p,q,ink,2)+tag(p,q,t,ink);
   }
   const p=xy(road,road[2]);html+=tag(p,p,'大坡',clay);
 }else if(dims&&current==='firstPlan'){
   const xy=p=>screen(V(p[0],p[1],-3.78));
   const green='#155849',clay='#a03721',grey='#435667';
   const call=(p,t,c)=>{const q=xy(p);html+=tag(q,q,t,c)};
   const pane=config.glazing[config.serviceBay],x=pane[0];
   const counter=[[-6.4,27.55],[35.72,27.55],[x-.72,15.75],[x,14.03],pane];
   for(let i=1;i<counter.length;i++)html+=line(xy(counter[i-1]),xy(counter[i]),green,2.5);
   html+=marker(xy(pane),green);
   call([11.2,27.55],'连续取餐窗',green);
   call([x,10.52],'水饺 · 甜品',green);
   const p=xy(config.glazing[16]),q=xy(config.glazing[24]);
   html+=line(p,q,clay,3);
   call([15.46,.16],innerWidth<600?'门常闭':'茶餐厅门常闭',clay);
   call([30.86,.16],'入口',green);
   call([-12,11.77],'水台与卫生间',green);
   if(innerWidth>=650){
     call([7.11,5.18],'窗边卡座',grey);
     call([4.29,14.21],'花槽卡座',grey);
     call([31.36,24.65],'长桌区',grey);
   }
 }else if(dims&&current==='wcPlan'){
   const {left,right,face,turn,pass,split}=config.wash[0];
   const xy=(x,y)=>screen(V(x,y,-3.84)),ink='#155849',clay='#a03721';
   // Outline only the walls cut by the plan. Leave all three doorways clear.
   const back=turn-1.26;
   const wall=(x,y,u,v)=>line(xy(x,y),xy(u,v),'#536260',2.6);
   html+=wall(back,right-3.86,back,split+3.86);
   for(const [door,outer] of [[right,right-3.86],[split,split+3.86]]){
     html+=wall(face,door,face,outer)+wall(face,outer,back,outer)
       +wall(back,door,turn-.597,door)+wall(turn+.597,door,face,door);
   }
   const a=xy(face+.34,left),b=xy(face+.34,right),q=xy(turn,pass);
   html+=line(a,b,ink,3)+tag(a,b,'洗手台',ink);
   const label=(p,t)=>tag(p,p,t,clay);
   const start=xy(-11.36,pass);
   html+=line(start,q,clay,3,'6 4')+label(start,'共用入口');
   for(const v of [right-1.03,split+1.03]){
     const p=xy(turn,v);
     html+=line(q,p,clay,3)+label(p,'卫生间');
   }
 }else if(dims&&current==='notchPlan'){
   const site=config.returns.inside,ink='#155849',warm='#a03721';
   const xy=p=>screen(V(...p,6.046)),edge=site.outline;
   const [,,,bevel,jamb,lip]=edge;
   const pts=[site.noodle,bevel,jamb,lip,site.till].map(xy);
   const offset=bevel[1]-lip[1];
   for(let i=1;i<pts.length;i++)html+=line(pts[i-1],pts[i],warm,3.3);
   const p=xy([lip[0]+.59,lip[1]]),q=xy([lip[0]+.59,bevel[1]]);
   html+=line(p,q,warm,1.7,'4 4')+marker(p,warm)+marker(q,warm);
   const at=xy([lip[0]+1.46,lip[1]+.97]);
   html+=tag(at,at,'向内退约 '+offset.toFixed(2)+' 米',warm);
   for(const [a,t] of [[site.noodle,'兰州拉面'],[site.till,'自选餐'],[site.roast,'烧腊'],[site.door,'工作门']]){
     const p=xy(a);html+=tag(p,p,t,ink);
   }
   html+=tag(...site.bench.map(xy),'回收台',ink);
 }else if(dims&&(current==='returnPlan'||current==='trayPlan')){
   const inside=current==='returnPlan',site=inside?config.returns.inside:config.returns.deck;
   const xy=p=>screen(V(...p,5.93)),edge=site.outline.map(xy),bench=site.bench.map(xy);
   const ink='#155849',warm='#ae4429',slate='#435667';
   const label=(p,t,c)=>{const q=xy(p);html+=tag(q,q,t,c)};
   for(let i=0;i<edge.length-(inside?1:0);i++)html+=line(edge[i],edge[(i+1)%edge.length],ink,2.5,inside?'':'6 4');
   html+=line(...bench,warm,4)+marker(bench[0],warm)+marker(bench[1],warm)+tag(...bench,'回收台',warm);
   if(inside){
     label(site.till,'自选餐',slate);label(site.roast,'烧腊窗口',slate);label(site.noodle,'兰州拉面',slate);
     label(site.door,'工作门',ink);
     html+=line(edge[0],edge.at(-1),ink,1.7,'6 4')+tag(edge[0],edge.at(-1),'凹位入口',ink);
     label([-5.86,39.62],'主通道',slate);
   }else{
     label(site.exit,'楼梯口',slate);label(site.glass,'餐厅玻璃门',slate);
     html+=tag(edge[1],edge[2],'平棚范围',ink);
     label([49.74,28.01],'伞座',slate);
   }
 }else if(dims&&current==='thirdPlan'){
   const {threshold,walk,corner,end,tea,approach}=config.hallRoute;
   const xy=p=>screen(V(...p,5.08)),ink='#125a4e',hot='#af422c';
   const call=(p,label,color=ink)=>{const a=xy(p);html+=tag(a,a,label,color)};
   function trace(points,c,w){
     const path=points.map(xy).map(p=>p.slice(0,2).join(',')).join(' ');
     html+='<polyline points="'+path+'" stroke="'+c+'" fill="none" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round"/>';
   }
   trace([end,corner,[28,corner[1]]],ink,3);
   trace([...tea,tea[0]],ink,2.5);
   const path=[[54.42,40.77],[51.92,38.22],approach,...walk.slice(0,5)];
   trace(path,'#fff',6);trace(path,hot,3.4);
   const arr=(p,q)=>{
     const [x,y]=xy(q),[u,v]=xy(p),a=Math.atan2(y-v,x-u);
     for(const s of [-1,1])html+=line([x,y],[x-12*Math.cos(a+s*.52),y-12*Math.sin(a+s*.52)],hot,3.5);
   };
   arr(threshold,walk[1]);arr(path.at(-2),path.at(-1));
   html+=marker(xy(threshold),hot);html+=marker(xy(corner),ink);
   const frontage=Math.hypot(end[0]-corner[0],end[1]-corner[1]);
   const at=u=>corner.map((x,i)=>x+u*(end[i]-x)/frontage);
   const names=['粉面','黑金卤肉饭','炊班主蒸菜','第9味馄饨','悦轻荷'];
   for(const [i,[l,r]] of (config.hallRoute.shops||[]).entries()){
     const p=xy(at((l+r)/2)),q=[p[0]-82,p[1]-40];
     html+=line(p,q,ink,1.5)+marker(p,ink,3)+tag(q,q,names[i],ink);
   }
   call(config.hallRoute.order||[50.38,42.08],'蜜雪 · 点单');
   call([34.8,43.0],'许记麻辣烫');call([38.89,37.74],'左前方转弯',hot);
   call([46.11,34.02],'三楼玻璃门','#425567');
 }else if(dims&&current==='roadPlan'){
   const [l,r]=config.door.stair,xy=p=>screen(V(...p,5)),a=xy(l),b=xy(r);
   const unit=config.survey.E.map((v,i)=>(v-r[i])/73);
   const at=(t,d)=>xy([r[0]+unit[0]*t+unit[1]*d,r[1]+unit[1]*t-unit[0]*d]);
   const ink='#135c50',hot='#ac412c',grey='#415363';
   const heel=xy(config.door.portal[0]);
   html+=line(a,at(20,0),'white',6)+line(a,at(20,0),ink,3)+line(heel,a,hot,4);
   html+=line(at(2.006,6),at(20,6),grey,2.5,'9 4');
   html+=marker(a,hot)+marker(heel,hot);
   for(const [t,d,label,c] of [[-6.1,-3.85,'上三楼入口',hot],[10,-1.55,'临街墙面',ink],[10,7.44,'道路边线',grey]]){
     const p=at(t,d);html+=tag(p,p,label,c);
   }
 }else if(dims&&['smoothPlan','roofPlan'].includes(current)){
   const points=config.edge.map(p=>screen(V(...p,5.85))).map(p=>p.slice(0,2).join(','));
   html+='<polyline points="'+points.join(' ')+'" fill="none" stroke="#176456" stroke-width="2.2"/>';
   const p=screen(V(...config.door.meeting,5.85));
   html+=marker(p,'#176456',4);
   if(current==='roofPlan'){
     const q=[p[0]-80,p[1]-40];html+=line(p,q,'#176456',1.7)+tag(q,q,'侧墙中点','#176456');
   }
 }else if(dims&&current==='insidePlan'){
   const {origin,store,lockerStart,lockerEnd,counter,trayOrigin}=config.room;
   const xy=([x,y])=>screen(V(x,y,1)),loc=([x,y])=>[x+origin[0],y+origin[1]];
   const ink='#196253',red='#ad4833',grey='#4a5768';
   const pin=(p,t,c=ink)=>tag(xy(p),xy(p),t,c);
   const stroke=(pts,c,w=2)=>{for(let i=1;i<pts.length;i++)html+=line(xy(pts[i-1]),xy(pts[i]),c,w)};
   stroke([...counter.slice(8),lockerStart,lockerEnd].map(loc),red,2.6);
   stroke([...store,store[0]].map(loc),ink,2.4);
   const entry=[config.door.X,config.door.mid],turn=config.door.turn;
   html+=line(xy([entry[0]+7*ex,entry[1]+7*ey]),xy(turn),red,1.9,'7 5')+marker(xy(turn),red);
   const callout=(p,at,label,c=ink)=>{
     html+=line(xy(p),xy(at),c,1.4)+marker(xy(p),c,3.1)+pin(at,label,c);
   };
   const narrow=innerWidth<640;
   callout(entry,[narrow?66:65,20.5],'二楼正门');
   callout(trayOrigin,[narrow?65:66.2,13.4],'回收台');
   callout([48.4,-.2],[46.7,5.58],'靠窗座位',grey);
   callout(loc(store[0]),[44.1,31.5],'小卖部');
   callout(loc(store.at(-1)),[narrow?55:53.1,27.85],'烧烤档');
   callout(turn,[26,33.5],'打菜窗口转角',red);
   callout(loc(lockerStart),[34,39.5],'寄存柜',red);
 }else if(dims&&current==='rightPlan'){
   const xy=p=>screen(V(p[0],p[1],-4.27)),color='#16574f';
   const entry=xy(config.glazing[36]),{approach,inside,rack,desk,rear,outline,threshold}=config.lakeShop;
   const a=xy(approach),b=xy(inside),tip=xy(threshold);
   const label=(p,text,c)=>tag(xy(p),xy(p),text,c);
   const k=innerWidth<690;
   for(let i=0;i<4;i++)if(i!==0)html+=line(xy(outline[i]),xy(outline[(i+1)%4]),color,2);
   html+=line(entry,a,color,2.5,'7 5')+line(a,b,color,2.5,'7 5')+marker(a,color)+marker(entry,color)+marker(b,color);
   const arrow=(p,q)=>{
     const u=Math.atan2(q[1]-p[1],q[0]-p[0]);
     for(const d of [-.54,.54])html+=line(q,[q[0]-11*Math.cos(u+d),q[1]-11*Math.sin(u+d)],color,2.6);
   };
   arrow(entry,a);arrow(a,b);
   html+=label([30.65,-2.41],'一楼右门',color)+label([35.32,4.48],'小卖部',color);
   const rackMid=rack.line[0].map((v,i)=>(v+rack.line[1][i])/2);
   html+=line(...rack.line.map(xy),'#9c5e35',4)+label(rackMid,'左墙货架','#8b5030');
   html+=label(desk,'收银台','#415568')+label(rear,'冷柜','#415568');
   if(!k)html+=label([30.74,2.81],'右转进店',color);
 }else if(dims&&current==='entrancePlan'){
   const lip=config.arc[0][1],rear=config.wash[0].right;
   const xy=(x,y)=>screen(V(x,y,-4.69)),a=xy(-4.9,lip),b=xy(-4.9,rear);
   const edge='#804634',door='#165943',ruler='#234148';
   html+=line(xy(-10.35,lip),xy(3.9,lip),edge,2,'7 4')+tag(xy(-2,lip),xy(-1,lip),'挑板外沿',edge);
   html+=line(xy(-6.7,rear),xy(.12,rear),door,3)+tag(xy(-2,rear),xy(-1,rear),'一楼门线',door);
   html+=line(a,b,ruler,2)+marker(a,ruler)+marker(b,ruler)+tag(a,b,'约 '+(rear-lip).toFixed(2)+' m',ruler);
 }else if(dims&&current==='porchPlan'){
   const xy=p=>screen(V(p[0],p[1],.83)),{ends,column,access}=config.sink;
   const a=xy(ends[0]),b=xy(ends[1]),c=xy(column),m=xy(access[0]),h=xy(access[1]);
   const note=(p,x,y,t,color)=>{
     const q=[p[0]+x,p[1]+y];
     return line(p,q,color,1.5)+tag(q,q,t,color);
   };
   const green='#14604d',old='#955435';
   const v=xy(config.sink.jamb),o=xy(config.sink.anchor);
   const [p,q]=config.sink.tangent.map(xy);
   const distance=Math.hypot(...ends[1].map((n,i)=>n-config.sink.jamb[i]));
   const step=t=>{const f=16/Math.hypot(t[0]-o[0],t[1]-o[1]);return t.slice(0,2).map((x,i)=>o[i]+f*(x-o[i]));};
   const n=step(a),r=step(q),elbow=n.map((x,i)=>x+r[i]-o[i]);
   html+=line(p,q,old,2.2,'6 4')+line(o,a,green,1.7)+line(n,elbow,green,2)+line(elbow,r,green,2);
   html+=note(p,-25,-41,'幕墙切线',old)+note(elbow,51,54,'90°',green);
   html+=line(a,b,green,3)+marker(a,green)+marker(b,green)+note(a,-45,-40,'洗手池',green);
   html+=line(b,v,'#344752',1.8,'4 4')+marker(v,'#344752')+tag(b,v,'约 '+distance.toFixed(2)+' m','#344752');
   html+=note(c,-72,31,'圆柱','#824d40')+note(v,84,-36,'正门','#394c48');
   html+=line(m,h,green,2,'3 4')+note([(m[0]+h[0])/2,(m[1]+h[1])/2],54,59,'洗手站位',green);
 }else if(dims&&current==='sitePlan'){
   const {bank,road,stairs,steps}=config.site;
   const xy=p=>screen(V(...p)),pin=(p,t,col)=>tag(xy(p),xy(p),t,col);
   const [a,b]=steps.map(xy),c='#285747';
   html+=pin(bank,'绿化坡地',c)+pin(road,'上坡路','#745537')+pin(stairs,'大台阶','#745537');
   const label=[b[0]-65,b[1]-41];
   html+=line(a,b,c,2.8)+line(b,label,c,1.6)+marker(a,c)+marker(b,c)+tag(label,label,'小台阶',c);
 }else if(dims&&(current==='lakePlan'||current==='shopPlan')){
   const {origin,store,sideDoor,lockerStart,lockerEnd,angles}=config.room;
   const local=current==='shopPlan', xy=([x,y])=>screen(V(x+(local?origin[0]:0),y+(local?origin[1]:0),1.10));
   const trace=(a,b,t,c,dash='')=>{
     const p=xy(a),q=xy(b);
     html+=line(p,q,c,dash?2.2:3,dash)+marker(p,c,3.6)+marker(q,c,3.6)+tag(p,q,t,c);
   };
   const earlier='#805a46',now='#086252';
   if(local){
     trace([21.32962,36.02323],store.at(-1),'04   12.5°',earlier,'6 4');
     trace([10.48562,40.97],[22.31225,40.45562],'04   2.5°',earlier,'6 4');
     trace(store[0],store.at(-1),'现状估计  '+angles[0]+'°',now);
     trace(lockerStart,lockerEnd,'现状估计  '+angles[1]+'°',now);
   }else{
     const {sideEnd,corner,angle}=sideDoor;
     const p=xy(sideEnd),q=xy(corner);
     const [x,y]=q;
     html+=line(xy([2.25,8.2]),xy([2.25,12.56]),earlier,2.2,'6 5');
     html+=line(p,q,now,3)+marker(p,now)+marker(q,now);
     const text=(pt,label,c)=>tag(xy(pt),xy(pt),label,c);
     html+=line(xy([1.16,10.38]),xy([2.25,10.38]),earlier,1.55)+text([.48,10.38],'04   0°',earlier);
     html+=line(xy([4.8,10.38]),xy(sideDoor.sideMid),now,1.6)+text([5.87,10.38],'05   '+angle.toFixed(1)+'°',now);
     let prev=q;
     for(const pt of config.arc.slice(1,19)){
       const next=xy(pt);html+=line(prev,next,now,2.3);prev=next;
     }
   }
 }else if(dims&&current==='gatePlan'){
   const {door:{guide,rim,pillars,stair,letters}}=config;
   const xy=p=>screen(V(...p,.15)),p=guide.map(xy),r=rim.map(xy);
   const trace=(seq,c,w,dash='')=>'<polyline points="'+seq.map(q=>q.slice(0,2).join(',')).join(' ')+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>';
   const idx=u=>Math.round((u-config.door.firstBay)/.285);
   const l=idx(config.door.l),m=idx((config.door.l+config.door.r)/2),h=idx(config.door.r);
   const ink='#176456',hot='#b94933',smoke='#535f71';
   html+=trace(p,ink,2)+trace(p.slice(l,h+1),hot,4)+trace(r,smoke,1.9,'7 5');
   for(const i of [l,m,h])html+=marker(p[i],hot,4);
   html+=trace(config.sink.ends.map(xy),ink,4);
   // Dimension the post axes from the centre of the raised lettering.
   if(letters){
     const mid=([a,b])=>a.map((n,i)=>(n+b[i])/2);
     const centre=mid(pillars),origin=xy(centre),sign=xy(mid(letters));
     const axisEnd=sign.map((n,i)=>n+1.6*(n-origin[i]));
     const axisStart=origin.map((n,i)=>n+1.25*(n-sign[i]));
     html+=line(xy(pillars[0]),xy(pillars[1]),ink,1.7)+line(axisStart,axisEnd,hot,2,'6 4')+marker(origin,hot,4);
     if(Math.abs(xy(pillars[1])[0]-xy(pillars[0])[0])>204){
       html+=tag(axisEnd,axisEnd,'西园字中线',hot);
       for(const pos of pillars){
         const metres=Math.hypot(...pos.map((n,i)=>n-centre[i]));
         html+=tag(origin,xy(pos),metres.toFixed(2)+' m',ink);
       }
     }
   }
   for(const pos of pillars)html+=marker(xy(pos),ink,5);
   const offsetLabel=(q,dx,dy,t,c)=>{
      const k=[q[0]+dx,q[1]+dy];html+=line(q,k,c,1.2)+tag(k,k,t,c);
   };
   for(const pos of pillars)offsetLabel(xy(pos),0,39,'外沿柱',ink);
   offsetLabel(p[m],-4,-56,'二楼弧形正门',hot);
   offsetLabel(r[37],-4,48,'外檐投影',smoke);
   offsetLabel(xy(config.sink.ends[1]),-26,-53,'洗手池',ink);
   offsetLabel(p[idx(3.7)],27,-55,'弧形玻璃',ink);
   const a=xy(stair[0]),b=xy(stair[1]);
   html+=line(a,b,ink,2.7)+line(xy(config.door.portal[0]),a,hot,3.4)+marker(r.at(-1),hot,5);
   offsetLabel(r.at(-1),-7,-68,'弧檐接入梯塔',hot);
 }else if(dims&&current==='approachPlan'){
   const world=p=>screen(V(...p,.10)),red='#b74533',green='#185951';
   for(const [a,b] of config.door.walk){
     const p=world(a),q=world(b);
     html+=line(p,q,red,2.6,'10 6')+marker(p,red,4);
   }
   const a=world(config.door.walk[0][1]),b=world(config.door.walk[1][1]);
   html+=tag(a,b,'广场来路',red);
   const mid=screen(V(...config.door.meeting,5.02)),l=[mid[0]+28,mid[1]-36];
   html+=line(mid,l,green,1.6)+marker(mid,green,5)+tag(l,l,'外檐接入梯口',green);
 }else if(dims&&current.startsWith('align')){
   const i=current==='align1'?0:1,y=config.wash[i].right;
   const row=x=>screen(V(x,y,i?.83:-3.87)),c='#c53b2e';
   html+=line(row(-16.92),row(i?-.07:-2.85),c,2.45,'9 4');
   for(const x of (i?[-16.18,-15.59,-8.415]:[-13.63,-15.52,-6.571]))html+=marker(row(x),c,4);
 }else if(dims&&current==='room'){
   const {origin:[x,y],fit,store}=config.room;
   for(const [l,r,label] of [
     [[-12,12.98],[-2,12.98],'10 m'],
     [[32.5,fit.main-fit.aisle/2],[32.5,fit.main+fit.aisle/2],'3.12 m'],
     [[-9.7,fit.front],[-9.7,fit.front+fit.soffit],'5.71 m'],
     [store[0],store[1],Math.hypot(store[0][0]-store[1][0],store[0][1]-store[1][1]).toFixed(2)+' m']]){
     const p=screen(V(l[0]+x,l[1]+y,1.42)),q=screen(V(r[0]+x,r[1]+y,1.42));
     const c='#904b2b';
     html+=line(p,q,c,1.55)+marker(p,c)+marker(q,c)+tag(p,q,label,c);
   }
 }else if(dims&&!isClose){
   const S=config.survey;
   for(const [a,b,dx,dy] of [['A','B',-6.4,0],['E','D',4.6,4.7],['A','C',0,-7.2]]){
     const z=a==="A"&&b==="C"&&current!=="plan"?-4.7:Math.min(clip.constant,10.83);
     const p=V(...S[a],z),q=V(...S[b],z),shift=V(dx,dy,0);
     const u=screen(p.clone().add(shift)),v=screen(q.clone().add(shift)),color='#226052';
     if(Math.max(Math.abs(u[2]),Math.abs(v[2]))>1)continue;
     html+=line(screen(p),u,color,.95,'4 3')+line(screen(q),v,color,.95,'4 3')+line(u,v,color,1.6);
     html+=marker(u,color)+marker(v,color)+tag(u,v,Math.round(p.distanceTo(q))+' m',color);
   }
 }
 if(measured.length){
    const pts=measured.map(screen);
    if(pts.length===2)html+=line(...pts,'#bd4f26',2.3)+tag(...pts,measured[0].distanceTo(measured[1]).toFixed(2)+' m','#ad4520');
    for(const p of pts)html+=marker(p,'#bd4f26',5);
 }
 el('dims').innerHTML=html;
}
function draw(){if(!raf)raf=requestAnimationFrame(render)}
function switchDim(show){dims=show;el('showDims').classList.toggle('on',show);draw()}
function measure(on){
 picking=on;measured=[];el('measure').classList.toggle('on',on);
 document.body.classList.toggle('measuring',on);
 el('info').hidden=['firstPlan','wcPlan','notchPlan','returnPlan','trayPlan','thirdPlan','topPlan','rearPlan','junctionPlan','campusPlan','slopePlan','slopeSidePlan','sidePlan','reviewPlan','roofPlan','shopNotePlan','axisPlan'].includes(current)&&!on;
 el('info').textContent=on?'依次点选两个模型表面　·　Esc 退出':isClose?'拖动环视　·　WASD 移动　·　R / F 升降':current==='smoothPlan'?'拖动旋转　·　滚轮缩放　·　点「标注」查看外沿':current==='insidePlan'?'二楼入口　·　从右向左进门　·　按照片估算':current==='room'?'二层餐区　·　尺寸为照片估算':defaults;draw();
}
function setCut(h){
 clip.constant=h;el('cut').value=h;
 el('value').textContent=h>=fullHeight?'完整':(h>0?'+':'')+h.toFixed(2)+' m';
 // Sections are lit without a shadow cast by the removed roof.
 sun.castShadow=h>=fullHeight&&!isClose;
 sun.intensity=h<fullHeight?.94:isClose?.76:1.53;
 sky.intensity=h<fullHeight?2.4:isClose?2.72:2.16;
 if(config.white){
   const exterior=['courtPlan','plantPlan','topPlan','rearPlan','junctionPlan','campusPlan','slopePlan','slopeSidePlan','sidePlan','reviewPlan','roofPlan','shopNotePlan','axisPlan','roadside','curbside','roadPlan','frontRight','stairFront','stairApron','smoothPlan','approachPhoto','towerPhoto','towerHoods','plazaStair','lakeFront','lakeSteps','lakeLeft','lakeOblique','streetPhoto'].includes(current);
   sun.castShadow=exterior&&h>=fullHeight;
   sun.position.copy(center).add(exterior?V(56,-57,91):V(-44,-69,66));
   sun.intensity=exterior?1.94:1.75;sky.intensity=exterior?1.38:1.66;
 }
 if(config.detail){
   sun.castShadow=h>=fullHeight;
   sun.intensity=isClose?1.62:1.95;
   sky.intensity=isClose?1.97:1.68;
 }
 pad.visible=grid.visible=!isClose;renderer.shadowMap.needsUpdate=sun.castShadow;
 measured=[];draw();
}
function size(){
 if(!camera)return;
 const ar=innerWidth/innerHeight;
 if(camera.isOrthographicCamera){
   const span=camera.userData.span;
   const surveyView=['firstPlan','wcPlan','notchPlan','returnPlan','trayPlan','gatePlan','porchPlan','topPlan','rearPlan','junctionPlan','campusPlan','slopePlan','slopeSidePlan','sidePlan','reviewPlan','roofPlan','shopNotePlan','axisPlan'].includes(current)&&!new URLSearchParams(location.search).has('inspect');
   const pad=surveyView?Math.min(.39,(innerWidth<1450?197:150)/innerHeight):0;
   const h=Math.max(span[0]/ar,span[1]/(1-pad))*(innerWidth<780&&!['firstPlan','wcPlan','courtPlan','plantPlan','notchPlan','topPlan','rearPlan','junctionPlan','campusPlan','slopePlan','slopeSidePlan','sidePlan','reviewPlan','roofPlan','shopNotePlan','axisPlan','thirdPlan','sketchPlan'].includes(current)?1.23:1);
   Object.assign(camera,{left:-h*ar/2,right:h*ar/2,top:h/2,bottom:-h/2});
 }else{
   camera.aspect=ar;
   const gate=stations[current]?Math.max(1,ar):Math.max(1.17,ar);
   // Off-centre framing keeps the optical axis normal to the sign while
   // including the flight on its right, even at narrow portrait widths.
   const shift=current==='stairFront'?.188:current==='stairApron'?.207:0;
   camera.filmOffset=shift*camera.getFilmWidth()*Math.min(.75,ar)*36/camera.userData.lens;
   camera.fov=Math.min(stations[current]?114:90,THREE.MathUtils.radToDeg(2*Math.atan(18/camera.userData.lens/gate)));
 }
 camera.updateProjectionMatrix();draw();
}
function lookAt(key){
 if((config.white||config.detail)&&key!==location.hash.slice(1))history.replaceState(null,'','#'+key);
 const retain=key==='plan'&&!isClose?clip.constant:fullHeight;
 if(!Object.hasOwn(poses,key)&&!buttons.some(b=>b.dataset.key===key))key='overall';
 const align=key.startsWith('align')||key.endsWith('Plan');
 current=key;isClose=!!poses[key]&&!align;setTrees(['v11_parking','v11_entrance','v11_corner','v11_porch','v11_lake','v11_stair'].includes(key)||config.detail&&['approachPhoto','streetPhoto','frontRight','towerPhoto'].includes(key)||['lakeFront','lakeLeft','lakeSteps','lakeOblique','roadside','curbside','stairFront'].includes(key)||!stations[key]&&!['courtPlan','topPlan','rearPlan','junctionPlan','campusPlan','slopePlan','slopeSidePlan','sidePlan','reviewPlan','roofPlan','shopNotePlan','axisPlan','thirdPlan','roadPlan','smoothPlan','towerPhoto','towerHoods','lakeLeft','sketchPlan','insidePlan','leftTrays','leftSeats','rightCounter','rightKiosk','lakeFront','lakeOblique','lakeSteps','plazaStair','sitePlan','terrain','approachPlan','awningPlan','gateCutPlan','gatePlan','streetPhoto','approachPhoto'].includes(key));controls?.dispose();
 let target=V(26,34,2);
 if(isClose){
   const [x,y,z,a,b,f]=config.poses[key],r=deg(a),t=deg(b);
   const fov=THREE.MathUtils.radToDeg(2*Math.atan(10.125/f));
   camera=new THREE.PerspectiveCamera(fov,innerWidth/innerHeight,.027,450);
   camera.userData.lens=f;
   const dir=V(Math.sin(r)*Math.cos(t),Math.cos(r)*Math.cos(t),-Math.sin(t));
   camera.position.copy(V(x,y,z));
   target=camera.position.clone().addScaledVector(dir,.52);
 }else{
   camera=new THREE.OrthographicCamera(-100,100,100,-100,.1,750);
   const flat=key==='plan',full=key==='overall';
   camera.userData.span=flat?[126,142]:full?[149,119]:[144,136];
   if(flat)target=V(32,37,0);
   if(!flat&&!full)target=V(26,38,key==='one'?-4:key==='three'?6:1);
   if(key==='room'){
     target=V(21,19.6,1);
     camera.userData.span=[89,61];
   }
   if(key==='firstPlan'){
     target=V(19,15.4,-4.05);camera.userData.span=[78,37.2];
   }else if(key==='wcPlan'){
     target=V(-13.49,11.61,-4.12);camera.userData.span=[13.24,9.4];
   }else if(key==='courtPlan'){
     target=V(27,-6.7,-4.15);camera.userData.span=[95,41];
   }else if(key==='plantPlan'){
     target=V(78,17,0);camera.userData.span=[47,35];
   }else if(key==='sitePlan'){
     const {origin,across,along}=config.site;
     target=V(...origin).addScaledVector(V(...across).sub(V(...origin)),6.5).addScaledVector(V(...along).sub(V(...origin)),-4.5);
     camera.userData.span=[42,40];
   }else if(key==='sidePlan'){
     target=V(70.075,34.5455,0);camera.userData.span=[19.705,21.61];
   }else if(key==='reviewPlan'){
     target=V(74.70876,7.31372,0);camera.userData.span=[52.42065,45.14595];
   }else if(key==='slopePlan'){
     const match=new URLSearchParams(location.search).get('inspect')==='1';
     target=match?V(73.919,-5.328,0):V(61.76,-5.86,0);
     camera.userData.span=match?[40.769,33.074]:[42.5,32];
   }else if(key==='slopeSidePlan'){
     target=V(58.73,-3.48,-1.7);camera.userData.span=[38,27];
   }else if(key==='roofPlan'){
     target=V(64.55778,25.91502,5);
     camera.userData.span=new URLSearchParams(location.search).get('inspect')==='1'?[20.52252,10.51153]:[24,14.5];
   }else if(key==='shopNotePlan'){
     target=V(48.419,33.2846,1.1);camera.userData.span=[36,24.7317];
   }else if(key==='axisPlan'){
     target=V(config.door.X-5.5*ex,config.door.mid-5.5*ey,1.1);
     camera.userData.span=[48,69];
   }else if(key==='junctionPlan'){
     const paired=new URLSearchParams(location.search).get('inspect')==='1';
     target=paired?V(36.5864,34.57875,0):V(43,34.3,0);
     camera.userData.span=paired?[147.31759,140.72128]:[194,194];
   }else if(key==='topPlan'){
     target=V(25.008,42.802,6);camera.userData.span=[103.87,104.84];
   }else if(key==='rearPlan'){
     target=V(15,62,5.55);camera.userData.span=[88,67];
   }else if(key==='campusPlan'){
     target=V(29.96,43.08,0);camera.userData.span=[188.57,158.43];
   }else if(key==='notchPlan'){
     target=V(-9.34,39.87,5.92);camera.userData.span=[13.58,9.97];
   }else if(key==='returnPlan'){
     target=V(-9.45,39.62,5.7);camera.userData.span=[13.6,13.9];
   }else if(key==='trayPlan'){
     target=V(52.71,33.06,5.7);camera.userData.span=[17.95,15.7];
   }else if(key==='thirdPlan'){
     const paired=new URLSearchParams(location.search).has('inspect');
     target=paired?V(45.006,38.94,5.12):V(43.7,40.31,5.12);
     camera.userData.span=paired?[24.29,21.097]:[26.7,24.84];
   }else if(key==='roadPlan'){
     target=V(58,41.4,4);camera.userData.span=[36,28];
   }else if(key==='smoothPlan'){
     target=V(35.5,15,4);camera.userData.span=[84,64];
   }else if(key==='sketchPlan'){
     target=V(45.61,31.69,1.12);camera.userData.span=[50.61,28.19];
   }else if(key==='insidePlan'){
     target=V(44,24.15,1.15);camera.userData.span=innerWidth<640?[50,54]:[53,54];
   }else if(key==='rightPlan'){
     target=V(32.95,1.36,-4.7);camera.userData.span=[12.1,10.9];
   }else if(key==='entrancePlan'){
     target=V(-3.5,9.55,-4.7);camera.userData.span=[21.6,12.6];
   }else if(key==='porchPlan'){
     const [x,y]=config.sink.ends[0];
     target=V(x,y,.8);camera.userData.span=[9.6,9.25];
   }else if(key==='lakePlan'){
      target=V(2.9,8.13,0);camera.userData.span=[17.4,14.3];
    }else if(key==='shopPlan'){
      target=V(45.5,34.35,0);camera.userData.span=[34,25];
   }else if(key==='awningPlan'){
     target=V(51.5,32.6,8.95);camera.userData.span=[23,16.5];
   }else if(key==='approachPlan'){
     target=V(config.door.X+11*ex,config.door.mid+11*ey,2.25);camera.userData.span=[44,32];
   }else if(key==='gatePlan'||key==='gateCutPlan'){
     target=V(61.91,21.19,.53);
     camera.userData.span=[34.5,14.8];
   }else if(align){
     const level=key==='align1'?0:1;
     target=V(-9.12,config.wash[level].right,level?0:-4.70);
     camera.userData.span=[19,12.8];
   }
   const [west,east]=config.door.letters||[];
   const gateNormal=west?V(east[1]-west[1],west[0]-east[0],0).normalize():V(ex,ey,0);
   camera.position.copy(target).add(key==='notchPlan'?V(96,-55,108):key==='firstPlan'?V(0,-.01,180):key==='courtPlan'?V(8,-144,131):key==='plantPlan'?V(103,-22,152):key==='wcPlan'||key==='returnPlan'?V(.01,0,180):key==='trayPlan'?V(-.007134,.007009,180):key==='topPlan'?V(-.000242,-.009997,180):key==='rearPlan'?V(117,91,112):key==='gatePlan'?V(0,0,180).addScaledVector(gateNormal,.01):key==='axisPlan'?V(.01*ex,.01*ey,180):key==='slopeSidePlan'?V(82,-145,99):key==='roofPlan'?V(87.53178,-48.35481,124.1068):key==='shopNotePlan'?V(-.00270584,-.00962696,180):key==='sidePlan'?V(65.422,-75.628,76.58):key==='reviewPlan'?V(91.77437,-39.71732,60.72647):key==='slopePlan'?V(-.003958,-.009183,180):key==='junctionPlan'?V(-.00156062,-.00987747,180):key==='campusPlan'?V(.00004492,-.01,180):key==='thirdPlan'?V(.00604,-.00797,180):key==='roadPlan'?V((config.survey.E[1]-config.survey.D[1])/7300,(config.survey.D[0]-config.survey.E[0])/7300,180):key==='sketchPlan'?V(-.00054,-.01,180):key==='awningPlan'?V(39,-151,117):key==='approachPlan'?V(152*ex,152*ey,43):key==='gateCutPlan'?V(147,-12,97):key==='porchPlan'?V(.002,0,180):key==='sitePlan'?V(-.00064,-.0018947,180):key==='room'?V(0,-42,157):(flat||align)?V(0,-.002,180):full?V(71,-148,94):V(52,-100,158));
 }
 controls=new OrbitControls(camera,canvas);
 controls.target.copy(target);controls.minDistance=.04;controls.maxDistance=350;
 controls.minZoom=.55;controls.maxZoom=125;controls.maxPolarAngle=Math.PI*.96;
 controls.zoomToCursor=!isClose;controls.rotateSpeed=isClose?-.34:.72;
 controls.panSpeed=1.18;controls.update();
 controls.addEventListener('change',draw);
 const active={trayPlan:'trayDeck'}[key]||key;
 buttons.forEach(b=>b.classList.toggle('on',b.dataset.key===active));
 buttons.find(b=>b.dataset.key===active)?.scrollIntoView({block:'nearest',inline:'nearest'});
 el('pose').value=poses[key]?key:'';
 el('focus').textContent=['trayDeck','returnBay','wash1','lakeFront','teaTables','glassBooth','firstRows','boothServe','boothStreet','teaDrinks','dumpling'].includes(key)?'看平面':isClose?'全貌':current==='topPlan'?'看退台':current==='rearPlan'?'看顶层':current==='junctionPlan'?'地图方向':current==='campusPlan'?'标图方向':current==='slopePlan'?'斜看':current==='slopeSidePlan'?'俯视':'近看';
 switchDim((key==='firstPlan'&&innerWidth>=690)||key!=='courtPlan'&&key!=='firstPlan'&&key!=='plantPlan'&&(key==='topPlan'&&!new URLSearchParams(location.search).has('inspect')||align&&!['topPlan','rearPlan','junctionPlan','campusPlan','slopePlan','slopeSidePlan','sidePlan','reviewPlan','roofPlan','shopNotePlan','smoothPlan','sketchPlan','gateCutPlan','awningPlan'].includes(key)||key==='overall'||key==='plan'||key==='room'));measure(false);setCut(({firstPlan:-3.29,wcPlan:-3.3,notchPlan:7.17,returnPlan:6.54,trayPlan:6.54,sidePlan:1.47,shopNotePlan:1.35,axisPlan:1.35,thirdPlan:6.61,sketchPlan:1.35,insidePlan:1.38,rightPlan:-3.14,entrancePlan:-3.2,porchPlan:1.26,lakePlan:1.43,shopPlan:1.48,gatePlan:1.44,gateCutPlan:2.47,align1:-3.26,align2:1.46,one:-2.65,two:1.58,room:1.58,three:6.78})[key]??retain);
 size();
}
const ray=new THREE.Raycaster();
function intersect(e){
 if(!building)return null;
 ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2),camera);
 return ray.intersectObject(building,true).find(h=>(treeLayer.visible||h.object.parent!==treeLayer&&h.object.parent.parent!==treeLayer)&&h.point.y<=clip.constant+.001)?.point;
}
canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY]});
canvas.addEventListener('click',e=>{
 if(!picking||!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return;
 const p=intersect(e);if(!p)return;
 if(measured.length===2)measured=[];
 measured.push(p);
 el('info').textContent=measured.length===2?'直线距离 '+measured[0].distanceTo(p).toFixed(2)+' 米　·　再次点击重测':'请点选终点';
 draw();
});
canvas.addEventListener('dblclick',e=>{
 if(picking)return;const p=intersect(e);if(!p)return;
 if(!isClose){
   camera.position.add(p.clone().sub(controls.target));
   camera.zoom=Math.min(100,camera.zoom*2.25);camera.updateProjectionMatrix();
 }
 controls.target.copy(p);controls.rotateSpeed=.58;controls.update();switchDim(false);
});
window.addEventListener('resize',()=>{renderer.setSize(innerWidth,innerHeight);size()});
window.addEventListener('keydown',e=>{if(e.key==='Escape'){measure(false);el('aside').hidden=true;el('guide').classList.remove('on')}});
for(const b of buttons)b.onclick=()=>lookAt(b.dataset.key);
el('reset').onclick=()=>lookAt(current);
el('showDims').onclick=()=>{if(isClose){lookAt(config.white?'smoothPlan':'plan');switchDim(true)}else switchDim(!dims)};
el('measure').onclick=()=>measure(!picking);
el('cut').oninput=e=>setCut(+e.target.value);
el('guide').onclick=()=>{el('aside').hidden=!el('aside').hidden;el('guide').classList.toggle('on',!el('aside').hidden)};
el('pose').onchange=e=>lookAt(e.target.value||'overall');
const returnViews={notchPlan:'returnBay',glassBooth:'firstPlan',firstRows:'firstPlan',boothServe:'firstPlan',boothStreet:'firstPlan',teaDrinks:'firstPlan',dumpling:'firstPlan',firstPlan:'teaTables',teaTables:'firstPlan',wash1:'wcPlan',wcPlan:'wash1',courtPlan:'lakeFront',lakeFront:'courtPlan',plantPlan:'approachPhoto',trayDeck:'trayPlan',trayPlan:'trayDeck',returnBay:'returnPlan',returnPlan:'returnBay'};
el('focus').onclick=()=>lookAt(returnViews[current]||(isClose?'overall':current==='topPlan'?'rearPlan':current==='rearPlan'?'topPlan':current==='junctionPlan'?'campusPlan':current==='campusPlan'?'junctionPlan':current==='slopePlan'?'slopeSidePlan':current==='slopeSidePlan'?'slopePlan':current==='sidePlan'?'stairFront':current==='reviewPlan'?'approachPhoto':current==='roofPlan'?'towerPhoto':current==='shopNotePlan'?'rightKiosk':current==='axisPlan'?'straight':current==='thirdPlan'?'enterHall':current==='roadPlan'?'towerPhoto':current==='smoothPlan'?'lakeLeft':current==='insidePlan'?'leftTrays':current==='rightPlan'?'rightDoor':current==='entrancePlan'?'recess':current==='porchPlan'?'porch':current==='sitePlan'?'footpath':current==='lakePlan'?'angle':current==='shopPlan'?'comparison':current.startsWith('gate')?'streetPhoto':current==='align1'?'wash1':current==='align2'?'wash':current==='one'?'dining':current==='three'?'third':'hall'));
const list=Object.keys(poses);
for(const [id,s] of [['back',-1],['next',1]])el(id).onclick=()=>lookAt(list[((poses[current]?list.indexOf(current):s>0?-1:0)+list.length+s)%list.length]);
// Translate camera and orbit centre together so an eye-level inspection
// keeps the same scale. This is a free architectural camera.
const pressed=new Set();
let moving=0,lastTick=0;
function move(now){
 moving=0;
 if(!isClose||!pressed.size||picking)return;
 const axis=(a,b)=>Number(pressed.has(a))-Number(pressed.has(b));
 const f=camera.getWorldDirection(new THREE.Vector3());f.y=0;f.normalize();
 const step=new THREE.Vector3().crossVectors(f,camera.up).multiplyScalar(axis('d','a'));
 step.addScaledVector(f,axis('w','s'));step.y=axis('r','f');
 step.normalize().multiplyScalar(Math.min(.07,(now-lastTick)/1000)*1.55);
 lastTick=now;
 camera.position.add(step);controls.target.add(step);controls.update();draw();
 moving=requestAnimationFrame(move);
}
window.addEventListener('keydown',e=>{
 const key=e.key.toLowerCase();
 if(!isClose||picking||e.altKey||e.metaKey||e.ctrlKey||!['w','a','s','d','r','f'].includes(key))return;
 e.preventDefault();pressed.add(key);
 if(!moving){lastTick=performance.now();moving=requestAnimationFrame(move)}
});
window.addEventListener('keyup',e=>pressed.delete(e.key.toLowerCase()));
window.addEventListener('blur',()=>pressed.clear());
// Soft contact shading derived from the actual furniture and partitions.
// Bake in plan once. This keeps the offline orbit view responsive.
function upperShadows(model){
 const canvas=()=>Object.assign(document.createElement('canvas'),{width:2048,height:1536});
 const mask=canvas(),ctx=mask.getContext('2d');
 ctx.setTransform(24,0,0,24,480,1200);
 model.traverse(o=>{
   if(!o.isMesh||o.material.transparent||o.parent?.name?.startsWith('07'))return;
   const a=o.geometry.attributes.position.array;
   ctx.beginPath();
   let n=0;
   for(let i=0;i<a.length;i+=9){
     if(a[i+1]<5.1||a[i+1]>6.17||a[i+4]<5.1||a[i+4]>6.17||a[i+7]<5.1||a[i+7]>6.17||a[i+2]<-50||a[i]>60)continue;
     const x=a[i],y=a[i+2],u=a[i+3],v=a[i+5],p=a[i+6],q=a[i+8];
     if((u-x)*(q-y)-(v-y)*(p-x)<.00006)continue;
     ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineTo(p,q);ctx.closePath();
     if(++n%1250===0){ctx.fill();ctx.beginPath()}
   }
   ctx.fill();
 });
 const image=canvas(),out=image.getContext('2d');
 out.fillStyle='white';out.fillRect(0,0,2048,1536);
 for(const [radius,weight] of [[12,.57],[3,.33]]){
   out.globalAlpha=weight;out.filter='blur('+radius+'px)';out.drawImage(mask,0,0);
 }
 const texture=new THREE.CanvasTexture(image);texture.flipY=false;
 return texture;
}
let contact;
function tileFinish(material){
 const study=config.white&&material.name==='地坪';
 if(!study&&!material.name.startsWith('地面砖'))return;
 const small=material.name.endsWith('小方砖');
 material.customProgramCacheKey=()=>small?'smallPavers':'floorTiles';
 material.onBeforeCompile=shader=>{
  if(study)shader.uniforms.contact={value:contact};
  shader.vertexShader='varying vec2 floorCoord; varying float heightLocal;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n floorCoord=position.xz; heightLocal=position.y;');
  const [a,b]=config.door.portal;
  const tx=b[0]-a[0],ty=b[1]-a[1],length=Math.hypot(tx,ty);
  const uv=([x,y])=>'vec2('+x.toFixed(7)+','+y.toFixed(7)+')';
  const doorTiles='vec2 rel=floorCoord-'+uv([b[0],-b[1]])+'; vec2 gateUV=vec2(dot(rel,'+uv([tx/length,-ty/length])+'),dot(rel,'+uv([ty/length,tx/length])+'));';
  shader.fragmentShader=(study?'uniform sampler2D contact;':'')+'varying vec2 floorCoord; varying float heightLocal;\n'+shader.fragmentShader.replace('#include <color_fragment>',[
   '#include <color_fragment>',
   small?'vec2 tile=floorCoord/.128;':study?'vec2 tile=floorCoord/.8;':'vec2 tile=floorCoord/.60;',
   study?doorTiles+' bool forecourt=abs(heightLocal)<.009 && gateUV.x> -6.8 && gateUV.x<3.31 && gateUV.y>0. && gateUV.y<14.3; if(forecourt) tile=gateUV/.114; bool lowerCourt=abs(heightLocal+5.)<.009; if(lowerCourt) tile=floorCoord/.184;':'',
   study?'if(heightLocal>5.01 && heightLocal<5.08)diffuseColor.rgb *= texture2D(contact,(floorCoord+vec2(20.,50.))*vec2(24./2048.,24./1536.)).r;':'',
   'vec2 seam=(.5-abs(fract(tile)-.5))/max(fwidth(tile),vec2(.0001));',
   'float shadowLine=1.-smoothstep(.0,.93,min(seam.x,seam.y));',
   'float fade=1.-smoothstep(.02,.5,max(fwidth(tile).x,fwidth(tile).y));',
   study?'if(!isOrthographic || lowerCourt) diffuseColor.rgb*=1.-(forecourt?.51:lowerCourt?.48:.145)*shadowLine*fade;':'diffuseColor.rgb*=1.-.23*shadowLine*fade;'
  ].join('\n'));
 };
}
async function start(){
 const raw=Uint8Array.from(atob(el('data').textContent),c=>c.charCodeAt(0));el('data').remove();
 const bytes=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 const {scene:model}=await new GLTFLoader().parseAsync(bytes,'');
 building=model;
 if(config.white)contact=upperShadows(model);
 treeLayer=model.children.find(n=>n.name.startsWith('07'));
 if(!treeLayer)throw Error('Missing tree layer');
 model.traverse(o=>{
   if(!o.isMesh)return;
   o.castShadow=!o.material.transparent;
   o.receiveShadow=true;
   tileFinish(o.material);
   if(config.detail){
     if(o.material.name==='窗带玻璃'){
       o.material.opacity=.57;o.material.roughness=.12;o.material.metalness=.27;
     }
     for(const m of [o.material.map,o.material.normalMap,o.material.roughnessMap])if(m)m.anisotropy=8;
   }
   if(config.white&&o.material.name==='灯面')o.material.emissive.setRGB(.43,.43,.43);
   if(config.white&&!o.material.transparent&&o.geometry.attributes.position.count<300000){
     o.geometry.computeBoundingBox();
     const b=o.geometry.boundingBox;
     if((b.max.y<-0.09&&b.max.x>22&&b.min.x<36&&b.min.z<0&&b.max.z>-9)||(b.max.x>51&&b.min.x>30&&b.min.z<-9&&b.max.z>-38&&b.min.y<5.9||b.min.y>7.9&&b.max.y<8.7&&b.min.x>9)){
        const edges=new THREE.EdgesGeometry(o.geometry,35);
        // Ignore the internal boundaries where the level lake paving is
        // divided into patches. Keep the stair nosings and kerb outlines.
        if(b.min.y<=-4.99){
          const a=edges.attributes.position.array;
          let n=0;
          for(let i=0;i<a.length;i+=6){
            if(Math.abs(a[i+1]+5)<.001&&Math.abs(a[i+4]+5)<.001)continue;
            if(n!==i)a.copyWithin(n,i,i+6);
            n+=6;
          }
          edges.setDrawRange(0,n/3);
        }
        const outlines=new THREE.LineSegments(edges,new THREE.LineBasicMaterial({color:0x44484d,transparent:true,opacity:.22,depthWrite:false}));
        outlines.raycast=()=>{};o.add(outlines);
     }
   }
   if(!o.geometry.attributes.normal)o.geometry.computeVertexNormals();
   if(o.material.transparent)o.material.depthWrite=false;
   if(o.material.name==='薄荷色雨棚')o.renderOrder=1;
   if(o.material.name==='遮阳网')o.renderOrder=2;
   if(!config.detail&&o.material.map)o.material.map.anisotropy=4;
 });
 scene.add(model);
 const fromLink=location.hash.slice(1);
 lookAt(fromLink||new URLSearchParams(location.search).get('view')||(config.white?'smoothPlan':config.detail?'approachPhoto':'overall'));
 window.addEventListener('hashchange',()=>lookAt(location.hash.slice(1)||'overall'));
 render();el('loading').remove();
}
start().catch(err=>{console.error(err);el('loading').textContent='模型载入失败，请用新版 Edge 或 Chrome 打开'});

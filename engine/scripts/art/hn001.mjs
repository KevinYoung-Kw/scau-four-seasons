// SPDX-License-Identifier: MIT
// Rebuild from the engine directory. The school's existing SVG and the
// observed HN-001 panels are the only artwork inputs. Author in metres, nose at -Z.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {resolve} from 'node:path'
const out=process.argv[2]
if(!out)throw Error('Supply a new .glb path for the standalone model')
const dependencies=await build({stdin:{contents:`
import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
Object.assign(window,{T,GLTFExporter,RoundedBoxGeometry,mergeGeometries})`,resolveDir:process.cwd()},bundle:true,write:false})
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true})
try{
 const context=await browser.newContext()
 await context.addInitScript(()=>Object.defineProperty(Element.prototype,'requestPointerLock',{value:undefined,configurable:true}))
 const page=await context.newPage()
 await page.goto('about:blank')
 await page.addScriptTag({content:dependencies.outputFiles[0].text})
 const svg=readFileSync('content/campus/scau-logo-green.svg').toString('base64')
 const data=await page.evaluate(make,svg)
 const bin=Buffer.from(data,'base64')
 writeFileSync(resolve(out),bin,{flag:'wx'})
 writeFileSync('public/models/hn001.glb.gz',gzipSync(bin,{level:9}))
 console.log('HN-001',bin.length)
}finally{await browser.close()}

async function make(svg){
 const logo=new Image()
 logo.src='data:image/svg+xml;base64,'+svg
 await logo.decode()
 const machine=new T.Group()
 machine.name='SCAU HN-001'
 const materials=new Map()
 function finish(name,color,metalness=.12,roughness=.42,map){
   const m=new T.MeshStandardMaterial({color,roughness,metalness,map:map??null})
   m.name=name
   materials.set(m,[])
   return m
 }
 const ivory=finish('Ceramic white',0xe6e8e2,.25,.34),silver=finish('Folded alloy',0xb4bfbd,.51,.36)
 const core=finish('Graphite',0x282f37,.26,.46),edge=finish('Black trim',0x12191e,.14,.42)
 const rubber=finish('Field rubber',0x16191a,.01,.91),tread=finish('Cleats',0x232626,.02,.84)
 const steel=finish('Fasteners',0xaebcbe,.67,.32),green=finish('Jade',0x0b9871,.31,.28)
 const glass=finish('Optical glass',0x123649,.5,.13),led=finish('Work lights',0xdafcff,.25,.17)
 led.emissive.set(0x293e43)
 const pi=Math.PI,V=(...a)=>new T.Vector3(...a)
 function add(g,m,p,angle=[0,0,0]){
   if(g.index)g=g.toNonIndexed()
   const q=angle.isQuaternion?angle:new T.Quaternion().setFromEuler(new T.Euler(...angle))
   g.applyQuaternion(q).translate(...p)
   materials.get(m).push(g)
 }
 function box(m,p,d,r=0,a){
   add(r?new RoundedBoxGeometry(...d,1,r):new T.BoxGeometry(...d),m,p,a)
 }
 function shaft(m,a,b,r,n=16,top=r){
   const start=V(...a),end=V(...b),axis=end.clone().sub(start)
   add(new T.CylinderGeometry(top,r,axis.length(),n),m,start.lerp(end,.5).toArray(),
     new T.Quaternion().setFromUnitVectors(V(0,1,0),axis.normalize()))
 }
 function slab(m,p,xy,d,yaw=0,b=.006){
   const shape=new T.Shape(xy.map(([x,y])=>new T.Vector2(x,y)))
   const g=new T.ExtrudeGeometry(shape,{depth:d,bevelEnabled:b>0,bevelSegments:1,bevelThickness:b,bevelSize:b,curveSegments:1})
   add(g.translate(0,0,-d/2),m,p,[0,yaw,0])
 }
 function label(name,w,h,paint){
   const canvas=document.createElement('canvas')
   canvas.width=w;canvas.height=h
   const c=canvas.getContext('2d')
   paint(c)
   const map=new T.CanvasTexture(canvas)
   map.colorSpace=T.SRGBColorSpace
   return finish(name,0xffffff,.06,.5,map)
 }
 const badge=label('School crest',1024,264,c=>{
   c.drawImage(logo,0,0,1024,264)
 })
 const serial=label('Side number',768,112,c=>{
   c.font='900 113px Arial';c.strokeStyle='#465957';c.lineWidth=8;c.strokeText('HN-',3,99)
   c.fillStyle='#00754e';c.fillText('0 0 1',211,99)
   c.fillRect(469,81,299,9)
 })
 const lab=label('Agricultural Intelligent Systems Lab',2048,352,c=>{
   c.drawImage(logo,12,14,705,188)
   c.font='bold 99px Microsoft YaHei, sans-serif'
   c.fillText('│ 农业智能系统实验室',763,158)
   c.font='bold 71px Arial';c.fillText('S O U T H   C H I N A   A G R I C U L T U R A L   U N I V E R S I T Y',35,302,1890)
   c.globalCompositeOperation='source-in';c.fillStyle='white';c.fillRect(0,0,2048,352)
 })
 for(const m of [badge,serial,lab])m.alphaTest=.18
 const grille=label('Perforated cooling panel',1024,224,c=>{
   c.fillStyle='#242c31';c.fillRect(0,0,1024,224)
   for(let j=0;j<17;j++)for(let i=0;i<66;i++){
     const x=16*i+8*(j%2),y=14*j
     c.fillStyle='#495255';c.beginPath();c.arc(x,y+1,5,0,2*pi);c.fill()
     c.fillStyle='#0a0e11';c.beginPath();c.arc(x,y,5,0,2*pi);c.fill()
   }
 })
 const decal=(m,p,w,h,angle)=>add(new T.PlaneGeometry(w,h),m,p,[0,angle,0])
 const clip=(w,h,r)=>[[-w+r,-h],[w-r,-h],[w,-h+r],[w,h-r],[w-r,h],[-w+r,h],[-w,h-r],[-w,-h+r]]
 // Folded, chamfered unibody and the dark reveal around its top plate.
 box(edge,[0,1.088,0],[2.205,.119,3.245],.048)
 box(core,[0,1.54,0],[2.26,.885,3.286],.069)
 box(silver,[0,1.983,0],[2.217,.052,3.245],.026)
 box(ivory,[0,2.011,0],[2.135,.025,3.137],.012)
 box(core,[0,1.036,0],[1.58,.066,2.81],.02)
 for(const s of [-1,1]){
   const yaw=s*pi/2
   const panel=(m,x,y,z,xy,d,b)=>slab(m,[s*x,y,z],xy,d,yaw,b)
   const side=(m,x,y,z,w,h)=>decal(m,[s*x,y,z],w,h,yaw)
   // Inset vent, painted belt, green end pieces and long folded ridges.
   panel(ivory,1.157,1.52,0,[[-1.55,-.397],[-1.324,-.282],[-1.324,.282],[-1.55,.397],
     [1.55,.397],[1.324,.282],[1.324,-.282],[1.55,-.397]],.09,.008)
   for(const end of [-1,1]){
     panel(green,1.145,1.52,1.35*end,clip(.049,.29,.027),.043,.005)
     panel(edge,1.136,1.52,1.503*end,clip(.113,.346,.036),.022,.004)
   }
   panel(silver,1.158,1.149,0,[[-1.52,-.03],[1.52,-.03],[1.321,.065],[-1.321,.065]],.102,.004)
   panel(ivory,1.158,1.881,0,[[-1.321,-.049],[1.321,-.049],[1.58,.057],[-1.58,.057]],.097,.005)
   panel(edge,1.173,1.938,0,[[-.727,.017],[.727,.017],[.616,-.042],[-.616,-.042]],.077,.003)
   panel(edge,1.217,1.454,-.464*s,clip(.593,.144,.043),.034,.006)
   side(grille,1.241,1.455,-.464*s,1.061,.216)
   box(green,[s*1.244,1.455,-.987*s],[.01,.177,.009])
   side(badge,1.212,1.712,.906*s,.665,.172)
   side(serial,1.212,1.314,.947*s,.516,.079)
   box(green,[1.212*s,1.294,.345*s],[.004,.006,.691])
   for(const t of [-1,1]){
     const x=s*.986,z=t*1.365
     const at=(u,v,w)=>[x+s*u,v,z+t*w]
     // Top electronics housings with louvers and corner marker lights.
     box(core,[s*.937,2.095,t*1.342],[.34,.183,.564],.052)
     box(silver,[s*.937,2.185,t*1.342],[.313,.034,.526],.016)
     for(let k=0;k<4;k++)box(edge,[s*.94,2.04+k*.031,t*1.625],[.224,.013,.012],.005)
     shaft(steel,at(.018,1.998,.184),at(.071,2.071,.21),.033)
     shaft(led,at(.071,2.071,.21),at(.096,2.104,.222),.03)
     // A kingpin and gusseted swivel connect every wheel to the belly.
     shaft(edge,at(0,.861,0),at(0,1.073,0),.112,24)
     shaft(steel,at(0,.918,0),at(0,.997,0),.13,24)
     shaft(silver,at(0,.856,0),at(0,.948,0),.222,8,.123)
     box(edge,at(0,.807,0),[.485,.135,.554],.029)
     box(ivory,at(0,.69,0),[.469,.116,.54],.022)
     for(const j of [-1,1]){
       for(const k of [-1,1])shaft(steel,at(.181*j,.872,.209*k),at(.181*j,.891,.209*k),.015,6)
       // Exposed inner yoke and outer, bevelled wheel fairing.
       box(silver,at(.166*j,.467,0),[.052,.362,.224],.018)
       shaft(silver,at(.14*j,.316,0),at(.192*j,.316,0),.11,24)
       shaft(core,at(.191*j,.316,0),at(.202*j,.316,0),.064,20)
     }
     const shroud=(m,u,pts,d)=>panel(m,.986+u,0,z,pts,d,.006)
     shroud(edge,.219,[[-.267,.841],[.267,.841],[.236,.165],[.196,.121],[-.196,.121],[-.236,.165]],.061)
     shroud(ivory,.254,[[-.19,.753],[.19,.753],[.161,.203],[.144,.187],[-.144,.187],[-.161,.203]],.012)
     shroud(green,.265,[[-.163,.746],[.163,.746],[.117,.708],[-.119,.708]],.004)
     box(edge,at(.215,.436,0),[.058,.492,.479],.021)
     // Deep chevron tread. The tread tips, not a floating tyre cylinder,
     // are the reference ground contact.
     shaft(rubber,at(-.119,.316,0),at(.119,.316,0),.282,40)
     for(const j of [-1,1]){
       shaft(rubber,at(.116*j,.316,0),at(.125*j,.316,0),.23,36)
       shaft(core,at(.124*j,.316,0),at(.137*j,.316,0),.173,30)
       shaft(steel,at(.133*j,.316,0),at(.147*j,.316,0),.114,24)
       for(let k=0;k<16;k++){
         const angle=k*pi/8
         const q=new T.Quaternion().setFromAxisAngle(V(1,0,0),angle)
           .multiply(new T.Quaternion().setFromAxisAngle(V(0,1,0),.41*j))
         box(tread,[x+.055*j,.295*Math.cos(angle)+.316,z+.295*Math.sin(angle)],[.139,.042,.084],.008,q)
       }
     }
   }
   // The front sensor bridge sits forward of the shell on two bolted arms.
   for(const y of [1.235,1.57]){
     box(silver,[s*.99,y,0],[.114,.09,3.965],.011)
     for(const t of [-1,1])for(const j of [1.711,1.828])
       shaft(edge,[s*1.037,y,t*j],[s*1.055,y,t*j],.019,8)
   }
   for(const t of [-1,1]){
     box(core,[s*.697,2.046,t*1.51],[.281,.054,.073],.012)
     for(let j=-3;j<=3;j++)box(led,[s*.697+.035*j,2.048,t*1.549],[.022,.023,.015],.005)
   }
 }
 for(const t of [-1,1]){
   const yaw=t<0?pi:0
   slab(ivory,[0,1.394,t*1.975],clip(1.197,.273,.023),.215,yaw,.009)
   slab(silver,[0,1.394,t*2.086],clip(1.068,.185,.047),.015,yaw)
   slab(core,[0,1.394,t*2.099],clip(1.053,.162,.045),.012,yaw)
   decal(lab,[0,1.394,t*2.114],1.286,.221,yaw)
   for(const s of [-1,1])box(green,[s*1.209,1.394,t*1.896],[.009,.443,.027],.003)
   box(silver,[0,2.058,t*1.495],[.19,.082,.165],.018)
   box(core,[0,2.119,t*1.505],[.143,.072,.143],.016)
   shaft(edge,[0,2.12,t*1.565],[0,2.12,t*1.596],.033)
   shaft(glass,[0,2.12,t*1.595],[0,2.12,t*1.602],.024)
 }
 // Mast on the forward shoulder, paired forward cameras and wiring.
 const mx=.534,mz=-1.314
 shaft(steel,[mx,2.012,mz],[mx,2.31,mz],.036)
 box(ivory,[mx,2.19,mz],[.103,.22,.105],.012)
 box(steel,[mx,2.314,mz],[.403,.037,.055],.012)
 for(const s of [-1,1]){
   const x=mx+s*.148
   box(ivory,[x,2.36,mz],[.097,.077,.088],.011)
   shaft(edge,[x,2.36,mz-.034],[x,2.36,mz-.077],.029)
   shaft(glass,[x,2.36,mz-.075],[x,2.36,mz-.083],.02)
   const path=new T.CatmullRomCurve3([V(x,2.359,mz+.033),V(x,2.369,mz+.102),V(mx+s*.046,2.248,mz+.051),V(mx+s*.044,2.105,mz+.054)])
   add(new T.TubeGeometry(path,10,.006,6,false),edge,[0,0,0])
 }
 shaft(steel,[mx,2.305,mz],[mx,2.402,mz],.022)
 shaft(edge,[mx,2.402,mz],[mx,2.866,mz],.009,10,.005)
 for(const [m,pieces] of materials){
   if(!pieces.length)continue
   const geometry=mergeGeometries(pieces)
   const item=new T.Mesh(geometry,m)
   item.name=m.name;machine.add(item)
 }
 const scene=new T.Scene()
 const bounds=new T.Box3().setFromObject(machine,true)
 if(Math.abs(bounds.min.y)>.004)throw Error('wheel datum '+bounds.min.y)
 // The campus survey reads root meshes at the placement origin without
 // parent transforms. Bake the plaza heading and wheel datum into vertices.
 for(const mesh of [...machine.children]){
   mesh.geometry.translate(0,-bounds.min.y,0).rotateY(-pi/2)
   scene.add(mesh)
 }
 const buffer=await new GLTFExporter().parseAsync(scene,{binary:true})
 let raw=''
 for(let n=0;n<buffer.byteLength;n+=24576)
   raw+=String.fromCharCode(...new Uint8Array(buffer,n,Math.min(24576,buffer.byteLength-n)))
 return btoa(raw)
}

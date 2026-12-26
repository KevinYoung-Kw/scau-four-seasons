// SPDX-License-Identifier: MIT
import {init as initNav} from 'recast-navigation'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js'
import R from '@dimforge/rapier3d-compat'
import type {SurfaceData} from '../../src/content/surface'
import type {Box} from './ground'
import type {World} from '../../src/kernel/world'
import {Parking} from './parking'
import {vehicleView,disposeVehicle} from './fleet/view'
import {attachments} from './fleet/rider'
import type {Mount} from './fleet/schema'
import {spec} from './carview'
import {Controls,el} from './controls'
import {Foley} from './foley'
import {contactFrame} from './scramble'
import {Ground,clamp,dist,off,survey,delta} from './ground'
import {additions,site} from './court'
import {campusSkin,makeControls,type CampusBody} from './body'
import {initJoints} from './jolt'
import {dimensions} from './locomotion'
import {createLens} from './lens'
import {Game,type Person} from './sim'
import {supports,smooth} from './boarding'
import {makeExpressions} from './expressions'
import {performer,fetchMotions} from './performance'
import {seatHipY} from './pose'
import {Setting,props,light} from './setting'

type Host={w:World,student:CampusBody,scene:T.Scene,renderer:T.WebGLRenderer,data:SurfaceData,boxes:Box[]}
export async function createMovement(host?:Host){
const start=performance.now()
const audio=new Foley(),input=new Controls(audio)
const json=(path:string)=>fetch(path).then(r=>r.json())
function progress(n:number,text:string){
 el('#msg').textContent=text;(el('progress') as HTMLProgressElement).value=n
}
const canvas=el('#play') as HTMLCanvasElement
const scene=host?.scene??new T.Scene(),camera=new T.PerspectiveCamera(52,1,.045,272)
const renderer=host?.renderer??new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
function resize(){
 renderer.setPixelRatio(Math.min(devicePixelRatio,Math.sqrt(2150000/(innerWidth*innerHeight)),1.65))
 renderer.setSize(innerWidth,innerHeight,false)
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()
}
if(!host){resize();addEventListener('resize',resize)}
const sunlight=host?undefined:light(scene,renderer)
const loader=new GLTFLoader()
const shades=[0xffffff,0x93bfd4,0xe8a763,0x9cb574,0xf69384,0x9ca2ce,0x72b8b8,0xddd3b6,0x9697aa]
let clips:Awaited<ReturnType<typeof fetchMotions>>
function rig(source:T.Group,i:number){
 const anchor=new T.Group(),figure=clone(source) as T.Group
 const skull:T.Mesh[]=[],face:T.Mesh[]=[]
 figure.traverse(m=>{
   if(!(m instanceof T.Mesh))return
   const name=m.material.name
   m.castShadow=true;m.receiveShadow=true;m.material=m.material.clone()
   if(['Face','Hair','Flyaways','Scrunchie','Ponytail'].includes(name))skull.push(m)
   if(m.morphTargetDictionary)face.push(m)
   if(i&&name==='Jacket')m.material.color.multiply(new T.Color(shades[i]))
   if(i&&name==='Pants')m.material.color.multiply(new T.Color(i%2?0x9aaca1:0x888094))
   if(i&&['Hair','Ponytail','Flyaways'].includes(name))m.material.color.multiply(new T.Color([0xffffff,0x946565,0xf0af8e,0x9990ac,0x6a6461,0xac7055,0x955443,0x765951,0x565566][i])).multiplyScalar(1.5)
   if(i&&name==='Scrunchie')m.material.color.multiply(new T.Color(shades[i]))
   if(i&&name==='Face'&&m.morphTargetDictionary){
     const keys=['jawWidth','eyeScale','eyeAngle','browArch','eyeSpan','cheekFullness']
     keys.forEach((key,j)=>{const n=m.morphTargetDictionary![key];if(n!==undefined)m.morphTargetInfluences![n]=.71*Math.sin(j*3.48+i*4.12+j*i)})
   }
   if(name==='Face')m.material.emissive?.setRGB(.042,.029,.021)
 })
 if(i)anchor.scale.setScalar(.957+(i*7%11)*.014)
 const driver=performer(figure,clips),expression=makeExpressions(figure,i)
 const skin=host?campusSkin(figure,host.student,i):undefined
 if(skin)anchor.add(skin.human.root)
 const pose:typeof driver=f=>{driver(f);expression(f);skin?.apply(f)}
 const ankles=['leftFoot','rightFoot'].map(n=>figure.getObjectByName(n)!)
 anchor.add(figure);scene.add(anchor)
 return {anchor,skull,pose,face,ankles,skin,dimensions:dimensions(figure)}
}
function ao(size:number,depth:number,opacity:number){
 const surface=document.createElement('canvas');surface.width=surface.height=128
 const ctx=surface.getContext('2d')!,a=ctx.createRadialGradient(64,64,4,64,64,63)
 a.addColorStop(0,'#000');a.addColorStop(.51,'#0008');a.addColorStop(1,'#0000')
 ctx.fillStyle=a;ctx.fillRect(0,0,128,128)
 const m=new T.Mesh(new T.PlaneGeometry(size,depth).rotateX(-Math.PI/2),new T.MeshBasicMaterial({map:new T.CanvasTexture(surface),transparent:true,depthWrite:false,color:0x182147,opacity}))
 scene.add(m);return m
}
function football(){
 const g=new T.IcosahedronGeometry(.12,3),p=g.attributes.position
 const points=new T.IcosahedronGeometry(1,0).attributes.position
 const colors=[],a=new T.Vector3(),b=new T.Vector3(),pink=new T.Color(0xff6043),navy=new T.Color(0x122f48),cream=new T.Color(0xfffcdf)
 for(let i=0;i<p.count;i+=3){
   a.fromBufferAttribute(p,i).normalize()
   let score=0
   for(let j=0;j<points.count;j++)score=Math.max(score,b.fromBufferAttribute(points,j).dot(a))
   const paint=score>.96?(a.y>.5?pink:navy):cream
   for(let j=0;j<3;j++)colors.push(paint.r,paint.g,paint.b)
 }
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true}))
 m.receiveShadow=m.castShadow=true;scene.add(m);return m
}
const cameraView=createLens(camera,input)
async function run(){
 progress(1,'装配校道与楼梯')
 const motions=fetchMotions()
 const atlas=host?undefined:await json('atlas.json')
 const assets=host?[{scene:makeControls()}]:Promise.all(['ning.glb','ning-low.glb','ning-varsity-low.glb'].map(p=>loader.loadAsync(p)))
 const catalog:Mount[]=await json('fleet/index.json')
 const query=new URLSearchParams(location.search)
 let mount=catalog.find(m=>m.id===query.get('vehicle'))
 const wheels=vehicleView(mount)
 const [data,boxes,deck]=await Promise.all([host?.data??survey(atlas),host?.boxes??json('east.json'),json('apron.json'),host?null:R.init(),host?null:initNav(),initJoints()])
 const ground=new Ground(data,host?boxes:boxes.concat(additions),deck,!host)
 const fresh=()=>new Game(ground,(k,x,z,v)=>audio.play(k,x,z,v),mount,!host)
 let s=fresh()
 input.yaw=s.p.yaw
 progress(2,'接通南院与门厅')
 const setting=host?undefined:new Setting(scene,atlas,data)
 const building=setting?.eastLab()
 if(!host)props(scene)
 let [car,models]=await Promise.all([wheels,assets,setting?.boot(s.p)])
 progress(3,'准备同学与车辆')
 clips=await motions
 scene.add(car.root)
 const actors=[s.p,...s.others].map((a,i)=>rig(models[host||!i?0:1+i%2].scene,i))
 if(host){
   el('#closet b').textContent='校园衣橱'
   el('#kit0').textContent='雾色常服';el('#kit1').textContent='棒球外套'
   el('#hair').parentElement!.firstChild!.textContent='发量'
   await Promise.all(actors.map(a=>a.skin!.human.ready))
 }
 const wardrobe=[actors[0]]
 const shadows=actors.map(()=>ao(.98,.85,.215))
 const prints=actors.map(()=>[ao(.238,.407,.75),ao(.238,.407,.75)])
 const anklePoint=new T.Vector3(),footFacing=new T.Vector3()
 const ball=host?new T.Group():football(),ballShadow=ao(.34,.34,.56),carShadow=ao(3.34,6.85,.64)
 const resizeShadow=()=>{
   const m=s.mount
   carShadow.scale.set(m?m.width*.51:1,1,m?m.length*.209:1)
 }
 resizeShadow()
 let home=car
 function initParking(){
   return host?new Parking(host.w,ground,catalog,s,home,model=>{
     car=model;scene.add(car.root);resizeShadow()
     input.invite=input.last='';input.preferred=-1
   }):undefined
 }
 let parking=initParking()
 const restart=()=>{
   parking?.reset();car=home;s=fresh();parking=initParking();resizeShadow()
   input.invite=input.last='';input.preferred=-1
 }
 input.fleet(catalog,mount,async next=>{
   const model=await vehicleView(next)
   if(parking)parking.dispose();else disposeVehicle(car.root)
   mount=next;home=car=model
   scene.add(car.root)
   s=fresh();parking=initParking();resizeShadow()
   input.yaw=s.p.yaw;input.pitch=.225;input.first=false;input.held.clear();input.action=[]
   input.invite=input.last='';input.lastLook=-10;input.preferred=-1
   const url=new URL(location.href)
   if(mount)url.searchParams.set('vehicle',mount.id);else url.searchParams.delete('vehicle')
   history.replaceState(null,'',url.href)
 })
 const high=new T.SpotLight(0xfff8d6,0,28,.55,.48,1.6)
 scene.add(high,high.target)
 await building
 progress(4,'校准光影')
 let last=performance.now(),debt=0,frames=0,paused=false,ready=0,bad=0
 const timing:number[]=[],cpu:number[]=[]
 const updateActor=(a:Person,dt:number)=>{
    const passenger=s.guest.guest===a&&s.guest.occupied
    const pilot=s.chauffeur.driver===a&&s.chauffeur.occupied
    const rear=!a.id&&s.rear
    const driving=!a.id&&s.onBoard||passenger||pilot
    const view=actors[a.id],shadow=shadows[a.id]
    const {anchor,pose,skull,face}=view
    a.dimensions=view.dimensions
    const range=dist(a,s.p)
    const marks=prints[a.id]
    for(const m of marks)m.visible=false
    if(a.id&&range>100){anchor.visible=shadow.visible=false;return}
    anchor.visible=true
    const seated=!!a.seat||driving
    const y=seated?a.y:ground.floor(a.x,a.z,a.y+.21,6)
    shadow.visible=!seated&&isFinite(y)
    if(shadow.visible){
      shadow.position.set(a.x,y+.008,a.z)
      shadow.material.opacity=.23*clamp(1-(a.y-y)*.88)
    }
    if(!a.id){
      view.skin?.customize(input.first&&!input.closet,input.kit,input.tail,input.face)
      for(const m of skull)m.visible=!input.first||input.closet
      for(const m of face)for(const [k,value] of Object.entries(input.face)){
        const key=m.morphTargetDictionary![k]
        if(key!==undefined)m.morphTargetInfluences![key]=value
      }
    }
    anchor.position.set(a.x,a.y,a.z)
    const t=pilot?s.chauffeur.progress:passenger?s.guest.progress:s.trip?.progress??1
    const carDoor=driving&&(!s.mount||s.mount.kind==='car')
    const walking=!seated||carDoor&&t<=.30
    const bank=driving?s.mount?smooth((t-.48)/.33):a.sit:0
    anchor.rotation.set(s.car.pitch*bank,a.yaw,s.car.roll*bank,'YXZ')
    if(driving&&s.mount&&s.riderYaw&&!a.id&&t===1)anchor.rotation.set(s.car.pitch,s.car.yaw,s.car.roll,'YXZ'),anchor.rotateY(s.riderYaw)
    if(a.id&&range>24&&frames%(range>50?5:2)!==a.id%(range>50?5:2))return
    const feet:[number,number]=[0,0]
    if(a.grounded&&walking){
      for(const i of [0,1]){
        const q=off(a,a.yaw,i?-.096:.096,.06)
        feet[i]=clamp(ground.floor(q.x,q.z,a.y+.22,1)-a.y,-.15,.17)
      }
    }
    const leg=driving&&s.mount?attachments(a,s.car,pilot?0:passenger?1:s.seatIndex,t,
       pilot?s.chauffeur.from!:passenger?s.guest.from!:s.trip?.end??a,!pilot&&!passenger&&s.ride,!pilot&&!passenger&&s.trip?.keepOpen):pilot&&s.chauffeur.from?supports(a,s.car,1,s.chauffeur.progress,s.chauffeur.from):passenger&&s.guest.from?supports(a,s.car,-1,s.guest.progress,s.guest.from):!a.id&&s.trip?supports(a,s.car,s.side,s.trip.progress,s.trip.end,rear,s.ride,s.trip.keepOpen):!a.id&&s.shutting?s.shutting.pose():{}
    if(a.id)anchor.scale.setScalar(1+(-.033+(a.id*7%11)*.012)*(pilot?1-smooth(s.chauffeur.progress/.29):passenger?1-smooth(s.guest.progress/.29):1-a.sit))
    pose({hold:contactFrame(a),time:s.time+a.id*4.17,dt,shape:a.id,grounded:a.grounded,prepare:a.prepare,
     transfer:driving?t:undefined,carDoor,bars:driving&&!!s.mount&&['bike','board','trike','cart'].includes(s.mount.kind),openMount:driving&&!!s.mount&&s.mount.kind!=='car',speed:walking?a.speed:0,travel:a.travel,turn:a.turn,
     crouch:a.crouch,landing:a.landing,air:a.air,vy:a.vy,vault:a.vault,sit:a.sit,driving,passenger:passenger||rear,rear,side:pilot?1:passenger?-1:s.side,steer:s.car.steer,
     kick:a.kick,carry:a.carry,wave:a.wave,look:a.look,feet,wheel:[spec.wheel[0]-spec.seat[0],seatHipY+spec.wheel[1]-spec.seat[1],spec.wheel[2]-spec.seat[2]],
     gait:!walking||a.kick||a.climb||!a.grounded?undefined:a.stride,
     sole:!walking||a.kick||a.climb||!a.grounded?undefined:(i,x,z)=>a.stride.solve(a,ground,i,x,z,anchor.scale.x),tail:a.id?.46+((a.id*17)%10)*.102:input.tail,...leg})
    if(range<23&&!seated&&a.grounded){
      for(let i=0;i<2;i++){
        const j=view.ankles[i],m=marks[i]
        j.updateWorldMatrix(true,false)
        anklePoint.set(0,-.092,.057).applyMatrix4(j.matrixWorld)
        footFacing.set(0,0,1).transformDirection(j.matrixWorld)
        const y=ground.floor(anklePoint.x,anklePoint.z,a.y+.22,.6)
        if(!isFinite(y)||anklePoint.y-y>.16)continue
        m.visible=true;m.position.set(anklePoint.x,y+.006,anklePoint.z)
        m.rotation.y=Math.atan2(footFacing.x,footFacing.z)
        m.material.opacity=.69*clamp(1-(anklePoint.y-y)/.16)
      }
    }
 }
 const draw=(dt:number)=>{
   const c=s.car,b=s.ball
   input.ui(s,dt)
   if(wardrobe[input.kit]&&actors[0]!==wardrobe[input.kit]){
     actors[0].anchor.visible=false;actors[0]=wardrobe[input.kit]
   }
   car.root.position.set(c.x,c.y,c.z);car.root.rotation.set(c.pitch,c.yaw,c.roll,'YXZ')
   car.draw(s,input.first&&s.ride)
   const beam=c.at(0,Math.min(.86,c.dims.height*.42),c.dims.length/2+.08),to=c.at(0,0,13)
   high.position.set(beam.x,beam.y,beam.z);high.target.position.set(to.x,to.y,to.z);high.intensity=c.lights?110:0
   carShadow.position.set(c.x,c.y+.024,c.z);carShadow.rotation.set(c.pitch*.4,c.yaw,c.roll*.4,'YXZ')
   ball.position.set(b.x,b.y,b.z);ball.rotation.set(b.rotation,0,-b.rotation*.52)
   const y=ground.floor(b.x,b.z,b.y+.03)
   ballShadow.visible=!host&&isFinite(y)&&!b.held
   if(ballShadow.visible)ballShadow.position.set(b.x,y+.008,b.z)
   updateActor(s.p,dt)
   for(const a of s.others)updateActor(a,dt)
   camera.aspect=canvas.width/canvas.height
   cameraView(s,dt)
   setting?.update(camera.position);sunlight?.(camera.position)
   audio.update({...s.p,transferring:!!s.trip,index:s.seatIndex,yaw:input.yaw,car:c,inside:s.ride&&(!s.mount||s.mount.kind==='car'||s.mount.kind==='bus'),indoor:s.p.z<546&&s.p.z>493||Math.abs(s.p.x-site.depot[0])<5})
   if(!host)renderer.render(scene,camera)
 }
 const stats=()=>({ready,frames,timing,cpu,bad,errors:setting?.errors??[],calls:renderer.info.render.calls,tri:renderer.info.render.triangles,render:renderer.getContext().getParameter(7937)})
 const snapshot=()=>({time:s.time,p:s.p.point(),yaw:s.p.yaw,car:s.car,ride:s.ride,rear:s.rear,seat:s.seatIndex,pilot:s.chauffeur.driver?.id,pilotPhase:s.chauffeur.phase,trip:s.trip?.progress,ball:s.ball,events:s.events,guest:s.guest.guest?.id,guestState:s.guest.phase,hint:s.hint(),first:input.first,npc:s.others.map(a=>[a.x,a.z,a.intent.reason])})
 const step=()=>{
   if(input.restart){
     restart();input.restart=false;input.first=false;input.yaw=s.p.yaw;input.pitch=.225;input.lastLook=-10
   }
   if(!paused){const i=input.input(s);parking?.input(s,i);s.step(i);parking?.sync()}
 }
 const frame=(now:number)=>{
   const begin=performance.now(),elapsed=Math.max(0,now-last)
   last=now
   if(!paused&&!document.hidden){
     debt+=Math.min(100,elapsed)
     if(elapsed>100)bad++
     while(debt>=1000/60){step();debt-=1000/60}
     draw(Math.min(.09,elapsed/1000));frames++
     if(frames>6){timing.push(elapsed);cpu.push(performance.now()-begin)}
     if(timing.length>1800){timing.shift();cpu.shift()}
   }
   requestAnimationFrame(frame)
 }
 draw(1/60)
 if(!host)await renderer.compileAsync(scene,camera)
 await new Promise(requestAnimationFrame)
 progress(5,'东实南院')
 el('#start').hidden=true
 last=performance.now();ready=last-start
 ;(window as any).wushanNext={stats,snapshot}
 if(new URLSearchParams(location.search).has('qa'))Object.assign((window as any).wushanNext,{
    game:()=>s,input,scene,camera,renderer,draw,stop:(v:boolean)=>{paused=v},actors,advance:(n:number)=>{for(let j=0;j<n;j++)s.step(input.input(s));draw(n/60)}
 })
 if(!host)requestAnimationFrame(frame)
 if(!host)loader.loadAsync('ning-varsity.glb').then(model=>{
   wardrobe[1]=rig(model.scene,0);wardrobe[1].anchor.visible=false
 })
 return {game:()=>s,camera,input,step,frame:(dt:number)=>{draw(dt);frames++},restart}
}
return run()
}

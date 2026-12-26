// SPDX-License-Identifier: MIT
// Live C02 joint measurements. node --import tsx next/tools/fleet/shuttle-probe.mjs
import {readFileSync} from 'node:fs'
import {Vector3,Box3,Triangle} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {seatHipY,makePose} from '../../src/pose.ts'
import {Person} from '../../src/sim.ts'
import {Motor} from '../../src/drive.ts'
import {journey,shuttle,shuttleSupports,cartPush} from '../../src/fleet/shuttle.ts'
import assert from 'node:assert/strict'

globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1,data:new Uint8ClampedArray(4),close(){}})
const dir='local/v15/rebind/'
const bytes=readFileSync(dir+'ning.glb')
const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'')
const bone=n=>scene.getObjectByName(n)
const read=n=>bone(n).getWorldPosition(new Vector3())
const run=makePose(scene)
const body=bone('Body'),ranges=JSON.parse(readFileSync(dir+'bind/ning.parts.json')).Body
const hands=['L','R'].map(side=>{
  const i=ranges.findIndex(part=>part.name==='Hand.'+side)
  assert(i>=0)
  const first=ranges[i].start,end=ranges[i+1]?.start??body.geometry.attributes.position.count
  return Array.from({length:end-first},(_,j)=>first+j)
})
function faces(mesh,target,extent){
  const {index,attributes:{position}}=mesh.geometry
  const box=new Box3().setFromCenterAndSize(target,new Vector3(...extent))
  const out=[]
  for(let i=0;i<index.count;i+=3){
    const tri=new Triangle().setFromAttributeAndIndices(position,index.getX(i),index.getX(i+1),index.getX(i+2))
    if(tri.intersectsBox(box))out.push(tri)
  }
  assert(out.length)
  return out
}
function distanceToBody(actor,faces,offset,side){
  const point=new Vector3(),near=new Vector3(),axis=new Vector3(0,1,0)
  let d=Infinity,delta,penetration=0
  body.skeleton.update()
  for(const i of hands[side]){
    body.getVertexPosition(i,point).applyAxisAngle(axis,actor.yaw).add(actor).sub(offset)
    if(point.z>2.937&&point.z<3.79)penetration=Math.max(penetration,(point.x>0?1.214:1.188)-Math.abs(point.x))
    for(const face of faces){
      const ds=face.closestPointToPoint(point,near).distanceToSquared(point)
      if(ds<d){d=ds;delta=near.clone().sub(point)}
    }
  }
  assert(penetration<.003,'Hand behind coach door panel')
  if(process.argv.includes('--directions'))console.log('gap',side,+(penetration*1000).toFixed(1),delta.multiplyScalar(1000).applyAxisAngle(axis,-actor.yaw).toArray().map(Math.round).join(','))
  return Math.sqrt(d)*1000
}
const worst=rows=>rows.sort((a,b)=>b[0]-a[0])[0]?.map(d=>typeof d==='number'?+d.toFixed(3):d)
for(const id of ['coach','s76zijing','cart']){
  const m=JSON.parse(readFileSync(dir+'fleet/'+id+'.json'))
  const c=new Motor(0,0,0,0,m)
  const art=(await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(dir+'fleet/'+id+'.glb')).buffer,'')).scene
  const portals=id==='coach'?m.doors.map(d=>({
     handle:faces(art.getObjectByName(d.meshes[0]),new Vector3(...d.handle),[.035,.075,.14]),
     rail:faces(art.getObjectByName('body'),new Vector3(...d.rail).add(new Vector3(0,.22,0)),[.094,.57,.096])
  })):[]
  for(const index of m.seats.keys()){
    const seat=m.seats[index]
    const start=c.at(...seat.exit)
    const a=new Person(0,start.x,start.z,0)
    const n=Math.ceil(journey(m,index)*60)
    const feet=[],wrist=[],grips=[],footVel=[],head=[],handles=[],rails=[]
    const prev=[]
    for(let k=0;k<=n;k++){
      const t=k/n
      shuttle(c,a,t,index,start,start,0,false)
      const ties=shuttleSupports(a,c,index,t,start)
      run({time:k/60,dt:1/60,speed:a.speed,travel:a.travel,turn:0,crouch:a.crouch,air:0,vy:0,
        vault:0,sit:a.sit,driving:true,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0],openMount:true,bars:id==='cart',...ties})
      scene.updateMatrixWorld(true)
      head.push([read('head').y+a.y,t])
      for(const [i,side] of ['left','right'].entries()){
        const local=read(side+'Foot')
        const world=local.clone().applyAxisAngle(new Vector3(0,1,0),a.yaw).add(a)
        if(prev[i])footVel.push([world.distanceTo(prev[i])*1000,t,i])
        prev[i]=world
        if(ties.mountPlant>.999){
          const err=local.distanceTo(new Vector3(...ties.mountFeet[i]))
          assert(Number.isFinite(err))
          feet.push([err*1000,t,i])
        }
        if(ties.reachWeight>.999&&ties.side===(i?1:-1)){
          wrist.push([read(side+'Hand').distanceTo(new Vector3(...ties.reach))*1000,t,i])
          if(id==='coach'&&index<2){
            const d=m.doors[index],s=d.slide
            const handle=k/60<.82
            const offset=handle?new Vector3(s[0]*Math.min(1,c.door/.22),0,s[2]*Math.max(0,(c.door-.18)/.82)):new Vector3()
            const gap=distanceToBody(a,handle?portals[index].handle:portals[index].rail,offset,i)
            if(handle)handles.push([gap,t]);else rails.push([gap,t])
          }
        }
        if(ties.mountHold>.999){
          grips.push([read(side+'Hand').distanceTo(new Vector3(...ties.mountHands[i]))*1000,t,i])
        }
      }
    }
    if(id==='coach'&&index<2){
      assert(worst(handles)?.[0]<3,'Missed release')
      assert(worst(rails)?.[0]<3,'Missed jamb')
    }
    assert(worst(feet)?.[0]<22,'Ankle error at '+id+' '+index)
    assert(worst(footVel)?.[0]<95,'Foot discontinuity at '+id+' '+index)
    if(grips.length)assert(worst(grips)[0]<6,'Control grip error')
    if(wrist.length)assert(worst(wrist)[0]<20,'Brace reach error')
    console.log(id,index,JSON.stringify({ankleMM:worst(feet),stepMM:worst(footVel),reachMM:worst(wrist),gripMM:worst(grips),headM:worst(head),handle:worst(handles),rail:worst(rails)}))
  }
}

// Forward walk, jog, turning, full stop and reverse. Compare both wrist
// bones with the fixed bar and each actual contact shoe with the ground.
{
  const m=JSON.parse(readFileSync(dir+'fleet/cart.json'))
  const c=new Motor(0,0,0,0,m),a=new Person(0,0,0,0)
  const seat=m.seats[0],wrists=[],feet=[],slide=[],lift=[0,0]
  const prior=[]
  for(let i=0;i<640;i++){
    const v=i<130?i*.02:i<210?2.6:i<340?(340-i)*.02:i<380?0:i<438?-(i-380)*.02:-1.16
    c.speed=v;c.omega=i>=132&&i<188?.68:0
    c.yaw+=c.omega/60
    c.x+=v*Math.sin(c.yaw)/60;c.z+=v*Math.cos(c.yaw)/60
    for(const t of c.axles.patches)t.rotation+=(v-c.omega*t.x)/t.radius/60
    a.yaw=c.yaw;a.place(c.at(seat.hip[0],seat.hip[1]-seatHipY,seat.hip[2]))
    const q=cartPush(c,a)
    run({time:i/60,dt:1/60,speed:0,travel:0,turn:0,crouch:0,air:0,vy:0,vault:0,
      sit:0,driving:true,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0],openMount:true,...q})
    scene.updateMatrixWorld(true)
    for(const [j,side] of ['left','right'].entries()){
      const ankle=read(side+'Foot')
      wrists.push([read(side+'Hand').distanceTo(new Vector3(...q.mountHands[j]))*1000,i,j])
      feet.push([ankle.distanceTo(new Vector3(...q.mountFeet[j]))*1000,i,j])
      const world=ankle.applyAxisAngle(new Vector3(0,1,0),a.yaw).add(a)
      lift[j]=Math.max(lift[j],world.y-.096)
      if(prior[j]&&Math.abs(v)>.52){
        const {phase,duty}=q.gait
        const p=(phase+j*.5+duty*.5+2)%1
        if(p>.073&&p<duty-.073)slide.push([world.distanceTo(prior[j])*1000,i,j])
      }
      prior[j]=world
    }
  }
  assert(worst(feet)[0]<5&&worst(wrists)[0]<5&&worst(slide)[0]<3&&lift.every(y=>y>.09))
  console.log('cart push',JSON.stringify({ankleMM:worst(feet),gripMM:worst(wrists),stanceMM:worst(slide),lift}))
}

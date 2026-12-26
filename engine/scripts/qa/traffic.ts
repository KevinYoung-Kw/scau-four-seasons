// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {ready} from '../../src/kernel/physics'
import {World} from '../../src/kernel/world'
import {toVehicle,vehicleBody} from '../../src/systems/riding'
import {plane,wave,vadd} from '../../src/kernel/math'
import {writeFileSync,mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import type {Fact} from '../../src/kernel/events'
import type {Entity} from '../../src/content/schema'
await ready()
const campus=compile(loadSources('campus'),'campus')
export function trafficFixture(first='blue',second='blue',x=0,angle=0,pin=false,dir=1,chain=false){
 const car=(name:string,key:string,x:number,z:number,yaw:number)=>{
  const e=structuredClone(campus.entities.find(t=>t.view?.asset===name&&t.ride)!)
  const s=e.ride!
  delete e.view;delete e.tags;delete s.parkPitch;delete s.access
  e.yaw=yaw;e.id=key;e.p=vehicleBody([x,.003,z],s,yaw,0);s.parking=['bay'];s.noRide=[]
  return e
 }
 const a=car(first,'driver',0,0,dir===1?0:Math.PI),b=car(second,'target',x,-12,angle)
 const e=a.ride!
 const origin=vadd([0,.01,0],toVehicle(e.cabin?e.cabin.entry[0]:[-.715,0,0],a.yaw!,0));origin[1]=.016
 const length=b.body!.shape==='box'?(Math.abs(Math.cos(angle))*b.body!.size[2]+Math.abs(Math.sin(angle))*b.body!.size[0])/2:0
 const rows:Entity[]=[{id:'place',p:origin,name:'place',anchor:{target:a.p}},{id:'bay',name:'bay',p:[4,.01,-4],anchor:{target:[4,0,-8]}},a,b,
 {id:'ground',name:'lane',p:[0,-.25,0],body:{mode:'fixed',shape:'box',size:[300,.5,300]}}]
 if(chain)rows.push(car(second,'later',x,-12-2*length-.28,angle))
 if(pin)rows.push({id:'wall',name:'wall',p:[0,1,-12-length-.49],body:{mode:'fixed',shape:'box',size:[6,2,.6]}})
 const def=compile([{file:'custom.json',data:{id:'lane',schema:1,map:'lane',title:'撞击',spawn:'place',entities:rows}}],'lane')
 const w=new World(def)
 w.advance(12);w.run({type:'use'},'player')
 assert.equal(w.actor.transition?.host,a.id)
 w.advance(w.actor.transition.duration+2);assert.equal(w.actor.riding,a.id)
 w.request({type:'move',forward:dir,right:0},'player')
 return {w,a,b,def}
}

export function trafficTrial(first='blue',second='blue',offset=0,angle=0,pin=false,dir=1,chain=false){
  const {w,b,def}=trafficFixture(first,second,offset,angle,pin,dir,chain)
  try{
    const t=w.state.vehicles.target,p=w.physics
    const start=w.position(b.id),events:Fact[]=[]
    const body=p.object('target'),driver=p.object('driver')
    let minDistance=0,hitAt=-1,ending=920
    for(let i=0;i<ending;i++){
      const batch=w.step()
      events.push(...batch.filter(e=>e.type.startsWith('vehicle.')))
      if(hitAt<0&&batch.some(e=>e.type==='vehicle.displaced')){
        hitAt=i;ending=i+490
        // Capture sideways motion even when the rolling speed is zero.
        const copy=new World(def)
        try{copy.load(w.save());assert.deepEqual(copy.state.vehicles.target.coast,t.coast)}
        finally{copy.dispose()}
      }
      for(let a=0;a<driver.numColliders();a++)for(let b=0;b<body.numColliders();b++){
        const contact=driver.collider(a).contactCollider(body.collider(b),.1)
        if(contact)minDistance=Math.min(minDistance,contact.distance)
      }
      if(hitAt>=0&&i===hitAt+2)w.request({type:'move',forward:0,right:0,brake:true},'player')
    }
    const travel=plane(start,w.position(b.id)),yaw=wave(t.yaw-angle)
    const onward=chain?plane(def.entities.find(e=>e.id==='later')!.p,w.position('later')):0
    const pushes=events.filter(e=>e.type==='vehicle.displaced')
    assert.ok(hitAt>0&&travel>.0001,`no movement ${first} / ${second} ${angle} ${offset}`)
    assert.ok(minDistance>=-.002,`shell overlap ${minDistance}`)
    assert.equal(t.coast,undefined)
    assert.ok(events.some(v=>v.type==='vehicle.parked'&&v.subject===b.id))
    assert.ok(!pin||travel<.19&&pushes.length===1,'wall reactivated a pinned body')
    assert.ok(!chain||onward>.1&&pushes.some(v=>v.subject==='later'&&v.target===b.id))
    return {first,second,offset,angle,pin,dir,chain,hitAt,travel,yaw,minDistance,onward,events}
  }finally{w.dispose()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const rows=[]
  const designs=['blue','cycle','sedan','coach']
  for(const a of designs){
    for(const b of designs)rows.push(trafficTrial(a,b),trafficTrial(a,b,0,Math.PI/2),trafficTrial(a,b,.46,Math.PI/2))
    rows.push(trafficTrial(a,'blue',0,0,true),trafficTrial(a,'blue',0,0,false,-1),trafficTrial(a,'blue',0,0,false,1,true))
  }
  const dir=process.env.QA_OUT??'local/traffic'
  mkdirSync(dir,{recursive:true})
  writeFileSync(dir+'/report.json',JSON.stringify(rows))
  console.log({passed:rows.length,travel:Math.max(...rows.map(r=>r.travel)),minDistance:Math.min(...rows.map(r=>r.minDistance))})
}

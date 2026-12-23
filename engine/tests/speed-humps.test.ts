// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {designs} from '../scripts/qa/vehicle-designs'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Entity,Pack,Vec} from '../src/content/schema'
import type {SpeedHump} from '../src/content/speedHumps'
import {Physics,ready} from '../src/kernel/physics'
import {HZ,rest,type Vehicle} from '../src/kernel/protocol'
import {advanceChassis,parkingPose} from '../src/systems/chassis'
import {vehicleBody} from '../src/systems/riding'

await ready()
const campus=compile(loadSources('campus'),'campus')
const models=designs(campus.entities)
const model=(id:string)=>models.find(e=>e.id==='fleet.'+id)!
const start:Vec=[0,0,10]
const data:Pack={schema:1,map:'test',id:'test',title:'test',spawn:'test.entry',entities:[
  {id:'test.entry',name:'entry',p:start,anchor:{target:[0,0,0]}},
  {id:'test.floor',name:'floor',p:[0,-.2,0],body:{mode:'fixed',shape:'box',size:[28,.4,28]}}
]}
const track=compile([{data,file:'test.json'}],'test')
const wide:SpeedHump={id:'test.wide',kind:'large',center:[0,0,0],along:[1,0],height:.06,halfLength:.88,halfWidth:6.05,taper:1.1}
const narrow:SpeedHump={...wide,id:'test.small',kind:'small',height:.039,halfLength:.16}

function drive(p:Physics,e:Entity,at:Vec,end:number,speed:number,powered=false){
  const yaw=Math.PI/2
  const v:Vehicle={yaw,speed,support:0,roll:0,pitch:0,steer:0,steerRate:0,side:1,lastBell:-HZ,
    odometer:0,wheelTravel:0,frontTravel:0}
  const pose=parkingPose(p,e,at,yaw)
  assert(pose,e.id+' start')
  at=pose.p;v.pitch=pose.pitch;v.roll=pose.roll
  const controls={...rest(),forward:powered?Math.sign(speed):0}
  let up=-Infinity,down=Infinity,lift=0,upAt=0,downAt=0,bank=0
  for(let i=0;i<HZ*4;i++){
    const before=at[0],speedBefore=v.speed
    const q=advanceChassis(p,e,v,at,controls,0,powered,()=>undefined)
    assert(!q.blocked,e.id+' '+q.blocked?.id+' at '+at)
    p.world.step()
    at=q.foot
    if(v.pitch>up){up=v.pitch;upAt=at[0]}
    if(v.pitch<down){down=v.pitch;downAt=at[0]}
    if(Math.abs(v.roll)>Math.abs(bank))bank=v.roll
    lift=Math.max(lift,at[1]-.003)
    if((at[0]-end)*speed<=0){
      // Interpolate the speed at the same exit plane, not the same tick.
      const exit=speedBefore+(v.speed-speedBefore)*(before-end)/(before-at[0])
      return {exit,up,down,lift,upAt,downAt,bank}
    }
  }
  assert.fail(e.id+' stalled at '+at)
}

function pass(e:Entity,hump?:SpeedHump,z=0,speed=e.ride!.cart?4.8:5.8,powered=false){
  const s=e.ride!
  const reach=Math.max(Math.abs(s.frontHub?.[2]??0),s.rearHub?.[2]??0,s.wheelbase/2)
  const x=(reach+1.45)*Math.sign(speed)
  const at:Vec=[x,.003,z]
  const rig={...e,p:vehicleBody(at,s,Math.PI/2,0),yaw:Math.PI/2}
  const p=new Physics({...track,entities:[...track.entities,rig]},start,hump?[hump]:[])
  try{return drive(p,rig,at,-x,speed,powered)}finally{p.dispose()}
}

test('speed humps / every campus chassis clears both profiles and dissipates energy',()=>{
  // Include the governor speed: a small wheel can leave a steep crest,
  // but airborne frames must not turn the obstacle into a speed boost.
  for(const e of models)for(const speed of new Set([Math.min(5.8,e.ride!.maxSpeed),e.ride!.maxSpeed])){
    const flat=pass(e,undefined,0,speed)
    for(const h of [wide,narrow]){
      const r=pass(e,h,0,speed),name=e.id+' '+h.kind+' '+speed
      assert(r.exit>0&&r.exit<flat.exit-.001,name+' exit '+r.exit+' flat '+flat.exit)
      assert(r.lift>.01&&r.up-r.down>.01,name+' vertical response')
      if(h===wide)assert(r.upAt>0&&r.downAt<0&&r.up>.005&&r.down<-.005,name+' pitch sequence')
    }
  }
})

test('speed humps / a shuttle rides on its axles, in forward and reverse',()=>{
  const e=model('zijing')
  for(const speed of [5.8,-5.8]){
    const a=pass(e,wide,0,speed),b=pass(e,narrow,0,speed),flat=pass(e,undefined,0,speed)
    assert(a.lift>b.lift&&a.up-a.down>b.up-b.down)
    assert(Math.abs(a.exit)<Math.abs(b.exit)&&Math.abs(b.exit)<Math.abs(flat.exit))
    assert.equal(Math.sign(a.exit),Math.sign(speed))
    // The axle nearest the crest rises first, not both at the vehicle centre.
    assert(Math.abs(a.upAt+e.ride!.frontHub![2])<.5)
    assert(Math.abs(a.downAt+e.ride!.rearHub![2])<.5)
  }
})

test('speed humps / one loaded track rolls the body even when its centre misses the hump',()=>{
  const e=model('zijing'),flat=pass(e),both=pass(e,wide)
  for(const side of [-1,1]){
    const r=pass(e,wide,side*(wide.halfWidth+.10))
    assert(r.bank*side>.005)
    assert(r.exit>both.exit&&r.exit<flat.exit)
  }
})

test('speed humps / slow powered approaches do not stick or reverse',()=>{
  for(const id of ['cycle','blue','cart','zijing'])for(const h of [wide,narrow]){
    for(const speed of [.5,-.5]){
      const r=pass(model(id),h,0,speed,true)
      assert(r.exit*speed>0&&r.lift>.01,id+' '+h.kind+' '+speed)
    }
  }
})

test('speed humps / two-wheelers can ride the taper or bypass either end',()=>{
  for(const id of ['blue','cycle']){
    const e=model(id),flat=pass(e),centre=pass(e,wide)
    for(const side of [-1,1]){
      const lower=pass(e,wide,side*(wide.halfWidth-wide.taper/2))
      const clear=pass(e,wide,side*(wide.halfWidth+.4))
      assert(lower.lift>.02&&lower.lift<centre.lift)
      assert(lower.exit>centre.exit&&lower.exit<flat.exit)
      assert(Math.abs(clear.exit-flat.exit)<1e-5&&clear.lift<.001)
    }
  }
})

test('speed humps / real Zijing west landing, both bypasses and the existing gate strips',()=>{
  for(const id of ['blue','cycle','zijing']){
    const p=new Physics(campus,[282,3,475])
    try{
      const e=model(id)
      const cross=(z:number)=>drive(p,e,[286,2.75,z],278,6.8)
      const centre=cross(481.94)
      assert(centre.upAt>282&&centre.downAt<282&&centre.up>0&&centre.down<0)
      if(!e.ride!.cabin)for(const z of [477.30,490.03]){
        const bypass=cross(z)
        assert(bypass.exit>centre.exit&&bypass.up-bypass.down<.025)
      }
    }finally{p.dispose()}
  }
  const p=new Physics(campus,[963,-7.5,703])
  try{
    const strips=p.speedHumps.filter(h=>h.id.startsWith('surface.hump.east-gate.'))
    assert.equal(strips.length,2)
    for(const h of strips){
      const top=p.support(h.center),bottom=p.support(h.center,.5,.5,[h.id])
      assert(top?.id===h.id&&bottom&&Math.abs(top.y-bottom.y-h.height)<.001)
    }
    const r=drive(p,model('blue'),[966.4,-7.46,706.84],961.1,6.8)
    assert(r.exit>0&&r.up-r.down>.02)
  }finally{p.dispose()}
})

// SPDX-License-Identifier: MIT
// Walk from the aisle, aim at the exact unit, use it, drive clear and dismount.
// Only the initial pedestrian placement uses the test harness. Each run starts
// with every other bike, the stairs and the parcel truck still in place.
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import type {Vec} from '../../../src/content/schema'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {HZ,type Cmd} from '../../../src/kernel/protocol'
import {plane,look} from '../../../src/kernel/math'
import {driver} from '../../qa/path-driver'
import {vehicleFoot} from '../../../src/systems/riding'

const [out,...args]=process.argv.slice(2)
const fromGrade=args.includes('--from-grade'),keys=args.filter(k=>k!=='--from-grade')
assert(out,'ride.ts out.json [--from-grade] [key ...]')
const round=(n:number)=>+n.toFixed(4)
const point=(p:Vec)=>p.map(round)
type Bay={id:string;key:string;asset:string;code:string;p:Vec;exit:1|-1;entry:Vec;approach:Vec}
const bays:Bay[]=JSON.parse(readFileSync('content/vehicles/depot.json','utf8')).units
const units=bays.filter(u=>!keys.length||keys.includes(u.key))
assert(units.length&&(!keys.length||units.length===keys.length))
await ready()
const campus=compile(loadSources('campus'),'campus')
function probe(u:Bay){
  const w=new World(campus,true),a=w.actor
  const id=u.id,e=w.defs.get(id)!,spec=e.ride!,v=w.state.vehicles[id]
  const contacts=new Set<string>()
  const foot=()=>vehicleFoot(w.position(id),spec,v.yaw,v.pitch,v.roll)
  const initial=foot(),metrics:Record<string,unknown>={}
  function tick(input?:Cmd){
    const events=input?w.run(input):w.step()
    for(const ev of events){
      if(['actor.recovered','actor.travelled','actor.jumped','command.rejected'].includes(ev.type))
        throw Error(ev.type+' '+JSON.stringify(ev.data))
      if(['actor.blocked','vehicle.scraped','vehicle.blocked','vehicle.impact','vehicle.collided','vehicle.fell'].includes(ev.type))
        contacts.add(ev.type+'/'+ev.target)
    }
  }
  let stage='entry',error=''
  try{
    if(fromGrade){
      assert(w.run({type:'travel',id:'huashan.grade'}).some(ev=>ev.type==='actor.travelled'))
      w.advance(32)
      metrics.start=point(a.p)
      stage='walk'
      const route=w.space.route({id},'walk')
      assert(route.reachable&&route.boarding?.id===id)
      metrics.path=route.points.map(point)
      driver(w,'',(cmd,n)=>{
        w.request(cmd,'agent')
        for(let i=0;i<n;i++)tick()
      }).walk(route.points)
      assert(plane(a.p,route.points.at(-1)!)<.3,'missed route destination')
    }else{
      w.run({type:'debug.pose',p:u.entry,yaw:look(u.entry,u.approach)},'debug')
      w.advance(12)
      metrics.start=point(a.p)
      assert(plane(a.p,u.entry)<.12&&a.grounded,'aisle')
      stage='walk'
      tick({type:'move',forward:.61,right:0})
      for(let i=0;i<1.5*HZ&&plane(a.p,u.approach)>.12;i++)tick()
      tick({type:'move',forward:0,right:0})
      w.advance(12)
      assert(plane(a.p,u.approach)<.19,'missed boarding point')
    }
    metrics.stand=point(a.p)
    stage='focus'
    tick({type:'look',yaw:look(a.p,u.p),pitch:spec.cabin?-.23:-.37})
    const focus=w.focus()?.id
    const plan=w.boarding(id)
    if(typeof plan==='string')throw Error(plan)
    assert(focus===id,'focus '+focus)
    stage='mount'
    tick({type:'use'})
    w.advance(plan.duration+2)
    assert(a.riding===id,'wrong vehicle')
    stage='drive'
    // A short roll can stop just before an occupied cargo bed. Continue
    // the two wall scooters all the way past the parked canopy trike.
    const clearance=u.key.startsWith('wall-')?4.25:1.55
    let high=0,prev=foot(),ticks=0
    tick({type:'move',forward:.54*u.exit,right:0})
    for(;ticks<2.5*HZ&&plane(initial,foot())<clearance;ticks++){
      tick()
      const pos=foot()
      high=Math.max(high,Math.abs(pos[1]-prev[1]));prev=pos
    }
    metrics.speed=round(v.speed)
    metrics.rise=round(high)
    metrics.ticks=ticks
    metrics.drive=point(foot())
    assert(a.riding===id&&plane(initial,foot())>=clearance-.05,'failed to drive')
    assert(high<.09,'abrupt vertical step')
    tick({type:'move',forward:0,right:0,brake:true})
    w.advance(HZ)
    stage='leave'
    tick({type:'dismount'})
    w.advance(HZ*2)
    metrics.left=point(a.p)
    assert(!a.riding&&!a.transition&&a.grounded,'failed to dismount')
    assert(!w.rides.some(f=>f.id!==id&&!w.state.vehicles[f.id].service&&w.state.vehicles[f.id].odometer>0),'moved a neighbour')
    stage='restore'
    const copy=new World(campus)
    try{
      copy.load(w.save())
      assert(plane(copy.position(id),w.position(id))<.01,'vehicle returned to its bay')
    }finally{copy.dispose()}
    stage='ok'
  }catch(err){error=String(err).slice(0,180)}
  const result={key:u.key,stage,error,contacts:[...contacts],metrics,metres:round(plane(initial,foot()))}
  w.dispose()
  return result
}
const rows=units.map(probe)
const failed=rows.filter(r=>r.stage!=='ok'||r.contacts.length>0)
writeFileSync(out,JSON.stringify({version:campus.version,fromGrade,rows},null,2)+'\n',{flag:'wx'})
for(const r of failed)console.log(r.key,r.stage,r.error,r.contacts.join(','),r.metres)
console.log(rows.length-failed.length,'/',rows.length,'clear')
if(failed.length)process.exitCode=1

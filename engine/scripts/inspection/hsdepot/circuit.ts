// SPDX-License-Identifier: MIT
// A continuous run on the live map. Start as a pedestrian at the parcel
// stop. Follow the map to the original blue canopy, ride onto the main
// road, make a U-turn and return by the same driveway in the same world.
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import type {Vec} from '../../../src/content/schema'
import {surfaceFor} from '../../../src/content/surface'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import type {Cmd} from '../../../src/kernel/protocol'
import {look,plane} from '../../../src/kernel/math'
import {vehicleFoot} from '../../../src/systems/riding'
import {driver} from '../../qa/path-driver'

const out=process.argv[2]
const film=process.argv[3]
assert(out,'circuit.ts result.json [commands.json]')
await ready()
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
const w=new World(def,true),a=w.actor,id='fleet.depot.canopy'
const v=w.state.vehicles[id],e=w.defs.get(id)!,spec=e.ride!
const foot=()=>vehicleFoot(w.position(id),spec,v.yaw,v.pitch,v.roll)
const start=foot(),trace:number[][]=[],stops:string[]=[]
const events=new Set<string>(),round=(x:number)=>+x.toFixed(5)
let prev:Vec|undefined,high=0,low=0,maxSpeed=0,travel=0,maxY=0
let riding=false
const go=(cmd:Cmd,n:number)=>{
  w.request(cmd,'agent')
  for(let i=0;i<n;i++){
    for(const ev of w.step())if(['vehicle.impact','actor.blocked','vehicle.scraped','vehicle.fell','vehicle.blocked',
      'actor.recovered','actor.travelled','actor.jumped','command.rejected'].includes(ev.type))events.add(ev.type+'/'+ev.target)
    if(!riding)continue
    const q=foot()
    if(prev){
      const dy=q[1]-prev[1]
      high=Math.max(high,dy);low=Math.min(low,dy);travel+=plane(q,prev)
    }
    maxY=Math.max(maxY,q[1])
    maxSpeed=Math.max(maxSpeed,v.speed)
    prev=q
    if(w.state.tick%5===0)trace.push([w.state.tick,...q,v.yaw,v.speed,v.pitch,v.roll].map(round))
    assert(a.riding===id&&w.state.tick<10500,'lost ride or timed out')
  }
}
const controls=driver(w,id,go)
const point=(x:number,z:number):Vec=>[x,s.height(x,z),z]
const ramp=s.roads!.meta.roads.find(([key])=>key==='865860595.0')![4].map(([x,z])=>point(x,z))
const [mx,,mz]=ramp.at(-1)!
const main=(m:number,d=0)=>point(mx+.796*m+.605*d,mz+.605*m-.796*d)
try{
  if(film){
    w.run({type:'cycle',pace:'paused'})
    w.run({type:'time',hour:15.25})
  }
  w.run({type:'travel',id:'huashan.grade'});w.advance(30)
  const route=w.space.route({id},'walk')
  assert(route.reachable)
  controls.walk(route.points)
  go({type:'look',yaw:look(a.p,start),pitch:-.3},3)
  assert.equal(w.focus()?.id,id)
  go({type:'use'},255)
  assert.equal(a.riding,id)
  riding=true
  stops.push('mounted')
  const leave=[start,point(-990.55,-293.51),point(-990.28,-292.05),point(-989.20,-290.91),point(-988.10,-290.56)]
  const turn=[main(2,1),main(4,1.25),main(7,1.25),main(9,1.25),main(10.75,1.95),main(11.56,3.74),
    main(10.85,5.6),main(9,6.39),main(6,6.39),main(3,6.0),main(0,5.23),main(-1.91,3.58),main(-2.4,1.61)]
  const back=[...ramp].reverse()
  const exit=[point(-989,-290.48),point(-992.05,-290.85),point(-995,-291.3),point(-998,-291.62),point(-1003,-292)]
  controls.rideTo([...leave,...ramp,...turn,...back,...exit])
  stops.push('returned')
  assert(plane(a.p,exit.at(-1)!)<1.3&&travel>77&&maxY>4.57)
  assert(high<.085&&low>-.085)
  riding=false
  go({type:'dismount'},222)
  assert(!a.riding&&a.grounded)
  assert.equal(events.size,0,[...events].join(','))
  // Campus buses continue their timetables while the player rides.
  const displaced=w.rides.filter(f=>f.id!==id&&!w.state.vehicles[f.id].service&&w.state.vehicles[f.id].odometer>0)
  assert.deepEqual(displaced.map(f=>[f.id,w.state.vehicles[f.id].odometer]),[],'moved a neighbour')
  stops.push('dismounted')
  if(film){
    assert(!w.recording.truncated&&w.recording.steps.every(r=>r.origin==='agent'||r.origin==='player'))
    writeFileSync(film,JSON.stringify(w.recording)+'\n',{flag:'wx'})
  }
}finally{
  const summary={version:def.version,stops,travel,maxY,high,low,maxSpeed,last:foot(),events:[...events]}
  console.log(JSON.stringify(summary))
  writeFileSync(out,JSON.stringify({...summary,trace})+'\n',{flag:'wx'})
  w.dispose()
}

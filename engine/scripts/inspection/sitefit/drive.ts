// SPDX-License-Identifier: MIT
// Stage on a real road once. All movement after boarding comes exclusively
// from the ordinary fixed-step controls, including turns and braking.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {roadSupport} from './roadSupport'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import type {Vec} from '../../../src/content/schema'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {plane,look,vadd} from '../../../src/kernel/math'
import type {Cmd} from '../../../src/kernel/protocol'
import {parkingPose} from '../../../src/systems/chassis'
import {vehicleFoot,vehicleBody,toVehicle,vehicleQ,vehicleClearance} from '../../../src/systems/riding'
import {driver} from '../../qa/path-driver'

const [survey,out,plan,...selected]=process.argv.slice(2)
if(!plan)throw Error('drive.ts <network.ts result> <output> <routes.json> [case ...]')
type Row={m:number;side:number;p:Vec}
type Route={name:string;way:string;start:number;end:number;side?:number;vehicles?:string[]}
const routes=JSON.parse(readFileSync(plan,'utf8')) as Route[]
const valid=(k:string)=>typeof k==='string'&&/^[\w.-]+$/.test(k)
if(!routes.length||new Set(routes.map(r=>r.name)).size!==routes.length||
    routes.some(r=>!valid(r.name)||!valid(r.way)||r.vehicles&&(!r.vehicles.length||r.vehicles.some(v=>!valid(v)))||
      ![r.start,r.end].every(x=>Number.isFinite(x)&&x>=0)||r.start===r.end)||
    selected.some(k=>!routes.some(r=>r.name===k)))throw Error('Unknown or invalid drive plan')
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
await ready()
mkdirSync(out,{recursive:true})
function points(r:Route){
  const a=JSON.parse(readFileSync(join(survey,r.way+'.json'),'utf8')) as {rows:Row[];id:string;version:string;distance:number}
  if(a.version!==def.version||a.id!==r.way)throw Error('Repeat network survey for '+r.way)
  if(Math.max(r.start,r.end)>a.distance+2)throw Error('Drive extends past recorded way '+r.name)
  const rows=a.rows.filter(q=>q.side===(r.side??0)&&q.m>=Math.min(r.start,r.end)&&q.m<=Math.max(r.start,r.end))
  if(r.end<r.start)rows.reverse()
  if(rows.length<5)throw Error('Too short '+r.name)
  return rows.map(q=>{
    const [x,,z]=q.p
    return {...q,p:[x,roadSupport(s,x,z).y+.007,z] as Vec}
  })
}
function run(route:Route,id:string){
  const w=new World(def,true),p=w.physics,a=w.actor,e=w.defs.get(id)!,v=w.state.vehicles[id]
  if(!e?.ride||e.body?.shape!=='box')throw Error('No ride '+id)
  const entry=e.ride.cabin?.entry[0]??[-e.body.size[0]/2-.78,0,0] as Vec
  const events=[],trace:unknown[]=[],parking:unknown[]=[],rows=points(route)
  let stage='mount',error='',maxSpeed=0,travel=0,last:Vec|undefined,start=-1,near=0,goal=Infinity
  let first:{target?:string;p:Vec}|undefined
  try{
    w.run({type:'cycle',pace:'paused'})
    w.run({type:'weather',mode:'clear',seconds:0})
    w.run({type:'time',hour:14})
    for(let k=0;k<Math.min(6,rows.length-4)&&!a.riding;k++){
      const foot=rows[k].p,yaw=look(foot,rows[k+1].p)
      p.refresh(foot);p.ensure(foot)
      const fit=parkingPose(p,e,foot,yaw)
      if(!fit){parking.push({k,reason:'stance'});continue}
      const block=vehicleClearance(p,e,fit.p,yaw,fit.pitch,0,true,fit.roll)
      parking.push({k,block,foot,actual:fit.p,pitch:fit.pitch,roll:fit.roll})
      // The road crown belongs to the axle. On a banked surface the
      // sill and the ground under the driver's feet need their own Y.
      const stand=vadd(fit.p,toVehicle(entry,yaw,fit.pitch,fit.roll))
      const floor=roadSupport(s,stand[0],stand[2])
      if(!floor.id||floor.water||Math.abs(floor.y-stand[1])>.395){
        parking.push({k,reason:'door-floor',stand,ground:floor})
        continue
      }
      stand[1]=floor.y+.013
      w.run({type:'debug.pose',p:stand,yaw:yaw-Math.PI/2,pitch:-.23},'debug')
      w.advance(12)
      w.run({type:'debug.place',p:vehicleBody(fit.p,e.ride,yaw,fit.pitch,fit.roll),id,yaw},'debug')
      // debug.place accepts yaw only. Restore the surveyed rest tilt
      // before any boarding animation, as the ordinary summoning code does.
      Object.assign(v,{pitch:fit.pitch,roll:fit.roll,...fit.springs&&{springs:fit.springs}})
      p.warp(id,vehicleBody(fit.p,e.ride,yaw,fit.pitch,fit.roll),vehicleQ(yaw,fit.pitch,fit.roll))
      w.advance(9)
      for(const ev of w.run({type:'ride',id}))if(ev.type==='command.rejected')events.push(ev)
      if(a.transition?.host===id)w.advance(a.transition.duration+4)
      if(a.riding===id){start=k;near=k;break}
    }
    if(start<0)throw Error('cannot board')
    stage='drive'
    const entering=w.save().transient?.blocked
    if(entering)events.push({target:entering,phase:'start'})
    const go=(cmd:Cmd,n:number)=>{
      w.request(cmd,'agent')
      for(let i=0;i<n;i++){
        for(const ev of w.step()){
          if(['vehicle.impact','actor.blocked','vehicle.scraped','actor.recovered','command.rejected','vehicle.fell'].includes(ev.type)){
            const q=vehicleFoot(p.p(id),e.ride!,v.yaw,v.pitch,v.roll)
            if(events.length<12)events.push({...ev,at:q})
            first??={target:ev.target,p:q}
          }
        }
        const q=vehicleFoot(p.p(id),e.ride!,v.yaw,v.pitch,v.roll)
        if(last)travel+=plane(last,q)
        maxSpeed=Math.max(maxSpeed,v.speed);last=q
        while(near+1<rows.length&&plane(q,rows[near+1].p)<plane(q,rows[near].p))near++
        goal=plane(q,rows.at(-1)!.p)
        if(w.state.tick%6===0)trace.push([w.state.tick,rows[near].m,...q,v.speed,v.pitch,v.roll,v.yaw])
        if(a.riding!==id||w.state.tick>16000)throw Error('lost ride or stalled')
      }
    }
    // path-driver advances past sub-80 cm segments before steering. Keep
    // both endpoints and use metre-spaced control points on dense arcs.
    // The distance, collision trace and final error still use every sample.
    const path=[rows[start].p]
    for(const {p} of rows.slice(start+1,-1))if(plane(path.at(-1)!,p)>=.81)path.push(p)
    if(path.length>1&&plane(path.at(-1)!,rows.at(-1)!.p)<.81)path.pop()
    path.push(rows.at(-1)!.p)
    driver(w,id,go).rideTo(path)
    if(goal>4)throw Error('missed end')
    stage='arrived'
  }catch(reason){error=String(reason);events.push({end:w.save().transient?.blocked,at:a.p,speed:v.speed,motion:a.motion})}
  finally{w.dispose()}
  const brief={version:def.version,name:route.name,way:route.way,id,stage,error,start:rows[start]?.m,progress:rows[near].m,
    end:rows.at(-1)!.m,goal,maxSpeed,travel,first,at:last}
  console.log(route.name,id,stage,Math.round(brief.progress),Math.round(travel),first?.target??'',error)
  writeFileSync(join(out,route.name+'-'+id+'.json'),JSON.stringify({brief,events,trace,parking}))
  return brief
}
const report=[]
for(const r of routes)if(!selected.length||selected.includes(r.name)){
  for(const id of r.vehicles??['fleet.blue','fleet.arrow'])report.push(run(r,id))
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2))
}
if(!report.length||report.some(r=>r.stage!=='arrived'||r.first))process.exitCode=1

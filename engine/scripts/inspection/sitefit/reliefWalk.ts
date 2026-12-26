// SPDX-License-Identifier: MIT
// One staging point per uninterrupted run. No travel between waypoints.
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import type {Vec} from '../../../src/content/schema'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {look,plane} from '../../../src/kernel/math'
import {driver} from '../../qa/path-driver'
import {roadSupport} from './roadSupport'

const [plan,out]=process.argv.slice(2)
if(!plan||!out)throw Error('reliefWalk.ts <paths.json> <new proof.json>')
const routes=JSON.parse(readFileSync(plan,'utf8')) as {name:string;points:[number,number][]}[]
if(!routes.length||routes.length>1024||routes.some(q=>q.points.length<2||q.points.some(p=>p.length!==2||!p.every(Number.isFinite))))
  throw Error('Invalid walk plan')
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
await ready()
const report=[]
const w=new World(def,true)
try{
  w.run({type:'weather',mode:'clear',seconds:0})
  w.run({type:'cycle',pace:'paused'})
  for(const {name,points} of routes){
    const path=points.map(([x,z]):Vec=>[x,roadSupport(s,x,z).y+.013,z])
    for(const reverse of [false,true]){
      const course=reverse?[...path].reverse():path,from=course[0],to=course.at(-1)!
      let maxStep=0,metres=0,air=0,ticks=0,wet=0,deck=0,error='',distance=0,worst:Vec|undefined,firstAir:Vec|undefined
      const trace:Vec[]=[],events:string[]=[]
      const contacts:{point:Vec;tick:number;target:string;reason?:unknown}[]=[]
      try{
        if(w.run({type:'visit',p:from,yaw:look(from,course[1])}).some(e=>e.type==='command.rejected'))throw Error('start')
        w.advance(12)
        if(plane(w.actor.p,from)>.2||Math.abs(w.actor.p[1]-from[1])>.12)throw Error('staging shifted')
        let prev:Vec=[...w.actor.p]
        driver(w,'',(cmd,n)=>{
          w.request(cmd,'agent')
          for(let i=0;i<n;i++){
            for(const e of w.step()){
              if(['actor.travelled','actor.recovered','command.rejected'].includes(e.type))throw Error(e.type)
              if(e.type==='actor.blocked'&&events.length<8){
                const target=e.target??'actor.blocked'
                events.push(target)
                contacts.push({point:[...w.actor.p],tick:ticks,target,reason:e.data?.reason})
              }
            }
            const cur=w.actor.p,step=Math.abs(prev[1]-cur[1])
            if(step>maxStep){maxStep=step;worst=[...cur]}
            if(!w.actor.grounded){air++;firstAir??=[...cur]}
            if(w.actor.water)wet++
            if(s.layers?.relief?.spec.span&&w.physics.support(cur,.06,.09,['player'])?.id===s.layers.relief.spec.span.key)deck++
            if(!(ticks++%4))trace.push([...cur])
            metres+=plane(prev,cur);prev=[...cur]
          }
        }).walk(course)
        distance=plane(w.actor.p,to)
        if(distance>.18||Math.abs(to[1]-w.actor.p[1])>.075)throw Error('endpoint')
        if(air||wet||maxStep>.092)throw Error('lost footing')
      }catch(e){error=String(e)}
      const row={name,reverse,from,to,error,events,contacts,trace,metres,ticks,air,firstAir,wet,deck,maxStep,worst,distance,end:[...w.actor.p]}
      report.push(row)
      console.log(name,reverse?'back':'out',error||'ok',metres.toFixed(2),maxStep.toFixed(3),air,wet,deck,events[0]??'')
    }
  }
}finally{w.dispose()}
writeFileSync(out,JSON.stringify({version:def.version,report})+'\n',{flag:'wx'})
if(report.some(r=>r.error))process.exitCode=1

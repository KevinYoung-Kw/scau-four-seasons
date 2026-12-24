// SPDX-License-Identifier: MIT
// Mainline walk checks. The only visit is to the start of each run.
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor,type SurfaceData} from '../../../src/content/surface'
import type {Vec} from '../../../src/content/schema'
import {plane,look,dist} from '../../../src/kernel/math'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {driver} from '../../qa/path-driver'
import {pathToFileURL} from 'node:url'
import {walkSurface} from './walkSurface'

type XZ=[number,number]
export function floor(s:SurfaceData,[x,z]:XZ,wanted?:number):Vec{
  const h=wanted??s.height(x,z)
  const top=s.levels(x,z).filter(r=>r.y>=h-.35&&r.y<h+.46)
  return [x,Math.max(h-.36,...top.map(r=>r.y),...(!top.length?[h]:[])),z]
}

export function tracks(s:SurfaceData){
  const tests=JSON.parse(readFileSync(new URL('./courts.json',import.meta.url),'utf8')) as [string,...XZ[]][]
  const plans=new Map<string,Vec[]>()
  for(const [name,...line]of tests)plans.set(name,line.map(([x,z],i)=>{
    if(name==='courtyard'||name==='west stairs')return [x,i?2.71:1.18,z]
    if(name.startsWith('shelves')||name==='service')return [x,1.35,z]
    if(name==='parking9')return [x,[1.345,1.345,1.345,1.345,3.36,4.41,4.41][i],z]
    return floor(s,[x,z])
  }))
  for(const [name,,,,line] of s.roads!.meta.roads){
    if(name.startsWith('hs.walk.parcel.')||['hs.walk.d10-11.3','hs.walk.d10-11.court','hs.link.d10-11.2'].includes(name)){
      plans.set(name,line.map(([x,z])=>walkSurface(s,x,z)))
    }
  }
  return plans
}

export function walks(w:World,plans=tracks(w.physics.stream!.data)){
  const result=[]
  w.run({type:'cycle',pace:'paused'})
  w.run({type:'weather',mode:'clear',seconds:0})
  for(const [name,path]of plans)for(const back of [false,true]){
    const points=back?[...path].reverse():path,from=points[0],to=points.at(-1)!
    let error='',max=0,ticks=0,meters=0,wet=0,air=0,index=0
    const events:string[]=[],trace:Vec[]=[]
    try{
      if(w.run({type:'visit',p:[from[0],from[1]+.018,from[2]],yaw:look(from,to)}).some(e=>e.type==='command.rejected'))throw Error('invalid start')
      w.advance(23)
      if(dist(w.actor.p,from)>.22)throw Error('start displaced')
      let prev:Vec=[...w.actor.p]
      driver(w,'',(cmd,n)=>{
        if(cmd.type==='move')cmd.sprint=false
        w.request(cmd,'agent')
        for(let k=0;k<n;k++){
          for(const e of w.step()){
            if(['actor.travelled','actor.recovered','actor.jumped','command.rejected'].includes(e.type))throw Error(e.type)
            if(e.type==='actor.blocked'&&events.length<6)events.push(e.target??e.type)
          }
          const cur=w.actor.p
          max=Math.max(max,Math.abs(cur[1]-prev[1]));meters+=plane(cur,prev)
          if(w.actor.water)wet++
          if(!w.actor.grounded)air++
          if(!(ticks++%6))trace.push([...cur])
          prev=[...cur]
        }
      },i=>{index=i}).walk(points)
      if(dist(to,w.actor.p)>.22)throw Error('end displaced')
      if(wet||air||max>.28)throw Error('lost footing')
    }catch(e){error=String(e)}
    result.push({name,back,error,from,to,target:points[index],end:[...w.actor.p],ticks,max,meters,wet,air,events,trace})
  }
  return result
}

export function entrances(w:World){
  const rows=[]
  w.advance(25)
  for(const {id,p}of w.def.entities.filter(e=>e.anchor?.travel&&e.id.startsWith('huashan.'))){
    const route=w.space.route({id},'walk')
    const moved=w.run({type:'travel',id}).some(e=>e.type==='actor.travelled')
    w.advance(26)
    const near=w.locality.at(w.actor.p).reference
    const error=(!route.reachable||dist(route.points.at(-1)!,p)>.06?'route ':'')+(!moved?'travel ':'')+
      (!w.actor.grounded?'air ':'')+(dist(p,w.actor.p)>.03?'offset ':'')+(near!==id?'place ':'')
    rows.push({id,p,to:[...w.actor.p],error,near})
  }
  return rows
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await ready()
  const d=compile(loadSources('campus'),'campus')
  const w=new World(d,true)
  try{
    const arrivals=entrances(w)
    const plans=tracks(surfaceFor(d)!)
    for(const p of d.paths)if(p.site==='hsparcel'||p.site==='hscourtyard')plans.set(p.id,p.points)
    if(arrivals.length!==42||plans.size!==50)throw Error('incomplete Huashan coverage')
    const runs=walks(w,plans)
    const failed=[...arrivals,...runs].filter(q=>q.error)
    console.log('arrivals',arrivals.length,'runs',runs.length,'failed',failed.length)
    if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({version:d.version,arrivals,runs})+'\n',{flag:'wx'})
    for(const q of failed)console.log('id'in q?q.id:q.name+' '+q.back,q.error,q.to)
    if(failed.length)process.exitCode=1
  }finally{w.dispose()}
}

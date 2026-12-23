// SPDX-License-Identifier: MIT
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {World} from '../../src/kernel/world'
import {ready} from '../../src/kernel/physics'
import {Navigation} from '../../src/systems/route'
import {dist} from '../../src/kernel/math'
import {mkdirSync,writeFileSync} from 'node:fs'
await ready()
const def=compile(loadSources('campus'),'campus'),w=new World(def)
const planner=new Navigation(w)
const out=process.env.QA_OUT||'local/runs'
mkdirSync(out,{recursive:true})
// Check the entrance and the actual change of floor separately. Keep
// travel and simulation ticks out of the shared route preview world.
function checkTransfer(entrance:string,id:string){
  const visitor=new World(def)
  try{
    visitor.run({type:'travel',id:entrance})
    visitor.advance(12)
    const mark=visitor.run({type:'mark',id}).find(e=>e.type==='navigation.marked')
    visitor.advance(18)
    if(!mark||visitor.floorTransfer?.id!==id)return {ok:false,reason:'transfer.unavailable'}
    const events=visitor.run({type:'travel',id})
    visitor.advance(15)
    const arrived=events.some(e=>e.type==='navigation.arrived'&&e.cause===mark.id)
    const route=new Navigation(visitor).to(id),target=visitor.defs.get(id)!.p
    const gap=dist(route.points.at(-1)!,target),landing=dist(visitor.actor.p,target)
    const ok=arrived&&!visitor.actor.destination&&visitor.actor.grounded&&landing<.75&&
      route.reachable&&!route.transfer&&!route.approach&&gap<.75
    return {ok,arrived,landing,gap,route}
  }finally{visitor.dispose()}
}
const stats=[]
for(const e of w.anchors.filter(a=>a.anchor?.travel)){
  const t0=performance.now(),route=planner.to(e.id),ms=performance.now()-t0
  const link=e.anchor?.transfer
  const gap=dist(route.points.at(-1)!,link?w.defs.get(link.entrance)!.p:e.p)
  const transfer=link&&checkTransfer(link.entrance,e.id)
  const correctLeg=link?route.transfer?.entrance===link.entrance&&route.transfer.destination===e.id&&transfer?.ok:!route.transfer
  const ok=route.reachable&&!route.approach&&gap<.75&&!!correctLeg
  console.log(ok?'PASS':'FAIL',e.id,Math.round(route.distance),route.points.length,gap.toFixed(2),ms.toFixed(1),route.blocked??'')
  stats.push({version:def.version,id:e.id,ok,ms,gap,route,transfer})
  if(!ok)process.exitCode=1
}
writeFileSync(out+'/routes.json',JSON.stringify(stats))
console.log('Arrivals',stats.filter(r=>r.ok).length,'/',stats.length)
w.dispose()

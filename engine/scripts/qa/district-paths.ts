// SPDX-License-Identifier: MIT
// QA_OUT=local/districts node --import tsx scripts/qa/district-paths.ts [eastpool ...]
// One journey per entry. Follow the public plan's final street stretch in
// both directions, then request fresh directions for each interior leg.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import type {Vec} from '../../src/content/schema'
import {ready} from '../../src/kernel/physics'
import {World} from '../../src/kernel/world'
import {replay} from '../../src/kernel/replay'
import {clamp,dist,look,plane} from '../../src/kernel/math'
import {surfaceFor} from '../../src/content/surface'
import {streetLeg} from './street-leg'

const out=process.env.QA_OUT??'local/district-paths-'+Date.now()
const def=compile(loadSources('campus'),'campus')
const tours:Record<string,string[]>={
  archives:['entry','atrium','gallery','atrium','entry'],
  tianjiabing:['entry','vestibule','entry'],
  zhuyuan:['entry','lobby','entry'],
  bamboo:['entry','landing','entry'],
  infobldg:['entry','lobby','gallery','lobby','entry'],
  huarui:['entry','inside','entry'],
  poyang:['upper','court','upper'],
  eastpool:['entry','deck','hall','start','small','deck','entry'],
  weststand:['south','aisle','south'],
  maker18:['north','door','lobby','door','north'],
  tsnorth:['entry','inside','entry'],
  eastwall:['entry','track','entry'],
  huijinggate:['entry','inside','entry'],
  westgate:['entry','inside','square','entry'],
  ruting:['west','entry','inside','east','inside','west']
}
const routes=new Map<string,string[]>()
for(const [site,stops] of Object.entries(tours))
  routes.set(site,stops.map(stop=>'district.'+site+'.'+stop))
const covered=new Set([...routes.values()].flat())
for(const e of def.entities){
  const exterior=e.id==='campus.cafe'||e.id==='campus.southwest-gate'
  if(!e.anchor?.travel||covered.has(e.id)||!exterior&&!e.id.startsWith('district.'))continue
  routes.set(e.id.replace(/^district\./,''),[e.id])
}

const selected=process.argv.slice(2)
for(const id of selected)assert(routes.has(id),id)
mkdirSync(out,{recursive:true})
await ready()
for(const [site,stops] of routes){
  if(selected.length&&!selected.includes(site))continue
  const w=new World(def),a=w.actor,nav=w.space.navigation
  const start=stops[0]
  let ticks=0,distance=0,peak=0,air=0,longestAir=0
  const marks:{id:string;p:Vec;points:Vec[];tick:number;on:string}[]=[]
  function step(n:number){
    for(let i=0;i<n;i++){
      const prev:Vec=[...a.p]
      for(const e of w.step())
        assert(!['command.rejected','actor.recovered','actor.travelled'].includes(e.type),JSON.stringify(e))
      const d=dist(a.p,prev)
      assert(d<.32&&!a.water?.swimming,'lost dry path '+JSON.stringify({site,prev,p:a.p}))
      distance+=d;peak=Math.max(peak,d);ticks++
      air=a.grounded?0:air+1
      longestAir=Math.max(longestAir,air)
    }
  }
  function walk(id:string,points:Vec[]){
    for(const target of points.slice(1)){
      let best=Infinity,stall=0
      for(let i=0;;i++){
        const r=plane(a.p,target)
        if(r<.085&&Math.abs(a.p[1]-target[1])<.235)break
        if(best-r>.006){stall=0;best=r}
        if(++stall>22||i>780)throw Error('stalled '+JSON.stringify({id,at:a.p,target,
          support:w.physics.support(a.p)?.id,points}))
        w.request({type:'look',yaw:look(a.p,target),pitch:-.1},'agent')
        w.request({type:'move',forward:clamp(1.8*r,.18,1),right:0},'agent')
        step(3)
      }
    }
    w.request({type:'move',forward:0,right:0},'agent')
    step(24)
    const goal=points.at(-1)!,on=w.physics.support(a.p)?.id
    assert(on&&a.grounded&&dist(a.p,goal)<.2,JSON.stringify({id,at:a.p,on,goal}))
    marks.push({id,p:[...a.p],points,tick:ticks,on})
  }
  function directions(id:string){
    const plan=nav.to(id)
    assert(plan.reachable&&!plan.approach&&dist(plan.points.at(-1)!,w.position(id))<.1,id)
    return plan.points
  }
  try{
    w.advance(24)
    const access=def.paths.find(p=>p.destination===start)?.points??[]
    const away=streetLeg(directions(start),access,surfaceFor(def)!)
    assert(w.run({type:'travel',id:start},'agent').some(e=>e.type==='actor.travelled'),start)
    w.advance(36)
    assert(a.grounded&&dist(a.p,w.position(start))<.2,start)
    walk('street',away)
    walk(start,away.slice().reverse())
    for(const id of stops.slice(1))walk(id,directions(id))
    const verified=isDeepStrictEqual(replay(def,w.recording).snapshot,w.save())
    const report={site,version:def.version,ticks,distance,peak,longestAir,verified}
    console.log(JSON.stringify(report))
    writeFileSync(out+'/'+site+'.json',JSON.stringify({...report,marks}),{flag:'wx'})
    assert(verified,'replay diverged')
    assert.equal(longestAir,0,'lost floor contact')
  }catch(e){console.error(site,'FAIL',String(e));process.exitCode=1}finally{
    writeFileSync(out+'/'+site+'.recording.json',JSON.stringify(w.recording),{flag:'wx'})
    w.dispose()
  }
}

// SPDX-License-Identifier: MIT
// Make a real walking pass across each joint. Debug poses set up independent
// test starts only. A route is never retried, warped or moved over an obstacle.
import assert from 'node:assert/strict'
import type {Vec} from '../../../src/content/schema'
import type {Cmd} from '../../../src/kernel/protocol'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {plane,look} from '../../../src/kernel/math'
import {driver} from '../../qa/path-driver'
import {writeFileSync} from 'node:fs'

const out=process.argv[2]
assert(out,'crossings.ts report.json')
await ready()
const world=compile(loadSources('campus'),'campus'),s=surfaceFor(world)!,w=new World(world,true)
const g=w.physics
// Two consecutive pavement runs on either side of the 8.2 m entrance.
// Match the artist's mitered ends, including the first and last turn.
const line=[[-949.895,292.915],[-969.425,307.775],[-980.24,319.93],[-989.405,335.745]]
const seg=line.slice(1).map(([x,z],i)=>[x-line[i][0],z-line[i][1]])
const norm=seg.map(([x,z])=>Math.hypot(x,z))
const axes=seg.map(([x,z],j)=>[-z/norm[j],x/norm[j]])
const normals=axes.map(([u,v],i)=>{
 if(!i)return [u,v]
 const [x,z]=axes[i-1], k=(x*v-z*u)/(1+x*u+z*v)
 return [x-z*k,z+x*k]
})
const curb=(i:number,d:number,t:number)=>{
 const f=t/norm[i]
 const [x,y]=line[i].map((x,j)=>x+seg[i][j]*f+d*(normals[i][j]+(normals[i+1][j]-normals[i][j])*f))
 return [x,-y]
}

const rows:{name:string;from:Vec;to:Vec;end:Vec;hits:string[];rise:number;drop:number;error:string}[]=[]
function sample(x:number,z:number):Vec{
  const h=s.height(x,z)
  g.ensure([x,h,z])
  const hit=g.support([x,h,z],.46,.46,['player'])
  assert(hit,'no footing '+[x,z])
  return [x,hit.y+.016,z]
}
function place(i:number,sign:number,t:number,d:number){
  const [x,z]=curb(i,sign*(5.2+d),t)
  return sample(x,z)
}
function cross(name:string,path:Vec[],reverse=false){
  if(reverse)path.reverse()
  const from=path[0],to=path[path.length-1]
  g.refresh(from);g.ensure(from)
  const hits=new Set<string>()
  let prev:number|undefined,rise=0,drop=0,error=''
  const go=(cmd:Cmd,n:number)=>{
    w.request(cmd,'agent')
    for(let k=0;k<n;k++){
      for(const ev of w.step())if(['actor.recovered','actor.travelled','actor.jumped','actor.blocked','command.rejected'].includes(ev.type))
        hits.add(ev.type+'/'+ev.target)
      if(prev!==undefined){
        const dy=w.actor.p[1]-prev
        rise=Math.max(dy,rise)
        drop=Math.min(dy,drop)
      }
      prev=w.actor.p[1]
    }
  }
  try{
    w.run({type:'move',forward:0,right:0})
    const ev=w.run({type:'debug.pose',p:from,yaw:look(from,path[1])},'debug')
    assert(!ev.some(e=>e.type==='command.rejected'),'invalid start')
    w.advance(32)
    assert(plane(w.actor.p,from)<.07&&Math.abs(w.actor.p[1]-from[1])<.25,'start')
    driver(w,'',go).walk(path)
    assert(w.actor.grounded&&plane(w.actor.p,to)<.25,'end')
    assert(rise<.09&&drop>-.085,'abrupt height change')
    // The last 1.24 m of the outer probes extends past the sidewalk
    // into planted ground. Retain the actual trunk of tree 603, and
    // distinguish a brush at that endpoint from any wall on the path.
    const tree=s.trees.subarray(603*6,603*6+3)
    for(const hit of hits)assert(name.startsWith('s0ecross7.7')&&
      hit.startsWith('actor.blocked/surface.trunk.')&&
      Math.hypot(to[0]-tree[0],to[2]-tree[2])<.7,hit)
  }catch(e){error=String(e)}
  const row={name:name+(reverse?'R':'F'),from,to,end:[...w.actor.p] as Vec,hits:[...hits],rise,drop,error}
  if(error||hits.size)console.log(row.name,error,row.hits.join(','))
  rows.push(row)
}
try{
  for(const [i,sign,last] of [[0,1,13.34],[0,-1,norm[0]],[1,-1,norm[1]]]){
    const prefix='s'+i+(sign>0?'e':'w')
    for(const reverse of [false,true]){
      for(const d of [.39,1.08,1.63])
        cross(prefix+'path'+d,[place(i,sign,1.15,d),place(i,sign,last-.51,d)],reverse)
      for(let t=2;t<last;t+=2.85){
        cross(prefix+'cross'+t.toFixed(2),[place(i,sign,t,-1.4),place(i,sign,t,3.12)],reverse)
        cross(prefix+'kerb'+t.toFixed(2),[place(i,sign,t,-1.4),place(i,sign,t,1.16)],reverse)
      }
    }
  }
  // The point where the two 4.1 m carriageways separate is further
  // down the street. Cross the old slab, the painted nose and both lanes.
  const len=Math.hypot(17.17,10.705),dx=17.17/len,dz=10.705/len
  const east=(t:number,d:number)=>sample(-949.895+dx*t-dz*d,-292.915+dz*t+dx*d)
  for(const reverse of [false,true]){
    for(const d of [-3,3])cross('fork-lane'+d,[east(-1,d),east(15,d)],reverse)
    for(const t of [.6,2.5,4.2,5.7,6.8,7.8,9.8,11.7,12.3,14.4])
      cross('fork-cross'+t,[east(t,-5.6),east(t,5.6)],reverse)
  }
  writeFileSync(out,JSON.stringify({version:world.version,rows})+'\n')
  const failed=rows.filter(r=>r.error)
  console.log(rows.length,'routes;',failed.length,'failed;',rows.filter(r=>r.hits.length).length,'contacts')
  assert.equal(failed.length,0)
}finally{w.dispose()}

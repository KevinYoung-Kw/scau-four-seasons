// SPDX-License-Identifier: MIT
// Cross-check ambiguous static samples against the assembled Rapier world.
// A standable contact is evidence for this one point, never a route verdict.
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import type {Vec} from '../../../src/content/schema'

const [snapshot,destination]=process.argv.slice(2)
if(!destination)throw Error('supportReview.ts <snapshot.json> <new file.json>')
type Row=[d:number,x:number,z:number,y:number,face:string|null,bed:number,wet:number]
type Entry=[id:string,name:string,width:number,kind:string,line:[number,number][],rows:Row[]]
const doc=JSON.parse(readFileSync(snapshot,'utf8')) as {world:string,profiles:Entry[]}
const game=compile(loadSources('campus'),'campus')
if(game.version!==doc.world)throw Error('Rebuild the snapshot with the active world')
await ready()
const w=new World(game,true)
let near:Vec|undefined
const checks=[]
try{
  for(const [id,,,kind,,samples]of doc.profiles){
    for(let i=0;i<samples.length;i++){
      const [m,x,z,y,face,bed,wet]=samples[i]
      const jump=i>0&&Math.abs(samples[i-1][3]-y)>.32&&kind!=='steps'
      if(face&&!face.includes('roof')&&!wet&&!jump)continue
      const grade=face?.includes('roof')?bed:y
      const foot:Vec=[x,grade,z],p=w.physics
      if(!near||Math.hypot(near[0]-x,near[2]-z)>8){p.refresh(foot);near=foot}
      p.ensure(foot)
      // Do not search arbitrary heights. Upper galleries and underground rooms
      // belong to different surfaces. Record the supporting object as well.
      const h=p.support(foot,.38,.43,['player'])
      const stand=h&&p.canStand([x,h.y+.009,z])
      const state=!h?'no-contact-in-window':stand?'point-clear':'check-clearance'
      // Nearby levels are for diagnosis only. A ramp beneath a path is
      // not a reason to replace the path with a vertical step.
      const levels:{id:string,y:number}[]=[]
      if(!h){
        for(let s=-6;s<=4;s+=.5){
          const q=p.support([x,grade+s,z],.3,.3,['player'])
          if(q&&!levels.some(r=>r.id===q.id&&Math.abs(r.y-q.y)<.01))levels.push(q)
        }
      }
      checks.push({id,i,m,x,z,y,face,grade,contact:h?.id??null,contactY:h?.y??null,state,levels})
    }
  }
}finally{w.dispose()}
const counts:Record<string,number>={}
for(const row of checks)counts[row.state]=(counts[row.state]??0)+1
console.log(new Set(checks.map(e=>e.id)).size,checks.length,counts)
writeFileSync(destination,JSON.stringify({world:game.version,counts,checks})+'\n',{flag:'wx'})

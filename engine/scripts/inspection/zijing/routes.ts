// SPDX-License-Identifier: MIT
// A repeatable test in the installed campus. Initialise each run once,
// then use the ordinary movement, steering, braking and collision code.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {ready} from '../../../src/kernel/physics'
import {World} from '../../../src/kernel/world'
import {driver} from '../../qa/path-driver'
import type {Vec} from '../../../src/content/schema'
import {look,plane} from '../../../src/kernel/math'

const out=process.argv[2]
assert(out,'routes.ts <new survey directory>')
mkdirSync(out,{recursive:true})
await ready()
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!,roads=s.roads!
const routes=[],walks=[]
// Independent traces from the two bank alignments and the sign layout.
// Do not read the path planner's answer back as the acceptance reference.
function point(x:number,d:number):Vec{
  const center=x<307?483.663+(x-282)*.008733+.094*Math.max(0,(x-296)/11):483.97322-(x-307)*.011971
  const u=Math.min(1,Math.max(0,(307-x)/11))
  const z=center+d+Math.sign(d)*(Math.abs(d)>6?.88:Math.abs(d)>3?.65:0)*u
  return [x,roads.upper(x,z)??Math.max(...s.levels(x,z).map(h=>h.y)),z]
}

for(const sign of [1,-1]){
  for(const [label,d,vehicles] of [
    ['motor',1.72,['fleet.so7','fleet.zijing','fleet.parcel42']],
    ['cycle',4.55,['fleet.blue','fleet.yellow','fleet.cycle']]
  ] as const){
    const id=label+(sign>0?'-east':'-west')
    const rows=Array.from({length:310},(_,m)=>({m,side:0,p:point(254+m,d*sign)}))
    routes.push({name:id,way:id,start:sign>0?0:309,end:sign>0?309:0,vehicles})
    writeFileSync(join(out,id+'.json'),JSON.stringify({id,rows,version:def.version,distance:309}))
  }
  for(const dir of [1,-1]){
    const w=new World(def,true)
    const path=Array.from({length:51},(_,i)=>point(261+6*i,sign*6.98))
    if(dir<0)path.reverse()
    try{
      w.run({type:'debug.pose',p:path[0],yaw:look(path[0],path[1])},'debug')
      w.advance(15)
      let lift=0,air=0
      driver(w,'',(cmd,count)=>{
        w.request(cmd,'agent')
        for(let i=0;i<count;i++){
          const y=w.actor.p[1]
          for(const event of w.step())
            assert(!['actor.blocked','actor.recovered','command.rejected'].includes(event.type),JSON.stringify(event))
          lift=Math.max(lift,Math.abs(y-w.actor.p[1]))
          if(!w.actor.grounded)air++
        }
      }).walk(path)
      const miss=plane(w.actor.p,path.at(-1)!)
      assert(miss<.15&&air===0&&lift<.03)
      walks.push({sign,dir,ticks:w.state.tick,miss,lift,air})
      console.log('walk',sign,dir,'end gap',miss,'max step',lift)
    }finally{w.dispose()}
  }
}
writeFileSync(join(out,'plan.json'),JSON.stringify(routes))
writeFileSync(join(out,'walks.json'),JSON.stringify({version:def.version,walks}))

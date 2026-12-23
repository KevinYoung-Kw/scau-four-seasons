// SPDX-License-Identifier: MIT
// A network probe is a list of candidates, not a pass/fail driving score.
// Keep a bridge, a lower road and the slab of an adjacent building distinct.
// The centreline comes from the current map source, never a hand-painted mask.
import {writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {roadSupport} from './roadSupport'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import type {Vec} from '../../../src/content/schema'
import {surfaceFor} from '../../../src/content/surface'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {look} from '../../../src/kernel/math'
import {parkingPose} from '../../../src/systems/chassis'
import {vehicleClearance} from '../../../src/systems/riding'

const [dest,step='1.1',...args]=process.argv.slice(2)
const spacing=Number(step),physical=args.includes('--hull')
if(!dest||!(spacing>=.1&&spacing<=6))throw Error('network.ts <out dir> [spacing m] [--hull] [--wide] [way ...]')
const ids=new Set(args.filter(a=>!a.startsWith('-')))
const flags=['--hull','--wide','--walks']
if(args.some(k=>k.startsWith('-')&&!flags.includes(k)))throw Error('Unknown survey switch')
const found=new Set<string>()
const def=compile(loadSources('campus'),'campus')
const s=surfaceFor(def)!,ways=s.roads!.meta.roads
const results=[]
mkdirSync(dest,{recursive:true})
if(physical)await ready()
const w=physical?new World(def,true):undefined
const bike=w?.defs.get('fleet.blue')
const car=def.entities.find(e=>e.ride?.cabin&&!e.ride.cabin.trike&&e.body?.shape==='box'&&e.body.size[0]>1.5)
let near:Vec|undefined
const n3=(x:number)=>+x.toFixed(3)
let total=0,count=0
const height=(x:number,z:number)=>roadSupport(s,x,z)
try{
  for(const [id,name,width,type,line]of ways){
    if(ids.size&&!ids.has(id)&&!ids.has(name)&&!ids.has(id.split('.')[0]))continue
    if(type==='steps')continue
    if(!args.includes('--walks')&&['path','footway'].includes(type))continue
    for(const term of [id,name,id.split('.')[0]])if(ids.has(term))found.add(term)
    const start=performance.now(),rows=[]
    let distance=0
    for(let k=1;k<line.length;k++){
      const [x,z]=line[k-1],dx=line[k][0]-x,dz=line[k][1]-z,len=Math.hypot(dx,dz)
      if(len<.005)continue
      const f=dx/len,g=dz/len,yaw=look([x,0,z],[x+dx,0,z+dz])
      const splits=Math.ceil(len/spacing)
      for(let i=0;i<splits;i++)for(const side of args.includes('--wide')?[-1,0,1]:[0]){
        const pad=side*Math.min(width*.268,1.25)
        const u=x+dx*i/splits-g*pad,v=z+dz*i/splits+f*pad
        if(!s.inBounds(u,v,1))continue
        const h=height(u,v),p:Vec=[u,h.y+.007,v]
        const before=height(u-.265*f,v-.265*g),after=height(u+.265*f,v+.265*g)
        const l=height(u-.54*g,v+.54*f),r=height(u+.54*g,v-.54*f)
        const gradient=n3((after.y-before.y)/.53),lateral=n3((r.y-l.y)/1.08)
        const jump=n3(h.y-(before.y+after.y)*.5)
        let hull:unknown
        if(w&&bike&&car){
          const ph=w.physics
          if(!near||Math.hypot(near[0]-u,near[2]-v)>12){ph.refresh(p);near=p}
          ph.ensure(p)
          const fit=(e:typeof bike)=>{
            const a=parkingPose(ph,e,p,yaw)
            if(!a)return 'stance'
            return vehicleClearance(ph,e,a.p,yaw,a.pitch,0,true,a.roll)??null
          }
          hull=[fit(bike),fit(car)]
        }
        rows.push({m:n3(distance+len*i/splits),side,p:p.map(n3),base:n3(h.bed),surface:h.id,
          wet:h.water||undefined,gradient,lateral,jump,hull,yaw:n3(yaw)})
      }
      distance+=len
    }
    total+=distance;count+=rows.length
    const record={version:def.version,id,name,width,type,distance:n3(distance),rows}
    results.push(record)
    if(physical){
      if(!/^[\w.-]+$/.test(id))throw Error('Invalid way key')
      writeFileSync(join(dest,id+'.json'),JSON.stringify(record)+'\n')
    }
    if(results.length%50===0||ids.size)console.log(id,results.length,count,Math.round(total),Math.round(performance.now()-start))
  }
  if(!count||found.size!==ids.size)throw Error('Empty or missing survey '+[...ids].filter(k=>!found.has(k)).join(','))
  writeFileSync(join(dest,'roads.json'),JSON.stringify({map:def.id,version:def.version,terrain:def.atlas?.contact.sha256,
    layers:def.atlas?.layers,spacing,bike:bike?.id,car:physical?car?.id:undefined,ways:results,samples:count,metres:n3(total)})+'\n')
  console.log(results.length,count,n3(total),bike?.id,car?.id)
}finally{w?.dispose()}

// SPDX-License-Identifier: MIT
// Independent control runs through both portals. Follow up with sitefit/drive.ts.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import type {Vec} from '../../../src/content/schema'
import {look,plane} from '../../../src/kernel/math'
import {driver} from '../../qa/path-driver'

const folder=process.argv[2]
assert(folder,'routes.ts <survey directory>')
mkdirSync(folder,{recursive:true})
await ready()
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
type Cross=[number,number][]
const routes=[],walks=[]
function line(at:Cross,x:number){
  const i=at.findIndex(([u])=>u>=x)
  if(i<=0)return at[i===0?0:at.length-1][1]
  const [a,h]=at[i-1],[b,k]=at[i]
  return h+(k-h)*(x-a)/(b-a)
}
for(const dir of [-1,1]){
  for(const [kind,across,vehicles] of [
    ['motor',dir>0?[[548,482.31],[565,481.94],[627,481.94],[710,481.81],[795,481.93]]:
      [[548,479.92],[566,479.98],[636,479.97],[710,479.72],[795,479.66]],['fleet.zijing','fleet.so7','fleet.parcel42']],
    ['cycle',dir>0?[[548,485.65],[567,486.09],[795,486.2]]:
      [[548,476.5],[567,476.13],[613,475.95],[628,475.55],[755,475.01],[795,474.95]],['fleet.blue','fleet.yellow','fleet.cycle']]
  ] as [string,Cross,string[]][]){
    const id=kind+(dir>0?'-east':'-west')
    const begin=kind==='cycle'&&dir>0?560:548,end=dir<0&&kind==='motor'?775:795
    const rows=Array.from({length:end-begin+1},(_,m)=>{
      const x=begin+m,z=line(across,x)
      return {m,side:0,p:[x,s.roads?.upper(x,z)??s.roadHeight(x,z),z]}
    })
    routes.push({name:id,way:id,start:dir>0?0:end-begin,end:dir>0?end-begin:0,vehicles})
    writeFileSync(join(folder,id+'.json'),JSON.stringify({id,rows,version:def.version,distance:end-begin}))
  }
}
writeFileSync(join(folder,'routes.json'),JSON.stringify(routes,null,2))
if(process.argv.includes('--plan'))process.exit(0)

const north:Cross=[[554,474.04],[559,473.99],[562,473.99],[573,473.94],[574.8,473.22],[578,473.99],
  [584,473.89],[588.64,472.98],[592,473.77],[598,473.73],[605,473.72],[608,472.99],[610,473.72],
  [613,473.77],[615.2,473.08],[617,473.78],[621,473.76],[625,473.08],[628,473.76],[630,473.79],[636,473.76],[638,473.07],[639.5,473.71],
  [650,473.6],[664,473.52],[666,472.95],[671,473.07],[672.5,473.07],[674,473.47],[680,473.47],[683,473.06],
  [686,473.05],[689,473.48],[696,473.34],[698,472.79],[700,473.39],[726,473.27],[728,472.49],
  [730,473.31],[733.2,473.4],[734.3,472.17],[735.9,471.86],[741,472.84],[745,472.47],[747,473.12],[751,473.12],[754,472.36],
  [756,472.36],[759,473.08],[763.5,472.33],[767,473.1],[778,473.05],[780,472.37],[783,472.6]]
const south:Cross=[[554,487.99],[559,488],[562,488.11],[572,488.59],[576,488.05],[584.5,488.04],
  [591,488.6],[595,488.51],[602,488.03],[606,488.67],[610,488.07],[614,488.4],[625,488.61],
  [628,488.08],[635,488.05],[638,488.68],[642,488.46],[644,488.04],[652,488.04],[661,488.04],
  [666,488.72],[670,488.04],[688,488.04],[694,488.71],[698,488.07],[716,488.07],[724,488.68],
  [728.5,488.04],[746,488.04],[752,488.64],[756,488.04],[773,488.04],[780,488.73],[783,488.4]]
for(const [label,points] of [['north',north],['south',south],['stairs',[[598.37,490.6],[597.86,490.6],[592.31,490.6]]]] as [string,Cross][]){
  if(process.argv.length>3&&!process.argv.slice(3).includes(label))continue
  for(const dir of [-1,1]){
    const path=points.map(([x,z])=>[x,Math.max(...s.levels(x,z).map(q=>q.y)),z] as Vec)
    if(dir===-1)path.reverse()
    const w=new World(def,true)
    let air=0,lift=0,blocked='',last=-Infinity
    try{
      w.run({type:'debug.pose',p:path[0],yaw:look(path[0],path[1])},'debug')
      w.advance(15)
      driver(w,'',(cmd,count)=>{
        w.request(cmd,'agent')
        for(let i=0;i<count;i++){
          const y=w.actor.p[1]
          for(const e of w.step())if(['actor.blocked','actor.recovered','command.rejected'].includes(e.type)){
            blocked ||= JSON.stringify(e)
            if(e.type==='actor.blocked')console.log('obstruction',e.target,w.actor.p.map(c=>+c.toFixed(2)))
          }
          lift=Math.max(lift,Math.abs(y-w.actor.p[1]))
          if(!w.actor.grounded)air++
          if(w.actor.p[0]*dir<last-.04)throw Error('reversed')
          last=w.actor.p[0]*dir
        }
      }).walk(path)
    }catch(e){blocked||=String(e)}
    const miss=plane(w.actor.p,path.at(-1)!)
    console.log(label,dir,w.actor.p.map(x=>+x.toFixed(3)),{miss,air,lift,blocked})
    walks.push({label,dir,miss,air,lift,blocked,at:w.actor.p})
    w.dispose()
  }
}
writeFileSync(join(folder,'walks.json'),JSON.stringify({version:def.version,walks}))
if(walks.some(w=>w.blocked||w.air||w.lift>.14||w.miss>.25))process.exitCode=1

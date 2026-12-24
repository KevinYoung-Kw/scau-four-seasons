// SPDX-License-Identifier: MIT
// Reproject the lower-quad artist's parking marks onto actual tyre supports.
// No signed WSP ranges here. The parcel exporter removes the source shells.
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {walkSurface} from '../hs48/walkSurface'
import type {Entity,Vec,Pack} from '../../../src/content/schema'
import {measureTrikeTyres} from '../../../src/adapters/tyres'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'
import {plane,vadd} from '../../../src/kernel/math'
import {parkingPose} from '../../../src/systems/chassis'
import {toVehicle} from '../../../src/systems/riding'

type Mark={key:string;asset:string;paint:string;at:Vec;yaw:number}
const file='content/vehicles/depot.json'
const [input,option]=process.argv.slice(2)
assert(input,'park.ts .../output/ride-bays.json [--write]')
const source=readFileSync(input)
const marks:Mark[]=JSON.parse(source.toString())
const pins=new Map(marks.map(m=>[m.key,m]))
assert.equal(pins.size,29)
assert.equal(marks.length,29)
const round=(v:number)=>+v.toFixed(6),point=(v:Vec)=>v.map(round) as Vec
const sideBays:Record<string,[number,number,number,number]>={
  // Bay no., east, map Z, heading. Set the original covered trike 40 cm
  // inboard so its boarding lane clears the corner of the stair landing.
  canopy:[29,-990.32,-295.75,Math.PI-.3],
  // Turn both scooters into the clear aisle west of the trike. A
  // straight departure from the eastern stand used to catch its bed.
  'wall-west':[26,-991.60,-299.43,Math.PI-.16],
  'wall-east':[27,-990.00,-299.38,Math.PI-.52],
  crest:[28,-984.6,-311.04,-.22],
  dock:[25,-992.74,-285.02,.024],
}
// Pair handlebars close together. A shared gap between pairs is wide
// enough for a player with a helmet, unlike the original display row.
const rows={
  west:[-1018.64,-1017.98,-1016.55,-1015.89,-1014.46,
    -1011.99,-1011.33,-1009.9,-1009.24,-1007.81,-1007.15,
    -1005.72,-1005.06,-1003.63,-1002.97,-1001.54,-1000.88,-999.45,-998.79,-997.36],
  east:[-988.56,-987.78,-983.29,-982.53],
}
function bay(mark:Mark){
  const {key,at:[east,north,h]}=mark
  let pair=sideBays[key],side=key.startsWith('wall-')?-1:1
  if(!pair){
    const [name,number]=key.split('-') as [keyof typeof rows,string]
    const i=Number(number)-1
    const j=name==='west'&&i>=5?i-5:i
    side=j%2||key==='west-05'?1:-1
    pair=[(name==='west'?1:21)+i,rows[name][i],-north,0]
  }
  const [n,x,z,yaw]=pair
  const p:Vec=[x,h,z]
  assert(plane(p,[east,h,-north])<1.3,'check artist mark '+key)
  return {key,id:'fleet.depot.'+key,asset:mark.asset,code:'H'+(9000+n),side,p,yaw:+yaw.toFixed(8),
    origin:{site:'hsdepot',paint:mark.paint,p:[east,round(h),-north] as Vec,yaw:+mark.yaw.toFixed(8)}}
}
await ready()
const inputs=loadSources('campus')
const fleet=inputs.find(i=>(i.data as {id:string}).id==='fleet')!.data as {entities:Entity[];models:Record<string,string>;paths?:Pack['paths']}
fleet.entities=fleet.entities.filter(e=>!e.id.startsWith('fleet.depot.'))
if(fleet.paths)fleet.paths=fleet.paths.filter(p=>!p.destination?.startsWith('fleet.depot.'))
delete fleet.models.hsCanopyTrike
delete fleet.models.hsCanopyTrikeNear
const canopy=JSON.parse(readFileSync('content/vehicles/hsCanopyTrike.json','utf8'))
canopy.ride.cabin.trike=measureTrikeTyres(canopy,'hsCanopyTrike')
const def=compile(inputs,'campus')
const world=new World(def,true),g=world.physics,s=surfaceFor(def)!
const stairs=s.roads!.meta.roads.find(row=>row[0]==='hs.walk.parcel.stairs')![4]
function project(mark:Mark){
  const {side,...u}=bay(mark)
  const {p,id,key,asset,yaw}=u
  const trike=asset==='hsCanopyTrike'
  const e:Entity=trike?{id,name:id,p,ride:canopy.ride,body:{mode:'kinematic',shape:'box',size:canopy.size}}
    :world.defs.get('fleet.'+asset)!
  assert(e?.ride,key)
  g.refresh(p);g.ensure(p)
  const f=parkingPose(g,e,p,yaw)
  assert(f,'unstable wheels '+key+' @'+p)
  const foot=point(f.p),pitch=+f.pitch.toFixed(8)
  function ground(x:number,z:number){
    const q=vadd(foot,toVehicle([x,0,z],yaw,0))
    const contact=g.support(q,.46,.56)
    assert(contact,'no access '+key+' '+q)
    return point([q[0],contact.y+.015,q[2]])
  }
  const x=trike?-.994:key==='west-05'?.76:(key==='wall-east'?.68:.65)*side
  const approach=ground(x,trike?-.279:.046)
  // Turn inside the 1.43 m aisle, keeping the last step along the bike.
  const entry=ground(x,trike?-1.98:key.startsWith('west-')?-1.42:-1.52)
  // The upper landing is separated from the yard by a stepped wall.
  // Use the two registered stair ends, not the steepest cells on its flank.
  const path=key==='crest'?[
    ...stairs.slice(3,5).map(([x,z])=>point(walkSurface(s,x,z))),
    point(walkSurface(s,-986,stairs[4][1])),entry,approach
  ]:undefined
  return {...u,p:foot,pitch,approach,entry,exit:1,path}
}
const units=marks.map(project).sort((a,b)=>a.code.localeCompare(b.code))
world.dispose()
assert.equal(new Set(units.map(u=>u.code)).size,units.length)
const record={schema:1,source:'tools/gamekit/huashan_ten.py + huashan_parcel.py',marks:createHash('sha256').update(source).digest('hex'),units}
const result=JSON.stringify(record,null,2)+'\n'
if(option==='--write')writeFileSync(file,result)
else assert.equal(readFileSync(file,'utf8'),result,'regenerate depot bays')
console.log(units.length,'bays',record.marks)

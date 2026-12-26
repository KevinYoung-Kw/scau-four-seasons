// SPDX-License-Identifier: MIT
// Read the signed campus. Deliberately skip saplings and undo only this
// frontage's transplants so a second build measures the same baseline.
import {writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'

const file=process.argv[2]
if(!file)throw Error('Supply a survey file')
const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
if(!def.models.zijingspan||!s.layers?.viaduct)throw Error('Install the Zijing span first')
const cuts=s.layers.cuts!.all
const stock=s.trees.slice(0,s.trees.length-6*cuts.reduce((n,c)=>n+(c.saplings?.length??0),0))
for(const [i,x,y,z] of cuts.find(c=>c.asset==='eastapproach')?.trees??[])stock.set([x*.01,y*.01,z*.01],6*i)
const trees:number[][]=[],height:number[][]=[]
for(let i=0;i<stock.length;i+=6){
  const [x,y,z]=stock.subarray(i,i+3)
  if(x>550&&x<792&&z>460&&z<505)trees.push([i/6,...[x,y,z].map(v=>Math.round(v*100))])
}
const start=[554,462],step=.5
for(let z=start[1];z<=504;z+=step){
  const row=[]
  for(let x=start[0];x<=788;x+=step)row.push(Math.round(s.roadHeight(x,z)*10000))
  height.push(row)
}
// Locate each triangle on the actual raised asphalt. Keep original indices
// for retiring surplus paint and old lamp heads, including far LOD blocks.
const scene=new SpatialPages(def.atlas!,'.'),patch=[]
for(const ref of scene.near(670,481,144))for(const b of scene.blocks(ref)){
  const [n,x,y,z,res,kind]=b.part
  if(kind!==0||!(b.ink instanceof Uint8Array))continue
  const p=b.position.slice(),rows=[]
  s.layers.elevation?.adjust(ref.page,b.fragment,p)
  if(ref.level===0)s.alignRoad?.(p,x,y,z,res)
  for(let i=0;i<n;i++){
    const at=9*i
    if(Math.min(p[at],p[at+3],p[at+6])*res+x>785||Math.max(p[at],p[at+3],p[at+6])*res+x<557||
       Math.min(p[at+2],p[at+5],p[at+8])*res+z>492||Math.max(p[at+2],p[at+5],p[at+8])*res+z<470)continue
    const pts=Array.from(p.subarray(at,at+9),(v,j)=>Math.round(([x,y,z][j%3]+v*res)*10000)/10000)
    rows.push([i,...b.ink.subarray(12*i,12*i+4),...pts])
  }
  if(rows.length)patch.push({page:ref.page,chunk:b.chunk,fragment:b.fragment,faces:n,rows})
}
writeFileSync(file,JSON.stringify({start,step,height,trees,patch}))

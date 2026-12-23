// SPDX-License-Identifier: MIT
// Take measurements through the same projected height function that the game uses.
// Removing only our own signed edits makes the authoring pass repeatable after install.
import {writeFileSync} from 'node:fs'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'

const file=process.argv[2]
if(!file)throw Error('Provide a destination for the measurements')
const campus=compile(loadSources('campus'),'campus')
const s=surfaceFor(campus)!,grid=s.grid.slice(),trees=s.trees.slice()
const old=s.layers!.cuts!.all.find(c=>c.asset==='tsexpress')
for(const [k,h] of old?.survey?.grid??[])grid[k]=h
for(const [id,x,y,z] of old?.trees??[])trees.set([x*.01,y*.01,z*.01],6*id)
const {x:ox,z:oz,step}=s.shape,measurements:number[][]=[],verge:number[][]=[]
if(step!==2)throw Error('Resurvey the Taishan frontage on the new grid')
const cm=(v:number)=>Math.round(v*100)
for(let z=640;z<=650;z+=step)for(let x=1068;x<=1138;x+=step){
  const k=(z-oz)/step*s.cols+(x-ox)/step
  measurements.push([x,z,k,grid[k]])
}
for(let i=0;i<trees.length;i+=6){
  const [x,y,z]=trees.subarray(i,i+3)
  if((x>1069&&x<1092||x>1106&&x<1137)&&z>642&&z<650)verge.push([i/6,cm(x),cm(y),cm(z)])
}
const height=(x:number,z:number)=>cm(s.height(x,z,grid))
const street=measurements.filter(r=>r[1]===640).map(([x])=>[x,height(x,640.25)])
// Preserve the mature trees. Two old trunks occupy the video’s tree pits.
// The others go into existing gaps in the same street planting.
const grove=[
  [15336,1085.05,632.76],[15337,1102.86,643.42],[15338,1111.45,632.24],
  [3492,1128.81,632.12],[7592,1138.89,643.61]
].map(([i,x,z])=>[i,cm(x),height(x,z),cm(z)])
// Coarse grass and the 2 m contact lattice are independent surveys. Lower
// all duplicate soil corners, including the edges between streamed blocks.
// Let SiteCuts reject any overlapping claims on maker18, including a single
// shared triangle. Never suppress an old wall to get a clean fit.
const pages=new SpatialPages(campus.atlas!,'.'),soil=[]
for(const ref of pages.near(1102,646,39)){
  if(ref.bounds[0]!==0)continue
  for(const b of pages.blocks(ref)){
    const {chunk,fragment,part}=b,[faces,x,y,z,step,material]=part
    if(material!==0||!(b.ink instanceof Uint8Array))continue
    const points=[],pos=b.position.slice()
    s.layers?.elevation?.adjust(ref.page,fragment,pos)
    for(let i=0;i<pos.length;i+=3){
      if(b.ink[i/3*4+3]!==4)continue
      const px=x+pos[i]*step,pz=z+pos[i+2]*step
      // The gully in front of the old stair cuts through two grass pages.
      const gutter=px>=1091.5&&px<=1101&&pz>=639&&pz<=641.08
      if(!gutter&&(px<1067.8||px>1138.1||px>1092.2&&px<1103.45||pz<641.32||pz>=650.68))continue
      points.push([i/3,px,pos[i+1],gutter?1:0])
    }
    if(points.length)soil.push({page:ref.page,chunk,fragment,faces,y,step,points})
  }
}
// The original entry mesh retains its risers and rails. Only vertical
// contacts survived in the coarse grid. Recover the 23 matching tread tops
// from those contacts, including the deep intermediate landing.
const risers=new Map<number,number[][]>()
const entry=s.pages.get(s.cell(1095.33,645))?.find(p=>p.key==='surface.wall-ground.34.20')
if(!entry)throw Error('No matching Maker 18 entry')
const walls=s.triangles(entry)
for(let i=0;i<walls.length;i+=9){
  const t=[i,i+3,i+6].map(k=>[cm(walls[k]),cm(walls[k+1]),cm(walls[k+2])])
  const x=t.map(v=>v[0]),z=t.map(v=>v[2])
  if(Math.min(...x)>=109533||Math.max(...x)<=109533||Math.min(...z)<64220||Math.max(...z)>65090)continue
  const top=Math.max(...t.map(v=>v[1]))
  if(!risers.has(top))risers.set(top,[])
  risers.get(top)!.push(...t)
}
const entry18=[...risers.keys()].sort((a,b)=>a-b).map(top=>{
  const pts=risers.get(top)!.slice().sort((a,b)=>a[2]-b[2])
  const east=pts[0],west=pts.find(v=>v[0]<109533)!
  return [west[0],west[2],east[0],east[2],top]
})
if(entry18.length!==23||entry18[0][4]!==-452||entry18[22][4]!==-149)throw Error('Resurvey Maker 18 steps')
writeFileSync(file,JSON.stringify({
  entry18,
  road:s.layers!.roadbed!.file!.sha256,geometry:campus.atlas!.geometry.sha256,measurements,verge,grove,street,soil
})+'\n')

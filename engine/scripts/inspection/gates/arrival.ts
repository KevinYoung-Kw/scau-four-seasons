// SPDX-License-Identifier: MIT
// Capture grade, the old TS-011 floor, grass ownership and existing trunks.
// All samples use the live physics projection rather than the flat display.
import {writeFileSync} from 'node:fs'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'

const dest=process.argv[2]
if(!dest)throw Error('Specify a local survey file')
const campus=compile(loadSources('campus'),'campus'),s=surfaceFor(campus)!
const angle=-1.3274056219030599*Math.PI/180,c=Math.cos(angle),d=Math.sin(angle)
const cm=(v:number)=>Math.round(v*100)
const world=(u:number,v:number)=>[955.423+c*u-d*v,699.962-d*u-c*v]
const local=(x:number,z:number)=>[c*(x-955.423)-d*(z-699.962),-d*(x-955.423)-c*(z-699.962)]
const west:number[][]=[],east:number[][]=[]
for(let j=0;j<=132;j++){
  const row=[]
  for(let i=0;i<=232;i++){
    const [x,z]=world(-58+i/4,j/4)
    row.push(Math.round(1000*s.height(x,z)))
  }
  west.push(row)
}
for(let j=0;j<=136;j++){
  const row=[]
  for(let i=0;i<=100;i++){
    const [x,z]=world(i/4,-10+j/4)
    // Only the retained TS-011 paving, never a new roof, ramp or planter.
    const h=s.levels(x,z).find(a=>a.id.includes('taishan-huijinggate-floor'))
    row.push(h?Math.round(1000*h.y):0)
  }
  east.push(row)
}
const trunks=s.trees.slice(),moves:number[][]=[],allTrees:number[][]=[]
const old=s.layers!.cuts!.all.find(cp=>cp.asset==='huijinggate')
for(const [i,x,y,z] of old?.trees??[])trunks.set([x*.01,y*.01,z*.01],6*i)
for(let i=0;i<trunks.length;i+=6){
  const [x,y,z]=trunks.subarray(i,i+3),[u,v]=local(x,z)
  if(u>=-58&&u<26&&v>-11&&v<34)allTrees.push([i/6,cm(u),cm(v),cm(y)])
}
for(const [id,u,v] of [[3263,-17.91,2.82],[3264,-17.32,29.12],[15083,-47.87,2.95]]){
  const [x,z]=world(u,v).map(n=>cm(n)/100)
  const prior=Array.from(trunks.subarray(id*6,id*6+3),cm)
  moves.push([id,...prior,cm(x),cm(s.height(x,z)),cm(z)])
}
const scene=new SpatialPages(campus.atlas!,'.'),patch=[]
for(const ref of scene.near(926,684,36)){
  if(ref.bounds[0]!==0)continue
  for(const b of scene.blocks(ref)){
    const {chunk,fragment,part}=b,[faces,x,y,z,step,material]=part
    if(material!==0||!(b.ink instanceof Uint8Array))continue
    const lower=[],pos=b.position.slice()
    s.layers?.elevation?.adjust(ref.page,fragment,pos)
    for(let i=0;i<pos.length;i+=3){
      if(b.ink[i/3*4+3]!==4)continue
      const [u,v]=local(x+pos[i]*step,z+pos[i+2]*step)
      if(!(u>=-54.95&&u<=-9.66&&v>4.27&&v<27.08||u>=-9.67&&u< -5.6&&v>=14.54&&v<22.16))continue
      lower.push([i/3,pos[i+1],pos[i+1]-Math.round(.24/step)])
    }
    if(lower.length)patch.push({page:ref.page,chunk,fragment,faces,lower,drop:[]})
  }
}
writeFileSync(dest,JSON.stringify({geometry:campus.atlas!.geometry.sha256,road:s.layers!.roadbed!.file!.sha256,
  west,east,moves,allTrees,patch})+'\n')

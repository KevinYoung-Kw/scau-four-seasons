// SPDX-License-Identifier: MIT
// Run on the signed campus. Reverse only this parcel's old edits before
// measuring, so a second pass and a first installation have the same inputs.
import {writeFileSync} from 'node:fs'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'

const file=process.argv[2]
if(!file)throw Error('Supply a path to the northfield survey')
const campus=compile(loadSources('campus'),'campus')
const s=surfaceFor(campus)!,grid=s.grid.slice(),old=s.layers!.cuts!.all.find(c=>c.asset==='northfield')
for(const [k,h] of old?.survey?.grid??[])grid[k]=h
const {x:ox,z:oz,step}=s.shape,measurements:number[][]=[]
if(step!==2)throw Error('Resurvey the north courts on the new grid')
for(let z=226;z<=300;z+=step)for(let x=560;x<=674;x+=step){
  const k=(z-oz)/step*s.cols+(x-ox)/step
  if(Math.abs(s.height(x,z,grid)*100-grid[k])>.1)throw Error('Road grades now reach the north courts')
  measurements.push([x,z,k,grid[k]])
}
// All three levels of the old coloured basketball courts and their racks.
// Require the whole triangle, pigment and height band. The outer blue-grey
// track course follows the original two straights and semicircles.
const pigments=new Set(['236,233,217','121,123,114','50,108,97','83,133,117','173,89,67',
  '53,108,137','182,192,190','35,87,79','140,171,169','147,77,66'])
const theta=.005523502019397641,c=Math.cos(theta),t=Math.sin(theta)
function ring(x:number,y:number,z:number){
  if(Math.abs(y-.28)>.005)return false
  const u=x-618.429,v=z-363.2
  const r=Math.hypot(u*c-v*t,Math.max(0,Math.abs(u*t+v*c)-42.195))
  return r>46.04&&r<47.68
}
const pages=new SpatialPages(campus.atlas!,'.'),render=[]
let track=0,courts=0
for(const ref of pages.near(618,335,150)){
  for(const b of pages.blocks(ref)){
    const {chunk,fragment,part}=b,[faces,x,y,z,unit,material]=part
    if(material!==0||!(b.ink instanceof Uint8Array))continue
    const drop:number[][]=[],lower:number[][]=[],pos=b.position.slice()
    s.layers?.elevation?.adjust(ref.page,fragment,pos)
    for(let i=0;i<pos.length;i+=9){
      const k=i/9*12,channel=b.ink[k+3]
      if(channel!==0&&channel!==4)continue
      const pigment=channel===0?b.ink.subarray(k,k+3).join(','):''
      const outer=pigment==='171,167,153'
      if(!outer&&channel===0&&!pigments.has(pigment))continue
      let remove=channel===0
      for(let j=i;j<i+9;j+=3){
        const px=x+pos[j]*unit,pz=z+pos[j+2]*unit,py=y+pos[j+1]*unit
        if(channel===4){
          // The render grass has a coarser, independent mesh. Preserve
          // duplicate corners identically where the red apron cuts the bank.
          // Follow the oblique northwest wall and west lawn rather than a
          // rectangle that would leave thin green triangles through the soil.
          const west=587.91-(pz-230.93)*21.41/50.02
          if(px<Math.max(569.8,west-1.25)||px>667.9||px>666&&pz>=235||
             pz<230.34||pz>264.2+Math.max(0,594.5-px)*.34)continue
          const cap=.212+Math.max(0,233.65-pz)*(px>589.5?.084:.035)
          if(py>cap)lower.push([j/3,pos[j+1],Math.floor((cap-y)/unit)])
        }else if(outer?!ring(px,py,pz):
          px<602.7||px>661.5||pz<234.9||pz>263.9||py<-.13||py>4.37)remove=false
      }
      if(!remove)continue
      if(outer)track++
      else courts++
      const tail=drop.at(-1)
      if(tail&&tail[0]+tail[1]===i/9)tail[1]++
      else drop.push([i/9,1])
    }
    if(drop.length||lower.length)render.push({page:ref.page,chunk,fragment,faces,drop,lower})
  }
}
console.log({track,courts,fragments:render.length})
if(track!==592||courts!==2306)throw Error('Old court or track geometry changed, review the retired faces')
writeFileSync(file,JSON.stringify({road:s.layers!.roadbed!.file!.sha256,geometry:campus.atlas!.geometry.sha256,
  measurements,render})+'\n')

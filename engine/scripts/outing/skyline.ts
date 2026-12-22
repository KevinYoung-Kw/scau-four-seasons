// SPDX-License-Identifier: MIT
import {gzipSync} from 'node:zlib'
import type {WorldDef} from '../../src/content/schema'
import {surfaceFor} from '../../src/content/surface'
import {SpatialPages} from '../../src/adapters/mapGeometryPages'
import {openGarageApron} from '../../src/view/grounds/terrain'
import {alignJoints} from '../../src/view/joints'
import {plantingFor} from '../../src/adapters/sitePlantings'
import bays from '../../src/adapters/skylineBays.json'
import {shellCorners} from '../../src/view/shellPlan'

// Bake large faces from the outermost campus mesh, including glazing and
// signed bays. It uses the same site edits as the campus aerial plate.
export function skyline(def:WorldDef){
  const atlas=def.atlas!,s=surfaceFor(def)!,pages=new SpatialPages(atlas,'.'),grove=plantingFor(atlas)
  const values:number[]=[],colours:number[]=[],corners:number[]=[]
  const {x,z,width,height}=s.shape
  for(const ref of pages.near(x+width/2,z+height/2,Math.max(width,height)/2)){
    if(ref.level!==0)continue
    const key=ref.page
    for(const block of pages.blocks(ref)){
      const {part,chunk,fragment}=block,[size,ox,oy,oz,step,mat]=part
      if(mat!==0||!(block.ink instanceof Uint8Array))continue
      const v=block.position.slice(),ink=block.ink.slice()
      openGarageApron(key,chunk,part,v)
      s.layers?.elevation?.adjust(key,fragment,v)
      s.layers?.cuts?.render(key,chunk,fragment,v)
      s.layers?.roadbed?.render(key,chunk,fragment,v)
      alignJoints(s.shape.joins,v,ox,oy,oz,step)
      s.layers?.fit?.render(key,chunk,fragment,v,ink)
      const live=grove?.indices(key,chunk,size,0)
      const panel=shellCorners(bays.geometry===atlas.geometry.sha256?bays:undefined,key,chunk,ink,undefined)
      for(let n=0;n<(live?live.length/3:size);n++){
        const i=live?live[3*n]/3:n,j=9*i,k=12*i,t=ink[k+3]
        if(t>2&&t!==11&&t!==6)continue
        const ax=v[j+3]-v[j],ay=v[j+4]-v[j+1],az=v[j+5]-v[j+2]
        const bx=v[j+6]-v[j],by=v[j+7]-v[j+1],bz=v[j+8]-v[j+2]
        const area=Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx)*step*step*.5
        if(area<(t===6?1.85:t===2?2.25:7.75))continue
        const u=ox+step*(v[j]+v[j+3]+v[j+6])/3,w=oz+step*(v[j+2]+v[j+5]+v[j+8])/3
        const top=oy+step*Math.max(v[j+1],v[j+4],v[j+7])
        if(!s.inBounds(u,w)||top<s.height(u,w)+2.6||top>135)continue
        if(Math.abs(ox)+step*Math.max(Math.abs(v[j]),Math.abs(v[j+3]),Math.abs(v[j+6]))>1638||
           Math.abs(oz)+step*Math.max(Math.abs(v[j+2]),Math.abs(v[j+5]),Math.abs(v[j+8]))>1638)continue
        // Pack signed absolute world coordinates. Adjacent triangles can
        // originate in different WSP cells, but share the same quantisation.
        for(let a=0;a<9;a+=3)values.push(Math.round((ox+step*v[j+a])*20),
          Math.round((oy+step*v[j+a+1])*100),Math.round((oz+step*v[j+a+2])*20))
        colours.push(ink[k],ink[k+1],ink[k+2],t)
        for(let a=0;a<3;a++)corners.push(Math.floor(panel?.[3*i+a]??0))
      }
    }
  }
  const count=colours.length/4,raw=Buffer.alloc(count*28)
  if(!count||values.some(v=>v<-32768||v>32767))throw Error('Unexpected campus overview bounds '+count+' '+values.find(v=>v<-32768||v>32767))
  for(let i=0;i<count;i++){
    for(let j=0;j<9;j++){
      // Predict the first corner from the previous face. The two
      // remaining corners are local offsets from the first.
      const base=j>=3?values[9*i+j%3]:i?values[9*(i-1)+j]:0
      const val=values[i*9+j]-base
      raw[(2*j)*count+i]=val&255
      raw[(2*j+1)*count+i]=val>>>8&255
    }
    for(let j=0;j<4;j++)raw[(18+j)*count+i]=colours[4*i+j]
    for(let j=0;j<3;j++){
      const val=corners[3*i+j]
      raw[(22+j*2)*count+i]=val&255
      raw[(23+j*2)*count+i]=val>>>8&255
    }
  }
  const mesh=gzipSync(raw,{level:9})
  console.log('Campus skyline',count,'faces,',mesh.length,'bytes')
  return mesh
}

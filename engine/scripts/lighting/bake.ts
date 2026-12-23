// SPDX-License-Identifier: MIT
// The survey has separate glass, solid structures and coloured lamp geometry.
// Only its rendering archive is used for lighting. Never extend a walk surface
// or seal a structural gap to create an occluder.
import {readFileSync} from 'node:fs'
import {siteGzip} from '../siteGzip.mjs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import type {Vec} from '../../src/content/schema'
import {unpack,type Atlas} from '../../src/content/surface'
import {Cover} from '../../src/content/cover'
import {checkLayout,decodeFragment,type Fragment} from '../../src/view/pageGeometry'
import {maxLightCells,lightCells,type Grid,type LightPage} from '../../src/view/lighting/field'
import {fixturePaint,lamps as colors} from '../../src/adapters/campusLamps'
import {Transport} from './transport'
import {Imprint} from './imprint'

type Box={min:Vec;max:Vec}
const axes=[0,1,2] as const
const bounds=():Box=>({min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]})
function include(a:Box,p:number[],start=0){
  for(const i of axes){
    a.min[i]=Math.min(a.min[i],p[start+i])
    a.max[i]=Math.max(a.max[i],p[start+i])
  }
}
function touches(a:Box,b:Box,margin=0){
  return a.min[0]<=b.max[0]+margin&&a.max[0]+margin>=b.min[0]&&a.min[2]<=b.max[2]+margin&&a.max[2]+margin>=b.min[2]
}
export function volumes(cover:Cover){
  const blocks=new Map<string,Box>()
  for(let i=0;i<cover.count;i++){
    const f=cover.inspect('surface.cover.'+i)!
    const v=f.vertices
    const cell=Math.floor((v[0]+v[3]+v[6])/192)+','+Math.floor((v[2]+v[5]+v[8])/192)
    let box=blocks.get(cell)
    if(!box)blocks.set(cell,box=bounds())
    for(let j=0;j<9;j+=3)include(box,v,j)
  }
  const groups:Box[]=[]
  for(const box of blocks.values()){
    for(let j=0;j<groups.length;){
      if(!touches(box,groups[j],18)){j++;continue}
      const other=groups.splice(j,1)[0]
      include(box,other.min);include(box,other.max)
      j=0
    }
    groups.push(box)
  }
  return groups.map((box):Grid=>{
    const min=box.min.map(x=>Math.floor(x)-7) as Vec
    const span=axes.map(i=>Math.ceil(box.max[i])+7-min[i])
    let scale=1
    for(;;scale*=1.05){
      const pitch=axes.map(i=>Math.ceil(Math.max((i===1?.5:.875)*scale,span[i]/255)*32)/32) as Vec
      const size=axes.map(i=>Math.max(3,Math.ceil(span[i]/pitch[i]))) as Vec
      const grid={min,size,pitch}
      if(lightCells(grid)<=maxLightCells)return grid
    }
  })
}
// Legacy export bakes lamp paint into the same draw as the building.
// Restrict the survey swatches to their actual small fittings. These are
// artistic light proxies, not an assertion of a physical wattage.
function voxelize(t:Transport,atlas:Atlas,raw:Uint8Array,occlusion:Imprint){
  const {min,size,pitch}=t.grid
  const bounds={min,max:axes.map(i=>min[i]+size[i]*pitch[i]) as Vec}
  const {data}=unpack(raw)
  let offset=0,lamps=0
  const a:Vec=[0,0,0],b:Vec=[0,0,0],c:Vec=[0,0,0]
  for(const row of atlas.pages){
    const bytes=data.subarray(offset,offset+row[10]);offset+=row[10]
    if(!touches(bounds,{min:[row[4],row[5],row[6]],max:[row[7],row[8],row[9]]}))continue
    const {header:parts,data:stream}=unpack<Fragment[]>(gunzipSync(bytes))
    checkLayout(parts,stream.length,row[3],2+atlas.textures.length)
    let at=0
    for(const part of parts){
      const [count,x,y,z,step,material]=part
      if(material!==0){at+=count*(material>=2?27:22);continue}
      const gen=decodeFragment(stream,at,part)
      let result=gen.next()
      while(!result.done)result=gen.next()
      const {position:p,ink}=result.value;at=result.value.at
      for(let f=0,i=0,j=0;f<count;f++,i+=9,j+=12){
        const kind=ink[j+3]
        if(kind>2)continue
        const code=(ink[j]<<16)|(ink[j+1]<<8)|ink[j+2]
        const emitter=kind===0&&fixturePaint.has(code)
        a[0]=x+p[i]*step;a[1]=y+p[i+1]*step;a[2]=z+p[i+2]*step
        b[0]=x+p[i+3]*step;b[1]=y+p[i+4]*step;b[2]=z+p[i+5]*step
        c[0]=x+p[i+6]*step;c[1]=y+p[i+7]*step;c[2]=z+p[i+8]*step
        if(kind===0&&!emitter)occlusion.add(a,b,c)
        if(row[0]===2&&!emitter)continue
        const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2],r=c[0]-a[0],s=c[1]-a[1],q=c[2]-a[2]
        const nx=v*q-w*s,ny=w*r-u*q,nz=u*s-v*r,area2=nx*nx+ny*ny+nz*nz
        if(emitter&&area2<.145&&Math.max(Math.abs(u),Math.abs(v),Math.abs(w),Math.abs(r),Math.abs(s),Math.abs(q))<1.32){
          const power=code===colors.ring[0]?.40:1
          t.emit(a[0]+(u+r)/3,a[1]+(v+s)/3-.13,a[2]+(w+q)/3,power*Math.min(.55,Math.sqrt(area2)*2.9+.011))
          lamps++
          continue
        }
        // Retain large faces at either detail level. A narrow table top
        // must not become an opaque slab in this deliberately coarse grid.
        if(area2>=.55&&(Math.abs(ny)>.75?area2>5:Math.max(v,s,0)-Math.min(v,s,0)>.79))t.surface(a,b,c)
      }
    }
  }
  return lamps
}
export function bakeFields(atlas:Atlas,raw:Uint8Array,emit:(path:string,bytes:Buffer)=>string){
  const out:LightPage[]=[]
  if(!atlas.cover)return out
  const cover=new Cover(gunzipSync(readFileSync('public/'+atlas.cover.path)))
  for(const grid of volumes(cover)){
    const field=new Transport(grid)
    const occlusion=new Imprint(grid,cover)
    const lamps=voxelize(field,atlas,raw,occlusion)
    const compressed=siteGzip(field.resolve(),{level:8})
    const digest=createHash('sha256').update(compressed).digest('hex').slice(0,16)
    const url=emit('campus/light.'+digest+'.gz',compressed)
    const page:LightPage={...grid,url}
    const mask=occlusion.resolve()
    if(mask){
      const bytes=siteGzip(mask.out,{level:7})
      const name=createHash('sha256').update(bytes).digest('hex').slice(0,16)
      page.contact={...mask.layout,url:emit('campus/shadow.'+name+'.gz',bytes)}
      console.log('Static relief',mask.layout.width,mask.layout.height,bytes.length,'bytes')
    }
    out.push(page)
    console.log('Light volume',grid.size.join('×'),grid.min.join(','),lamps,'lamp faces',compressed.length,'bytes')
  }
  return out
}

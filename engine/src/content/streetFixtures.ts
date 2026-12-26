// SPDX-License-Identifier: MIT
import type {ContactPage,ContactRow} from './surface'
import type {Vec} from './schema'

export type StreetPost={
  asset:string;sha256:string;post:number;page:string;face:number
  box:[number,number,number,number,number,number];base:Vec
}

// Compiled addresses belong to the source contact page even when a lamp
// moved to the next tile. Re-index the actual geometry, never the old AABB.
const revised=new WeakMap<ContactPage,Float32Array>()
export const streetFaces=(row:ContactPage)=>revised.get(row)

export class StreetPosts{
  private pages=new Map<string,StreetPost[]>()
  constructor(items:StreetPost[]){
    if(!Array.isArray(items)||items.length>256)throw Error('Invalid street fixtures')
    const models=new Set<string>()
    for(const m of items){
      if(!m||typeof m.asset!=='string'||!m.asset||typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256)||
         typeof m.page!=='string'||!/^surface\.hsreal-lamp\.-?\d+\.-?\d+$/.test(m.page)||
         !Array.isArray(m.box)||m.box.length!==6||!Array.isArray(m.base)||m.base.length!==3||
         ![m.face,m.post,...m.base,...m.box].every(Number.isSafeInteger)||m.face<0||m.face%12||m.post<0||
         models.has(m.asset+'/'+m.post))throw Error('Invalid street fixture')
      const [x,y,z,u,h,v]=m.box,[a,b,c]=m.base
      if(Math.abs(u-x-25)>1||Math.abs(v-z-25)>1||h-y!==570||Math.abs(y-b)>50||
         Math.hypot(a-(x+u)*.5,c-(z+v)*.5)>900)throw Error('Invalid post dimensions')
      const rows=this.pages.get(m.page)??[]
      if(rows.some(r=>r.face===m.face))throw Error('Duplicate post')
      rows.push(m)
      this.pages.set(m.page,rows)
      models.add(m.asset+'/'+m.post)
    }
  }
  bind(bounds:ContactRow,row:ContactPage,decode:(row:ContactPage)=>Float32Array):ContactRow{
    const group=this.pages.get(row.key)
    if(!group)return bounds
    if(row.kind!=='hsreal-lamp'||row.layer!=='hsreal'||row.support||row.length%12)
      throw Error('Street post requires a dedicated non-walkable page')
    const faces=decode(row).slice()
    if(faces.length!==9*row.length)throw Error('Clipped post page')
    for(const m of group){
      if(m.face+12>row.length)throw Error('Changed post group')
      const [x,y,z,u,,v]=m.box
      const shift=[Math.round(m.base[0]-(x+u)/2),m.base[1]-y,Math.round(m.base[2]-(z+v)/2)]
      let mask=0
      for(let k=m.face*9;k<(m.face+12)*9;k+=3){
        let corner=0
        for(let j=0;j<3;j++){
          const value=faces[k+j]*100,n=Math.round(value)
          if(Math.abs(value-n)>.011||n!==m.box[j]&&n!==m.box[j+3])throw Error('Stale street post')
          if(n===m.box[j+3])corner|=1<<j
          faces[k+j]=(n+shift[j])*.01
        }
        mask|=1<<corner
      }
      if(mask!==255)throw Error('Missing fixture corners')
    }
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
    for(let j=0;j<faces.length;j+=3){
      x0=Math.min(x0,faces[j]);x1=Math.max(x1,faces[j])
      z0=Math.min(z0,faces[j+2]);z1=Math.max(z1,faces[j+2])
    }
    revised.set(row,faces)
    this.pages.delete(row.key)
    return [bounds[0],bounds[1],bounds[2],bounds[3],x0,z0,x1,z1]
  }
  verify(){
    if(this.pages.size)throw Error('Missing street fixture owner')
  }
}

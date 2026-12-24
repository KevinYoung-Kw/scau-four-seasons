// SPDX-License-Identifier: MIT
import {unpack} from './surface'
import type {Vec} from './schema'
import {plane,clamp} from '../kernel/math'

export type XZ=[number,number]
export type Way=[string,string,number,string,XZ[]]
export type Crossing={id:string;width:number;sides:[Vec[],Vec[]]}
// A measured cross-section every metre, increasing in world Z. Route
// bands are relative to the midpoint. They change the planner only.
export type DeckProfile={axes:{id:string;before:XZ[];after:XZ[]}[];rows:Vec[][];lanes:[offset:number,halfWidth:number,cost:number][][]}
type Meta={
  schema:1;x:number;z:number;cols:number;rows:number;roads:Way[];districts:[string,string,number,number][]
  boundary:XZ[][];water:XZ[][];sport:XZ[][];plazas:XZ[][];crossings:Crossing[];viaduct:Vec[][]
}
type Span={x:number;z:number;dx:number;dz:number;length:number;width:number;id:string}
export class Roads{
  readonly meta:Meta
  readonly cost:Uint8Array
  readonly portals:Uint8Array
  private spans:Span[]
  private deck:Vec[][]
  private narrow=new Map<number,number>()
  constructor(bytes:Uint8Array){
    const {header:h,data}=unpack<Meta>(bytes)
    if(h.schema!==1||![h.cols,h.rows,h.x,h.z].every(Number.isSafeInteger)||h.cols<3||h.rows<3||
      (h.cols-1)%8||(h.rows-1)%8||h.cols*h.rows+(h.cols-1)*(h.rows-1)/32!==data.length||data.length>12e6||h.roads.length>10000||h.crossings.length>128||
      h.roads.some(r=>r[2]<=0||r[4].length<2||r[4].length>8000))throw Error('Invalid campus road grid')
    this.spans=h.crossings.map(({id,width,sides:[a,b]})=>{
      const x=(a[0][0]+b[0][0])*.5,z=(a[0][2]+b[0][2])*.5
      const u=(a.at(-1)![0]+b.at(-1)![0])*.5,v=(a.at(-1)![2]+b.at(-1)![2])*.5
      const length=Math.hypot(u-x,v-z)
      if(!length||width<1||a.length!==b.length||a.length>1000||Math.abs(plane(a[0],b[0])-width)>.01)
        throw Error('Bad crossing '+id)
      return {x,z,dx:(u-x)/length,dz:(v-z)/length,length,width,id}
    })
    this.deck=h.viaduct
    this.meta=h;this.cost=data.subarray(0,h.cols*h.rows);this.portals=data.subarray(this.cost.length)
  }
  replaceDeck({rows,lanes,axes}:DeckProfile){
    const old=this.deck
    if(!Array.isArray(rows)||old.length<2||rows.length<old.length||rows.length>old.length+64||
       !Array.isArray(lanes)||lanes.length!==rows.length||
       lanes.some(b=>!Array.isArray(b)||!b.length||b.length>32||
         b.some(a=>!Array.isArray(a)||a.length!==3||!a.every(Number.isFinite)||
           Math.abs(a[0])>48||a[1]<=0||a[1]>48||!Number.isInteger(a[2])||a[2]<1||a[2]>255||!(a[2]&63))))
      throw Error('Invalid bridge routing bands')
    const lead=rows.length-old.length
    for(const [i,row] of rows.entries()){
      const base=old[Math.max(0,i-lead)][0]
      if(!Array.isArray(row)||row.length<2||row.length>64||row.length!==rows[0].length||
        row.some((p,j)=>!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||
          p[0]!==old[0][0][0]+i-lead||Math.abs(p[1]-base[1])>3||
          Math.abs(p[2]-base[2])>64||j>0&&p[2]<=row[j-1][2]))
        throw Error('Stale or unordered bridge section')
    }
    // Update the named road surveys and their shared endpoints together.
    // Reject a new upstream alignment instead of dragging it onto old piers.
    const centers=new Map<string,number>()
    if(!Array.isArray(axes)||axes.length>16)throw Error('Invalid bridge axes')
    for(const {id,before,after} of axes){
      const original=this.meta.roads.find(r=>r[0]===id)?.[4]
      if(!original||!Array.isArray(before)||!Array.isArray(after)||after.length!==original.length||
         JSON.stringify(before)!==JSON.stringify(original))throw Error('Stale bridge axis '+id)
      for(const [i,p] of after.entries()){
        const [x,z]=original[i],key=x+','+z
        if(!Array.isArray(p)||p.length!==2||p[0]!==x||!Number.isFinite(p[1])||Math.abs(p[1]-z)>4||
          x<rows[0][0][0]||x>rows.at(-1)![0][0]||centers.has(key)&&centers.get(key)!==p[1])
          throw Error('Invalid bridge centre '+id)
        centers.set(key,p[1])
      }
    }
    for(const way of this.meta.roads)for(const p of way[4]){
      if(p[0]<rows[0][0][0]||p[0]>rows.at(-1)![0][0])continue
      p[1]=centers.get(p[0]+','+p[1])??p[1]
    }
    this.narrow.clear()
    for(const [i,row] of rows.entries()){
      const [x,,lo]=row[0],hi=row.at(-1)![2],center=(lo+hi)/2
      for(let z=Math.ceil(lo);z<=hi;z++){
        const point=this.cell(x,z)
        if(point<0)throw Error('Bridge outside road lattice')
        const lane=lanes[i].find(([offset,width])=>Math.abs(z-center-offset)<=width)
        this.cost[point]=lane?.[2]??0
        // A metre grid rounds a narrow, oblique path onto the parapet.
        // Keep both cells at a grid crossing, each just inside its cell.
        if(lane&&lane[1]<1)this.narrow.set(point,z+clamp(center+lane[0]-z,-.499,.499))
      }
    }
    this.meta.viaduct=this.deck=rows
  }
  cell(x:number,z:number){
    const h=this.meta,i=Math.round(x)-h.x,j=Math.round(z)-h.z
    return i<0||i>=h.cols||j<0||j>=h.rows?-1:i+h.cols*j
  }
  x(k:number){return k%this.meta.cols+this.meta.x}
  z(k:number){return Math.floor(k/this.meta.cols)+this.meta.z}
  inNarrowLane(k:number){return this.narrow.has(k)}
  sampleZ(k:number){return this.narrow.get(k)??this.z(k)}
  at(x:number,z:number){return this.cost[this.cell(x,z)]??0}
  footOnly(x:number,z:number){return !!(this.at(x,z)&128)}
  bridge(x:number,z:number){
    for(const b of this.spans){
      const u=x-b.x,v=z-b.z,along=u*b.dx+v*b.dz
      if(along>=0&&along<=b.length&&Math.abs(u*b.dz-v*b.dx)<b.width*.5)return b.id
    }
  }
  nearDeck(x:number,z:number,margin=0){
    if(!this.deck.length)return false
    const i=Math.round(x-this.deck[0][0][0])
    if(i< -margin||i>=this.deck.length+margin)return false
    const row=this.deck[clamp(i,0,this.deck.length-1)]
    return z>=row[0][2]-1-margin&&z<=row.at(-1)![2]+1+margin
  }
  upper(x:number,z:number){
    const road=this.deck
    if(!road.length)return
    const dx=x-road[0][0][0]
    if(dx<0||dx>road.length-1||road.length<2)return
    const i=Math.min(dx|0,road.length-2),a=road[i],b=road[i+1]
    const p=(k:number,u:number)=>a[k][u]+(b[k][u]-a[k][u])*(dx-i)
    if(z<p(0,2)||z>p(a.length-1,2))return
    // Original two half-decks have a small gap at the median. Keep their
    // legacy clamped interpolation when no replacement has been installed.
    let edge=a.length===4&&z>=p(2,2)?2:0
    if(a.length!==4)while(edge<a.length-2&&z>p(edge+1,2))edge++
    return p(edge,1)+(p(edge+1,1)-p(edge,1))*clamp((z-p(edge,2))/(p(edge+1,2)-p(edge,2)))
  }
  district(x:number,z:number){
    let best=this.meta.districts[0],gap=Infinity
    for(const d of this.meta.districts){
      const r=(d[2]-x)**2+(d[3]-z)**2
      if(r<gap){gap=r;best=d}
    }
    return best
  }
}

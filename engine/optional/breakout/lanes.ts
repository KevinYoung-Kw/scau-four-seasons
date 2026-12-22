// SPDX-License-Identifier: MIT
import type {Vec} from '../../src/content/schema'
import type {Carrier} from '../../src/systems/campusBag'
import {dist,plane} from '../../src/kernel/math'

export type Site={key?:string;label:string;kind:Carrier;at:Vec;yaw:number;node:number;access:number}
export type Lanes={coords:Vec[];edges:number[][];sites:Site[];stops:number[];area:[number,number,number,number]}
export type Drop={label:string;p:Vec;key?:string}
export class Network {
  readonly points:Vec[]
  readonly near:number[][]
  readonly drops:Drop[]
  private tiles=new Map<number,number[]>()
  private costs:Float64Array
  private back:Int32Array
  private visited:Uint32Array
  private stamp=0
  constructor(readonly data:Lanes){
    this.points=data.coords
    this.near=this.points.map(()=>[])
    this.drops=data.sites.filter(s=>s.key).map(s=>({key:s.key,label:s.label,p:this.points[s.node]}))
    this.costs=new Float64Array(this.points.length)
    this.back=new Int32Array(this.points.length)
    this.visited=new Uint32Array(this.points.length)
    data.edges.forEach((next,i)=>{
      const [x,,z]=this.points[i],tile=Math.floor(x/48)*65536+Math.floor(z/48)
      if(!this.tiles.has(tile))this.tiles.set(tile,[])
      this.tiles.get(tile)!.push(i)
      for(const j of next){this.near[i].push(j);this.near[j].push(i)}
    })
  }
  closest(p:Vec,allow?:(i:number)=>boolean){
    let best=Infinity,at=-1
    const test=(i:number)=>{
      const q=this.points[i],d=(q[0]-p[0])**2+(q[2]-p[2])**2+3*(q[1]-p[1])**2
      if(d<best&&(!allow||allow(i))){best=d;at=i}
    }
    const x=Math.floor(p[0]/48),z=Math.floor(p[2]/48)
    for(let i=x-1;i<=x+1;i++)for(let j=z-1;j<=z+1;j++)this.tiles.get(i*65536+j)?.forEach(test)
    if(best>=48**2)for(let i=0;i<this.points.length;i++)test(i)
    return at
  }
  route(start:number,goal:number,skip=-1){
    if(start===goal||start<0||goal<0)return []
    const {costs,back,visited}=this,stamp=++this.stamp
    // Distance in millimetres plus a 16-bit index. Reuse predecessor tables
    // across decisions and ignore stale queue entries on shorter paths.
    const target=this.points[goal],queue=[start]
    costs[start]=0;visited[start]=stamp
    while(queue.length){
      const head=queue[0],a=head%65536,last=queue.pop()!
      if(queue.length){
        let j=0
        while(2*j+1<queue.length){
          let l=j*2+1
          if(l+1<queue.length&&queue[l+1]<queue[l])l++
          if(last<=queue[l])break
          queue[j]=queue[l];j=l
        }
        queue[j]=last
      }
      if(a===goal){
        const path:number[]=[]
        for(let b=goal;b!==start;b=back[b])path.push(b)
        return path.reverse()
      }
      if(a!==start&&Math.floor(head/65536)>Math.round(1000*(costs[a]+plane(this.points[a],target))))continue
      for(const b of this.near[a]){
        if(b===skip)continue
        const d=costs[a]+dist(this.points[a],this.points[b])
        if(visited[b]===stamp&&d+.0001>=costs[b])continue
        visited[b]=stamp;costs[b]=d;back[b]=a
        const item=Math.round(1000*(d+plane(this.points[b],target)))*65536+b
        let i=queue.length
        while(i>0){
          const parent=(i-1)>>1
          if(queue[parent]<=item)break
          queue[i]=queue[parent];i=parent
        }
        queue[i]=item
      }
    }
    return []
  }
}

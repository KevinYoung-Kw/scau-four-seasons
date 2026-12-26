// SPDX-License-Identifier: MIT
import type {Entity,Vec,Quat} from '../content/schema'
import {dist} from '../kernel/math'
import {vehicleQ} from './riding'

const metres=16
const cell=(n:number)=>Math.floor(n/metres)
const address=(x:number,z:number)=>x*32768+z
type Row={e:Entity;p:Vec;key:number;initial:Quat}

/** Resident Rapier bodies, indexed by their last *completed* physics pose.
 * Only drive/warp can change a kinematic vehicle. The index does not move
 * a body or determine whether a road is usable. It bounds proximity queries
 * and makes occupancy independent of which draw pages are currently loaded. */
export class VehicleIndex{
  private table=new Map<string,Row>()
  private cells=new Map<number,Set<Row>>()
  readonly displaced=new Set<string>()
  // A pinned vehicle can be dented without changing its parking transform.
  // This index invalidates drawing only. Sensors use parkingRevision.
  readonly damaged=new Set<string>()
  revision=0
  parkingRevision=0
  noteDamage(id:string,damaged:boolean){
    if(damaged)this.damaged.add(id)
    else this.damaged.delete(id)
    this.revision++
  }
  register(e:Entity,p:Vec){
    const key=address(cell(p[0]),cell(p[2]))
    const row:Row={e,p,key,initial:vehicleQ(e.yaw??0,e.ride?.parkPitch??0)}
    this.table.set(e.id,row);this.add(row)
  }
  private add(row:Row){
    const group=this.cells.get(row.key)
    if(group)group.add(row)
    else this.cells.set(row.key,new Set([row]))
  }
  has(id:string){return this.table.has(id)}
  update(id:string,p:Vec,q:Quat){
    const row=this.table.get(id)
    if(!row)return
    const key=address(cell(p[0]),cell(p[2]))
    if(key!==row.key){
      const group=this.cells.get(row.key)!
      group.delete(row)
      if(!group.size)this.cells.delete(row.key)
      row.key=key
      this.add(row)
    }
    row.p=p
    const init=row.initial
    const align=Math.abs(init[0]*q[0]+init[1]*q[1]+init[2]*q[2]+init[3]*q[3])
    const count=this.displaced.size
    if(dist(p,row.e.p)>.003||align<.999999)this.displaced.add(id)
    else this.displaced.delete(id)
    if(count!==this.displaced.size)this.parkingRevision++
    this.revision++
  }
  near(p:Vec,radius:number){
    const found:Entity[]=[]
    const x0=cell(p[0]-radius),x1=cell(p[0]+radius),z0=cell(p[2]-radius),z1=cell(p[2]+radius)
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const group=this.cells.get(address(x,z))
      if(group)for(const row of group){
        const q=row.p
        if((q[0]-p[0])**2+(q[1]-p[1])**2+(q[2]-p[2])**2<=radius**2)found.push(row.e)
      }
    }
    return found
  }
}

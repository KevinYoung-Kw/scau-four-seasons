// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import {Euler,Quaternion,Vector3} from 'three'
import {rig} from './hardpoints'
import {clamp,dist,local,off,rot,type Ground} from './ground'
import type {Motor} from './drive'
import type {Person} from './sim'

// A moving panel is a query shape, never a collider in the car's own
// sweep world. Store one opening per physical hinge, even for shared seats.
const radius=.235,thickness=.085
const vertical=rot(0),origin={x:0,z:0}
function body(a:Person){
  const h=1.57-.32*a.crouch
  return {h,at:{x:a.x,y:a.y+h/2+.04,z:a.z},shape:new R.Capsule(h/2-radius-.02,radius)}
}

// The base model has a latch landmark. Fleet models expose the handle
// instead. Front panels run to the next hinge, rear panels to the trailing
// edge measured on PanelRL/RR, not just to the handle in the middle.
const rearEdge:Record<string,number>={cove:-1.32,fastback:-1.28,hatch:-1.25,sedan:-1.30,wagon:-1.35}
function panel(c:Motor,index:number,seat:number){
  const m=c.mount,d=m?m.doors[index]:rig.doors[index]
  const hinge=new Vector3(...d.hinge),axis=new Vector3(...d.axis).normalize()
  const side=Math.sign(hinge.x)
  const stop=!m?rig.doors[index].latch[2]:
    m.doors.find(o=>o.hinge[0]*side>0&&o.hinge[2]<hinge.z-.2)?.hinge[2]??
    (m.id==='hsparcel42'?1.45:rearEdge[m.id]??d.handle[2]-.17)
  const width=hinge.z-stop
  const low=d.sill?.[1]??.37
  const high=m?.id==='hsparcel42'?2.21:c.dims.height-.065
  const angle=m?m.doors[index].angle:-side*rig.limits.doorAngle
  const handle=new Vector3(...d.handle).sub(hinge)
  const shape=new R.Cuboid(thickness,(high-low)/2,width/2)
  const centre=new Vector3(0,(low+high)/2-hinge.y,-width/2)
  const slide=m?.doors[index].slide
  // Same fork of the transform as carview.ts and fleet/render.ts, including
  // the chassis bank. Never infer the door from the actor's current seat.
  function pose(t:number){
    const chassis=new Quaternion().setFromEuler(new Euler(c.pitch,c.yaw,c.roll,'YXZ'))
    const turn=new Quaternion().setFromAxisAngle(axis,angle*t).premultiply(chassis)
    const origin=hinge.clone()
    if(slide){
      origin.x+=slide[0]*clamp(t/.22)
      origin.y+=slide[1]*t
      origin.z+=slide[2]*clamp((t-.18)/.82)
    }
    origin.applyQuaternion(chassis).add(c)
    return {turn,at:centre.clone().applyQuaternion(turn).add(origin),
      pull:handle.clone().applyQuaternion(turn).add(origin)}
  }
  return {seat,side,shape,pose,width,angle,open:0}
}

type Panel=ReturnType<typeof panel>
export class Doors{
  private panels:Panel[]=[]
  private bySeat:Panel[]=[]
  constructor(private c:Motor){
    const m=c.mount
    if(m&&m.kind!=='car')return
    const unique=new Map<number,Panel>()
    for(let seat=0;seat<(m?.seats.length??rig.seats.length);seat++){
      const index=m?m.seats[seat].door:seat
      if(index===undefined)continue
      let leaf=unique.get(index)
      if(!leaf){
        leaf=panel(c,index,seat)
        this.panels.push(leaf)
        unique.set(index,leaf)
      }
      this.bySeat[seat]=leaf
    }
  }
  // Normalized fraction of hinge travel, consistent with aperture().
  angle(seat:number){return this.bySeat[seat]?.open??0}
  panel(seat:number){
    const leaf=this.bySeat[seat]
    return leaf&&{width:leaf.width,side:leaf.side,...leaf.pose(leaf.open)}
  }
  set(seat:number,t:number){
    const leaf=this.bySeat[seat]
    if(leaf&&Number.isFinite(t))leaf.open=clamp(t)
  }
  // Caller supplies pedestrians only, excluding occupants and the person
  // making this transfer. Neither query moves people or commits the angle.
  clear(seat:number,from:number,to:number,ground:Ground,people:Person[],retreat=false){
    const leaf=this.bySeat[seat]
    if(!leaf)return true
    const a=clamp(from),b=clamp(to)
    // Sample the full panel at intervals below half its thickness, not
    // just the two endpoint poses. This catches narrow posts in the arc.
    const steps=Math.max(1,Math.ceil(Math.abs((b-a)*leaf.angle)*leaf.width/thickness))
    const nearby=people.filter(p=>dist(p,this.c)<this.c.dims.length/2+2.6).map(body)
    // A box can be inserted into an already moving door by the editor
    // or a streamed sector. Let the door retract out of an overlap, only
    // while reducing penetration on the same surface at every sample.
    let depth=0
    const previous=new Map<number,number>()
    for(let i=0;i<=steps;i++){
      const {at,turn}=leaf.pose(a+(b-a)*i/steps)
      const hit=ground.world.intersectionWithShape(at,turn,leaf.shape)
      if(hit){
        if(!retreat)return false
        depth=hit.contactShape(leaf.shape,at,turn,0)?.distance??0
        if(i&&(!previous.has(hit.handle)||depth<previous.get(hit.handle)!-.00001))return false
        previous.set(hit.handle,depth)
      }
      for(const person of nearby)if(leaf.shape.intersectsShape(at,turn,person.shape,person.at,vertical))return false
    }
    return true
  }
  push(a:Person,g:Ground){
    if(dist(a,this.c)>this.c.dims.length/2+2.6)return
    for(const leaf of this.panels){
      if(!leaf.open)continue
      const {at,turn}=leaf.pose(leaf.open),person=body(a)
      const hit=leaf.shape.contactShape(at,turn,person.shape,person.at,vertical,0)
      if(!hit||hit.distance>=0)continue
      const {x,z}=hit.normal1,flat=x*x+z*z
      if(flat<.01)continue
      const depth=(.002-hit.distance)/flat
      // Between the open panel and the sill, an unconstrained normal
      // push can put a walker back inside the shell on every tick.
      // Solve both planes together when the body constraint is active.
      const q=local(this.c,this.c.yaw,a),n=local(origin,this.c.yaw,hit.normal1)
      const width=this.c.mount?this.c.mount.width/2+.209:1.222
      const gap=leaf.side*q.x-width
      const dx=n.x*depth
      if(gap>=0&&gap+leaf.side*dx<0&&Math.abs(n.z)>.12){
        const across=leaf.side*(.002-gap)
        const along=n.z*depth+n.x*(dx-across)/n.z
        const v=off(origin,this.c.yaw,across,along)
        g.slide(a,v.x,v.z,person.h,a.grounded)
      }else g.slide(a,x*depth,z*depth,person.h,a.grounded)
      const into=Math.min(0,a.vx*x+a.vz*z)/flat
      a.vx-=x*into;a.vz-=z*into
    }
  }
  nearest(a:Person):number|undefined{
    let best=1.12,seat:number|undefined
    const x=local(this.c,this.c.yaw,a).x
    for(const leaf of this.panels){
      if(!leaf.open||leaf.side*x<=0)continue
      const {pull}=leaf.pose(leaf.open)
      if(Math.abs(pull.y-a.y-.93)>.72)continue
      const d=dist(pull,a)
      if(d<=best){best=d;seat=leaf.seat}
    }
    return seat
  }
}

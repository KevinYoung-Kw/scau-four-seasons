// SPDX-License-Identifier: MIT
// A yielded steering head may rotate against a finite plastic moment.
// All consumers use the same axis and permanent angle in model space.
import {contactAt} from './contact.mjs'
const {abs,sin,cos,min,max}=Math

export class Column{
  constructor(car,body,count){
    const {p,cg}=car,[,h,z]=p.pivot
    this.y=h;this.z=z;this.angle=this.work=0
    this.c=1;this.s=0
    this.limit=1.03
    this.torque=car.structure.frame.mass*1.58
    this.points=[]
    // Retain the contact cloud in chassis coordinates at zero bend.
    const [width,bar,stem]=p.rider.grip
    const at=(q,y,z)=>this.points.push({q,y:y-h,z:z-this.z})
    for(const q of body.points.slice(0,count)){
      const y=q.y+p.h,f=q.z-cg
      if(y>h&&f<z+.235)at(q,y,f)
    }
    for(const x of [-width,0,width]){
      const q={x,y:bar-p.h,z:stem+cg}
      body.points.push(q)
      at(q,bar,stem)
    }
    this.offset=h-p.h;this.origin=z+cg
  }
  bend(body,dt){
    if(this.angle>=this.limit)return
    const {r,plane}=body,hit={}
    let amount=0,lever=0,point,nx,ny,nz
    for(const {q} of this.points){
      const i=r[0]*q.x+r[1]*q.y+r[2]*q.z
      const j=r[3]*q.x+r[4]*q.y+r[5]*q.z
      const k=r[6]*q.x+r[7]*q.y+r[8]*q.z
      const depth=contactAt(plane,body.x+i,body.y+j,body.z+k,.006,hit)
      if(!depth)continue
      const {a,b,c}=hit
      const arm=(q.y-this.offset)*(r[2]*a+r[5]*b+r[8]*c)
        -(q.z-this.origin)*(r[1]*a+r[4]*b+r[7]*c)
      if(arm<.058||depth<=arm*amount)continue
      amount=depth/arm
      point={i,j,k};lever=arm;nx=a;ny=b;nz=c
    }
    if(!point)return
    const {i,j,k}=point
    const approach=-nx*(body.vx+body.wy*k-body.wz*j)
      -ny*(body.vy+body.wz*i-body.wx*k)-nz*(body.vz+body.wx*j-body.wy*i)
    if(approach<=0)return
    const torque=this.torque*(1+this.angle*1.3)
    const cap=dt*torque/lever
    const before=body.vx*nx+body.vy*ny+body.vz*nz
    body.impulse(point,nx,ny,nz,0,approach,cap)
    const delivered=body.vx*nx+body.vy*ny+body.vz*nz-before
    if(delivered<cap*body.im*.999)return
    const change=min(this.limit-this.angle,amount,dt*approach/lever)
    this.work+=torque*change
    this.angle+=change
    this.c=cos(this.angle);this.s=sin(this.angle)
    for(const {q,y,z} of this.points){
      q.y=this.offset+this.c*y-this.s*z
      q.z=this.origin+this.s*y+this.c*z
    }
  }
  place(out,y,z){
    const dy=y-this.y,dz=z-this.z
    out.y=this.y+this.c*dy-this.s*dz
    out.z=this.z+this.s*dy+this.c*dz
    return out
  }
}

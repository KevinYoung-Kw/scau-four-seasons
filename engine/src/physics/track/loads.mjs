// SPDX-License-Identifier: MIT
// Contacts with a moving mass, in world XYZ. Body axes are X right,
// Y up, Z aft. The same point impedance is used by grips, pads and
// cargo ties. Apply each exchange once and opposite at the same point.
const {sin,cos,sqrt,max,min}=Math
export function at(b,x,y,z){
  const r=b.r
  return {x:b.x+r[0]*x+r[1]*y+r[2]*z,y:b.y+r[3]*x+r[4]*y+r[5]*z,
    z:b.z+r[6]*x+r[7]*y+r[8]*z}
}
export function local(b,p){
  const r=b.r,x=p.x-b.x,y=p.y-b.y,z=p.z-b.z
  return {x:r[0]*x+r[3]*y+r[6]*z,y:r[1]*x+r[4]*y+r[7]*z,z:r[2]*x+r[5]*y+r[8]*z}
}
export function base(car){
  const c=cos(car.yaw),s=sin(car.yaw),a=cos(car.roll),b=sin(car.roll)
  const u=cos(car.pitch),v=sin(car.pitch),[x,f]=car.point(0,0)
  const r=car.fall?.r??[c*a,-c*b*u-s*v,c*b*v-s*u,b,a*u,-a*v,s*a,-s*b*u+c*v,s*b*v+c*u]
  return {x,y:car.y-car.cg*car.pitch,z:-f,r}
}
export function chassis(car,frame){
  if(car.fall)return car.fall
  const {p,yaw,rate,dp,dr}=car,c=cos(yaw),s=sin(yaw)
  return {...at(frame,0,p.h,-car.cg),r:frame.r,im:1/p.mass,
    vx:c*car.u+s*car.v,vy:car.dy,vz:s*car.u-c*car.v,
    wx:c*dp-s*dr,wy:-rate,wz:s*dp+c*dr,
    inverse:[1/p.pitchI,1/p.yawI,1/p.rollI]}
}
export function applyLoad(car,b){
  const c=cos(car.yaw),s=sin(car.yaw)
  car.u=c*b.vx+s*b.vz;car.v=s*b.vx-c*b.vz;car.dy=b.vy
  car.dp=c*b.wx+s*b.wz;car.dr=c*b.wz-s*b.wx;car.rate=-b.wy
}
export function velocity(b,p){
  if(!b.r)return {x:b.vx,y:b.vy,z:b.vz}
  const i=p.x-b.x,j=p.y-b.y,k=p.z-b.z
  return {x:b.vx+b.wy*k-b.wz*j,y:b.vy+b.wz*i-b.wx*k,z:b.vz+b.wx*j-b.wy*i}
}
export function response(b,p,x,y,z){
  if(!b.r)return {im:b.im}
  const r=b.r,inv=b.inverse,i=p.x-b.x,j=p.y-b.y,k=p.z-b.z
  const a=j*z-k*y,c=i*y-j*x,d=k*x-i*z
  const g=r[0]*a+r[3]*d+r[6]*c,h=r[1]*a+r[4]*d+r[7]*c,l=r[2]*a+r[5]*d+r[8]*c
  let u=inv[0]*g,v=inv[1]*h,w=inv[2]*l
  if(inv.length===6){
    u+=inv[3]*h+inv[4]*l
    v+=inv[3]*g+inv[5]*l
    w+=inv[4]*g+inv[5]*h
  }
  const wx=r[0]*u+r[1]*v+r[2]*w,wy=r[3]*u+r[4]*v+r[5]*w,wz=r[6]*u+r[7]*v+r[8]*w
  return {im:b.im+a*wx+d*wy+c*wz,wx,wy,wz}
}
function kick(b,q,x,y,z,j){
  b.vx+=j*b.im*x;b.vy+=j*b.im*y;b.vz+=j*b.im*z
  if(!b.r)return
  if(b.rest&&Math.abs(j)>.035){b.rest=false;b.quiet=0}
  b.wx+=j*q.wx;b.wy+=j*q.wy;b.wz+=j*q.wz
}
// Implicit spring-damper. Positive dx means the first body's material
// point is displaced in +x from the second. At zero gap this is a
// compliant relative-velocity constraint, not an infinite-mass pin.
export function exchange(a,b,p,x,y,z,gap,k,c,dt,low=-Infinity,high=Infinity){
  const va=velocity(a,p),vb=velocity(b,p)
  const speed=(va.x-vb.x)*x+(va.y-vb.y)*y+(va.z-vb.z)*z
  const A=response(a,p,x,y,z),B=response(b,p,x,y,z)
  const rate=c+k*dt
  const j=max(low,min(high,-dt*(gap*k+speed*rate)/(1+dt*rate*(A.im+B.im))))
  kick(a,A,x,y,z,j);kick(b,B,x,y,z,-j)
  return j
}
export function support(a,b,point,nx,ny,nz,depth,dt,k,damping,friction,limit){
  const j=exchange(a,b,point,nx,ny,nz,-depth,k,damping,dt,0,limit)
  if(!(j>0&&friction>0))return j
  const A=velocity(a,point),B=velocity(b,point)
  const x=A.x-B.x,y=A.y-B.y,z=A.z-B.z,q=x*nx+y*ny+z*nz
  const u=x-q*nx,v=y-q*ny,w=z-q*nz,l=sqrt(u*u+v*v+w*w)
  if(l>1e-6)exchange(a,b,point,u/l,v/l,w/l,0,0,1e6,dt,-friction*j,0)
  return j
}

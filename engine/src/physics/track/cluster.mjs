// SPDX-License-Identifier: MIT
// Co-rotating shape constraint. Rest coordinates are material points;
// there is no target yaw, world-space spring or hidden chassis anchor.
// Use a short angular least-squares step around the last orientation.
// A full inverse inertia is important here: a blade is long and thin,
// and a scalar rotational denominator would barely resist twist.
const {max,sqrt}=Math

export class Cluster{
  constructor(nodes,origin=nodes[0]){
    this.nodes=nodes
    // Cache the original orientation, including initial yaw at an oblique
    // strike. The rotation below starts at identity even on a return run.
    if(origin)for(const n of nodes){
      n.cx=n.x-origin.x;n.cy=n.y-origin.y;n.cz=n.z-origin.z
    }
    this.i=this.j=this.k=0
    this.r=1
  }
  // Neighbouring patches use a common rest frame. Refit a larger
  // shape across each intact island to transmit bending moments. Keep
  // the old material points and attitude when a link fails mid-rotation.
  static connected(bonds,patches){
    const spans=new Map(),out=[]
    for(const [id,patch] of patches){
      const key=bonds.owner(id)
      if(!spans.has(key))spans.set(key,[])
      spans.get(key).push(patch)
    }
    for(const parts of spans.values()){
      if(parts.length<2)continue
      const parent=parts[0],{i,j,k,r}=parent.cluster
      const shape=new Cluster(parts.flatMap(p=>p.nodes),null)
      Object.assign(shape,{i,j,k,r})
      out.push({parent,shape})
    }
    return out
  }
  match(strength){
    let x=0,y=0,z=0,rx=0,ry=0,rz=0,m=0
    const nodes=this.nodes
    for(const n of nodes){
      const w=1/n.weight
      x+=w*n.x;y+=w*n.y;z+=w*n.z
      rx+=w*n.cx;ry+=w*n.cy;rz+=w*n.cz
      m+=w
    }
    x/=m;y/=m;z/=m
    rx/=m;ry/=m;rz/=m
    let {i,j,k,r}=this
    let a=1-2*(j*j+k*k),b=2*(i*j-k*r),c=2*(i*k+j*r)
    let d=2*(i*j+k*r),e=1-2*(i*i+k*k),f=2*(j*k-i*r)
    let g=2*(i*k-j*r),h=2*(j*k+i*r),l=1-2*(i*i+j*j)
    let tx=0,ty=0,tz=0,xx=0,yy=0,zz=0,xy=0,yz=0,xz=0
    for(const n of nodes){
      const u=n.cx-rx,v=n.cy-ry,w=n.cz-rz
      const A=a*u+b*v+c*w,B=d*u+e*v+f*w,C=g*u+h*v+l*w
      const t=1/n.weight
      tx+=t*(B*(n.z-z)-C*(n.y-y))
      ty+=t*(C*(n.x-x)-A*(n.z-z))
      tz+=t*(A*(n.y-y)-B*(n.x-x))
      xx+=t*(B*B+C*C);yy+=t*(C*C+A*A);zz+=t*(A*A+B*B)
      xy-=t*A*B;yz-=t*B*C;xz-=t*A*C
    }
    const X=yy*zz-yz*yz,Y=xz*yz-xy*zz,Z=xy*yz-xz*yy
    const P=xx*zz-xz*xz,Q=xy*xz-xx*yz,T=xx*yy-xy*xy
    const inv=.5/max(1e-12,xx*X+xy*Y+xz*Z)
    const A=(X*tx+Y*ty+Z*tz)*inv
    const B=(Y*tx+P*ty+Q*tz)*inv
    const C=(Z*tx+Q*ty+T*tz)*inv
    const p=i+A*r+B*k-C*j,q=j+B*r+C*i-A*k,s=k+C*r+A*j-B*i,t=r-A*i-B*j-C*k
    const scale=1/sqrt(p*p+q*q+s*s+t*t)
    this.i=i=p*scale;this.j=j=q*scale;this.k=k=s*scale;this.r=r=t*scale
    a=1-2*(j*j+k*k);b=2*(i*j-k*r);c=2*(i*k+j*r)
    d=2*(i*j+k*r);e=1-2*(i*i+k*k);f=2*(j*k-i*r)
    g=2*(i*k-j*r);h=2*(j*k+i*r);l=1-2*(i*i+j*j)
    let error=0
    for(const n of nodes){
      const u=n.cx-rx,v=n.cy-ry,w=n.cz-rz
      const dx=x+a*u+b*v+c*w-n.x,dy=y+d*u+e*v+f*w-n.y,dz=z+g*u+h*v+l*w-n.z
      error=max(error,dx*dx+dy*dy+dz*dz)
      n.x+=strength*dx;n.y+=strength*dy;n.z+=strength*dz
    }
    return error
  }
}

// A free component has no anchor. Its internal projections may shift the
// centre of mass or add torque (e.g. unequal pin weights). Remove those
// modes before the final contact pass. The reference velocities already
// include gravity and drag at each node. Units are m, kg, s.
export function freeFlight(nodes,dt){
  let mass=0,X=0,Y=0,Z=0,dx=0,dy=0,dz=0,vx=0,vy=0,vz=0,limit=0
  for(const p of nodes){
    if(p.contact)return
    const m=p.mass
    X+=m*p.ox;Y+=m*p.oy;Z+=m*p.oz
    vx+=m*p.vx;vy+=m*p.vy;vz+=m*p.vz
    dx+=m*(p.x-p.ox);dy+=m*(p.y-p.oy);dz+=m*(p.z-p.oz)
    mass+=m;limit+=m*p.predicted
  }
  X/=mass;Y/=mass;Z/=mass
  vx*=dt/mass;vy*=dt/mass;vz*=dt/mass
  dx/=mass;dy/=mass;dz/=mass
  // The old lever arms are also the arms of the displacement impulses.
  let xx=0,yy=0,zz=0,xy=0,xz=0,yz=0,tx=0,ty=0,tz=0
  for(const p of nodes){
    const m=p.mass,x=p.ox-X,y=p.oy-Y,z=p.oz-Z
    const a=p.vx*dt-(p.x-p.ox),b=p.vy*dt-(p.y-p.oy),c=p.vz*dt-(p.z-p.oz)
    tx+=m*(y*c-z*b);ty+=m*(z*a-x*c);tz+=m*(x*b-y*a)
    xx+=m*(y*y+z*z);yy+=m*(x*x+z*z);zz+=m*(x*x+y*y)
    xy-=m*x*y;xz-=m*x*z;yz-=m*y*z
  }
  const A=yy*zz-yz*yz,B=xz*yz-xy*zz,C=xy*yz-xz*yy
  const D=xx*zz-xz*xz,E=xy*xz-xx*yz,F=xx*yy-xy*xy
  const det=xx*A+xy*B+xz*C,inv=det>1e-21?1/det:0
  const i=(A*tx+B*ty+C*tz)*inv,j=(B*tx+D*ty+E*tz)*inv,k=(C*tx+E*ty+F*tz)*inv
  let energy=0
  for(const p of nodes){
    p.flight=true
    const x=p.ox-X,y=p.oy-Y,z=p.oz-Z
    const a=p.x-p.ox-dx+j*z-k*y,b=p.y-p.oy-dy+k*x-i*z,c=p.z-p.oz-dz+i*y-j*x
    p.x=p.ox+vx+a;p.y=p.oy+vy+b;p.z=p.oz+vz+c
    energy+=p.mass*(a*a+b*b+c*c)
  }
  // Projection must not create kinetic energy. If a change in inertia
  // would require more than the budget, damp only the relative motion.
  const internal=Math.max(0,limit*dt*dt-mass*(vx*vx+vy*vy+vz*vz))
  if(energy>internal){
    const f=Math.sqrt(internal/energy)
    for(const p of nodes){
      p.x+=(1-f)*(p.ox+vx-p.x)
      p.y+=(1-f)*(p.oy+vy-p.y)
      p.z+=(1-f)*(p.oz+vz-p.z)
    }
  }
}

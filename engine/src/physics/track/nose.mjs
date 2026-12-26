// SPDX-License-Identifier: MIT
// Cross sections of the nose shell in the same frame as the wing supports.
// Capture the folds at the CURRENT stroke. Using the undeformed length here
// would push loose carbon through the barrier as the nose shortened.
import {bodyPlanes,contactAt} from './contact.mjs'
import {sample} from './panels.mjs'
const {min,max,abs,cos,sin,floor}=Math
const stations=[
  [1030,262,114,652],[1300,211,154,624],[1520,167,211,572],[1740,145,233,514],
  [1960,128,227,450],[2120,115,216,398],[2260,104,204,355],[2420,93,182,301],
  [2520,89,164,269],[2600,85,150,245],[2680,81,144,222],[2736,56,165,194]
]
// The nose has two sacrificial seams. After a transverse strike the
// wing must lose its pylons with the cone, even if the mainplane did
// not itself reach a rail's axial crush threshold.
export const tipSeam=2.61, coneSeam=2.135

// Length removed in CURRENT coordinates. Interpolate both crushed
// layers at the fracture face: subtracting the original missing length
// from an already crushed nose would remove the same travel twice.
export function noseTrim(wing,z,q){
  if(!wing?.drop||z.side||z.dir<0||q.x!==0)return 0
  const cut=max(0,q.s-wing.nose.end)
  const t=min(2,cut*2/z.depth)
  const mid=(q.grid[0][1].q+q.grid[1][1].q)*.5
  const shift=t<1?q.bend*(1-t)+mid*t:mid*(2-t)
  return max(0,cut-q.bend+shift)
}

export class NoseJoint{
  constructor(){
    this.end=2.736
    this.tip=-1
    this.cone=-1
    this.shear=0
    this.work=0
  }
  step(car,walls,dt){
    const {zones,frame,panels}=car.structure,z=zones[0],mid=z.rails[4]
    const {wing}=car
    const plane=bodyPlanes(car,walls)
    const hit={},shape={},o={}
    let contact=null,largest=.002
    // When a tyre strikes the short end of a block the chassis can
    // rotate at several radians/s. The cone can hit the short face
    // between the tip and axle even when the tip is already clear.
    if(plane.faces.length)for(let j=0;j<=16;j++){
      const s=this.end-(this.end-1.925)*j/16
      const r=.075+(2.735-s)*.063
      const y=.18+(2.735-s)*.144
      for(const x of [-r,r]){
        frame.sample(x,y,s,o)
        frame.shell.apply(x,y,s,o)
        panels.adjust(0,x,y,-s,o)
        sample(z,x,s,y,shape)
        const a=x+o.dx+shape.cross,b=y+o.dy+shape.lift+.43*shape.fold
        const f=s+o.ds-shape.q
        const depth=contactAt(plane,a,b,-f,.006,hit)
        if(depth<=largest||abs(hit.a)<.29||hit.above)continue
        const arm=hit.a*(f-car.cg)+hit.c*a
        const speed=-(hit.a*car.u-hit.c*car.v+arm*car.rate)
        if(speed<-.023)continue
        largest=depth
        contact={x:a,y:b,s:f,arm,speed,nx:hit.a,ns:-hit.c,at:s}
      }
    }
    if(contact){
      const {x,y,s,arm,nx,ns,at}=contact
      const v=max(0,contact.speed)
      const inv=1/car.p.mass+arm*arm/car.p.yawI
      const reaction=min(v/inv,dt*(largest*2800000+v*10200))
      const force=reaction/dt
      car.u+=reaction*nx/car.p.mass
      car.v+=reaction*ns/car.p.mass
      car.rate+=reaction*arm/car.p.yawI
      frame.load(x,y,s,nx*force*.31,0,ns*force*.31,true)
      this.work+=reaction*(v-.5*reaction*inv)
      if(this.cone<0&&at>coneSeam-.06){
        // Integrate excess bending moment, not the distance slid
        // along the wall. A grazing touch can unload without tearing.
        const torque=abs(nx*force)*max(.09,at-coneSeam)
        this.shear+=dt*max(0,torque-3850)
      }
      if(largest>.026&&(this.cone>=0||at<=coneSeam+.04)){
        const move=min(largest-.026,.052)
        car.x+=move*(cos(car.yaw)*nx+sin(car.yaw)*ns)
        car.s+=move*(cos(car.yaw)*ns-sin(car.yaw)*nx)
      }
    }
    const peel=panels.strips[0].shear??0
    if(this.tip<0&&(mid.plastic>.148||this.shear>24||peel>.057)){
      this.tip=car.steps
      this.end=tipSeam
      car.version++
    }
    if(this.cone<0&&(mid.plastic>.395||this.shear>87||peel>.105)){
      this.tip=this.tip<0?car.steps:this.tip
      this.cone=car.steps
      this.end=coneSeam
      wing.mounts[1]=wing.mounts[-1]=false
      car.version++
    }
    z.surviving=this.end
  }
}

const step=100,capacity=340
function convert(car,out){
  const c=cos(car.yaw),d=sin(car.yaw),r=cos(car.roll),t=sin(car.roll)
  const p=cos(car.pitch),q=sin(car.pitch)
  const [x,s]=car.point(0,0)
  out.x=x;out.y=car.y-car.cg*car.pitch;out.z=-s
  out.xx=c*r;out.xy=t;out.xz=d*r
  out.yx=-c*t*p-d*q;out.yy=r*p;out.yz=-d*t*p+c*q
  out.zx=c*t*q-d*p;out.zy=-r*q;out.zz=d*t*q+c*p
}

export class Nose{
  constructor(){
    this.lo=new Float32Array(capacity)
    this.hi=new Float32Array(capacity)
    this.left=new Float32Array(capacity)
    this.right=new Float32Array(capacity)
    this.shape={};this.motion={};this.t={}
    this.reset()
  }
  reset(){
    this.lo.fill(Infinity);this.hi.fill(-Infinity)
    this.left.fill(Infinity);this.right.fill(-Infinity)
    this.last=0
  }
  span(s0,s1,x0,x1,y0,y1){
    const end=min(capacity-1,floor(s1*step))
    this.last=max(end,this.last)
    for(let i=max(0,floor(s0*step));i<=end;i++){
      this.lo[i]=min(this.lo[i],y0);this.hi[i]=max(this.hi[i],y1)
      this.left[i]=min(this.left[i],x0);this.right[i]=max(this.right[i],x1)
    }
  }
  // Physical envelope for the solver. Samples stay independent of three.js,
  // frame rate, detail level, and whether a camera is looking at the car.
  sample(car){
    const {frame,zones,panels}=car.structure
    const {shape,motion}=this
    this.reset()
    convert(car,this.t)
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i]
      const steps=Math.ceil((b[0]-a[0])/23)
      for(let j=0;j<=steps;j++){
        const get=k=>(a[k]+(b[k]-a[k])*j/steps)*.001
        const s=get(0),r=get(1),low=get(2),high=get(3),y=(low+high)*.5
        if(s>car.wing.nose.end)break
        sample(zones[0],0,s,y,shape)
        frame.sample(0,y,s,motion)
        frame.shell.apply(0,y,s,motion)
        panels.adjust(0,0,y,-s,motion)
        const at=s+motion.ds-shape.q,v=motion.dy+.43*shape.fold
        this.span(at-.013,at+.013,motion.dx-r,motion.dx+r,low+v,high+v)
      }
    }
  }
  // Detailed envelope for skin clearance only. Use the deformed triangle
  // bounds, including the asymmetric ridges on the two sides of the nose.
  triangles(car,pos,index,append=false){
    if(!append)this.reset()
    convert(car,this.t)
    for(let i=0;i<index.length;i+=3){
      const a=3*index[i],b=3*index[i+1],c=3*index[i+2]
      const s0=-pos[a+2],s1=-pos[b+2],s2=-pos[c+2]
      this.span(min(s0,s1,s2),max(s0,s1,s2),
        min(pos[a],pos[b],pos[c]),max(pos[a],pos[b],pos[c]),
        min(pos[a+1],pos[b+1],pos[c+1]),max(pos[a+1],pos[b+1],pos[c+1]))
    }
  }
  // Two vertices can both clear the nose while their connecting
  // spar cuts through it. Separate the entire segment along the
  // cheapest common face of the intersected cross section.
  edge(a,b,margin=.003){
    const t=this.t
    const i=a.x-t.x,j=a.y-t.y,k=a.z-t.z
    const ax=t.xx*i+t.xy*j+t.xz*k
    if(abs(ax)>.55)return
    const l=b.x-t.x,m=b.y-t.y,n=b.z-t.z
    const bx=t.xx*l+t.xy*m+t.xz*n
    const az=t.zx*i+t.zy*j+t.zz*k,bz=t.zx*l+t.zy*m+t.zz*n
    const slice=floor(-(az+bz)*.5*step)
    if(slice<0||slice>this.last)return
    const low=this.left[slice]-margin,high=this.right[slice]+margin
    if(min(ax,bx)>=high||max(ax,bx)<=low)return
    const ay=t.yx*i+t.yy*j+t.yz*k,by=t.yx*l+t.yy*m+t.yz*n
    const floorY=this.lo[slice]-margin,cap=this.hi[slice]+margin
    if(min(ay,by)>=cap||max(ay,by)<=floorY)return
    const u=(this.last+1)/step+margin
    let A=max(0,u+az),B=max(0,u+bz),cost=A*A+B*B
    let dx=-t.zx,dy=-t.zy,dz=-t.zz
    for(let face=0;face<4;face++){
      const v=max(0,face===0?ax-low:face===1?high-ax:face===2?ay-floorY:cap-ay)
      const w=max(0,face===0?bx-low:face===1?high-bx:face===2?by-floorY:cap-by)
      if(v*v+w*w>=cost)continue
      cost=v*v+w*w;A=v;B=w
      const s=face&1?1:-1
      dx=s*(face<2?t.xx:t.yx);dy=s*(face<2?t.xy:t.yy);dz=s*(face<2?t.xz:t.yz)
    }
    a.x+=dx*A;a.y+=dy*A;a.z+=dz*A;a.contact+=A
    b.x+=dx*B;b.y+=dy*B;b.z+=dz*B;b.contact+=B
  }
  resolve(n,pad,margin=.005){
    const t=this.t
    const a=n.x-t.x,b=n.y-t.y,c=n.z-t.z
    const x=t.xx*a+t.xy*b+t.xz*c
    if(abs(x)>.69)return 0
    const z=t.zx*a+t.zy*b+t.zz*c
    const i=floor(-z*step)
    if(i<0||i>this.last)return 0
    const y=t.yx*a+t.yy*b+t.yz*c
    const bottom=y-this.lo[i]+margin,top=this.hi[i]+margin-y
    const left=x-this.left[i]+margin,right=this.right[i]+margin-x
    const depth=min(bottom,top,left,right)
    if(depth<=0)return 0
    // The root plates sit against the lower face. Preserve this contact
    // side so that a root can't pop through to the top of a crumpled nose.
    const front=(this.last+1)/step+z+margin
    if(!pad&&front<depth){
      n.x-=front*t.zx;n.y-=front*t.zy;n.z-=front*t.zz
      return front
    }
    const dx=pad?0:depth===left?-depth:depth===right?depth:0
    const dy=dx?0:pad||depth===bottom?-bottom:top
    n.x+=dx*t.xx+dy*t.yx;n.y+=dx*t.xy+dy*t.yy;n.z+=dx*t.xz+dy*t.yz
    return abs(dx)+abs(dy)
  }
}

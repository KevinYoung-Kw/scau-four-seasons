// SPDX-License-Identifier: MIT
import {Shell} from './shell.mjs'
// Spatial truss in the accelerating chassis frame. SI units, +s forward.
// Contact impulses are already in the gross motion of the vehicle. Excite
// only relative modes here, cancelling the mean acceleration of the frame.
const {abs,min,max,hypot,sqrt,sign}=Math
const clamp=(x,l,h)=>min(h,max(l,x))
const sat=x=>clamp(x,0,1)
const last=6

export class Frame {
  constructor(car) {
    const {mass,base}=car.p, open=car.model==='formula'
    const p=car.p
    this.spec=p
    this.half=base*.5
    this.center=p.generic?p.origin+base*(.5-p.front):0
    this.width=p.bodyWidth??(open?.44:.76)
    this.floor=p.floor??(open?.075:.205)
    this.belt=p.generic?p.roof*(p.single?.84:.56):open?.49:.80
    this.mass=mass
    this.levels=open||p.single?2:3
    this.nodes=[]
    this.beams=[]
    this.stations=[]
    this.pending=0
    this.work=this.broken=this.yielded=this.peak=this.flex=0
    this.fx=this.fy=this.fs=0
    const bar=(a,b,strength=1,diagonal=false)=>{
      const length=hypot(b.x-a.x,b.y-a.y,b.s-a.s)
      const k=mass*(open?3480:2690)*strength*.6/(p.generic?max(.28,length):length)
      this.beams.push({a,b,length,k,c:.37*sqrt(k*mass*.016),
        elastic:open?.024:.021,limit:diagonal?(open?.14:.195):Infinity,
        set:0,peak:0,broken:false,strain:0})
    }
    for(let i=0;i<=last;i++){
      const t=abs(i-3), s=this.center+(i-3)*base/last
      const ring=[],prev=this.stations.at(-1)
      this.stations.push(ring)
      for(let row=0;row<this.levels;row++){
        const width=p.generic?this.width*(row===2?.83:1)*(p.single?1-.19*t:1):open?[.47,.51,.405,.22][t]:row===2?[.64,.64,.69,.70][t]:.761
        const y=row===0?this.floor:p.generic?row===2?p.roof:this.belt:row===2?[1.47,1.43,1.22,1.005][t]:
          open?[.57,.56,.446,.324][t]:this.belt
        for(const side of [-1,1]){
          const j=ring.length
          const n={x:width*side,y,s,dx:0,dy:0,ds:0,vx:0,vy:0,vs:0,
            fx:0,fy:0,fs:0,tx:0,ty:0,ts:0,px:0,py:0,ps:0}
          this.nodes.push(n)
          ring.push(n)
          if(side>0)bar(ring[j-1],n,row===2?.54:1)
          if(row>0){
            bar(ring[j-2],n,row===2?.71:1)
            if(side>0){
              bar(ring[j-3],n,.58,true)
              bar(ring[j-2],ring[j-1],.58,true)
            }
          }
          if(!prev)continue
          bar(prev[j],n,row===0?1.32:row===2?.62:1)
          bar(prev[j^1],n,.51,true)
          if(row){
            bar(prev[j-2],n,.64,true)
            bar(prev[j],ring[j-2],.64,true)
          }
        }
      }
    }
    this.nodeMass=mass*.62/this.nodes.length
    this.shell=new Shell(this,open)
    this.bound=p.generic?min(.32,p.base*.105):.23
  }
  // Trilinear binding to neighbouring stations. Precompute for the skin,
  // evaluate directly at the attachment points used by the dynamics.
  bind(x,y,s,out) {
    const f=sat(.5+.5*(s-this.center)/this.half)*last, i=min(last-1,Math.floor(f))
    const upper=this.levels===3&&y>this.belt
    const k=upper?2:0, a=this.stations[i],b=this.stations[i+1]
    const u=f-i
    const y0=a[k].y*(1-u)+b[k].y*u, y1=a[k+2].y*(1-u)+b[k+2].y*u
    const t=sat((y-y0)/(y1-y0))
    const width=(a[k+1].x*(1-u)+b[k+1].x*u)*(1-t)+(a[k+3].x*(1-u)+b[k+3].x*u)*t
    out.start=i*this.levels*2+k
    out.u=u
    out.t=t
    out.r=sat(.5+.5*x/width)
    return out
  }
  at(start,u,t,r,out){
    const nodes=this.nodes, stride=this.levels*2
    let dx=0,dy=0,ds=0,vy=0
    for(let i=0;i<8;i++){
      const n=nodes[start+(i&3)+(i&4?stride:0)]
      const w=(i&4?u:1-u)*(i&2?t:1-t)*(i&1?r:1-r)
      dx+=n.dx*w
      dy+=n.dy*w
      ds+=n.ds*w
      vy+=n.vy*w
    }
    out.dx=dx
    out.dy=dy
    out.ds=ds
    out.vy=vy
    return out
  }
  sample(x,y,s,out){
    const {start,u,t,r}=this.bind(x,y,s,out)
    return this.at(start,u,t,r,out)
  }
  load(x,y,s,fx,fy,fs,skin=false) {
    const portion=skin?this.shell.share:0
    if(skin)this.shell.load(x,y,s,fx*portion,fy*portion,fs*portion)
    const {start,u,t,r}=this.bind(x,y,s,this.binding??={})
    for(let i=0;i<8;i++){
      const n=this.nodes[start+(i&3)+(i&4?this.levels*2:0)]
      const weight=(1-portion)*(i&4?u:1-u)*(i&2?t:1-t)*(i&1?r:1-r)
      n.tx+=fx*weight
      n.ty+=fy*weight
      n.ts+=fs*weight
    }
    this.fx+=fx
    this.fy+=fy
    this.fs+=fs
    if(skin||abs(fx)+abs(fy)+abs(fs)>this.mass*.012)this.pending=45
  }
  step(dt) {
    const {nodes,mass,nodeMass}=this
    const count=nodes.length,h=dt/6
    const kg=this.nodeMass*count+this.shell.mass
    const ax=this.fx/kg,ay=this.fy/kg,as=this.fs/kg
    this.fx=this.fy=this.fs=0
    if(!this.pending){
      for(const n of nodes)n.tx=n.ty=n.ts=0
      return false
    }
    this.pending--
    for(let pass=0;pass<6;pass++){
      for(const n of nodes){
        // Distributed restraint from the floor, tunnel and bonded panels.
        const k=mass*(n.y===this.floor?106:58)
        const c=mass*.92
        n.fx=n.tx-ax*nodeMass-k*n.dx-c*n.vx
        n.fy=n.ty-ay*nodeMass-k*n.dy-c*n.vy
        n.fs=n.ts-as*nodeMass-k*n.ds-c*n.vs
      }
      this.shell.step(h,ax,ay,as)
      for(const b of this.beams){
        if(b.broken)continue
        const a=b.a,e=b.b
        const x=e.x+e.dx-a.x-a.dx,y=e.y+e.dy-a.y-a.dy,s=e.s+e.ds-a.s-a.ds
        const len=max(1e-6,sqrt(x*x+y*y+s*s))
        const delta=len-b.length
        const strain=delta/b.length
        if(abs(strain)>b.limit){
          b.broken=true
          this.broken++
          continue
        }
        const elastic=b.elastic*b.length+.21*abs(b.set)
        const creep=sign(delta-b.set)*max(0,abs(delta-b.set)-elastic)
        if(creep){
          if(!b.peak)this.yielded++
          b.set+=creep
          b.peak=max(b.peak,abs(b.set))
          this.work+=elastic*abs(creep)*b.k
        }
        b.strain=(delta-b.set)/elastic
        const rate=((e.vx-a.vx)*x+(e.vy-a.vy)*y+(e.vs-a.vs)*s)/len
        const force=(b.k*(delta-b.set)+b.c*rate)/len
        a.fx+=x*force
        a.fy+=y*force
        a.fs+=s*force
        e.fx-=x*force
        e.fy-=y*force
        e.fs-=s*force
      }
      for(const n of nodes){
        n.vx+=n.fx*h/nodeMass
        n.vy+=n.fy*h/nodeMass
        n.vs+=n.fs*h/nodeMass
        n.dx+=n.vx*h
        n.dy+=n.vy*h
        n.ds+=n.vs*h
        // Bound the travel at the inner bulkhead. Project out only the
        // outward component of velocity so the truss can unload again.
        const q=n.dx*n.dx+n.dy*n.dy+n.ds*n.ds
        if(q>this.bound**2){
          const dot=max(0,n.vx*n.dx+n.vy*n.dy+n.vs*n.ds)/q
          n.vx-=dot*n.dx
          n.vy-=dot*n.dy
          n.vs-=dot*n.ds
          const scale=this.bound/sqrt(q)
          n.dx*=scale
          n.dy*=scale
          n.ds*=scale
        }
      }
    }
    let dirty=this.shell.resolve(),flex=0
    if(this.shell.motion>.006)this.pending=max(this.pending,3)
    for(const n of nodes){
      n.tx=n.ty=n.ts=0
      flex=max(flex,n.dx*n.dx+n.dy*n.dy+n.ds*n.ds)
      if(abs(n.vx)+abs(n.vy)+abs(n.vs)>.006)this.pending=max(this.pending,3)
      if(abs(n.dx-n.px)+abs(n.dy-n.py)+abs(n.ds-n.ps)>.00085)dirty=true
    }
    this.flex=sqrt(flex)
    this.peak=max(this.peak,this.flex)
    if(dirty)for(const n of nodes){n.px=n.dx;n.py=n.dy;n.ps=n.ds}
    return dirty
  }
}

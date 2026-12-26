// SPDX-License-Identifier: MIT
// Lightweight perimeter substructure in body coordinates (x right, y up,
// s forward). Front and rear overhangs are dynamic; the inner seven rings
// attach to the floor and shoulder joints of the spatial frame. Each mount
// exerts an equal and opposite reaction on its joint.
const {abs,max,min,sqrt,hypot}=Math
const sat=v=>max(0,min(1,v))
const count=9
function link(beams,a,b,scale,mass){
  const rest=hypot(a.x-b.x,a.y-b.y,a.s-b.s)
  const k=mass*scale*33000/max(.48,rest)
  beams.push({a,b,rest,k,c:.25*sqrt(k*mass),strain:0,set:0,peak:0,
    elastic:scale<.55?.055:.042,limit:scale<.55?.205:Infinity,broken:false})
}

export class Shell{
  constructor(frame,open){
    this.nodes=[]
    this.beams=[]
    const spec=frame.spec
    this.center=spec.generic?(spec.nose-spec.tail)*.5:0
    this.span=spec.generic?(spec.nose+spec.tail)*.5:frame.half*4/3
    this.mass=frame.mass*(open?.085:.115)
    const m=this.mass/(4*count)
    const nodes=this.nodes,beams=this.beams
    for(let i=0;i<count;i++){
      const s=this.center+(i-4)*this.span*.25, end=i===0||i===8
      const axle=frame.stations[max(0,min(6,i-1))]
      for(let j=0;j<4;j++){
        const side=(j&1)?1:-1,high=j>=2
        const width=spec.generic?spec.width*(spec.single?(end?.34:.71):end?.81:.92):open?[.59,.47,.76,.80,.76,.60,.37,.25,.112][i]:
          [.84,.88,.88,.89,.87,.87,.89,.88,.80][i]
        const y=spec.generic?(high?spec.height*(end?.65:.78):spec.floor):open?(high?[.805,.6,.51,.49,.54,.51,.47,.36,.25][i]:.082):
          (high?[.91,1.01,1.1,1.16,1.17,1.13,1.01,.9,.715][i]:.277)
        const anchor=axle[j]
        // The remote ends of the rear wing and tailgate are more compliant
        // than the bolted side rails. The cowl is tied into the cross-car bar.
        const freq=end?(i===0?(open?10.5:13):20):high?21:28
        const k=m*(2*Math.PI*freq)**2
        const a={x:side*width,y,s,anchor,m,k,c:sqrt(m*k)*(end?.37:.57),
          dx:0,dy:0,ds:0,vx:0,vy:0,vs:0,fx:0,fy:0,fs:0,tx:0,ty:0,ts:0,ux:0,uy:0,us:0,peak:0}
        const p=nodes.length
        if(j&1)link(beams,nodes[p-1],a,.86,m)
        if(high)link(beams,nodes[p-2],a,.61,m)
        if(j===3){
          link(beams,nodes[p-3],a,.37,m)
          link(beams,nodes[p-1],nodes[p-2],.37,m)
        }
        if(i){
          link(beams,nodes[p-4],a,high?.87:1.19,m)
          link(beams,nodes[(p-4)^1],a,.31,m)
          link(beams,nodes[(p-4)^2],a,.45,m)
        }
        nodes.push(a)
      }
    }
    this.motion=0
    this.peak=this.broken=this.yielded=this.work=0
    this.share=open?.052:.073
  }
  // A direct skin impact first loads the nearest perimeter members. The
  // remainder passes straight through the longitudinal rails. Weights sum
  // to one, including forces applied beyond the end station.
  load(x,y,s,fx,fy,fs){
    const f=sat(.5+.5*(s-this.center)/this.span)*8,i=min(7,Math.floor(f)),q=f-i
    const a=this.nodes[i*4],b=this.nodes[i*4+2]
    const t=sat((y-a.y)/(b.y-a.y)),r=sat(.5-.5*x/a.x)
    for(let j=0;j<8;j++){
      const n=this.nodes[i*4+j]
      const w=(j&4?q:1-q)*(j&2?t:1-t)*(j&1?r:1-r)
      n.tx+=fx*w;n.ty+=fy*w;n.ts+=fs*w
    }
  }
  step(h,ax,ay,as){
    for(const a of this.nodes){
      const b=a.anchor
      const x=(a.dx-b.dx)*a.k+(a.vx-b.vx)*a.c
      const y=(a.dy-b.dy)*a.k+(a.vy-b.vy)*a.c
      const s=(a.ds-b.ds)*a.k+(a.vs-b.vs)*a.c
      a.fx=a.tx-x-ax*a.m
      a.fy=a.ty-y-ay*a.m
      a.fs=a.ts-s-as*a.m
      b.fx+=x
      b.fy+=y
      b.fs+=s
    }
    for(const beam of this.beams){
      if(beam.broken)continue
      const {a,b,rest,k,c}=beam
      const x=b.x+b.dx-a.x-a.dx,y=b.y+b.dy-a.y-a.dy,s=b.s+b.ds-a.s-a.ds
      const L=max(.0001,sqrt(x*x+y*y+s*s))
      const rate=((b.vx-a.vx)*x+(b.vy-a.vy)*y+(b.vs-a.vs)*s)/L
      const dl=L-rest
      if(abs(dl)>beam.limit*rest){
        beam.broken=true
        this.broken++
        continue
      }
      // Local hardening leaves residual set in the seam after unload.
      const threshold=rest*beam.elastic+.32*abs(beam.set)
      const yieldStep=Math.sign(dl-beam.set)*max(0,abs(dl-beam.set)-threshold)
      if(yieldStep){
        if(!beam.peak)this.yielded++
        beam.set+=yieldStep
        beam.peak=max(beam.peak,abs(beam.set))
        this.work+=k*threshold*abs(yieldStep)
      }
      beam.strain=(dl-beam.set)/rest
      const force=((dl-beam.set)*k+rate*c)/L
      a.fx+=x*force
      a.fy+=y*force
      a.fs+=s*force
      b.fx-=x*force
      b.fy-=y*force
      b.fs-=s*force
    }
    for(const a of this.nodes){
      a.vx+=a.fx*h/a.m
      a.vy+=a.fy*h/a.m
      a.vs+=a.fs*h/a.m
      a.dx+=a.vx*h
      a.dy+=a.vy*h
      a.ds+=a.vs*h
    }
  }
  resolve(){
    let motion=0,dirty=false
    for(const n of this.nodes){
      const {anchor}=n
      n.tx=n.ty=n.ts=0
      const x=n.dx-anchor.dx,y=n.dy-anchor.dy,s=n.ds-anchor.ds
      if(abs(n.ux-x)+abs(n.uy-y)+abs(n.us-s)>.00032)dirty=true
      n.ux=x;n.uy=y;n.us=s
      n.peak=max(n.peak,sqrt(n.dx*n.dx+n.dy*n.dy+n.ds*n.ds))
      this.peak=max(this.peak,n.peak)
      motion=max(motion,abs(n.vx)+abs(n.vy)+abs(n.vs))
    }
    this.motion=motion
    return dirty
  }
  // Interpolate motion relative to the hard points. The skin already
  // follows the inner frame, so its translation must not be added twice.
  bind(x,y,s,out){
    const f=sat(.5+.5*(s-this.center)/this.span)*8,i=min(7,Math.floor(f)),q=f-i
    const a=this.nodes[i*4],b=this.nodes[i*4+2]
    const t=sat((y-a.y)/(b.y-a.y)),r=sat(.5-.5*x/a.x)
    const weight=.22+.78*max(sat((abs(s)/this.span-.55)*2.2),sat(abs(x)*1.06)*.84)
    out.i=i;out.q=q;out.t=t;out.left=(1-r)*weight;out.right=r*weight
    return out
  }
  apply(x,y,s,out){
    const {i,q,t,left,right}=this.bind(x,y,s,this.binding??={})
    for(let j=0;j<8;j++){
      const n=this.nodes[i*4+j]
      const w=(j&4?q:1-q)*(j&2?t:1-t)*(j&1?right:left)
      out.dx+=n.ux*w
      out.dy+=n.uy*w
      out.ds+=n.us*w
    }
    return out
  }
}

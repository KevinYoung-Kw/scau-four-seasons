// SPDX-License-Identifier: MIT
// Rolling tyre. Two rings sample the inner and outer shoulders in the
// hub frame. Material travels through the footprint as the axle spins.
// An indentation left in the bead travels with the wheel. A road bump
// stays in the road frame. Lengths and velocities are in SI units.
const {abs,sin,cos,floor,PI,sqrt,max,min}=Math
export const sectors=36
const tau=2*PI,n=sectors,ds=tau/n,count=n*2
const down=Float64Array.from({length:n},(_,i)=>cos(i*ds))
const front=Float64Array.from({length:n},(_,i)=>sin(i*ds))
const clamp=(x,l,h)=>min(h,max(l,x))
const ring=(i,k)=>((i+k)%n+n)%n
const samples=()=>new Float64Array(count)

export class TyreBelt {
  constructor(p,w){
    this.radius=w.radius
    this.half=w.half??(p.construction==='composite'?(w.front?.145:.195):.141)
    this.shoulder=this.half*(p.single?.21:.54)
    this.pre=clamp(w.rest/p.rubber,.018*w.radius,.105*w.radius)
    this.inward=samples()
    this.rate=samples()
    this.target=samples()
    this.set=samples()
    this.patch=samples()
    this.dent=samples()
    this.next=samples()
    this.vnext=samples()
    this.rim=0
    this.side=0
    this.drift=0
    this.bias=0
    this.length=0
    this.patchCount=0
    this.radiusSoft=0
    this.draw=new Float32Array(4*n)
    // Static reference integrates the same discrete quadrature and
    // nominal camber as the running solve. No impulse on first contact.
    this.rest=0
    const R=w.radius+this.pre,c=cos(w.camber),s=sin(w.camber)
    for(let j=0;j<2;j++)for(let i=0;i<n;i++){
      const q=R*down[i]*c-w.radius+(j?1:-1)*s*this.shoulder
      if(q>0)this.rest+=q*down[i]*c
    }
    this.stiffness=p.rubber
    this.nu=min(803,max(225,sqrt(3.6*p.rubber/p.wheelMass)*2.38))
    this.damping=p.contactDamping??480
  }

  // Local radial compression at the hard rim seat, once the mounting ear
  // has exhausted its small elastic movement. Record the material angle,
  // not the current world direction of the impact.
  pinch(w,rx,rs,travel){
    const q=clamp(travel/w.radius-.068,0,.33)
    if(!q)return
    const along=rs*cos(w.steer)+rx*sin(w.steer)
    const lateral=rx*cos(w.steer)-rs*sin(w.steer)
    const theta=w.spin-clamp(along*1.7,-1,1)*(PI*.48)
    for(let i=0;i<n;i++){
      const dot=cos(i*ds-theta)
      if(dot<.79)continue
      for(let j=0;j<2;j++){
        const k=j*n+i
        const bias=clamp(.78-(j?1:-1)*lateral*.59,.26,1)
        const loss=q*this.radius*.237*((dot-.79)/.21)**2*bias
        this.set[k]=max(this.set[k],loss)
        this.rim=max(this.rim,loss)
      }
    }
  }

  react(w,cx,cs,yaw,height,dt){
    const {radius:r,pre,shoulder:b,target,patch,dent}=this
    const a=cos(yaw),z=sin(yaw),s=sin(w.camber),c=cos(w.camber)
    const spin=w.spin/ds,ix=floor(spin),u=spin-ix
    const R=w.radiusNow+pre
    const flat=r-w.radiusNow
    const bed=w.bed-w.debris
    let total=0,side=0,lead=0,first=n,last=-n,hits=0,peak=0
    for(let j=0;j<2;j++){
      const k=j*n,lane=(j?1:-1)*b
      for(let i=0;i<n;i++){
        const m=k+i
        const q=ring(i,ix)
        const lost=dent[m]=this.rim?this.set[k+q]*(1-u)+this.set[k+(q+1)%n]*u:0
        // Rolling sidewalls only need height queries in the lower arc.
        const rad=R-lost
        const along=front[i]*rad,d=down[i]*c
        const x=lane*c-s*rad*down[i]
        const ground=d>.52?height(cx+a*x+z*along,cs+a*along-z*x):bed
        const overlap=ground+w.debris-w.y-r+d*rad+lane*s
        const press=d>.52&&overlap>0?overlap*d:0
        patch[m]=press
        target[m]=lost
        if(!press)continue
        const f=i>n/2?i-n:i
        first=min(first,f);last=max(last,f)
        total+=press
        lead+=press*along
        side+=press*lane
        hits++
        peak=max(peak,overlap)
        // The unloaded model is baked at its nominal ride height.
        // Extra sidewall collapse grows as the pressure falls.
        target[m]+=max(0,overlap-pre+flat*d)/d
      }
    }
    this.patchCount=hits
    this.bias=hits?side/total:0
    this.lead=hits?lead/total:0
    this.length=hits?min(r*1.6,(last-first+1)*ds*r):0
    this.radiusSoft=flat
    // Integrate a pressure-weighted footprint. On level ground the
    // integrated indentation scales with depth to the power of 3/2.
    const equivalent=total?pre*((total/this.rest)**(2/3)-1):-pre
    const compression=equivalent+pre
    const rubber=this.stiffness*(.51+.49*w.pressure)
    const rim=max(0,peak-pre-min(.014+.049*w.pressure,r*(.047+.19*w.pressure)))
    this.rimLoad=2*rim*this.stiffness
    const reaction=total?w.rest*(rubber/this.stiffness)*compression/pre+this.rimLoad-this.damping*w.dy:0
    const nextLoad=max(0,reaction)
    this.rollBelt(w,dt)
    return nextLoad
  }

  // Semi-Lagrangian transport avoids a speed-dependent stability limit.
  // Neighbour links carry tension around the tread, cross ties transfer
  // asymmetric shoulder loading. The radial links are much stiffer in
  // tension than in compression. Two implicit radial substeps per tick.
  rollBelt(w,dt){
    const h=dt*.5
    const speed=w.omega*h/ds,ix=floor(speed),u=speed-ix
    const k=this.nu*this.nu*(.35+.65*w.pressure)
    const coupling=.31*k,across=.19*k
    const damp=sqrt(k)*1.12,maxPush=this.radius*.345
    const {target,dent}=this
    for(let pass=0;pass<2;pass++){
      const d=this.inward,v=this.rate,D=this.next,V=this.vnext
      for(let j=0;j<2;j++)for(let i=0;i<n;i++){
        const m=i+j*n
        const q=ring(i,ix),a=q+j*n,b=(q+1)%n+j*n
        const old=d[a]*(1-u)+d[b]*u,vel=v[a]*(1-u)+v[b]*u
        const left=d[ring(q,-1)+j*n]*(1-u)+d[a]*u
        const right=d[b]*(1-u)+d[(q+2)%n+j*n]*u
        const opp=d[(a+n)%count]*(1-u)+d[(b+n)%count]*u
        const force=coupling*(left+right-2*old)+across*(opp-old)
        const rest=dent[m],spring=old<rest?k*3:k
        const free=(vel+h*(force-spring*(old-rest)))/(1+h*(damp+h*spring))
        const current=clamp(max(target[m],old+free*h),rest,maxPush)
        D[m]=current
        V[m]=current<=rest&&free<0?0:clamp((current-old)/h,-11,11)
      }
      this.inward=D;this.next=d;this.rate=V;this.vnext=v
    }
    for(let i=0;i<n;i++){
      this.draw[4*i]=this.inward[i]
      this.draw[4*i+1]=this.inward[i+n]
      this.draw[4*i+2]=dent[i]
      this.draw[4*i+3]=dent[i+n]
    }
  }

  // Same periodic coordinates as the shader. Used when a fallen part
  // is pinched under the deformed tyre. The pressure patch is not round.
  indentation(across,down,along){
    const t=Math.atan2(along,down)/ds+n
    const j=floor(t),i=(j%n)*4,k=(j+1)%n*4,f=t-j
    const u=clamp(.5+across/(1.28*this.half),0,1)
    const b=u*u*(3-2*u),d=this.draw
    const lo=d[i]+b*(d[i+1]-d[i]),hi=d[k]+b*(d[k+1]-d[k])
    return lo+f*(hi-lo)
  }

  // Build lateral force over the distance travelled through the patch.
  slip(beta,vs,dt){
    const travel=max(2.4,abs(vs))*dt
    const lag=clamp(this.length*.42,.023,.18)
    this.drift+=(beta-this.drift)*(1-Math.exp(-travel/lag))
    if(!this.patchCount)this.drift=0
    return beta*.47+this.drift*.53
  }
  shear(w,fx,dt){
    const limit=min(this.half*.21,.052*this.radius)
    const disp=clamp(fx/(this.stiffness*(.85+.74*w.pressure)),-limit,limit)
    this.side+=(disp-this.side)*(1-Math.exp(-dt*124))
  }
}

// SPDX-License-Identifier: MIT
// Local bolted groups at the front end of the road car. The folded sheet
// stays on its rear hinges. A broken top clip transfers the weight to the
// lower attachment of the lamp carrier / bumper apron.
const {min,max,abs}=Math
const sat=n=>min(1,max(n,0))
function oscillator(){return {x:0,v:0,shown:0}}
function advance(a,target,omega,damping,dt){
  a.v+=dt*(omega*omega*(target-a.x)-2*omega*damping*a.v)
  a.x+=dt*a.v
  if(abs(target-a.x)<.00007&&abs(a.v)<.004){a.x=target;a.v=0}
  if(abs(a.x-a.shown)<.00045&&(a.v||a.x!==0))return false
  const changed=a.shown!==a.x
  a.shown=a.x
  return changed
}

// The front beam follows the curved row of rail ends. Its longitudinal
// DOF is the weighted motion of the two rows, so reactions go back into
// the crush solver within the same substep. Its lateral DOF can rack the
// lamp carrier and the outer wing even when that rail missed the wall.
function spring(k,limit,hard,m){
  return {k,c:.34*Math.sqrt(k*m),limit,hard,set:0,peak:0}
}
function reaction(structure,s,q,v){
  const diff=q-s.set
  const threshold=s.limit+s.hard*abs(s.set)
  const excess=abs(diff)-threshold
  if(excess>0){
    const shift=excess/(1+s.hard)
    if(!s.peak)structure.yielded++
    s.set+=Math.sign(diff)*shift
    s.peak=max(s.peak,abs(s.set))
    structure.plasticWork+=s.k*shift*(threshold+.5*s.hard*shift)
  }
  return (q-s.set)*s.k+v*s.c
}

export class Crossmember{
  constructor(front){
    const m=this.m=2*front.mass/front.material.mass
    const ratio=m/(2*.0032*2050)
    const scale=front.limit/.73
    this.nodes=front.rails.map((r,j)=>{
      const prev=front.rails[j-1],end=abs(j-4)
      return {a:r.grid[0][0],b:r.grid[1][0],x:r.x,s:r.s,
        dx:0,v:0,fx:0,fq:0,q:0,dq:0,peak:0,
        rest:prev?Math.hypot(r.x-prev.x,r.s-prev.s):0,
        mount:spring(ratio*(end===2?2250000:end===4?650000:1050000),.022*scale,.16,m),
        chord:spring(ratio*11900000,.012*scale,.17,m),
        bend:spring(ratio*1660000,.067*scale,.19,m*.24)}
    })
  }
  solve(structure,h){
    const {nodes,m}=this
    for(const n of nodes){
      n.q=.59*n.a.q+.41*n.b.q
      n.dq=.59*n.a.v+.41*n.b.v
      n.fx=-reaction(structure,n.mount,n.dx,n.v)
      n.fq=0
    }
    for(let j=1;j<nodes.length;j++){
      const a=nodes[j-1],b=nodes[j]
      const x=b.x-a.x+b.dx-a.dx,y=b.s-a.s-b.q+a.q
      const length=max(.0001,Math.sqrt(x*x+y*y))
      const rate=((b.v-a.v)*x+(a.dq-b.dq)*y)/length
      const k=reaction(structure,b.chord,length-b.rest,rate)/length
      a.fx+=k*x;b.fx-=k*x
      a.fq-=k*y;b.fq+=k*y
      if(j+1===nodes.length)continue
      // A three-point bending constraint resists a kink, not a uniform
      // translation or rotation of the whole beam.
      const c=nodes[j+1]
      const f=reaction(structure,b.bend,2*b.q-a.q-c.q,2*b.dq-a.dq-c.dq)
      a.fq+=f;b.fq-=2*f;c.fq+=f
    }
    let moving=false
    for(const n of nodes){
      n.a.force+=.59*n.fq
      n.b.force+=.41*n.fq
      n.v+=h*n.fx/m
      n.dx+=h*n.v
      n.peak=max(n.peak,Math.hypot(n.dx,n.q))
      if(abs(n.v)>.002)moving=true
    }
    return moving
  }
}

function mount(side){
  return {side,stroke:0,shell:0,broken:false,lens:0,apron:false,crease:0,
    bracket:oscillator(),lip:oscillator(),lid:oscillator(),twist:oscillator(),rim:oscillator()}
}
export class Fascia{
  constructor(front){
    this.member=new Crossmember(front)
    this.sides=[mount(-1),mount(1)]
    this.broken=0
    this.latch=false
    this.events=[]
  }
  release(car,key,side,stroke){
    this.broken++
    this.events.push({key,side,step:car.steps,stroke})
  }
  step(car,dt){
    const q=car.rails
    const centre=q[4].plastic
    if(centre<=.001&&q[2].plastic<=.001&&q[6].plastic<=.001)return
    let dirty=false
    const beam=this.member.nodes
    if(!this.latch&&centre>.18){
      this.latch=true
      this.release(car,'latch',0,centre)
      for(const m of this.sides)m.lid.v+=min(2.35,centre*8)
    }
    for(const m of this.sides){
      const s=m.side
      const inner=q[4+s].plastic,near=q[4+2*s].plastic
      const outer=q[4+3*s].plastic,end=q[4+4*s].plastic
      const stroke=.25*near+.52*outer+.23*end
      const bend=abs(inner-outer)
      // A twisting carrier puts the outboard ear in peel while the
      // crush boxes shorten. Test the relative displacement of its feet.
      const foot=beam[4+2*s],tip=beam[4+4*s]
      const dx=s*(tip.dx-foot.dx)
      const turn=Math.atan2(foot.q-tip.q,.488+dx)
      const load=Math.hypot(stroke,abs(turn)*.245,dx*.94)
      if(!m.broken&&load>.166){
        m.broken=true
        this.release(car,'lamp',s,load)
        m.bracket.v=-min(3.6,car.speed*.13)
      }
      const rack=.34*inner+.4*near+.26*outer
      if(!m.apron&&rack>.24){
        m.apron=true
        this.release(car,'skirt',s,rack)
        m.lip.v=-min(2.7,car.speed*.12)
      }
      m.lens=max(m.lens,sat((load-.076)/.245))
      m.shell=sat((rack-.08)*2.35)
      m.crease=sat((.58*inner+.42*outer-.08)*2.65)
      // Neighbouring strips are tied by a cross-member. The impacted side
      // has the shorter lever once its bolts shear.
      const drop=m.broken?-.033-.059*m.lens:0
      const over=m.apron?-.027-.072*m.shell:0
      const crown=this.latch?min(.145,.19*inner+.073*sat(bend*3)):0
      const rebound=car.structure.frame.shell.nodes[34+(s>0)].uy
      if(advance(m.twist,turn,98,.44,dt))dirty=true
      if(advance(m.rim,dx,86,.4,dt))dirty=true
      if(advance(m.bracket,drop+.28*rebound,86,.46,dt))dirty=true
      if(advance(m.lip,over+.26*rebound,52,.31,dt))dirty=true
      if(advance(m.lid,crown+.41*rebound,58,.26,dt))dirty=true
      if(m.stroke!==stroke){m.stroke=stroke;dirty=true}
    }
    if(dirty)car.version++
  }
}

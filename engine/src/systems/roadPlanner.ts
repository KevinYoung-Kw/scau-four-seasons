// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import type {Roads} from '../content/roads'
import type {SurfaceData} from '../content/surface'
import {StreetWalls,streetFurniture} from './streetWalls'
import {plane,dist,vadd,delta,look,wave} from '../kernel/math'

type Options={riding?:boolean;wide?:boolean;walkClearance?:boolean;direct?:boolean;outline?:boolean;radius?:number;startRadius?:number;avoid?:Set<number>;sweep?:ReadonlySet<number>;acceptStart?:(q:Vec)=>boolean}
const KNOWN=1,BLOCKED=2,FOOTPATH=4,CAUTION=8,STEEP=16,WALL=32,WALK_BLOCK=64,TIGHT=128
const horizon=41,pairedBudget=24000
const riskCache=new WeakMap<SurfaceData,{flags:Uint8Array;walls?:StreetWalls}>()
const KEY=0x1000000
// Binary min-heap. A 24-bit cell ID and integral priority fit in an exact
// Number. Stale entries are harmless when a better predecessor is found.
class Queue{
  private values:number[]=[]
  add(id:number,score:number){
    const q=this.values,item=score*KEY+id
    let i=q.length
    while(i>0){
      const p=(i-1)>>1
      if(q[p]<=item)break
      q[i]=q[p];i=p
    }
    q[i]=item
  }
  take(){
    const q=this.values
    if(!q.length)return -1
    const id=q[0]%KEY,last=q.pop()!
    if(!q.length)return id
    let p=0
    for(let j=1;j<q.length;j=2*p+1){
      if(j+1<q.length&&q[j+1]<q[j])j++
      if(q[j]>=last)break
      q[p]=q[j];p=j
    }
    q[p]=last
    return id
  }
}
const length=(points:Vec[])=>points.reduce((s,p,i)=>s+(i?dist(points[i-1],p):0),0)

/** Static outdoor A*. No line can pass through a blocked diagonal. Push the
 * route toward actual lane centres, then remove *only* visible bends. Keep
 * a single table per active planner to avoid per-destination GC spikes. */
export class RoadPlanner{
  readonly roads:Roads
  private table?:Int32Array
  private lastGoal=-1
  private flow?:Int32Array
  private estimate(from:number,to:number){
    const {portals,meta}=this.roads,w=(meta.cols-1)/8
    const index=(n:number)=>((n%meta.cols)>>3)+(((n/meta.cols)|0)>>3)*w
    const start=index(from),end=index(to)
    const field=this.flow??=new Int32Array(portals.length>>1)
    if(this.lastGoal===end&&field[start]<0)return field
    this.lastGoal=end
    field.fill(0)
    if(start>=field.length||end>=field.length)return field
    const heap=new Queue(),dir=[1,w,-1,-w,w+1,w-1,-w-1,1-w]
    field[end]=1
    heap.add(end,0)
    let stop=Infinity
    for(let k=heap.take();k!==-1;k=heap.take()){
      if(field[k]<0)continue
      const d=field[k]
      if(d>stop)break
      if(k===start)stop=d+15000
      field[k]=-d
      for(let i=0;i<8;i++){
        const n=k+dir[i]
        if(n<0||n>=field.length||field[n]<0)continue
        let weight
        if(i<4){
          weight=portals[2*(i<2?n:k)+(i&1)]
        }else{
          // Two possible routes around the vertex. Both sides of at least
          // one corner must have an open gate.
          const x=i===4||i===7?1:-1,z=i<6?w:-w
          const h=x===1?k+1:k,v=z===w?k+w:k
          weight=Math.min(Math.max(portals[2*h],portals[2*(v+x)+1]),
            Math.max(portals[2*v+1],portals[2*(h+z)]))
        }
        if(weight>=255||!weight)continue
        const total=d+weight*(i<4?80:112)
        if(!field[n]||total<field[n]){
          field[n]=total;heap.add(n,total)
        }
      }
    }
    return field
  }
  private directions:number[]
  private flags:Uint8Array
  private walls?:StreetWalls
  // Reset only cells that this planner visited. A campus has >6 million
  // cells; querying a nearby door should not clear 25 MB on every request.
  private touched:number[]=[]
  private furniture?:Set<number>
  constructor(readonly data:SurfaceData,private entities:readonly Entity[]=[]){
    this.roads=data.roads!
    const w=this.roads.meta.cols
    this.directions=[1,w,-1,-w,w+1,w-1,-w-1,1-w]
    let risk=riskCache.get(data)
    if(!risk){
      const flags=new Uint8Array(this.roads.cost.length)
      const walls=data.layers?new StreetWalls(data,k=>{
        flags[k]|=WALL
        // A thin rail can be half a metre from the centre of the next
        // cell. Cache the shoulder once with the wall, across tile seams.
        if(k%w>0)flags[k-1]|=TIGHT
        if(k%w<w-1)flags[k+1]|=TIGHT
        if(k>=w)flags[k-w]|=TIGHT
        if(k+w<flags.length)flags[k+w]|=TIGHT
      },k=>{flags[k]|=WALK_BLOCK}):undefined
      riskCache.set(data,risk={flags,walls})
    }
    this.flags=risk.flags
    this.walls=risk.walls
  }
  surfaceAt(x:number,z:number){
    return this.roads.upper(x,z)??this.data.roadHeight(x,z)
  }
  parking(p:Vec){
    const g=this.roads,x=p[0],z=p[2],y=this.surfaceAt(x,z)
    for(const [u,v] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]){
      const k=g.cell(x+u,z+v)
      if(!this.allowed(k)||Math.abs(this.surfaceAt(x+u,z+v)-y)>.14)return false
    }
    return true
  }
  /** Back up before a steep final approach. At low speed a tight stop
   * across a hillside can ground the frame or leave no level place to stand. */
  steepFinish(points:Vec[]){
    let setback=0,span=0
    for(let i=points.length-1;i>0&&span<36;i--){
      const p=points[i],q=points[i-1]
      span+=dist(p,q)
      if(Math.abs(p[1]-q[1])>plane(p,q)*.2)setback=span
    }
    return setback
  }
  /** For a building without an authored entry, the route may leave a
   * surveyed lane. Sample crossfall as well as the centre line. A flat
   * endpoint can hide a bank or a tight turn just before it. These are
   * advisory points only; neither the route nor the controller is clipped. */
  approachWarning(points:Vec[]){
    let run=0
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],d=dist(a,b),steps=Math.ceil(d)
      for(let j=1;j<=steps;j++){
        const t=j/steps,x=a[0]+(b[0]-a[0])*t,z=a[2]+(b[2]-a[2])*t,y=this.surfaceAt(x,z)
        if(Math.max(Math.abs(this.surfaceAt(x+1,z)-y),Math.abs(this.surfaceAt(x-1,z)-y),
            Math.abs(this.surfaceAt(x,z+1)-y),Math.abs(this.surfaceAt(x,z-1)-y))>.27)
          return {code:'route.steep',at:vadd(a,delta(b,a),t),run:run+d*t}
      }
      run+=d
      const c=points[i+1]
      if(!c||plane(b,points.at(-1)!)>6||Math.abs(wave(look(a,b)-look(b,c)))<.86)continue
      // A bend beside a blocked cell can catch the front wheel even
      // though the 1 m path centre stays unobstructed.
      for(let x=-2;x<=2;x++)for(let z=-2;z<=2;z++){
        if(x*x+z*z<=5&&!this.allowed(this.roads.cell(b[0]+x,b[2]+z)))
          return {code:'route.clearance',at:b,run}
      }
    }
  }
  private inspect(k:number){
    const g=this.roads,w=g.meta.cols,x=g.x(k),z=g.sampleZ(k)
    // Check the whole 1 m routing cell against the runtime water mask.
    // Its 2 m samples have different boundaries from the road lattice.
    const s=this.data
    this.walls?.inspect(x,z)
    let flags=KNOWN|this.flags[k]
    if(s.isWet(x-.499,z-.499)||s.isWet(x+.499,z-.499)||s.isWet(x-.499,z+.499)||s.isWet(x+.499,z+.499)){
      flags|=BLOCKED
    }else{
      // Prefer full-width lanes over paths next to walls or steps. This
      // influences route choice only. It is never a movement restriction.
      for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
        const value=g.cost[k+j*w+i]
        if(!(value&128))continue
        flags|=Math.abs(j)<=1&&Math.abs(i)<=1?FOOTPATH:CAUTION
      }
      if(g.cost[k]&64){
        flags|=CAUTION
        // Fit both wheels on the same usable slope. The drive controller
        // allows at most .38 rad and will reject a sharp crest even sooner.
        const y=this.surfaceAt(x,z)
        for(let i=0;i<4;i++){
          const u=i===0?1:i===1?-1:0,v=i===2?1:i===3?-1:0
          if(Math.abs(this.surfaceAt(x+u,z+v)-y)>.31)flags|=STEEP
        }
      }
      // A Zijing deck and its underpass share XZ but have separate heights.
      // Do not step sideways from the top to the ground several metres below.
      if(g.nearDeck(x,z)){
        const y=this.surfaceAt(x,z)
        for(const d of [-.49,.49]){
          if(Math.abs(this.surfaceAt(x+d,z)-y)>.48||Math.abs(this.surfaceAt(x,z+d)-y)>.48)flags|=BLOCKED
        }
      }
    }
    return this.flags[k]=flags
  }
  private weight(k:number,opt:Options,survey=false){
    const cost=this.roads.cost[k]&63
    if(!cost||opt.avoid?.has(k))return 0
    const flags=this.flags[k]&KNOWN?this.flags[k]:this.inspect(k)
    if(flags&BLOCKED||!survey&&flags&WALL)return 0
    if(!opt.riding){
      // Conservative cell margins belong to pathfinding. They cannot
      // disprove an exact trace along a surveyed footpath in the cell.
      if(opt.walkClearance&&!survey&&(flags&WALK_BLOCK||(this.furniture??=streetFurniture(this.data,this.entities)).has(k)))return 0
      return opt.direct?Math.min(cost,13+Math.floor(cost/9)):cost
    }
    // Prefer the carriageway for a chassis wider than a cell. This
    // remains a cost, so a narrow entrance can still be the only way in.
    const caution=opt.wide?(CAUTION|TIGHT):CAUTION
    return cost+(flags&STEEP?240:flags&FOOTPATH?160:flags&caution?32:0)+(opt.sweep?.has(k)?160:0)
  }
  allowed(k:number,opt:Options={}){
    return this.weight(k,opt)!==0
  }
  point(k:number):Vec{
    const g=this.roads,x=g.x(k),z=g.sampleZ(k)
    return [x,this.surfaceAt(x,z),z]
  }
  nearest(p:Vec,radius:number,opt:Options={},accept?:(q:Vec)=>boolean){
    const g=this.roads
    if(!this.data.inBounds(p[0],p[2])||!Number.isFinite(radius)||radius<0)return -1
    let best=-1,gap=Infinity
    const sample=(i:number,j:number)=>{
      const k=g.cell(p[0]+i,p[2]+j)
      if(!this.allowed(k,opt))return
      const d=Math.hypot(p[0]-g.x(k),p[2]-g.z(k))
      if(d>radius||d>=gap||accept&&!accept(this.point(k)))return
      gap=d;best=k
    }
    sample(0,0)
    for(let r=1;r<=Math.ceil(radius)&&r-.5<gap;r++){
      for(let i=-r;i<=r;i++){sample(i,-r);sample(i,r)}
      for(let j=1-r;j<r;j++){sample(-r,j);sample(r,j)}
    }
    return best
  }
  /** An unnamed entrance on a building outline is only an exterior
   * approach. The closest 1 m cell often hugs a wall. Prefer a level patch
   * with room to turn or step off, without moving to a different street. */
  approach(p:Vec,radius:number,opt:Options={}){
    const nearest=this.nearest(p,radius,opt)
    if(nearest<0)return nearest
    const gap=plane(p,this.point(nearest)),g=this.roads
    const ready=(q:Vec)=>{
      if(!this.parking(q))return false
      const k=g.cell(q[0],q[2])
      for(const step of this.directions)if(!this.allowed(k+step,opt))return false
      return true
    }
    if(ready(this.point(nearest)))return nearest
    const stable=this.nearest(p,Math.min(radius,gap+8),opt,ready)
    return stable<0?nearest:stable
  }
  /** Traverse every cell hit by the line. Exact vertex crossings require
   * both adjacent cardinal cells, just as in the A* neighbour expansion. */
  clear(a:Vec,b:Vec,opt:Options={},ceiling=Infinity){
    const g=this.roads,cols=g.meta.cols
    let k=g.cell(a[0],a[2])
    const end=g.cell(b[0],b[2])
    if(k<0||end<0)return false
    const dx=b[0]-a[0],dz=b[2]-a[2]
    const sx=Math.sign(dx),sz=Math.sign(dz)
    const dtX=dx?1/Math.abs(dx):Infinity,dtZ=dz?1/Math.abs(dz):Infinity
    let tx=dx?(g.x(k)+sx*.5-a[0])/dx:Infinity,tz=dz?(g.z(k)+sz*.5-a[2])/dz:Infinity
    const passes=(n:number)=>{const cost=this.weight(n,opt);return cost>0&&cost<=ceiling}
    if(!passes(k))return false
    const limit=Math.abs(g.x(end)-g.x(k))+Math.abs(g.z(end)-g.z(k))
    for(let j=0;j<limit&&k!==end;j++){
      if(Math.abs(tx-tz)<1e-9&&g.x(k)!==g.x(end)&&g.z(k)!==g.z(end)){
        if(!passes(k+sx)||!passes(k+sz*cols))return false
        k+=sx+sz*cols;tx+=dtX;tz+=dtZ
      }else if((tx<tz&&g.x(k)!==g.x(end))||g.z(k)===g.z(end)){
        k+=sx;tx+=dtX
      }else{
        k+=sz*cols;tz+=dtZ
      }
      if(!passes(k))return false
    }
    return k===end
  }
  private profile(points:Vec[],a:Vec,b:Vec){
    // Preserve crests and channels when straightening a long run. A flat
    // chord across a hill used to put the guidance line inside the ground.
    const samples=Math.ceil(plane(a,b)/.75)
    let peak=.095,mid:Vec|undefined
    for(let i=1;i<samples;i++){
      const t=i/samples,x=a[0]+t*(b[0]-a[0]),z=a[2]+t*(b[2]-a[2])
      const y=this.surfaceAt(x,z),d=Math.abs(y-(a[1]+t*(b[1]-a[1])))
      if(d>peak){peak=d;mid=[x,y,z]}
    }
    if(!mid){points.push(b);return}
    this.profile(points,a,mid)
    this.profile(points,mid,b)
  }
  private prune(path:number[],opt:Options){
    if(!path.length)return []
    const points=[this.point(path[0])]
    for(let i=0;i+1<path.length;){
      const p=points.at(-1)!
      let end=i+1,ceiling=Math.max(14,this.weight(path[i],opt))
      for(let j=i+1;j<path.length&&j<=i+horizon;j++){
        ceiling=Math.max(ceiling,this.weight(path[j],opt))
        // Keep each portal and the taper into a narrow signed path. A
        // 41 m chord can stay in the right cells but graze the barrier.
        const q=this.point(path[j])
        if(this.data.layers?.viaduct){
          const narrow=this.roads.inNarrowLane(path[i])
          if(this.roads.inNarrowLane(path[j])!==narrow)break
          if(narrow&&j>i+1&&q[0]!==p[0]){
            const m=this.point(path[(i+j)>>1])
            if(Math.abs(m[2]-p[2]-(q[2]-p[2])*(m[0]-p[0])/(q[0]-p[0]))>.07)break
          }
        }
        if(!this.clear(p,q,opt,ceiling))break
        end=j
      }
      this.profile(points,p,this.point(path[end]))
      i=end
    }
    return points
  }
  route(a:Vec,b:Vec,options:Options={},stable?:Set<number>){
    const from=this.nearest(a,options.startRadius??3,options,options.acceptStart)
    const to=options.outline?this.approach(b,options.radius??3,options):this.nearest(b,options.radius??3,options)
    if(from===-1||to===-1)return
    // The bounded search swaps to paired frontiers at a visit budget.
    // Moving a crate beside an unrelated branch can change that split
    // and reroute the last kilometre. Attach both ends with the full live
    // mask. Try the stable corridor, then check every crossed cell (also
    // both sides of a diagonal) with the full mask before accepting it.
    // The 8 m portal field cannot distinguish the two footways on a
    // replacement span. Keep local walks on the fine grid across both
    // abutments, including one portal cell beyond the signed geometry.
    const deck=this.data.layers?.viaduct&&!options.riding&&
      this.roads.nearDeck(a[0],a[2],8)&&this.roads.nearDeck(b[0],b[2],8)
    const work={visits:0,long:!deck&&plane(a,b)>55}
    // Keep the surveyed route when a newly signed wall only touches an
    // unrelated branch of the search. The full cell walk below must verify
    // the candidate, even when there are no movable obstructions.
    let path=this.search(from,to,stable?{...options,avoid:stable}:options,work,undefined,true)
    if(!path)return
    if(stable||this.walls){
      let left=path.length,right=0
      for(let i=1;i<path.length;i++){
        if(this.clear(this.point(path[i-1]),this.point(path[i]),options))continue
        left=Math.min(left,i-1);right=i
      }
      if(right){
        // Replace just the obstructed run, including a full straightening
        // horizon on each side. If the road is severed, search all the way
        // from the start instead of insisting on an unreachable waypoint.
        const i=Math.max(0,left-horizon),j=Math.min(path.length-1,right+horizon)
        const local=i>0||j<path.length-1
        const link=local?this.search(path[i],path[j],options,work,pairedBudget):undefined
        path=link&&link.length<=2*(j-i)?path.slice(0,i).concat(link,path.slice(j+1)):
          this.search(from,to,options,work)
        if(!path)return
      }
    }
    // Never shortcut through a loose prop even when the raw cells miss it.
    // A full-width lane can cost a third of a narrow sidewalk per metre.
    // On a short walk, compare a bounded, less road-biased alternative
    // before sending someone around an entire block.
    if(!options.riding&&plane(a,b)<260&&path.length>plane(a,b)*1.38+6){
      const direct={...options,direct:true}
      const shorter=this.search(from,to,direct,work,pairedBudget)
      if(shorter&&shorter.length<path.length*.92){path=shorter;options=direct}
    }
    const points=this.prune(path,options)
    return {points,distance:length(points),visits:work.visits,startGap:plane(points[0],a),endGap:plane(points.at(-1)!,b)}
  }
  private search(from:number,to:number,options:Options,work:{visits:number;long:boolean},budget=1500000,survey=false){
    const g=this.roads,cols=g.meta.cols
    const goalX=to%cols,goalZ=(to/cols)|0
    const table=this.table??=new Int32Array(g.cost.length)
    for(const key of this.touched)table[key]=0
    this.touched.length=0
    this.touched.push(from)
    const heap=new Queue()
    const dir=this.directions
    // Keep the coarse flow cache keyed to the destination on local repairs.
    const coarse=budget>pairedBudget&&work.long?this.estimate(from,to):undefined
    const stride=(cols-1)>>3
    heap.add(from,0)
    // Pack cost << 4 and predecessor + 1; closed nodes are negative. On a
    // long detour the 8 m estimate can see a connection across a thin wall
    // or a bank. Start an opposing frontier on the *same* fine grid before
    // the search spreads across the entire campus. No second campus table.
    const reverseBit=0x40000000,costMask=reverseBit-1
    const back=new Queue(),fromX=from%cols,fromZ=(from/cols)|0
    table[from]=9
    let visits=0,left=-1,right=-1,paired=false
    search:while(visits<budget){
      if(visits===pairedBudget&&!table[to]){
        paired=true
        this.touched.push(to)
        table[to]=reverseBit+9
        back.add(to,0)
      }
      const reverse=paired&&(visits&1)===0
      const queue=reverse?back:heap
      let k=queue.take()
      while(k!==-1&&table[k]<0)k=queue.take()
      if(k===-1)return
      if(k===to&&!reverse){left=to;break}
      const score=(table[k]&costMask)>>4
      table[k]=-table[k]
      visits++;work.visits++
      const x=k%cols,z=(k/cols)|0
      if(!x||x===cols-1||!z||z===g.meta.rows-1)continue
      let mask=0
      for(let i=0;i<8;i++){
        const n=k+dir[i],weight=this.weight(n,options,survey)
        if(!weight)continue
        if(i<4)mask|=1<<i
        else if(!(mask&1<<(i-4))||!(mask&1<<((i-3)&3)))continue
        if(table[n]&&!!(Math.abs(table[n])&reverseBit)!==reverse){
          left=reverse?n:k;right=reverse?k:n
          break search
        }
        if(table[n]<0)continue
        const next=score+(i<4?10:14)*weight
        if(next>(costMask>>4)||table[n]&&next>=((table[n]&costMask)>>4))continue
        if(!table[n])this.touched.push(n)
        table[n]=(next<<4)+i+1+(reverse?reverseBit:0)
        const nx=n%cols,nz=(n/cols)|0
        const u=Math.abs((reverse?fromX:goalX)-nx),t=Math.abs((reverse?fromZ:goalZ)-nz)
        const h=coarse&&!paired?-(coarse[(nx>>3)+(nz>>3)*stride]??0):0
        // Weighted octile heuristic. Prefer a prompt, road-following route
        // over a theoretical optimum through open lawns.
        const lower=(paired?2:1)*(120*Math.max(u,t)+48*Math.min(u,t))
        queue.add(n,next+Math.max(lower,(h*1.21)|0))
      }
    }
    if(left<0)return
    const trace=(k:number,end:number)=>{
      const part=[k]
      while(k!==end){
        const step=(Math.abs(table[k])&15)-1
        if(step>=dir.length||step<0||part.length>80000)throw Error('Broken route predecessor')
        k-=dir[step]
        part.push(k)
      }
      return part
    }
    const path=trace(left,from).reverse()
    return right<0?path:path.concat(trace(right,to))
  }
}

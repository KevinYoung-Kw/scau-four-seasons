// SPDX-License-Identifier: MIT
// A node is a material region, not a draw call. Parallel bonds are
// independent fasteners. The first key is the parent, or a free reference
// when the whole assembly is moving. Kept independent of renderer and car.
const {max,min}=Math

export class Bonds{
  constructor(keys){
    this.keys=Array.from(keys)
    this.id=new Map(this.keys.map((k,i)=>[k,i]))
    if(!this.keys.length||this.id.size!==this.keys.length)throw Error('Invalid assembly keys')
    this.parent=new Int32Array(this.keys.length)
    this.edges=[]
    this.dirty=true
    this.cuts=0
  }
  // demand and strength use the same units. Above strength, a constant
  // 2x overload severs a link in "life" seconds. The instantaneous limit
  // handles brittle failures. Count damage once per time step, never per
  // positional solver iteration.
  join(a,b,strength=1,life=.01,ultimate=Infinity){
    const i=this.id.get(a),j=this.id.get(b)
    if(i===undefined||j===undefined||i===j||!(strength>0&&life>0&&ultimate>=1))
      throw Error('Invalid attachment')
    const edge={i,j,strength,life,ultimate,peak:0,damage:0,off:false,step:-1,last:-1,dose:0}
    this.edges.push(edge)
    this.dirty=true
    return edge
  }
  cut(edge,step){
    if(edge.off)return false
    edge.step=step
    edge.damage=1
    edge.off=this.dirty=true
    this.cuts++
    return true
  }
  load(edge,demand,dt,step){
    if(edge.off)return false
    edge.peak=max(edge.peak,demand)
    const scale=demand/edge.strength
    if(scale<=1)return false
    // Multiple constraint passes can report the same load. Only the
    // largest excess for this step contributes to fatigue.
    const dose=dt/edge.life*(scale-1)**2
    const previous=edge.last===step?edge.dose:0
    edge.damage+=max(0,dose-previous)
    edge.last=step;edge.dose=max(dose,previous)
    return (scale>=edge.ultimate||edge.damage>=1-1e-10)&&this.cut(edge,step)
  }
  // Re-scan surviving paths only after a change. Using the lowest index
  // as representative gives stable island IDs independent of cut order.
  rebuild(){
    const root=this.parent
    for(let i=0;i<root.length;i++)root[i]=i
    for(const e of this.edges){
      if(e.off)continue
      let a=e.i,b=e.j
      while(a!==root[a])a=root[a]
      while(b!==root[b])b=root[b]
      root[max(a,b)]=min(a,b)
    }
    for(let i=0;i<root.length;i++)root[i]=root[root[i]]
    this.dirty=false
  }
  owner(key){
    const id=this.id.get(key)
    if(id===undefined)throw Error('Unknown attachment')
    if(this.dirty)this.rebuild()
    return this.keys[this.parent[id]]
  }
  islands(){
    if(this.dirty)this.rebuild()
    const out=new Map()
    for(let i=0;i<this.keys.length;i++){
      const k=this.keys[this.parent[i]]
      if(!out.has(k))out.set(k,[])
      out.get(k).push(this.keys[i])
    }
    return out
  }
}

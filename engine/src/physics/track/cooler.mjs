// SPDX-License-Identifier: MIT
// A two-face heat exchanger behind the bumper. The two headers take
// bending, the short tubes take compression. Width is a half-width.
const {min,max,abs,sqrt,floor}=Math
const columns=11,rows=5,stride=columns*2
const sat=t=>min(1,max(0,t))

export function coolerBox(p,id){
  if(id==='su7')return {width:.557,y:.568,s:2.107,height:.245,depth:.085,kg:10.8}
  if(p.kind!=='car'&&id!=='s76zijing'&&id!=='coach')return null
  const bus=p.kind==='heavy'
  return {width:.52*p.width,y:max(.31,p.tyre[0]*(bus?1.31:1.23)),
    s:p.nose-min(.37,p.base*(bus?.079:.127)),height:bus?.256:.235,
    depth:bus?.094:.076,kg:min(23,max(6,p.mass*.005))}
}

// Both rendering and the force solver use the same swept channel.
export function channelFace(bounds){return bounds.s+.141}

export function cooler(z,bounds,put,add,api,ids){
  const {width,y,s,height,depth,kg}=bounds
  const mass=kg/(rows*stride),face=channelFace(bounds)
  const nodes=[],beams=[]
  function join(a,b,k,yieldAt){
    const length=Math.hypot(a.x-b.x,a.y-b.y,a.s-b.s)
    const link={a,b,k,c:.21*sqrt(k*mass),yieldAt:yieldAt*length,
      peak:0,set:0,strain:0,broken:false}
    add(link,7,link.yieldAt,0,0,0,.08)
    beams.push(link)
  }
  for(let i=0;i<rows;i++)for(let j=0;j<columns;j++){
    const x=width*(2*j/(columns-1)-1),top=y+height*(i/(rows-1)-.5)
    const along=s-.024*(x/width)**2
    const u=sat(.5+.5*x/z.span)*(z.count-1),a=min(z.count-2,floor(u))
    const edge=i===0||i===rows-1,post=j===0||j===columns-1
    for(let side=0;side<2;side++){
      const n={x,y:top,s:along-side*depth,dx:0,dy:0,ds:0}
      const at=nodes.length
      nodes.push(n)
      const density=mass/.096
      const mount=density*(edge&&post?41300:post?13700:edge?2100:570)
      const reach=z.rails[a].s*(a+1-u)+z.rails[a+1].s*(u-a)
      // The folded channel, bolt heads and the tank have non-zero depth.
      // Higher rows can travel farther before they meet the front bulkhead.
      const setback=sat((reach-face)*2/z.depth)
      const clearance=face-n.s-.081+.087*sat((top-y+.045)/height*2)
      const key=put(n,mass,7,0,0,z.depth,mount,.91*sqrt(mass*mount),side?-depth:clearance)
      // Store pairs of front and aft attachment points on the crash box.
      // No endpoint references or forces cross to a different vehicle.
      for(const l of [a,a+1]){
        const rail=z.rails[l]
        const v=sat((top-rail.low)/(rail.high-rail.low))
        for(let k=0;k<2;k++){
          const w=(k?v:1-v)*(1-abs(l-u))
          // The aft sample carries the mounting weight, the front
          // sample carries its share of the channel's contact reaction.
          if(api.mount(key,ids.get(rail.grid[k][0]),w*(1-setback))<0||
             api.mount(key,ids.get(rail.grid[k][1]),w)<0)throw Error('冷却器支点无效')
        }
      }
      if(side)join(n,nodes[at-1],(post?46000:25500)*density,.069)
      if(j){
        join(n,nodes[at-2],(edge?63300:34500)*density,.061)
        join(n,nodes[(at-2)^1],15400*density,.072)
      }
      if(i){
        join(n,nodes[at-stride],(post?49300:21900)*density,.062)
        join(n,nodes[(at-stride)^1],11200*density,.081)
        if(j)join(n,nodes[at-stride-2],16300*density,.086)
        if(j<columns-1)join(n,nodes[at-stride+2],16300*density,.086)
      }
    }
  }
  return {nodes,beams,group:7,work:0,
    sample(px,py,forward,out){
      const u=sat(.5+.5*px/width)*(columns-1),v=sat(.5+(py-y)/height)*(rows-1)
      const j=min(columns-2,floor(u)),i=min(rows-2,floor(v))
      const start=i*stride+2*j,edge=u-j,b=v-i
      const l=sat((s-.024*(px/width)**2-forward)/depth)
      out.dx=out.dy=out.ds=0
      for(let k=0;k<8;k++){
        const n=nodes[start+(k&3)+(k&4?stride:0)]
        const weight=(k&1?l:1-l)*(k&2?edge:1-edge)*(k&4?b:1-b)
        out.dx+=n.dx*weight;out.dy+=n.dy*weight;out.ds+=n.ds*weight
      }
      return out
    }
  }
}

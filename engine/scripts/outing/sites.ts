// SPDX-License-Identifier: MIT
import type {World} from '../../src/kernel/world'
import type {Vec} from '../../src/content/schema'
import type {Carrier} from '../../src/systems/campusBag'
import {plane,look} from '../../src/kernel/math'

// Only these addresses participate. The baker rejects roads, water, unsafe
// approaches and places with no standing room. Codes are stable across bakes.
export const addresses:[string,string,Carrier,string?][]=[
  ['arena.point.north','体育馆北门','duffel','gym'],
  ['campus.library','图书馆前','folio','center'],
  ['huashan.track','华山田径场','duffel','huashan'],
  ['campus.red','红满堂','pack','history'],
  ['campus.market','三角市','cooler','songshan'],
  ['liuyi.kickoff','六一运动场','duffel','yanshan'],
  ['campus.ts13','泰山超市','cooler','taishan'],
  ['campus.q34','启林南宿舍区','pack','qilin_south'],
  ['campus.rice','稻香园','cooler','qilin_north'],
  ['campus.sixth','教六广场','folio','south'],
  ['campus.gate','华农牌坊','pack','chashan'],
  ['campus.xy.street','西园正门','cooler'],
  ['huashan.bridge','西湖步桥','pack'],
  ['huashan.activity','新学活','pack'],
  ['westgate.inside','华山西门','kit'],
  ['campus.teach2','教二北侧','folio'],
  ['campus.js.north','教三北门','folio'],
  ['campus.no5','五号楼','pack'],
  ['campus.lake','惠泽亭','pack'],
  ['campus.ningyin','宁荫湖','pack'],
  ['campus.library-north','图书馆后座','folio'],
  ['campus.southwest-gate','西南门','kit'],
  ['campus.yogurt','酸奶文化馆','cooler'],
  ['campus.hall','行政楼花径','pack'],
  ['poyang.upper','鄱阳湖东岸','pack'],
  ['tianjiabing.entry','田家炳体育馆','duffel'],
  ['campus.chashan','茶山教工住宅','pack'],
  ['campus.training','南区训练馆','duffel'],
  ['hospital.entry','校医院','kit'],
  ['ys8.shed','燕山车棚','pack'],
  ['tianhe.arrival','天河区档案馆','folio'],
  ['eastwall.entry','东区运动场','duffel'],
  ['eastpool.small','东区游泳场','duffel'],
  ['east.south','东实南院','folio'],
  ['huijinggate.inside','东南校门','kit'],
  ['maker18.north','创客空间','pack'],
  ['qilin40.front','启林南北街','pack'],
  ['qilin31.south','启林南院','folio'],
  ['campus.daxiang','综合训练馆','duffel'],
  ['campus.north-block','启林北宿舍路','pack'],
  ['campus.north-link','启林北桥','kit'],
  ['campus.zijing','紫荆桥西','pack']
]
const skip=['player']
const round=(n:number)=>Math.round(n*1000)/1000
const raise=([x,y,z]:Vec,h:number):Vec=>[x,y+h,z]
export function survey(w:World){
  const p=w.physics,planner=w.space.navigation.outdoor!,s=planner.data,g=planner.roads
  function mobile(id:string){const body=w.defs.get(id)?.body;return body&&body.mode!=='fixed'}
  function supported(v:Vec,up=.67,down=.67){
    const [x,,z]=v
    if(s.isWet(x,z)||!s.inBounds(x,z,2))return
    p.ensure(v)
    const ground=p.support(v,up,down,skip)
    if(!ground||mobile(ground.id))return
    const q:Vec=[round(x),round(ground.y+.016),round(z)]
    return p.canStand(q,undefined,.065)?q:undefined
  }
  function open(q:Vec){
    const a=raise(q,1.65),b=raise(q,56)
    if(p.cast(a,b,.52,skip)||s.cover?.cast(a,b))return false
    return true
  }
  function flat(q:Vec){
    for(const [dx,dz] of [[.28,0],[-.28,0],[0,.28],[0,-.28]]){
      const r=p.support([q[0]+dx,q[1],q[2]+dz],.09,.085,skip)
      if(!r||mobile(r.id)||Math.abs(q[1]-r.y)>.054)return false
    }
    return true
  }
  function landing(origin:Vec){
    for(let r=0;r<=65;r++){
      const n=r?Math.ceil(r*4):1
      for(let i=0;i<n;i++){
        const theta=i*2*Math.PI/n,x=origin[0]+Math.cos(theta)*r,z=origin[2]+Math.sin(theta)*r,k=g.cell(x,z)
        if(!planner.allowed(k))continue
        const here=planner.point(k)
        if(Math.abs(origin[1]-here[1])>Math.max(3,r*.3)||!planner.parking(here))continue
        const q=supported(here)
        if(q&&open(q)&&flat(q))return q
      }
    }
    throw Error('No landing at '+origin)
  }
  // Search *from a reachable standing position*, with room for the actor.
  // Prefer the foot of permanent walls/benches/trees to bare pavement.
  function place(origin:Vec,range:number,daily=false){
    let best:{p:Vec;yaw:number;stand:Vec;back:string;score:number}|undefined
    for(let r=1.2;r<range;r+=daily?.32:.86){
      const n=Math.ceil(Math.PI*r*(daily?6:2.3))
      for(let i=0;i<n;i++){
        const t=i*2*Math.PI/n+r,dx=Math.cos(t),dz=Math.sin(t)
        const x=origin[0]+dx*r,z=origin[2]+dz*r,k=g.cell(x,z),cost=g.cost[k]&63
        if(!daily&&cost&&cost<=18)continue
        const y=daily?origin[1]:planner.surfaceAt(x,z)
        if(Math.abs(y-origin[1])>Math.max(1,r*.2))continue
        const point=supported([x,y,z],.34,.43)
        if(!point||!flat(point)||daily&&Math.abs(point[1]-origin[1])>.39)continue
        if(!daily&&planner.allowed(k)&&!planner.clear(origin,point))continue
        const cell=daily?0:planner.nearest([x-dx*1.24,y,z-dz*1.24],.94)
        if(!daily&&cell<0)continue
        const stand=daily?origin:supported(planner.point(cell))
        if(!stand||plane(point,stand)<.83||plane(point,stand)>2.78||Math.abs(point[1]-stand[1])>.47)continue
        if(!daily&&(!planner.clear(origin,stand)||p.traceWalk(origin,stand,skip)))continue
        const hand=raise(stand,1.14),grip=raise(point,.42)
        if(p.cast(hand,grip,.06,skip)||s.cover?.cast(hand,grip))continue
        let score=0,back='',yaw=look(point,stand)+Math.PI
        for(let j=-2;j<=2;j++){
          const angle=t+.68*j,u=Math.cos(angle),v=Math.sin(angle)
          const a=raise(point,.46),b:Vec=[x+u*1.33,a[1],z+v*1.33]
          const hit=p.cast(a,b,.09,skip,true)??s.cover?.cast(a,b)
          if(hit&&hit.distance>=.27){
            const value=8-Math.abs(hit.distance-.47)*4
            if(value>score){score=value;back=hit.id;yaw=Math.atan2(-u,-v)}
          }
          const edge=g.at(b[0],b[2])&63
          if(score<3&&!edge&&!s.isWet(b[0],b[2])){score=3;back='edge';yaw=Math.atan2(-u,-v)}
        }
        score+=Math.min(cost,36)*.045-.115*r
        if(!best||score>best.score)best={p:point,yaw:round(yaw),stand,score,back}
      }
      if(best&&best.score>7.3)break
    }
    return best
  }
  function address([id,label,kind,key]:typeof addresses[number]){
    const entity=w.defs.get(id)??w.defs.get('district.'+id)
    if(!entity)throw Error('Unknown site '+id)
    p.refresh(entity.p)
    const drop=landing(entity.p)
    const choice=place(drop,14)
    if(!choice?.back||choice.back==='edge')return
    const {p:at,stand,yaw,back}=choice
    return {id,key,label,kind,drop,at,stand,yaw,back}
  }
  return {address,place}
}

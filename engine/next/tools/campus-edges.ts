// SPDX-License-Identifier: MIT
// node --import tsx next/tools/campus-edges.ts [x z radius]  (default East labs, or 952 701 14 for Taishan)
import {readFileSync} from 'node:fs'
import {fixture} from '../tests/fixture'
import {Person} from '../src/sim'
import {off,dist,type Box} from '../src/ground'
import {detect,stepTraverse} from '../src/traversal'

const [x=771,z=559,r=27]=process.argv.slice(2).map(Number)
if(!Number.isFinite(x+z+r)||r<=0||r>30)throw Error("Expected x z radius in metres, 0 < radius <= 30")
const g=await fixture() // Real campus surface, east.json and apron. No practice geometry.
const centre={x,z},seen=new Set<string>(),found:Record<string,number>={}
const d=r*.72
g.focus([centre,...[-d,d].flatMap(dx=>[-d,d].map(dz=>({x:x+dx,z:z+dz})))])
function check(id:string,edge:{x:number,z:number},y:number,yaw:number){
  const p=off(edge,yaw,0,-.37)
  const key=[p.x,p.z,y,yaw].map(n=>Math.round(8*n)).join()
  if(seen.has(key)||dist(p,centre)>r)return
  seen.add(key)
  const foot=g.floor(p.x,p.z,y-.035,2.4)
  if(!Number.isFinite(foot)||foot>y-.325||foot<y-2.35)return
  const a=new Person(0,p.x,p.z,yaw)
  a.y=foot
  if(!g.safe(a))return
  const back=off(p,yaw,0,-1.55)
  if(Math.abs(g.floor(back.x,back.z,foot+.26)-foot)>.19||!g.clear({...back,y:foot+.68},{...p,y:foot+.68},.22))return
  const run=detect(g,a,true),t=run??detect(g,a,false)
  if(!t||(found[t.kind]??0)>=8||Math.abs(t.edge.y-y)>.08)return
  a.climb=t
  for(let j=0;j<t.ticks&&a.climb;j++)stepTraverse(g,a,false,t.phase==='hang')
  if(!a.grounded||a.climb||dist(a,t.to)>.001||Math.abs(a.y-t.to.y)>.001)return
  found[t.kind]=(found[t.kind]??0)+1
  const tuple=(q:typeof t.to)=>[q.x,q.y,q.z].map(n=>Number(n.toFixed(5)))
  console.log(JSON.stringify({id,kind:t.kind,moving:!!run,from:tuple(t.from),yaw:+yaw.toFixed(6),to:tuple(t.to),height:+(y-foot).toFixed(3)}))
}
const boxes:Box[]=JSON.parse(readFileSync('local/v15/web/east.json','utf8'))
for(const [id,X,Y,Z,w,h,d,rot] of boxes.sort((a,b)=>a[2]-b[2])){
  if(typeof rot!=='number'||Math.hypot(X-x,Z-z)>r+Math.hypot(w,d)*.5)continue
  for(let j=0;j<4;j++){
    const yaw=rot+j*Math.PI/2,l=j%2?d:w,depth=j%2?w:d
    if(l<.4)continue
    for(let u=-Math.floor((l-.4)/.8);u<=Math.floor((l-.4)/.8);u++)
      check(id,off({x:X,z:Z},yaw,.4*u,-depth/2),Y+h/2,yaw)
  }
}
// Visit only horizontal lips of nearby wall triangles, never a world grid.
for(const [id,{c}] of g.tiles.active){
  if(/^surface\.(trunk|ground)\./.test(id))continue
  const v=c.vertices()
  for(let i=0;i<v.length;i+=9){
    const [a,b,c]=[i,i+3,i+6].sort((j,k)=>v[k+1]-v[j+1])
    if(v[a+1]-v[b+1]>.046||v[a+1]-v[c+1]<.078)continue
    const dx=v[b]-v[a],dz=v[b+2]-v[a+2],yaw=Math.atan2(dz,-dx)
    if(Math.hypot(dx,dz)<.2)continue
    const edge={x:v[a]+dx/2,z:v[a+2]+dz/2}
    for(const angle of [yaw,yaw+Math.PI])check(id,edge,v[a+1],angle)
  }
}
console.error({centre,r,probed:seen.size,found})
g.world.free()

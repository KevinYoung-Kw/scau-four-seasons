// SPDX-License-Identifier: MIT
import {NavMeshQuery,type BoxObstacle} from 'recast-navigation'
import {generateTileCache} from 'recast-navigation/generators'
import {BoxGeometry,Euler,Quaternion} from 'three'
import type {P,XZ,Box} from './ground'

type Vehicle=P&{yaw:number,speed:number,mount?:{width:number,length:number}}
function bake(deck:number[][],boxes:Box[],trees:ArrayLike<number>){
 const positions=deck.flat(),indices=Array.from({length:positions.length/3},(_,i)=>i)
 const xs=positions.filter((_,i)=>i%3===0),zs=positions.filter((_,i)=>i%3===2)
 const x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs),y0=positions[1]
 function obstacle(x:number,y:number,z:number,w:number,h:number,l:number,a:Box[7]){
   const r=(w+l)/2
   if(x+r<x0||z+r<z0||x-r>x1||z-r>z1||y-h/2>y0+1.71||y+h/2<y0+.22)return
   const g=new BoxGeometry(w,h,l)
   g.applyQuaternion(new Quaternion().setFromEuler(typeof a==='number'?new Euler(0,a,0):new Euler(...a)))
   g.translate(x,y,z)
   const base=positions.length/3
   for(const i of g.index!.array)indices.push(i+base)
   positions.push(...g.attributes.position.array)
   g.dispose()
 }
 for(const [,x,y,z,w,h,l,a] of boxes)obstacle(x,y,z,w,h,l,a)
 for(let i=0;i<trees.length;i+=6)obstacle(trees[i],trees[i+1]+1,trees[i+2],.54,2,.54,0)
 const nav=generateTileCache(positions,indices,{
   bounds:[[x0,y0-.5,z0],[x1,y0+3.8,z1]],cs:.12,ch:.075,tileSize:48,
   walkableHeight:23,walkableClimb:3,walkableRadius:3,walkableSlopeAngle:43,
   maxSimplificationError:.7,expectedLayersPerTile:2,maxObstacles:32
 })
 if(!nav.success)throw Error(nav.error)
 return nav
}
export class CampusPaths {
 private baked
 private query:NavMeshQuery
 private parked?:BoxObstacle
 private pending=false
 queries=0
 constructor(deck:number[][],boxes:Box[],trees:ArrayLike<number>){
   this.baked=bake(deck,boxes,trees)
   this.query=new NavMeshQuery(this.baked.navMesh)
 }
 update(car:Vehicle){
   const extent=car.mount?{x:car.mount.width/2+.38,y:1,z:car.mount.length/2+.38}:{x:1.39,y:1,z:2.92}
   const {tileCache,navMesh}=this.baked
   const stationary=Math.abs(car.speed)<.42
   const old=this.parked
   if(old&&(!stationary||Math.abs(old.halfExtents.x-extent.x)>.001||Math.abs(old.halfExtents.z-extent.z)>.001||Math.hypot(car.x-old.position.x,car.z-old.position.z)>.18||Math.abs(car.yaw-old.angle)>.05)){
     if(tileCache.removeObstacle(old).success){this.parked=undefined;this.pending=true}
   }
   if(!this.parked&&stationary){
     const res=tileCache.addBoxObstacle({x:car.x,y:car.y+.6,z:car.z},extent,car.yaw)
     if(res.success){this.parked=res.obstacle;this.pending=true}
   }
   for(let i=0;i<8&&this.pending;i++){
     const r=tileCache.update(navMesh)
     if(!r.success)throw Error('Detour '+r.status)
     this.pending=!r.upToDate
   }
 }
 path=(start:P,end:XZ)=>{
   this.queries++
   const result=this.query.computePath(start,{x:end.x,y:start.y,z:end.z},{halfExtents:{x:1.1,y:.52,z:1.1}})
   return result.success?result.path.map(({x,z})=>({x,z})):[]
 }
}

// SPDX-License-Identifier: MIT
import {CampusPaths} from './navigation'
import {Euler,Quaternion} from 'three'
import R from '@dimforge/rapier3d-compat'
import {ContactStream} from '../../src/kernel/stream'
import {SurfaceData,type Atlas} from '../../src/content/surface'
import {Roads} from '../../src/content/roads'
import {Cover} from '../../src/content/cover'
import {Finishes} from '../../src/content/finishes'
import {ContactLayers,layerFiles} from '../../src/content/contactLayers'

export type P={x:number,y:number,z:number}
export type XZ=Pick<P,'x'|'z'>
export type Trim={boxes:Box[];fittings?:Record<string,Box[]>;panels:number[][];banisters?:number[][];rails?:[number,number,number,number,number][]}
export type Box=[string,number,number,number,number,number,number,number|[number,number,number]]
export const rot=(a:number)=>({x:0,y:Math.sin(a/2),z:0,w:Math.cos(a/2)})
export const off=(p:XZ,yaw:number,x:number,z:number)=>({
 x:p.x+x*Math.cos(yaw)+z*Math.sin(yaw),z:p.z-x*Math.sin(yaw)+z*Math.cos(yaw)
})
export const local=(p:XZ,a:number,q:XZ)=>off({x:0,z:0},-a,q.x-p.x,q.z-p.z)
export const dist=(p:XZ,q:XZ)=>Math.hypot(q.x-p.x,q.z-p.z)
export const clamp=(x:number,min=0,max=1)=>Math.min(max,Math.max(min,x))
export const delta=(x:number)=>Math.atan2(Math.sin(x),Math.cos(x))
export const approach=(a:number,b:number,d:number)=>a+clamp(b-a,-d,d)
const down={x:0,y:-1,z:0}, noRot=rot(0)
export async function bytes(file:string){
 const r=await fetch(file)
 if(!r.ok||!r.body)throw Error(file+' '+r.status)
 return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
export async function survey(meta:Atlas){
 const files=[meta.contact,meta.navigation!,meta.cover!,meta.finishes!,...layerFiles(meta)]
 const [ground,roads,cover,fin,...layers]=await Promise.all(files.map(f=>bytes(f.path)))
 return new SurfaceData(ground,new Roads(roads),new Cover(cover),new Finishes(fin,{geometry:meta.geometry.sha256,contact:meta.contact.sha256}),new ContactLayers(meta,layers))
}
export class Ground{
 readonly world=new R.World({x:0,y:-9.81,z:0})
 readonly tiles:ContactStream
 readonly names=new Map<number,string>()
 readonly solids:Box[]
 generation=0
 readonly nav?:CampusPaths
 constructor(readonly data:SurfaceData,boxes:Box[],deck:number[][],navigation=true,private readonly trim?:Trim){
   const mount=(id:string,d:R.ColliderDesc)=>{
     const c=this.world.createCollider(d);this.names.set(c.handle,id);return c
   }
   this.tiles=new ContactStream(data,mount,(_,c)=>{this.names.delete(c.handle);this.world.removeCollider(c,false)})
   // Surveyed trim shares physical contacts with the bridge. Keep it out of the separate east-side navigation bake.
   const parts=new Map(Object.entries(trim?.fittings??{}))
   this.solids=boxes.flatMap(b=>parts.get(b[0])??[b]).concat(trim?.boxes??[])
   for(const [id,x,y,z,w,h,l,a] of this.solids)mount(id,R.ColliderDesc.cuboid(w/2,h/2,l/2).setTranslation(x,y,z).setRotation(typeof a==='number'?rot(a):new Quaternion().setFromEuler(new Euler(...a))))
   if(trim?.panels.length){
     const xyz=new Float32Array(trim.panels.flat())
     mount('campus.overhangs',R.ColliderDesc.trimesh(xyz,Uint32Array.from({length:xyz.length/3},(_,i)=>i)))
   }
   if(deck.length){
     if(navigation)this.nav=new CampusPaths(deck,boxes,data.trees)
     const xyz=new Float32Array(deck.flat())
     mount('east.apron',R.ColliderDesc.trimesh(xyz,Uint32Array.from({length:xyz.length/3},(_,i)=>i)))
   }
 }
 // Resolve a visual crossbar only on its own signed physical barrier.
 // The original body, cap depth, head clearance and landing stay intact.
 handline(handle:number,edge:P,angle:number){
   const name=this.names.get(handle)
   if(!name)return
   if(this.trim?.banisters&&/^grounds\.(east|west)-rail-(north|south)-/.test(name)){
     for(const [x,y,bx,by,z,radius] of this.trim.banisters){
       const a=local(edge,angle,{x,z}),b=local(edge,angle,{x:bx,z})
       if(Math.min(a.x,b.x)>-.21||Math.max(a.x,b.x)<.21)continue
       const slope=(b.z-a.z)/(b.x-a.x),forward=a.z-a.x*slope
       const grade=(by-y)/(b.x-a.x),up=y-a.x*grade-edge.y
       if(Math.abs(slope)<.027&&forward>0&&forward<.26&&up<=.02&&up>=-.33)
         return {forward,slope,up,grade,radius}
     }
   }
   if(!this.trim?.rails||!name.startsWith('surface.hsreal-barrier.'))return
   for(const [x,z,bx,bz,y] of this.trim.rails){
     const up=y-edge.y
     if(up>.04||up<-.30)continue
     const a=local(edge,angle,{x,z}),b=local(edge,angle,{x:bx,z:bz})
     if(Math.min(a.x,b.x)>-.24||Math.max(a.x,b.x)<.24)continue
     const slope=(b.z-a.z)/(b.x-a.x),forward=a.z-a.x*slope
     if(Math.abs(slope)<.027&&forward>-.04&&forward<.33)return {forward,up,slope,grade:0,radius:.031}
   }
 }
 focus(points:XZ[]){
   this.tiles.update(points.map(p=>[p.x,0,p.z]))
   this.world.step()
   this.tiles.pending.clear()
   this.generation++
 }
 floor(x:number,z:number,top:number,depth=4){
   const h=this.world.castRay(new R.Ray({x,y:top,z},down),depth,false)
   return h?top-h.timeOfImpact:-Infinity
 }
 kind(p:XZ){
   if(this.data.isWet(p.x,p.z))return 'water'
   if(p.x>640&&p.x<783&&p.z>546&&p.z<560)return 'paved'
   const roads=this.data.roads!,cost=roads.cost[roads.cell(p.x,p.z)]&63
   return cost>0&&cost<48?'paved':'grass'
 }
 clear(a:P,b:P,r=0){
   const v={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z}
   if(v.x*v.x+v.y*v.y+v.z*v.z<1e-7)return true
   if(r)return !this.world.castShape(a,noRot,v,new R.Ball(r),0,1,true)
   return !this.world.castRay(new R.Ray(a,v),1,true)
 }
 safe(p:P,h=1.6,r=.235){
   return !this.world.intersectionWithShape({x:p.x,y:p.y+h/2+.04,z:p.z},noRot,new R.Capsule(h/2-r-.02,r))
 }
 slide(p:P,dx:number,dz:number,height:number,grounded:boolean,r=.235){
   const lift=grounded?.268:.048
   const half=(height-lift)/2
   const shape=new R.Capsule(Math.max(.02,half-r),r)
   for(let i=0;i<3&&dx*dx+dz*dz>1e-10;i++){
     const q={x:p.x,y:p.y+lift+half,z:p.z}
     const hit=this.world.castShape(q,noRot,{x:dx,y:0,z:dz},shape,.004,1,false)
     const t=hit?clamp(hit.time_of_impact):1
     p.x+=dx*t;p.z+=dz*t
     if(!hit)return
     const n=hit.normal1,l=n.x*n.x+n.z*n.z
     if(l<.005)break
     const into=(n.x*dx+n.z*dz)/l
     dx=(dx-into*n.x)*(1-t);dz=(dz-into*n.z)*(1-t)
   }
 }
}

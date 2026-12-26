// SPDX-License-Identifier: MIT
import * as T from 'three'

// Cues belong to this export. A white wall, sign, or unlit mast should
// never acquire a light just because its material has the same colour.
export type Source='road'|'promenade'|'lantern'|'entry'|'arcade'
export type StreetLamp={x:number;y:number;z:number;source:Source;ref:string;role:number}
type Sink=(light:StreetLamp)=>void

// WL44 uses a 293 × 580 mm LED with the bottom face ordered 0,2,1 /
// 0,3,2. Only the first triangle spans the diagonal on its first edge.
// Testing in the packed coordinates also works across a chunk/page seam.
export function roadLamps(p:Int16Array,c:Uint8Array,x:number,y:number,z:number,step:number,
                           ref:string,start:number,emit:Sink){
  const s=step*step
  for(let i=0,j=0;j<c.length;i+=9,j+=12){
    if(c[j+3]!==30||c[j]!==243||c[j+1]!==241||c[j+2]!==232)continue
    // Eight lenses cross the sloping apron blend. Their two diagonal
    // endpoints differ by up to 104 mm. Measure plan dimensions and
    // interpolate the actual underside instead of assuming it is level.
    if(Math.max(Math.abs(p[i+1]-p[i+4]),Math.abs(p[i+1]-p[i+7]))*step>.13)continue
    const ax=p[i+3]-p[i],az=p[i+5]-p[i+2],bx=p[i+6]-p[i],bz=p[i+8]-p[i+2]
    const diag=(ax*ax+az*az)*s,width=(bx*bx+bz*bz)*s,down=(ax*bz-az*bx)*s
    if(diag<.406||diag>.438||width<.079||width>.093||down<.162||down>.178)continue
    const dx=bx-ax,dz=bz-az
    const role=(2+dx/Math.hypot(dx,dz))*(dz<0?-1:1)
    emit({x:x+(p[i]+ax*.5)*step,y:y+(p[i+1]+p[i+4])*.5*step,z:z+(p[i+2]+az*.5)*step,
      source:'road',role,ref:ref+':'+(start+i/9)})
  }
}

const diffuser=new T.Color(0xf7efd6).multiplyScalar(.81)
const near=(a:number,b:number)=>Math.abs(a-b)<.006

// Recover extents from emitter faces, before the view partitions the mesh.
// There is no list of world coordinates. The outdoor street furniture is
// a separate adaptation; its four heads are not part of the arena GLB.
export function modelLamps(root:T.Object3D,emit:Sink){
  root.updateWorldMatrix(true,true)
  const point=new T.Vector3(),size=new T.Vector3()
  root.traverse(o=>{
    if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh)return
    const promenade=o.name==='NQ · promenade'
    const plaza=o.parent?.name==='plaza'&&o.material.name==='gym-warm'
    const foyer=o.parent?.name==='foyer'&&o.material.name==='gym-led'
    const east=o.name==='eastapproach_0_diffuser'&&o.material.name==='eastapproach_diffuser'
    if(!promenade&&!plaza&&!foyer&&!east)return
    const g=o.geometry as T.BufferGeometry,p=g.getAttribute('position'),c=g.getAttribute('color')
    const index=g.index,count=index?.count??p.count
    const groups:{box:T.Box3;face:number}[]=[]
    for(let i=0;i<count;i+=3){
      const a=index?index.getX(i):i
      if(promenade&&(!c||!near(c.getX(a),diffuser.r)||!near(c.getY(a),diffuser.g)||!near(c.getZ(a),diffuser.b)))continue
      const b=index?index.getX(i+1):i+1,d=index?index.getX(i+2):i+2
      const box=new T.Box3()
      for(const j of [a,b,d])box.expandByPoint(point.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld))
      if(promenade&&box.max.y-box.min.y>.005)continue
      // Faces may have split vertices at a normal seam. Join only
      // touching bounds, leaving the sign strips below the shades out.
      for(let j=groups.length-1;j>=0;j--)if(groups[j].box.intersectsBox(box)){
        box.union(groups[j].box);groups.splice(j,1)
      }
      groups.push({box,face:i/3})
    }
    for(const {box,face} of groups){
      box.getSize(size)
      const w=Math.min(size.x,size.z),h=Math.max(size.x,size.z)
      if(east){
        // The east-arm lenses are 190 x 440 mm. The sign's five camera
        // strobes use a different batch and must never illuminate the road.
        if(!near(w,.19)||!near(h,.44))continue
        box.getCenter(point)
        emit({x:point.x,y:box.min.y,z:point.z,source:'road',role:point.z<481?2:-2,
          ref:'eastapproach.glb#'+o.name+':'+face})
        continue
      }
      let source:Source
      if(promenade&&near(w,.357)&&near(h,.735))source='promenade'
      else if(plaza&&near(w,.306)&&near(h,.306)&&near(size.y,.38))source='lantern'
      else if(foyer&&near(w,.123)&&near(h,.35)&&near(size.y,.206))source='entry'
      else if(foyer&&near(w,.28)&&near(h,2.34)&&near(size.y,.021))source='arcade'
      else continue
      box.getCenter(point)
      const role=promenade?2:plaza?4:source==='entry'?5:size.x>size.z?6:7
      emit({x:point.x,y:plaza?point.y:box.min.y,z:point.z,source,role,
        ref:(promenade?'grounds':'arena.glb#'+o.parent!.name)+'/'+o.name+':'+face})
    }
  })
}

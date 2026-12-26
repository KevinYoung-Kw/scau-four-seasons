// SPDX-License-Identifier: MIT
import * as T from 'three'

function corner(out:T.Vector4,p:T.BufferAttribute|T.InterleavedBufferAttribute,i:number,clip:T.Matrix4){
  out.set(p.getX(i),p.getY(i),p.getZ(i),1).applyMatrix4(clip)
}

// mirrored() clamps the wave offset to .12 * (.26 + .48 * closeUp).
// LOD <= 3.25 can touch mip 4. Reserve two of its texels for trilinear
// filtering, the mip footprint and the four-pixel border, then convert
// UV to NDC. Small render targets naturally keep the whole axis.
function padding(texel:number,waves:number){
  return 2*(waves+2/Math.max(1,Math.floor(1/(16*texel))))
}

/** A lake at the edge of the screen may sample only a sliver of its
 * reflected view. Narrow the culling planes for that pass alone. Leave
 * the actual camera, render target, mip chain and shadow maps intact. */
export class WaterFootprint{
  private clip=new T.Matrix4()
  private crop=new T.Matrix4()
  private frustum=new T.Frustum()
  private box=new T.Box3()
  private a=new T.Vector4()
  private b=new T.Vector4()
  private c=new T.Vector4()
  private points=[new T.Vector3(),new T.Vector3(),new T.Vector3()]
  private narrow=false
  private reset=()=>{this.narrow=false}

  /** An oblique shoreline's box can still touch the viewport long after
   * its last triangle has left. Reject only complete separating planes
   * with a world-space margin for the GPU's float transforms. */
  inView(frustum:T.Frustum,geometry:T.BufferGeometry){
    const [a,b,c]=this.points,p=geometry.attributes.position
    triangle:for(let i=0;i<p.count;i+=3){
      a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2)
      for(const plane of frustum.planes){
        if(plane.distanceToPoint(a)<-.02&&plane.distanceToPoint(b)<-.02&&plane.distanceToPoint(c)<-.02)continue triangle
      }
      return true
    }
    return false
  }

  prepare(camera:T.PerspectiveCamera,geometry:T.BufferGeometry,texel:T.Vector2){
    this.narrow=false
    const clip=this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    // basinShape stores non-indexed world positions. The oblique water
    // clipping plane changes Z only, so XY/W matches the sampler exactly.
    const {a,b,c}=this,p=geometry.attributes.position
    let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity
    for(let i=0;i<p.count;i+=3){
      corner(a,p,i,clip);corner(b,p,i+1,clip);corner(c,p,i+2,clip)
      if((a.x<-a.w&&b.x<-b.w&&c.x<-c.w)||(a.x>a.w&&b.x>b.w&&c.x>c.w)||
         (a.y<-a.w&&b.y<-b.w&&c.y<-c.w)||(a.y>a.w&&b.y>b.w&&c.y>c.w))continue
      // Vertex extrema bound a projected triangle only in front of the
      // eye. At a crossing, keep the full view rather than dividing by W.
      if(Math.min(a.w,b.w,c.w)<.05)return this.reset
      const ax=a.x/a.w,bx=b.x/b.w,cx=c.x/c.w,ay=a.y/a.w,by=b.y/b.w,cy=c.y/c.w
      left=Math.min(left,ax,bx,cx);bottom=Math.min(bottom,ay,by,cy)
      right=Math.max(right,ax,bx,cx);top=Math.max(top,ay,by,cy)
    }
    if(!(right>=left&&top>=bottom&&texel.x>0&&texel.y>0))return this.reset
    // Flat receivers vary by < .025 m. Keep extra room at the 3 m
    // close-up threshold when measuring from the reflected camera.
    const waves=geometry.boundingBox&&geometry.boundingBox.distanceToPoint(camera.position)>3.1?.032:.09
    const dx=padding(texel.x,waves),dy=padding(texel.y,waves)
    left=Math.max(-1,left-dx);bottom=Math.max(-1,bottom-dy)
    right=Math.min(1,right+dx);top=Math.min(1,top+dy)
    if(!(right>left&&top>bottom)||left===-1&&bottom===-1&&right===1&&top===1)return this.reset
    const w=right-left,h=top-bottom
    this.crop.set(2/w,0,0,-(left+right)/w,0,2/h,0,-(bottom+top)/h,0,0,1,0,0,0,0,1).multiply(clip)
    this.frustum.setFromProjectionMatrix(this.crop)
    this.narrow=true
    return this.reset
  }

  include(o:T.Object3D){
    // Only installed static site leaves have known bounds. Keep animated
    // rigs, unknown geometry and parents with independent child tiers.
    if(!this.narrow||o.children.length||!o.frustumCulled||!(o.userData.siteZone??o.parent?.userData.siteZone)||
       !(o instanceof T.Mesh)||o instanceof T.SkinnedMesh||o.morphTargetInfluences||
       !(o.material instanceof T.MeshStandardMaterial)||o.material.displacementMap)return true
    const bounds=o instanceof T.InstancedMesh?o.boundingBox:o.geometry.boundingBox
    // Instance bounds cover all original placements, including parked
    // ones. Allow for the small wind displacement on planted façades.
    return !bounds||this.frustum.intersectsBox(this.box.copy(bounds).applyMatrix4(o.matrixWorld).expandByScalar(.5))
  }
}

// SPDX-License-Identifier: MIT
import {Group,Mesh,SkinnedMesh,type Object3D,type Material,type Vector3} from 'three'
import {clamp} from '../kernel/math'
import type {Vec} from '../content/schema'

type Point=Pick<Vector3,'x'|'y'|'z'>
const smooth=(p:number)=>{const t=clamp(p);return t*t*(3-2*t)}

/** Distance to the part of the eye-to-target segment level with a standing
 * body. Include the ends of the vertical capsule, so a raised camera can
 * see over the crowd. The target's own space is never screened. */
function overlap(eye:Point,actor:Point,top:number,x:number,y:number,z:number,r:number){
  const dx=x-eye.x,dz=z-eye.z,dy=y-eye.y,h=dx*dx+dz*dz,d=h+dy*dy
  if(d<.01)return 0
  const ax=actor.x-eye.x,az=actor.z-eye.z,along=ax*dx+az*dz
  const low=actor.y+.19-eye.y,high=actor.y+top-.16-eye.y
  let t=clamp(along/Math.max(.00001,h))
  if(dy*t<low)t=clamp((along+low*dy)/d)
  else if(dy*t>high)t=clamp((along+high*dy)/d)
  const gap=dy*t-clamp(dy*t,low,high)
  const lateral=Math.hypot(dx*t-ax,dz*t-az,gap)
  return smooth((r-lateral)/.265)*smooth(((1-t)*Math.sqrt(d)-.18)/.55)
}

export function obstruction(eye:Point,body:Point,height:number,hero:Vec,first:boolean,ball?:Vec,low=false){
  const dx=body.x-eye.x,dz=body.z-eye.z,dy=eye.y-body.y
  // When the camera is inside a shoulder, the whole head can fill the screen.
  const near=smooth((.72-Math.hypot(dx,dz,dy-clamp(dy,.15,height-.10)))/.39)
  if(first||near===1)return near
  const [x,y,z]=hero
  const torso=overlap(eye,body,height,x,y+(low?.75:1.32),z,.49)
  const legs=overlap(eye,body,height,x,y+.42,z,.43)
  // Keep the silhouette of a defender playing the ball. Only unrelated
  // foreground traffic should recede when the ball is further away.
  let cover=0
  if(ball&&Math.hypot(ball[0]-body.x,ball[2]-body.z)>1.12){
    cover=overlap(eye,body,height,ball[0],ball[1],ball[2],.48)
  }
  return Math.max(near,.97*torso,.82*legs,.72*cover)
}

// Every layer (shirt, skin and hair) uses the same stationary pattern.
// Ordinary transparency would expose the inside of a head or a shirt.
const mask=`
  #include <clipping_planes_fragment>
  vec2 wsPixel=floor(gl_FragCoord.xy);
  if(fract(52.98294*fract(dot(wsPixel,vec2(.06711056,.00583715)))) < screenCover) discard;
`
type Copy={layers:Map<number,Material>;version:number}
class Screen{
  cover={value:0}
  prepared=false
  constructor(readonly identity:string){}
  last=-Infinity
  copies=new Map<Material,Copy>()
  private invalidate=({target}:{target:Material})=>this.drop(target)
  private drop(src:Material){
    src.removeEventListener('dispose',this.invalidate)
    const copy=this.copies.get(src)
    if(copy)for(const material of copy.layers.values())material.dispose()
    this.copies.delete(src)
  }
  // Three polls only the last program compiled per material. A resident
  // can wear the very same fabric on a rigid accessory and a skinned layer.
  layers(mesh:Mesh){
    const kind=(mesh instanceof SkinnedMesh?1:0)+(mesh.geometry.morphAttributes.position?2:0)
    const src=mesh.material
    return Array.isArray(src)?src.map(m=>this.variant(m,kind)):this.variant(src,kind)
  }
  private variant(src:Material,kind:number){
    let copy=this.copies.get(src)
    if(copy?.version!==src.version){
      if(copy)this.drop(src)
      this.copies.set(src,copy={layers:new Map(),version:src.version})
      src.addEventListener('dispose',this.invalidate)
    }
    const old=copy.layers.get(kind)
    if(old)return old
    const variant=src.clone(),key=src.customProgramCacheKey()
    variant.customProgramCacheKey=()=>key+':screen-cover'
    const tailor=src.onBeforeCompile
    variant.onBeforeCompile=(shader,renderer)=>{
      tailor.call(src,shader,renderer)
      shader.uniforms.screenCover=this.cover
      shader.fragmentShader='uniform float screenCover;\n'+shader.fragmentShader
        .replace('#include <clipping_planes_fragment>',mask)
    }
    copy.layers.set(kind,variant)
    return variant
  }
  // Compile only the layers a turn could expose. Three's compile pass
  // visits hidden children too, so give it detached, childless meshes.
  // Geometry, textures and the actual masking materials are shared.
  warm(root:Object3D,compile:(objects:Group)=>void){
    const group=new Group()
    root.traverseVisible(o=>{
      if(!(o instanceof Mesh)||'isInstancedMesh'in o||'isBatchedMesh'in o)return
      const material=this.layers(o)
      group.add(o instanceof SkinnedMesh?new SkinnedMesh(o.geometry,material):new Mesh(o.geometry,material))
    })
    if(group.children.length)compile(group)
  }
  dispose(){
    for(const src of this.copies.keys())this.drop(src)
  }
}

/** A view-only pass. Never modify an actor, its shared materials, collision
 * filter, shadow depth material or the camera path. The pool can swap bodies
 * on the next tick. Restore the original meshes even on a failed draw. */
export class Sightlines{
  private screens=new Map<Object3D,Screen>()
  private restore=new Map<Mesh,Material|Material[]>()
  private time=0
  private hidden:Object3D[]=[]
  private active=new Set<Object3D>()
  private warm?:(objects:Group)=>void
  private nearby?:Object3D
  private candidate?:Object3D
  private distance2=0
  begin(dt:number,warm?:(objects:Group)=>void){
    this.warm=warm
    this.candidate=undefined
    this.distance2=6*6
    this.active.clear()
    this.time+=dt
  }
  apply(root:Object3D,eye:Point,hero:Vec,first:boolean,dt:number,ball?:Vec,low=false){
    if(!root.visible)return
    if(this.warm){
      // Keep one nearby body ready for the next camera turn. A 20% bias
      // avoids alternating between two walkers at similar distances.
      const p=root.position,x=p.x-hero[0],y=p.y-hero[1],z=p.z-hero[2]
      const d2=(x*x+y*y+z*z)*(root===this.nearby ? .64 : 1)
      if(d2<this.distance2){this.candidate=root;this.distance2=d2}
    }
    const top=root.userData.stature?root.userData.stature*.01:root.scale.y*1.76
    const target=obstruction(eye,root.position,top,hero,first,ball,low)
    let screen=this.screens.get(root)
    if(screen&&screen.identity!==root.name){
      this.release(root,screen)
      screen=undefined
    }
    if(!screen&&!target)return
    if(!screen)this.screens.set(root,screen=new Screen(root.name))
    this.active.add(root)
    const prev=screen.cover.value
    // Fade out fast enough for a runner cutting in. Ease back more slowly.
    const elapsed=dt>0?dt:0
    const mix=this.time-screen.last>.3||target===1?1:
      1-Math.exp(-(target>prev?36:15)*elapsed)
    screen.cover.value=prev+mix*(target-prev)
    if(screen.cover.value<.012){
      screen.cover.value=0
      return
    }
    this.mask(root,screen)
  }
  /** Prepare only passengers already fitted for the opening view. Their
   * first fade can happen when driving away, long after the first draw. */
  prepareHorizon(root:Object3D,compile:(objects:Group)=>void){
    if(!root.visible)return
    let screen=this.screens.get(root)
    if(screen?.prepared)return
    if(!screen)this.screens.set(root,screen=new Screen(root.name))
    try{
      if(!screen.copies.size)screen.warm(root,compile)
      screen.prepared=screen.copies.size>0
    }catch{this.release(root,screen)}
  }
  /** Distance transition uses the same pixel mask for a body, its glass
   * and its occupants. No ghost limbs or blending through the chassis. */
  horizon(root:Object3D,distance:number,range:number){
    if(!root.visible)return
    let screen=this.screens.get(root)
    if(screen&&screen.identity!==root.name){this.release(root,screen);screen=undefined}
    if(distance<=range-32){
      // Keep the program alive only while this same rider is mounted.
      if(screen?.prepared){this.active.add(root);screen.last=this.time}
      return
    }
    if(!screen)this.screens.set(root,screen=new Screen(root.name))
    this.active.add(root)
    screen.cover.value=smooth((distance-(range-32))/28)
    this.mask(root,screen)
  }
  private mask(root:Object3D,screen:Screen){
    screen.last=this.time
    if(screen.cover.value>.995){
      root.visible=false
      this.hidden.push(root)
      return
    }
    root.traverseVisible(o=>{
      if(!(o instanceof Mesh))return
      this.restore.set(o,o.material)
      o.material=screen.layers(o)
    })
  }
  end(){
    for(const [mesh,original] of this.restore)mesh.material=original
    this.restore.clear()
    for(const root of this.hidden)root.visible=true
    this.hidden.length=0
    const next=this.candidate,warm=this.warm
    this.warm=this.candidate=undefined
    if(next&&warm&&next!==this.nearby){
      let screen=this.screens.get(next)
      if(!screen)this.screens.set(next,screen=new Screen(next.name))
      // A visible mask has already compiled its variants on this draw.
      if(!screen.copies.size){
        try{screen.warm(next,warm)}
        catch{screen.dispose()} // The normal draw can still prepare the mask.
      }
    }
    this.nearby=next
    for(const [root,screen] of this.screens){
      if(root!==next&&(!this.active.has(root)||this.time-screen.last>4))this.release(root,screen)
    }
    this.active.clear()
  }
  private release(root:Object3D,screen:Screen){
    if(root===this.nearby)this.nearby=undefined
    screen.dispose();this.screens.delete(root)
  }
  dispose(){
    this.warm=this.candidate=undefined
    this.end()
    for(const screen of this.screens.values())screen.dispose()
    this.screens.clear()
  }
}

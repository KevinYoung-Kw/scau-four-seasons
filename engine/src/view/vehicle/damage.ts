// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Entity} from '../../content/schema'
import type {Vehicle} from '../../kernel/protocol'

// The same twelve samples drive all LODs. Do the work after steering,
// doors and suspension, in the chassis frame. Never rewrite a shared GLB.
const declarations=`
uniform mat4 wsBody;
uniform vec3 wsHalf;
varying vec2 wsCrush;
#ifdef USE_INSTANCING
  attribute vec3 wsFront,wsRear,wsLeft,wsRight;
#else
  uniform vec3 wsFront,wsRear,wsLeft,wsRight;
#endif
float wsBand(vec3 cells,float t){
  return mix(cells.y,t<0.0?cells.x:cells.z,smoothstep(0.0,1.0,abs(t)));
}
`
const warp=`
wsCrush=vec2(0.0);
if(dot(wsFront+wsRear+wsLeft+wsRight,vec3(1.0))>0.0){
  #ifdef USE_INSTANCING
    mat4 wsPart=wsBody;
  #else
    mat4 wsPart=wsBody*modelMatrix;
  #endif
  vec3 wsPoint=(wsPart*vec4(transformed,1.0)).xyz;
  #ifdef WS_AXLE
    wsPoint=wsPart[3].xyz;
  #endif
  vec3 q=wsPoint/wsHalf;
  float endLoad=wsBand(q.z<0.0?wsFront:wsRear,q.x);
  float sideLoad=wsBand(q.x<0.0?wsLeft:wsRight,-q.z);
  float nose=endLoad*smoothstep(.29,1.05,abs(q.z));
  float flank=sideLoad*smoothstep(.27,1.07,abs(q.x));
  float stroke=min(.64,wsHalf.z*.265);
  float inset=min(.29,wsHalf.x*.34);
  vec3 bend=vec3(-sign(q.x)*flank*inset,0.0,-sign(q.z)*nose*stroke);
  #ifdef WS_AXLE
    bend*=.65;
  #else
    float fold=sin(15.0*wsPoint.z+2.3*abs(q.x)+1.8*q.y);
    float crease=sin(21.0*wsPoint.x+5.0*q.z+3.1*q.y);
    float crushed=max(nose,flank);
    float panel=smoothstep(-.86,-.13,q.y)*(1.0-.75*smoothstep(.3,1.0,q.y));
    bend.y+=panel*(nose*stroke*(.23+.12*fold)+flank*inset*.18*crease);
    bend.x+=nose*stroke*.035*crease*panel;
    bend.z+=flank*inset*.11*fold*panel;
    wsCrush=vec2(crushed,fold*.55+crease*.45);
  #endif
  transformed+=transpose(mat3(wsPart))*bend;
}
`
const abrasion=`
if(wsCrush.x>.025){
  float scar=smoothstep(.12,.86,wsCrush.x);
  float ridge=smoothstep(.62,.94,abs(wsCrush.y));
  diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.43+vec3(.045,.047,.049),scar);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.434,.45),ridge*scar*.78);
  #ifdef WS_LENS
    diffuseColor.rgb*=1.0-.88*scar;
  #endif
}
`
const normals=`
vec3 wsFace=cross(dFdx(vViewPosition),dFdy(vViewPosition));
if(wsCrush.x>.05&&dot(wsFace,wsFace)>1.e-14){
  wsFace=normalize(wsFace);
  normal=normalize(mix(normal,wsFace*sign(dot(normal,wsFace)),.74*smoothstep(.05,.62,wsCrush.x)));
}
`
const keys=['wsFront','wsRear','wsLeft','wsRight']
function uniforms(e:Entity){
  const size=e.body!.shape==='box'?e.body!.size:[1,1,1]
  const half=new T.Vector3(size[0]/2,size[1]/2,size[2]/2)
  const offset=new T.Vector3().fromArray(e.view?.offset??[0,0,0])
  const body=new T.Matrix4()
  const cells=keys.map(()=>new T.Vector3())
  return {half,offset,body,cells}
}
type Parameters=ReturnType<typeof uniforms>
function localMaterial(m:T.Material){
  const copy=m.clone()
  copy.onBeforeCompile=m.onBeforeCompile
  copy.onBeforeRender=m.onBeforeRender
  copy.customProgramCacheKey=m.customProgramCacheKey
  return copy
}
function bind(m:T.Material,name:string,u:Parameters){
  if(!(m instanceof T.MeshStandardMaterial||m instanceof T.MeshPhongMaterial||m instanceof T.MeshBasicMaterial))return
  const compile=m.onBeforeCompile,key=m.customProgramCacheKey()
  const axle=/wheel|caliper|^hub\.|^swivel\.|^tyre/i.test(name)
  const lens=/lamp|optic|signal|^brake$|^stop$|^vehicleStop/i.test(name)
  m.customProgramCacheKey=()=>key+'|ws-dent-1'+(axle?'a':lens?'l':'')
  m.onBeforeCompile=function(s,r){
    compile.call(this,s,r)
    s.uniforms.wsBody={value:u.body}
    s.uniforms.wsHalf={value:u.half}
    keys.forEach((k,i)=>s.uniforms[k]={value:u.cells[i]})
    s.vertexShader=(axle?'#define WS_AXLE\n':'')+declarations+s.vertexShader
      .replace('#include <project_vertex>',warp+'\n#include <project_vertex>')
    s.fragmentShader=(lens?'#define WS_LENS\n':'')+'varying vec2 wsCrush;\n'+s.fragmentShader
      .replace('#include <color_fragment>','#include <color_fragment>\n'+abrasion)
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+normals)
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n'+
        (lens?'totalEmissiveRadiance*=1.0-smoothstep(.12,.63,wsCrush.x);':''))
  }
}

/** Capture only the original meshes. Rig setup adds labels and instruments
 * and may replace lamp materials with private animated instances. */
export function damageBinding(root:T.Object3D,e:Entity,setup:()=>void){
  const u=uniforms(e),nodes=new Map<T.Mesh,T.Material|T.Material[]>()
  root.traverse(n=>{if(n instanceof T.Mesh)nodes.set(n,n.material)})
  setup()
  for(const [node,source] of nodes){
    const apply=(m:T.Material)=>{
      const copy=m===source||Array.isArray(source)&&source.includes(m)?localMaterial(m):m
      bind(copy,node.name,u)
      return copy
    }
    node.material=Array.isArray(node.material)?node.material.map(apply):apply(node.material)
  }
  let previous:number[]|undefined
  const origin=new T.Vector3()
  return (v:Vehicle)=>{
    const d=v.damage
    if(previous!==d){
      for(let i=0;i<4;i++){
        if(d)u.cells[i].fromArray(d,3*i).multiplyScalar(1/255)
        else u.cells[i].setScalar(0)
      }
      previous=d
    }
    if(d){
      // The rendered root includes the art offset from the physics centre.
      u.body.makeRotationFromQuaternion(root.quaternion).transpose()
      u.body.setPosition(origin.copy(root.position).negate().applyMatrix4(u.body).add(u.offset))
    }
  }
}

// Distant parked vehicles still share a draw call. The geometry wrapper
// belongs to this batch, never to a vehicle template.
export function parkedDamage(e:Entity,node:T.Mesh,capacity:number){
  const u=uniforms(e)
  u.body.copy(node.matrixWorld)
  u.body.setPosition(new T.Vector3().setFromMatrixPosition(u.body).add(u.offset))
  const prepare=(m:T.Material)=>{
    const copy=localMaterial(m)
    bind(copy,node.name,u)
    return copy
  }
  const material=Array.isArray(node.material)?node.material.map(prepare):prepare(node.material)
  const buffers=keys.map(k=>{
    const a=new T.InstancedBufferAttribute(new Uint8Array(capacity*3),3,true)
    a.setUsage(T.DynamicDrawUsage)
    node.geometry.setAttribute(k,a)
    return a
  })
  return {material,buffers}
}

// SPDX-License-Identifier: MIT
import * as T from 'three'
import {glassPrograms} from './glassPrograms'
import {gardenOf} from '../grounds/groveLight'
import {canopyRadii,plateEdges} from './plates'
import type {Sky} from '../sky'
import {planarReflection,reflectionPose,type ReflectionOptions} from '../reflection'

// The legacy Blender export merged quartz, enamel, champagne cladding,
// dark frames and both kinds of tinted glazing into wall/metal draws. This
// palette is local to that export, linear vertex colours, not screen sRGB.
const finish=new Map<number,number>([
  [0x0e191e,1],[0x1a2930,1], // grey glazing A/B
  [0xb8a688,2],[0x6d5b45,2],[0xd0c2a6,2], // three champagne finishes
  [0xbab7aa,3],[0xceccc0,3],[0x7d7a6d,3], // quartz, enamel, concrete
  [0x959085,4], // cut granite
  [0x555551,5],[0x2f3334,6],[0x797d80,6] // standing seams and balustrade steel
])
export function facadeFinish(g:T.BufferGeometry){
  const c=g.getAttribute('color'),role=new Uint8Array(c.count)
  for(let i=0;i<c.count;i++){
    const rgb=(Math.round(c.getX(i)*255)<<16)+(Math.round(c.getY(i)*255)<<8)+Math.round(c.getZ(i)*255)
    role[i]=finish.get(rgb)??0
  }
  return new T.BufferAttribute(role,1)
}

// Fit the actual north curtain wall rather than pretending it is axis-aligned.
// The training wing and the returns are separate planes.
export function glazingPlane(mesh:T.Mesh,role:T.BufferAttribute){
  const g=mesh.geometry,p=g.getAttribute('position'),normal=g.getAttribute('normal')
  const v=new T.Vector3(),mid=new T.Vector3()
  let n=0,xx=0,xz=0
  for(let i=0;i<p.count;i++){
    if(role.getX(i)!==1||normal.getZ(i)>-.98)continue
    v.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld)
    if(v.z<510||v.z>513)continue
    mid.add(v);xx+=v.x*v.x;xz+=v.x*v.z;n++
  }
  if(n<3)return
  mid.multiplyScalar(1/n)
  const width=xx-n*mid.x*mid.x
  if(width<1)return
  const tilt=(xz-n*mid.x*mid.z)/width
  const axis=new T.Vector3(tilt,0,-1).normalize()
  return {height:axis.dot(mid),normal:axis}
}

/** The scene camera culls what is behind the viewer. The glass still sees
 * that geometry. Keep the source index buffers for just the canopy, arcade
 * and street furniture; all vertex attributes stay shared. */
export function indirectGeometry(group:T.Object3D,arcade=false){
  group.traverse(o=>{
    if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh||!o.geometry.index||
      o.geometry.index.count<4500||o.material.name==='gym-metal')return
    const g=o.geometry as T.BufferGeometry
    let original=g
    if(arcade){
      // Only the entrance arcade and columns in front of the curtain wall
      // can appear here. Do not submit the far wings or upper roof details.
      const p=g.getAttribute('position'),index=g.index!,kept:number[]=[]
      const include=new Uint8Array(p.count),v=new T.Vector3()
      for(let i=0;i<p.count;i++){
        v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld)
        include[i]=+(v.y<8&&v.z<513&&v.x>97&&v.x<201)
      }
      for(let i=0;i<index.count;i+=3){
        const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
        if(include[a]||include[b]||include[c])kept.push(a,b,c)
      }
      original=new T.BufferGeometry()
      for(const [key,a] of Object.entries(g.attributes))original.setAttribute(key,a)
      original.setIndex(kept)
    }
    reflectionPose(o,()=>{
      const culled=o.geometry
      o.geometry=original
      return ()=>{o.geometry=culled}
    })
  })
}

const glass=/* glsl */`
varying vec3 facadePoint;
uniform sampler2D mineral;
uniform vec3 localSky;
uniform float daylight;
vec3 environmentTint(vec3 ray){
  float a=clamp(.42+ray.y*2.6,0.,1.);
  vec3 sky=mix(localSky,vec3(.28,.56,.84)*daylight,smoothstep(.06,.7,ray.y));
  vec3 ground=vec3(.195,.208,.182)*daylight+vec3(.012,.022,.038);
  return mix(ground,sky,a);
}
float joint(float t,float size){
  float px=max(fwidth(t)*.6,.0001);
  float d=.5-abs(fract(t)-.5);
  return (1.-smoothstep(size-px,size+px,d))*min(1.,size/px);
}
`

const surface=/* glsl */`
varying float panelKind;
varying vec4 sheet;
uniform sampler2D reflectionMap;
uniform mat4 reflectionProjection;
uniform vec2 reflectionTexel;
uniform float reflectionEnabled,glazeWeight;
uniform vec4 frontPlane;
uniform vec3 upperSky,groveZ;
uniform sampler2D groveMask;
float treeMask(vec3 p,vec3 ray,float z,float row){
  vec2 at=p.xy+ray.xy*(p.z-z)/max(.08,-ray.z);
  vec2 mapUV=vec2((at.x-78.)/128.,(row+1.-clamp(at.y*.0625,0.,1.))/3.);
  float valid=smoothstep(.04,.36,at.y)*(1.-smoothstep(13.,16.,at.y));
  return textureLod(groveMask,mapUV,.86).a*valid*step(.08,-ray.z);
}

// Filter a narrow reveal in metres. Limit its area when the projected
// seam is subpixel and avoid fwidth(abs(...)) at the shared fold itself.
float reveal(float d,float halfWidth,float pixel){
  return clamp(.5+.5*(halfWidth-d)/pixel,0.,min(1.,halfWidth/pixel));
}
vec3 horizon(vec3 ray){
  vec3 sky=mix(localSky,upperSky,smoothstep(.025,.83,ray.y));
  vec3 yard=vec3(.162,.183,.15)*daylight+vec3(.01,.016,.026);
  return mix(yard,sky,smoothstep(-.19,.28,ray.y));
}
vec3 facadeLight(vec3 albedo,vec3 base,vec3 n){
  vec3 p=facadePoint,v=normalize(cameraPosition-p);
  vec3 ray=reflect(-v,n);
  float edge=pow(1.-clamp(dot(n,v),0.,1.),4.);
  vec2 uv=abs(n.y)>.82?p.xz:vec2(abs(n.z)>.6?p.x:p.z,p.y);
  vec3 grain=texture2D(mineral,uv*.093).rgb-.5;
  vec2 pixel=max(.53*fwidth(sheet.xy)*sheet.zw,vec2(.0007));
  vec2 seam=(.5-abs(sheet.xy-.5))*sheet.zw;
  float gallery=step(131.25,p.x)*step(p.x,196.2)*step(p.z,511.95);
  float dressed=smoothstep(.05,.11,sheet.z);
  if(panelKind>.5&&panelKind<1.5){
    // Front glass receives the real reflected arcade. Fallback panels on
    // the returns and low-power devices derive their tint from the same sky.
    float level=smoothstep(-.052,.066,ray.y);
    vec3 below=vec3(.102,.113,.106)*(.08+daylight);
    vec3 echo=mix(below,horizon(ray),.31+.69*level);
    if((reflectionEnabled<.5||glazeWeight<.999)&&groveZ.x>0.&&n.z<-.82){
      float nearShade=treeMask(p,ray,groveZ.x,0.);
      float farShade=max(treeMask(p,ray,groveZ.y,1.),treeMask(p,ray,groveZ.z,2.));
      vec3 foliage=vec3(.039,.087,.064)*(.15+.85*daylight);
      echo=mix(echo,foliage,max(farShade*.76,nearShade*.93));
    }
    float gasket=(1.-smoothstep(.0,.125,seam.x))*dressed;
    if(reflectionEnabled>.5&&abs(dot(frontPlane.xyz,p)-frontPlane.w)<.045){
      vec4 proj=reflectionProjection*vec4(p,1.);
      vec2 bend=(sheet.xy-.5)*vec2(1.1,.49)*gasket+grain.xy*.47;
      vec2 sampleUV=proj.xy/max(proj.w,.0001)+bend*reflectionTexel;
      vec3 detail=textureLod(reflectionMap,sampleUV,.67+.28*gasket).rgb;
      echo=mix(echo,detail,glazeWeight);
    }
    float lintel=(1.-.43*smoothstep(2.65,5.3,p.y))*
      (1.-.34*gallery*exp(-max(0.,abs(p.y-4.855)-.365)*3.));
    float sill=.45+.55*smoothstep(.07,.67,p.y);
    vec3 tone=albedo*(.22+.64*daylight)+vec3(.008,.012,.016);
    vec3 sheen=echo*vec3(.54,.79,.92);
    vec3 value=mix(base*.64+tone*.23,sheen,.235+.29*edge);
    return value*lintel*sill*(1.-.42*gasket);
  }
  if(panelKind>1.5&&panelKind<2.5){
    // Anodised folds. The reveal, brushed grain, soft return light and
    // convex lip follow the actual sheet, including its inclined joints.
    float brushed=texture2D(mineral,uv*vec2(.53,.006)).r-.5;
    float grainLong=texture2D(mineral,uv*vec2(.084,.004)).g-.5;
    float valley=exp(-sheet.x*sheet.z*2.05)*dressed;
    float crest=(1.-sheet.x)*sheet.z;
    float crown=exp(-crest*5.)*dressed;
    float lip=reveal(crest,.022,pixel.x)*dressed;
    float jointShadow=max(reveal(seam.y,.009,pixel.y),reveal(seam.x,.007,pixel.x));
    float rolled=reveal(abs(seam.y-.023),.01,pixel.y);
    float soffit=exp(-abs(p.y-6.92)*1.5);
    float top=smoothstep(6.9,23.7,p.y);
    float shadow=(1.-.43*valley-.17*valley*valley)*(1.-.40*soffit);
    shadow*=1.-.39*gallery*exp(-max(0.,abs(p.y-16.875)-.465)*2.45);
    float face=.905+dot(n,vec3(-.285,.18,.133))+.12*top;
    float variation=1.+.145*brushed+.093*grainLong+.051*grain.g;
    vec3 satin=horizon(ray)*albedo*vec3(.96,1.01,1.08);
    vec3 plate=base*vec3(1.054,1.,.922)*face*variation;
    plate+=satin*(.112+.24*edge+.09*top);
    plate*=1.+.116*crown+dressed*(.095*rolled-.39*jointShadow);
    return (plate+satin*(.29*lip+.074*crown))*shadow;
  }
  if(panelKind>4.5){
    // A seam's 27 mm edge returns sky on one side and dark concrete on
    // the other. Beyond its resolved width, use their diffuse average.
    float area=length(cross(dFdx(p),dFdy(p)))*abs(dot(n,v));
    float away=smoothstep(.014,.059,sqrt(area));
    vec3 shade=(vec3(.032,.043,.069)+localSky*vec3(.515,.414,.338))*(.28+.72*daylight);
    float steel=step(5.5,panelKind);
    float wear=mix(.098+.78*away,.61*away,steel);
    vec3 tint=mix(shade,vec3(.233,.253,.268)*(.08+.92*daylight),steel);
    return mix(base,tint,wear);
  }
  if(panelKind>2.5){
    float up=smoothstep(.08,.61,p.y);
    float underside=smoothstep(.4,1.,-n.y);
    float seams=max(joint(uv.x/1.5,.002),joint(uv.y/1.5,.002));
    float seamsOn=max(underside,step(3.5,panelKind));
    float patina=texture2D(mineral,uv*vec2(.107,.016)).b-.5;
    float lintel=1.-.29*exp(-abs(p.y-4.49)*3.);
    // Shadows at the actual face of the upper gallery in the north arcade.
    float topJunction=exp(-abs(p.y-16.41)*2.6)*gallery;
    float post=length(vec2(mod(p.x-132.56+3.875,7.75)-3.875,p.z-504.47));
    float cap=exp(-max(0.,post-.35)*3.)*underside*gallery;
    float weight=(.51+.49*up)*(1.-.32*topJunction)*(1.-.42*cap);
    base*=weight*lintel*(1.-.39*seams*seamsOn)*(.956+.112*grain.b+.095*patina);
    base*=mix(vec3(1.),vec3(.77,.805,.851),underside);
    return base;
  }
  return base*(.98+.081*grain.r)+vec3(.042,.053,.069)*edge*daylight;
}
`

const parasol=/* glsl */`
  // Only the pale enamel of the original steel parasols. The lettering,
  // painted lanes and dark railings in the same object keep their materials.
  vec3 p=facadePoint;
  if(p.z>502.74&&diffuseColor.b>.55){
    vec3 n=normalize((vec4(normal,0.)*viewMatrix).xyz);
    vec3 v=normalize(cameraPosition-p);
    float edge=pow(1.-clamp(dot(v,n),0.,1.),3.);
    float head=smoothstep(8.2,10.9,p.y);
    float brace=exp(-abs(p.y-9.5)*2.8);
    float socket=.57+.43*smoothstep(.10,.80,p.y);
    float scuff=texture2D(mineral,vec2(p.x+p.z*.7,p.y)*vec2(.15,.037)).y-.5;
    float join=exp(-abs(p.y-.45)*39.)+exp(-abs(p.y-.34)*39.);
    float inner=exp(-.74*spokeRadius)*head;
    float down=1.-smoothstep(-.65,.61,n.y);
    vec3 enamel=outgoingLight*(.91+.073*scuff-.24*brace-.26*join);
    enamel*=vec3(.97,.995,1.028)*(1.-.18*down*head);
    enamel+=environmentTint(reflect(-v,n))*(.022+.063*edge);
    // At the radial hub the louvres occlude each other's sky. Fade to
    // the free end of the actual slats rather than a fixed painted ring.
    float radial=1.-.38*inner+.056*smoothstep(4.8,5.8,spokeRadius);
    float remote=smoothstep(.019,.085,sqrt(length(cross(dFdx(p),dFdy(p)))*abs(dot(n,v))));
    outgoingLight=mix(enamel,localSky*.72,head*(.051*down+.098*remote))*socket*radial;
  }
`

const transom=/* glsl */`
  vec3 n=normalize((vec4(normal,0.)*viewMatrix).xyz);
  vec3 p=facadePoint,v=normalize(cameraPosition-p);
  vec3 ray=reflect(-v,n);
  float edge=pow(1.-saturate(dot(n,v)),3.);
  float y=p.y;
  vec3 sky=environmentTint(ray);
  float haze=smoothstep(.06,.37,y);
  vec3 blue=vec3(.12,.25,.295)*(.24+.76*daylight);
  outgoingLight=mix(blue,sky*vec3(.59,.83,.94),.36+edge*.48);
  diffuseColor.a=.22+.35*edge+.16*(1.-haze);
  // Two narrow safety bands on the public entrance only. Keep the centre
  // of the view unobstructed and let the sliding leaves carry their strips.
  if(abs(n.z)>.8&&abs(p.z-516.1)<.46&&p.y<3.1){
    float pixel=max(.0007,fwidth(y)*.72);
    float stripe=max(1.-smoothstep(.019-pixel,.019+pixel,abs(y-1.181)),
                     1.-smoothstep(.005-pixel,.005+pixel,abs(y-1.129)));
    outgoingLight=mix(outgoingLight,vec3(.57,.72,.72),stripe*.81);
    diffuseColor.a=mix(diffuseColor.a,.74,stripe);
  }
`

export function facade(root:T.Object3D,sky:Sky,noise:T.Texture,outdoor:Set<T.Object3D>,promenade:T.Object3D,compact:boolean,software:boolean,prepare?:ReflectionOptions['prepare'],scene?:T.Scene){
  const wall=root.getObjectByName('facade')
  if(!wall)return
  root.updateWorldMatrix(true,true)
  let plane:ReturnType<typeof glazingPlane>,receiver:T.Mesh|undefined
  wall.traverse(o=>{
    if(!(o instanceof T.Mesh)||!o.geometry.getAttribute('color'))return
    const kind=facadeFinish(o.geometry)
    o.geometry.setAttribute('facadeFinish',kind)
    o.geometry.setAttribute('plateEdges',plateEdges(o,kind))
    const candidate=glazingPlane(o,kind)
    if(candidate){plane=candidate;receiver=o}
  })
  if(!plane||!receiver)return
  if(!compact&&!software)indirectGeometry(wall,true)
  const daylight={value:sky.day},weight={value:0},grove=gardenOf(promenade)
  const {normal,height}=plane,frontPlane=new T.Vector4(...normal.toArray(),height)
  // The shared forest keeps its shadow-casting tier around the viewer
  // even for trees behind their back. Reuse those exact instances.
  const include=(o:T.Object3D)=>(!outdoor.has(o)||o===promenade||o instanceof T.InstancedMesh&&o.castShadow)&&o.name!=='foyer'&&o.name!=='plaza'&&
    !o.name.startsWith('instance-')&&o.name!=='bowl'&&o.name!=='court'&&o.name!=='stands'
  const reflection=planarReflection({
    ...plane,software:software||compact,maxSize:430,prepare,include,
    active:()=>weight.value>0
  })
  reflection.bind(receiver)
  root.traverse(o=>{
    if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial))return
    const clear=o.material.name==='gym-panes'||o.material.name==='gym-glass'
    const shell=o.parent===wall&&o.geometry.hasAttribute('facadeFinish')
    const canopy=o.parent?.name==='plaza'&&o.material.name==='gym-wall'
    if(!clear&&!shell&&!canopy)return
    if(canopy)o.geometry.setAttribute('canopyRadius',canopyRadii(o))
    const m=o.material=o.material.clone()
    if(clear){m.side=T.FrontSide;m.roughness=.18;m.opacity=.28}
    m.customProgramCacheKey=()=>clear?'hall-glazing':canopy?'hall-parasol':'hall-front'
    m.onBeforeCompile=s=>{
      Object.assign(s.uniforms,reflection.uniforms,{daylight,glazeWeight:weight,mineral:{value:noise},
        groveMask:{value:grove?.map??null},groveZ:{value:grove?.depth??new T.Vector3()},
        localSky:{value:sky.fog.color},upperSky:{value:sky.zenith},frontPlane:{value:frontPlane}})
      s.vertexShader='varying vec3 facadePoint;\n'+(shell?'varying float panelKind;attribute float facadeFinish;varying vec4 sheet;attribute vec4 plateEdges;\n':canopy?'varying float spokeRadius;attribute float canopyRadius;\n':'')+
        s.vertexShader.replace('#include <project_vertex>',`
          facadePoint=(modelMatrix*vec4(transformed,1.)).xyz;
          ${shell?'panelKind=facadeFinish;sheet=plateEdges*vec4(1.,1.,8.,8.);':canopy?'spokeRadius=6.*canopyRadius;':''}
          #include <project_vertex>`)
      s.fragmentShader=glass+(shell?surface:canopy?'varying float spokeRadius;\n':'')+s.fragmentShader.replace('#include <opaque_fragment>',`
        ${shell?'outgoingLight=facadeLight(diffuseColor.rgb,outgoingLight,normalize((vec4(normal,0.)*viewMatrix).xyz));':canopy?parasol:transom}
        #include <opaque_fragment>`)
    }
  })
  const programs=scene&&!compact&&!software?glassPrograms(scene,receiver,normal,height,include):undefined
  if(!Array.isArray(receiver.material)){
    const material=receiver.material
    function release(){
      material.removeEventListener('dispose',release)
      programs?.dispose();reflection.dispose()
    }
    material.addEventListener('dispose',release)
  }
  return (camera:T.PerspectiveCamera)=>{
    daylight.value=sky.day
    const p=camera.position,d=normal.dot(p)-height
    const facing=-camera.matrixWorld.elements[10]
    weight.value=T.MathUtils.smoothstep(facing,.04,.49)*T.MathUtils.smoothstep(d,.15,1.2)*
      (1-T.MathUtils.smoothstep(d,27,36))*(1-T.MathUtils.smoothstep(Math.abs(p.x-150),47,60))
    // A six-metre lead for an approaching player. This stays outside the
    // default plaza view. Direct arrivals submit the same links at once.
    const approach=d>=36&&d<42&&facing>.04&&Math.abs(p.x-150)<60
    programs?.schedule(camera,weight.value>0?'visible':approach?'approach':'away')
  }
}

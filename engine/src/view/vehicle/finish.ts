// SPDX-License-Identifier: MIT
import * as T from 'three'
import {bikeFinish} from './bikeFinish'
import {applyTransfer} from './bikeMeter'

// Compact surface parameters for indexed, vertex-coloured exports. A geometric
// part can move and its finish can change without splitting the LOD buffers or
// adding draw calls. Standard glTFs with authored materials don't need this.
export type Surface=readonly [roughness:number,metalness:number,part?:'lens'|'stop'|'saddle'|'rubber'|'panel'|'lever'|'reflector']
export type Decode=(name:string,point:T.Vector3,srgb:number)=>Surface
type Lens={
  glass:readonly [centreY:number,halfWidth:number,halfHeight:number,ribPitch:number]
  array:readonly [columns:number,rows:number,pitchX:number,pitchY:number]
}
export type Optics={head:Lens;tail:Lens}
const roles={lens:1,stop:2,saddle:3,rubber:4,panel:5,lever:6,reflector:7}

export function components(count:number,index:T.BufferAttribute){
  const parent=Int32Array.from({length:count},(_,i)=>i)
  function root(i:number){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let i=0;i<index.count;i+=3){
    const a=root(index.getX(i))
    parent[root(index.getX(i+1))]=a;parent[root(index.getX(i+2))]=a
  }
  return root
}

// Parked bikes have separate geometry shells and LOD indices but share
// the exported buffers. Reuse only derived, read-only vertex data, never
// a chassis, a material, its display uniforms or its current draw range.
const coatings=new WeakMap<T.BufferAttribute,{
  name:string;decode:Decode;rgb:T.BufferAttribute;index:T.BufferAttribute|null
  positionsAt:number;coloursAt:number;facesAt?:number
  finish:T.BufferAttribute;normal:T.BufferAttribute
}>()

export function surfaces(g:T.BufferGeometry,name:string,decode:Decode){
  const rgb=g.getAttribute('color'),p=g.getAttribute('position')
  const shared=p instanceof T.BufferAttribute&&rgb instanceof T.BufferAttribute&&!g.hasAttribute('normal')
  const cached=shared?coatings.get(p):undefined
  if(shared&&cached&&cached.name===name&&cached.decode===decode&&cached.rgb===rgb&&cached.index===g.index&&
     cached.positionsAt===p.version&&cached.coloursAt===rgb.version&&cached.facesAt===g.index?.version){
    g.setAttribute('finish',cached.finish)
    g.setAttribute('normal',cached.normal)
    return
  }
  const finish=new Uint8Array(p.count*3),point=new T.Vector3(),c=new T.Color()
  // Web exports store 16-bit linear colours from an 8-bit sRGB palette.
  // Convert only on palette changes. Never alter the source colour buffer.
  let last=-1,hex=0
  for(let i=0;i<p.count;i++){
    const key=(rgb.getX(i)*65536+rgb.getY(i))*65536+rgb.getZ(i)
    if(last!==key){hex=c.fromBufferAttribute(rgb,i).getHex();last=key}
    const [rough,metal,part]=decode(name,point.fromBufferAttribute(p,i),hex)
    finish[i*3]=Math.round(rough*255)
    finish[i*3+1]=Math.round(metal*255)
    finish[i*3+2]=part?roles[part]:0
  }
  // Only actuate complete, disconnected parts. A cable or handlebar may
  // pass through the lever bounds. Moving even one of its vertices tears it.
  if(name==='Steering'&&g.index){
    const root=components(p.count,g.index)
    const keep=new Uint8Array(p.count)
    for(let i=0;i<p.count;i++)if(finish[i*3+2]!==roles.lever)keep[root(i)]=1
    for(let i=0;i<p.count;i++){
      const j=i*3+2
      if(finish[j]===roles.lever&&keep[root(i)])finish[j]=0
    }
  }
  const coat=new T.BufferAttribute(finish,3,true)
  g.setAttribute('finish',coat)
  if(!g.getAttribute('normal'))g.computeVertexNormals()
  const normal=g.getAttribute('normal')
  if(shared&&normal instanceof T.BufferAttribute)coatings.set(p,{
    name,decode,rgb,index:g.index,positionsAt:p.version,coloursAt:rgb.version,facesAt:g.index?.version,finish:coat,normal
  })
}

/** Restore normals on compact, shared-edge meshes without rounding the flat
 * sides of a battery box or the faces of a spoke. The geometric normal disallows
 * interpolation across creases. Hemi and sky reflections use actual scene light. */
export function coachwork(pivot:readonly [x:number,z:number,squeeze:number],optics:Optics,transfer:T.Vector4){
  const m=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})
  m.name='Vehicle · enamel and fittings'
  m.userData.leverPivot=pivot
  const drive=new T.Vector4(),hinge=new T.Vector3(...pivot),serial=new T.Vector2(-1,0)
  m.customProgramCacheKey=()=>'vehicle-finish-v3'
  m.onBeforeCompile=s=>{
    s.uniforms.motorDisplay={value:drive}
    s.uniforms.leverPivot={value:hinge}
    s.uniforms.motorGlass={value:[new T.Vector4(...optics.head.glass),new T.Vector4(...optics.tail.glass)]}
    s.uniforms.motorArray={value:[new T.Vector4(...optics.head.array),new T.Vector4(...optics.tail.array)]}
    s.vertexShader=`
      attribute vec3 finish;
      varying vec3 vFinish,vLocal;
      uniform vec4 motorDisplay;
      uniform vec3 leverPivot;
    `+s.vertexShader
      .replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        vFinish=vec3(finish.rg,finish.b*255.);
        vLocal=position;
        float angle=abs(vFinish.b-6.)<.5?motorDisplay.z*sign(position.x)*leverPivot.z:0.;
        float ac=cos(angle),asine=sin(angle);
        mat2 swing=mat2(ac,asine,-asine,ac);
        objectNormal.xz=swing*objectNormal.xz;
      `)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 pivot=vec2(sign(position.x)*leverPivot.x,leverPivot.y);
        if(angle!=0.)transformed.xz=pivot+swing*(position.xz-pivot);
      `)
    s.fragmentShader=`
      varying vec3 vFinish,vLocal;
      uniform vec4 motorDisplay,motorGlass[2],motorArray[2];
    `+s.fragmentShader
      .replace('#include <lights_pars_begin>',`
        #include <lights_pars_begin>
        ${bikeFinish}
        #if NUM_SPOT_LIGHTS > 0
        // The actual lamp housing occludes its own wheel and basket.
        // A point projection from inside the glass otherwise produces
        // singular white highlights a few centimetres from the source.
        void wsBikeSpot(const in SpotLight spot,const in vec3 position,out IncidentLight light){
          getSpotLightInfo(spot,position,light);
          vec3 d=spot.position-position;
          if(motorDisplay.x>0.)light.color*=smoothstep(.29*.29,.46*.46,dot(d,d));
        }
        #endif
      `)
      .replace('#include <lights_fragment_begin>',`
        #define getSpotLightInfo wsBikeSpot
        #include <lights_fragment_begin>
        #undef getSpotLightInfo
      `)
      .replace('#include <roughnessmap_fragment>',`
        // Mixed role triangles from decimated indices are never emissive.
        float surface=floor(vFinish.z+.5);
        if(abs(vFinish.z-surface)>.007)surface=0.;
        float roughnessFactor=vFinish.x*(1.-.24*motorDisplay.w);
      `)
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=vFinish.y;')
      .replace('#include <normal_fragment_begin>',`
        #include <normal_fragment_begin>
        vec3 face=cross(dFdx(vViewPosition),dFdy(vViewPosition));
        face*=inversesqrt(max(1.e-28,dot(face,face)));
        float agreement=dot(normal,face);
        vec3 smoothN=agreement<0.?-normal:normal;
        normal=normalize(mix(face,smoothN,smoothstep(.745,.954,abs(agreement))));
        nonPerturbedNormal=normal;
      `)
      .replace('#include <opaque_fragment>',`
        float px=max(.00001,.707*length(fwidth(vLocal)));
        outgoingLight+=wsSkyFinish(normalize(vViewPosition),normal,material.specularColor,material.roughness,motorDisplay.w);
        outgoingLight*=wsGrain(vLocal,surface,px);
        if(surface==7.)outgoingLight=(outgoingLight+diffuseColor.rgb*.12)*wsPrism(vLocal.yz,px);
        if(surface==1.||surface==2.){
          // Project the captured emitter layout through the cover. Keep
          // the average radiance as the pitch drops below a screen pixel.
          bool head=surface==1.;
          vec4 glass=head?motorGlass[0]:motorGlass[1];
          vec4 grid=head?motorArray[0]:motorArray[1];
          vec2 q=vLocal.xy-vec2(0.,glass.x),p=q/grid.zw;
          vec2 end=(grid.xy-1.)*.5;
          vec2 cell=p-clamp(floor(p+end+.5)-end,-end,end);
          float d2=dot(cell,cell);
          float visible=1.-smoothstep(.23,.85,length(fwidth(p)));
          float hot=exp2(-15.*d2)+.65*(1.-smoothstep(.012,.064,d2));
          float x=grid.x>=grid.y?q.x/glass.w+end.x:q.y/glass.w+end.y;
          float ridge=cos(x*6.283185)*(1.-smoothstep(.16,.66,fwidth(x)));
          vec2 uv=abs(q)/glass.yz;
          float bezel=1.-smoothstep(.76,1.,max(uv.x,uv.y));
          float glassLight=(.43+.57*bezel)*(1.+.225*ridge);
          float facing=max(0.,dot(normal,normalize(vViewPosition)));
          float power=(head?motorDisplay.x:motorDisplay.y)*(.21+.79*facing);
          float emission=mix(head?2.25:.90,(.093+hot)*(head?1.95:.91),visible);
          vec3 tint=head?vec3(1.,.943,.78):vec3(1.,.006,.001);
          outgoingLight*=glassLight*(.28+.29*mix(.34,hot,visible));
          outgoingLight+=tint*power*glassLight*emission;
        }
        #include <opaque_fragment>
      `)
    applyTransfer(s,'vLocal',transfer,serial)
  }
  return {material:m,drive,serial}
}

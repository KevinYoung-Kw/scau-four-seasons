// SPDX-License-Identifier: MIT
import * as T from 'three'
import {rangeFog,terrainReach,forestReach} from './rangeFog'

// Keep Three's local fog indoors and near the camera. At the shared
// streaming horizon, a persistent mesh must disappear into the same sky
// as the land below it. Mixing the two fogged results (instead of stacking
// two fog factors) also preserves the dense-weather curve.
const distanceFog=/*glsl*/`
#if defined(USE_FOG) && defined(FOG_EXP2)
  float siteRadius=length(siteToEye);
  float siteWeight=smoothstep(.49,.73,siteRadius*veil.w);
  vec3 unclouded=gl_FragColor.rgb;
  if(siteWeight<1.){
    #include <fog_fragment>
  }
  if(siteWeight>0.){
    vec3 skyAtEdge=siteHorizon;
    #ifdef TONE_MAPPING
      skyAtEdge=toneMapping(skyAtEdge);
    #endif
    skyAtEdge=linearToOutputTexel(vec4(skyAtEdge,1.)).rgb;
    float disappearance=smoothstep(.96,1.,siteRadius*veil.w);
    float amount=mix(rangeFog(siteRadius),1.,disappearance);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,mix(unclouded,skyAtEdge,amount),siteWeight);
  }
#else
  #include <fog_fragment>
#endif
`

/** Bind only to static sites, after the local finish, glazing and lighting.
 * All materials share the landscape's live veil. No extra camera or pass. */
export class SiteHorizon{
  private readonly bound=new WeakSet<T.Material>()
  private readonly tint:T.IUniform<T.Color>
  readonly reach:number
  constructor(private veil:T.IUniform<T.Vector4>,sky:T.Color,compact:boolean,software:boolean){
    this.tint={value:sky}
    this.reach=Math.min(terrainReach(compact,software),forestReach(compact||software))
  }
  bind(root:T.Object3D){
    root.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      if(Array.isArray(o.material))for(const m of o.material)this.material(m)
      else this.material(o.material)
    })
  }
  private material(m:T.Material){
    if(this.bound.has(m)||!(m instanceof T.MeshStandardMaterial||m instanceof T.MeshBasicMaterial||
      m instanceof T.MeshLambertMaterial||m instanceof T.MeshPhongMaterial)||!m.fog)return
    this.bound.add(m)
    const base=m.onBeforeCompile,cache=m.customProgramCacheKey()
    m.customProgramCacheKey=()=>cache+'-site-horizon'
    m.onBeforeCompile=(s,r)=>{
      base.call(m,s,r)
      if(!s.fragmentShader.includes('#include <fog_fragment>')||!s.vertexShader.includes('#include <fog_vertex>'))return
      s.uniforms.veil=this.veil
      s.uniforms.siteHorizon=this.tint
      const path='varying vec3 siteToEye;\n'
      s.vertexShader=path+s.vertexShader.replace('#include <fog_vertex>',
        '#include <fog_vertex>\nsiteToEye=-mvPosition.xyz;')
      s.fragmentShader=path+'uniform vec3 siteHorizon;\n'+rangeFog+
        s.fragmentShader.replace('#include <fog_fragment>',distanceFog)
    }
  }
}

// Snapshot bounds once, before any camera-dependent draw-list compaction.
// A two-metre guard keeps the final fully faded frame inside the CPU gate.
export function siteVisibility(root:T.Object3D,reach:number){
  const box=new T.Box3().setFromObject(root)
  return (eye:T.Vector3)=>box.distanceToPoint(eye)<reach+2
}

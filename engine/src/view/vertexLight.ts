// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Sky} from './sky'
import {rangeFog,terrainReach,forestReach,setRangeFog} from './lighting/rangeFog'

/** Fallback for WebGL implementations that rasterise in software. The static
 * scene has vertex colours, no normal maps. Interpolate lit colour once
 * per face and retain directional light and time of day. Opt out for signs
 * with textures, nets, transparent objects and animated shaders. */
export class VertexLight{
  constructor(private landscape=false){}
  private common={
    veil:{value:new T.Vector4()},
    sunlight:{value:new T.Color()},ambient:{value:new T.Color()},ground:{value:new T.Color()},
    haze:{value:new T.Color()},direction:{value:new T.Vector3()},mist:{value:0}
  }
  private materials=new WeakMap<T.Material,T.Material>()
  add(root:T.Object3D){
    root.traverse(o=>{
      if(!(o instanceof T.Mesh)||o instanceof T.SkinnedMesh||o.name.includes('basket')||o.parent?.name.includes('basket'))return
      const old=o.material
      if(!(old instanceof T.MeshStandardMaterial)||old.transparent||old.map||!old.vertexColors||
        !o.geometry.getAttribute('normal')||!o.geometry.getAttribute('color'))return
      let mat=this.materials.get(old)
      if(!mat){
        mat=new T.ShaderMaterial({vertexColors:true,side:old.side,
          uniforms:{...this.common,base:{value:old.color},glow:{value:old.emissive.clone().multiplyScalar(old.emissiveIntensity)}},
          vertexShader:(this.landscape?rangeFog:'')+`
            uniform vec3 sunlight,ambient,ground,haze,direction,base,glow;
            uniform float mist;
            varying vec3 shade;
            void main(){
              mat4 model=modelMatrix;
              #ifdef USE_INSTANCING
                model=model*instanceMatrix;
              #endif
              vec4 world=model*vec4(position,1.);
              vec3 n=normalize(mat3(model)*normal);
              vec3 hemi=mix(ground,ambient,clamp(n.y*.5+.5,0.,1.));
              vec3 light=hemi+sunlight*max(0.,dot(n,direction));
              vec3 rgb=color.rgb*base*light+glow;
              vec3 eye=world.xyz-cameraPosition;
              float fog=1.-exp(-dot(eye,eye)*mist*mist);
              ${this.landscape?`
              float radius=length(eye);
              float t=radius*veil.w;
              fog=mix(fog,mix(rangeFog(radius),1.,smoothstep(.96,1.,t)),smoothstep(.49,.73,t));`:''}
              rgb=mix(rgb,haze,fog);
              shade=pow(max(rgb*(1.18*rgb+.087)/(rgb*(1.1*rgb+.388)+.082),vec3(0.)),vec3(.45455));
              gl_Position=projectionMatrix*viewMatrix*world;
            }`,
          fragmentShader:'varying vec3 shade; void main(){gl_FragColor=vec4(shade,1.);}'})
        mat.name=old.name
        this.materials.set(old,mat)
      }
      o.material=mat
    })
  }
  update(sky:Sky){
    const u=this.common,h=sky.sky,fill=sky.fill.intensity*.19
    u.direction.value.subVectors(sky.sun.position,sky.sun.target.position).normalize()
    u.sunlight.value.copy(sky.sun.color).multiplyScalar(sky.sun.intensity*.329)
    u.ambient.value.copy(h.color).multiplyScalar(h.intensity*.33+fill)
    u.ground.value.copy(h.groundColor).multiplyScalar(h.intensity*.34+fill)
    if(this.landscape)setRangeFog(u.veil.value,sky.outdoorFog,terrainReach(true,true),forestReach(true))
    u.mist.value=sky.fog.density;u.haze.value.copy(sky.fog.color)
  }
}

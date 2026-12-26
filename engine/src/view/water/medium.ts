// SPDX-License-Identifier: MIT
import * as T from 'three'
import {screenProjection} from '../projection'

// Optical path length must end on the first visible surface, including the
// air / water interface. Applying a flat screen tint leaves a bright horizon
// between the finite lake bed and the actual far shore.
const scattering=/*glsl*/`
varying vec2 vFilm;
uniform sampler2D depthMap,source,slopeMap;
uniform vec2 clipPlanes,tangent,principal;
uniform vec3 eye,sun;
uniform mat3 basis;
uniform float day,elapsed,cover;
void main(){
  vec3 beam=basis*vec3((vFilm*2.-1.+principal)*tangent,-1.);
  vec3 ray=normalize(beam);
  float z=texture2D(depthMap,vFilm).r;
  float dist=clipPlanes.x*clipPlanes.y/max(.00001,clipPlanes.y-z*(clipPlanes.y-clipPlanes.x))*length(beam);
  float path=min(36.,dist);
  vec3 hit=eye+ray*path;
  // Suspended sediment scatters blue and green light. The ambient field
  // receives more light toward the surface and less with increasing depth.
  float facing=smoothstep(-.9,.94,ray.y);
  float power=(.068+.932*day)*exp(-cover*.12);
  float sunward=pow(max(dot(ray,sun),0.),9.);
  vec3 haze=mix(vec3(.011,.054,.052),vec3(.082,.295,.277),facing);
  haze+=vec3(.12,.145,.108)*sunward*max(sun.y,0.);
  vec3 attenuation=exp(-path*vec3(.54,.278,.316));
  float film=cover-(hit.y-eye.y);
  vec2 p=hit.xz+sun.xz*film/max(.31,sun.y);
  // Two crossing surface waves concentrate light on nearby solid receivers.
  vec3 a=texture2D(slopeMap,p*.211+vec2(.053,.018)*elapsed).rgb;
  vec3 b=texture2D(slopeMap,p*vec2(.335,-.268)+a.xy*.145-vec2(.032,.026)*elapsed).rgb;
  float caustic=max(0.,1.-abs((a.z+b.z-1.)*7.7));
  caustic*=caustic*day*smoothstep(.01,.65,sun.y)*smoothstep(.07,.48,film)*exp(-max(0.,film)*.38);
  vec3 radiance=texture2D(source,vFilm).rgb;
  vec3 transmitted=radiance*vec3(.93,1.11,1.08)*(1.+caustic*1.14)+.031*caustic;
  vec3 color=mix(haze*power,transmitted,attenuation);
  // During entry the rasterizer clips the free surface against the near
  // rectangle. Test each ray there. A uniform fade on eye depth exposed
  // a white horizontal slit behind the bed for a few frames.
  vec3 nearPoint=beam*clipPlanes.x;
  vec2 skin=(eye.xz+nearPoint.xz)*.72;
  float crest=texture2D(slopeMap,skin+vec2(.07,.032)*elapsed).z-.5;
  float line=cover-nearPoint.y+crest*.006;
  float width=max(.00045,1.2*fwidth(line));
  float veil=smoothstep(-width,width,line);
  gl_FragColor=vec4(mix(radiance,color,veil),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** One full-screen pass only while the lens crosses or is below water. Reuse the same color/depth
 * buffers across dives. No CPU readback or second geometry render. */
export function medium(waves:T.Texture,day:{value:number},elapsed:{value:number},sun:{value:T.Vector3}){
  const size=new T.Vector2(),clip=new T.Vector2(),tangent=new T.Vector2(),principal=new T.Vector2(),eye=new T.Vector3()
  const basis=new T.Matrix3(),cover={value:0}
  const view=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const depth=new T.DepthTexture(1,1,T.UnsignedIntType)
  const target=new T.WebGLRenderTarget(1,1,{depthTexture:depth,minFilter:T.LinearFilter,magFilter:T.LinearFilter})
  target.texture.name='水下 · 入射光'
  const plane=new T.BufferGeometry()
  plane.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
  const pass=new T.Mesh(plane,new T.ShaderMaterial({
    depthTest:false,depthWrite:false,uniforms:{depthMap:{value:depth},source:{value:target.texture},
      slopeMap:{value:waves},clipPlanes:{value:clip},tangent:{value:tangent},principal:{value:principal},basis:{value:basis},eye:{value:eye},day,elapsed,sun,cover},
    vertexShader:'varying vec2 vFilm;void main(){vFilm=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:scattering
  }))
  pass.frustumCulled=false
  return (renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,depthBelow:number)=>{
    renderer.getDrawingBufferSize(size)
    target.setSize(size.x,size.y)
    screenProjection(camera,tangent,principal)
    clip.set(camera.near,camera.far)
    cover.value=depthBelow
    basis.setFromMatrix4(camera.matrixWorld);eye.copy(camera.position)
    const previous=renderer.getRenderTarget(),reset=renderer.info.autoReset
    try{
      renderer.info.autoReset=false;renderer.info.reset()
      renderer.setRenderTarget(target);renderer.render(scene,camera)
      renderer.setRenderTarget(previous);renderer.render(pass,view)
    }finally{
      renderer.setRenderTarget(previous);renderer.info.autoReset=reset
    }
  }
}

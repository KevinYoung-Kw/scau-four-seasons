// SPDX-License-Identifier: MIT
// Compute contact shading from the scene depth already drawn by the GPU.
// No second geometry pass, no normal texture, no readback. The HUD is DOM.
import * as T from 'three'
import {Air,scatter,airFinish} from './lighting/sunbeams'
import {screenProjection} from './projection'
import type {Sky} from './sky'
import {horizon} from './lighting/horizon'
import {gloss} from './lighting/gloss'
import {collect,diffuse,lens} from './lighting/lens'

const triangle=/*glsl*/`
varying vec2 uv0;
void main(){
  uv0=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`
const depth=/*glsl*/`
varying vec2 uv0;
uniform sampler2D sceneDepth;
uniform vec2 pixel,clipRange,slope,principal;
vec3 screenRay(vec2 uv){
  return vec3((uv*2.-1.+principal)*slope,-1.);
}
float linearZ(vec2 uv){
  float z=texture2D(sceneDepth,uv).r;
  return clipRange.x*clipRange.y/(clipRange.y-z*(clipRange.y-clipRange.x));
}
vec3 pointAt(vec2 uv){
  // Reproject from the sampled texel centre. A half-size fragment lies
  // exactly between four full-size texels. Unsnapped UVs create stripes.
  vec2 centre=(floor(uv/pixel)+.5)*pixel;
  return screenRay(centre)*linearZ(centre);
}
`

const contact=depth+gloss+horizon+/*glsl*/`
vec3 tangentAt(vec3 p,vec2 centre,vec2 stepUV){
  // The shorter neighbour stays on the same surface at a silhouette.
  vec3 a=p-pointAt(centre-stepUV),b=pointAt(centre+stepUV)-p;
  return abs(a.z)<abs(b.z)?a:b;
}
void main(){
  localReflection=vec4(0.);
  vec2 centre=(floor(uv0/pixel)+.5)*pixel;
  vec3 p=pointAt(centre);
  float z=-p.z;
  if(z>=52.||z<=.19){gl_FragColor=vec4(1.,1.,1.,z);return;}
  vec3 dx=tangentAt(p,centre,vec2(pixel.x,0.)),dy=tangentAt(p,centre,vec2(0.,pixel.y));
  vec3 normal=normalize(cross(dx,dy));
  localReflection=roughReflection(centre,p,normal);
  gl_FragColor=vec4(nearbyLight(p,normal,centre),z);
}`

const daylight=depth+scatter+collect
const composite=depth+lens+airFinish+/*glsl*/`
uniform sampler2D sceneColor,shade,reflection;
uniform vec2 sampleSize;
uniform bool detailed;
// MSAA resolves coverage, but high-contrast details smaller than one
// pixel still pop between coverage samples. Reconstruct along the local
// edge in this existing pass. No history buffer or trails behind movers.
float lightness(vec3 c){return sqrt(max(.0,dot(c,vec3(.26,.64,.10))));}
vec3 resolveEdges(vec2 uv){
  vec3 m=texture2D(sceneColor,uv).rgb;
  vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
  vec3 n=texture2D(sceneColor,uv+y).rgb,s=texture2D(sceneColor,uv-y).rgb;
  vec3 e=texture2D(sceneColor,uv+x).rgb,w=texture2D(sceneColor,uv-x).rgb;
  float a=lightness(n),b=lightness(s),c=lightness(e),d=lightness(w),f=lightness(m);
  float lo=min(f,min(min(a,b),min(c,d)));
  float hi=max(f,max(max(a,b),max(c,d)));
  float contrast=hi-lo;
  if(contrast<max(.048,.13*hi))return m;
  vec2 side=vec2(b-a,c-d);
  vec2 tangent=side/max(.0001,max(abs(side.x),abs(side.y)));
  vec2 offset=tangent*pixel*.81;
  vec3 edge=(texture2D(sceneColor,uv+offset).rgb+texture2D(sceneColor,uv-offset).rgb)*.5;
  float spike=abs(f-.25*(a+b+c+d))/contrast;
  vec3 local=.25*(n+s+e+w);
  float mask=smoothstep(.14,.36,contrast/max(hi,.16));
  vec3 line=mix(edge,local,smoothstep(.28,.74,spike));
  return mix(m,line,(.23+.15*spike)*mask);
}
// The spatial kernel separates along x and y. Depth rejection does not:
// keep all nine depths and reuse their exact weights for the wet surface.
vec3 shadeColumn(vec2 uv,vec3 tent,float z,inout vec3 amount,inout float weight){
  vec2 up=vec2(0.,sampleSize.y);
  vec4 a=texture2D(shade,uv-up),b=texture2D(shade,uv),c=texture2D(shade,uv+up);
  vec3 dz=(vec3(a.a,b.a,c.a)-z)/(.023+.016*z);
  vec3 w=tent/(1.+dz*dz);
  amount+=mat3(a.rgb,b.rgb,c.rgb)*w;
  weight+=dot(w,vec3(1.));
  return w;
}
vec4 reflectedColumn(vec2 uv,vec3 w){
  vec2 up=vec2(0.,sampleSize.y);
  return mat3x4(texture2D(reflection,uv-up),texture2D(reflection,uv),texture2D(reflection,uv+up))*w;
}
vec3 shadeScene(){
  float z=linearZ(uv0);
  vec3 color=resolveEdges(uv0);
  if(z<52.){
    // A depth-aware upsample keeps a dark outline from bleeding into the sky.
    vec3 amount=vec3(0.);
    float weight=0.;
    float coat=max(0.,texture2D(sceneColor,uv0).a-1.);
    // Centre the reconstruction on the closest sample. The outer weights
    // go continuously to zero on both sides of a cell transition. Weight
    // by subpixel position, including for odd drawing-buffer dimensions.
    vec2 start=(floor(uv0/sampleSize)+.5)*sampleSize;
    vec2 offset=(start-uv0)/sampleSize;
    vec3 taps=vec3(-1.,0.,1.);
    vec3 hx=1.-smoothstep(vec3(.12),vec3(1.5),abs(offset.x+taps));
    vec3 hy=1.-smoothstep(vec3(.12),vec3(1.5),abs(offset.y+taps));
    vec2 right=vec2(sampleSize.x,0.);
    vec3 a=shadeColumn(start-right,hx.x*hy,z,amount,weight);
    vec3 b=shadeColumn(start,      hx.y*hy,z,amount,weight);
    vec3 c=shadeColumn(start+right,hx.z*hy,z,amount,weight);
    if(coat>.005){
      vec4 echo=reflectedColumn(start-right,a)+reflectedColumn(start,b)+reflectedColumn(start+right,c);
      echo/=weight+.01;
      color=color*(1.-coat*echo.a)+echo.rgb*coat;
    }
    vec3 transfer=(amount+.001)/(weight+.001);
    float peak=max(color.r,max(color.g,color.b));
    color*=mix(transfer,vec3(1.),smoothstep(.86,2.1,peak));
  }
  color=finishLight(lightAir(color,z,uv0),uv0);
  // Subtle falloff for the wide third-person camera. The optical centre
  // stays neutral and the corners never darken by more than eight percent.
  vec2 edge=uv0-.5;
  color*=1.-.31*pow(dot(edge,edge),2.);
  return color;
}
void main(){
  vec3 color=detailed?shadeScene():texture2D(sceneColor,uv0).rgb;
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

const lightBuffer=(count=1)=>new T.WebGLRenderTarget(1,1,{count,type:T.HalfFloatType,depthBuffer:false,
  minFilter:T.LinearFilter,magFilter:T.LinearFilter})

type Stage=T.Mesh<T.BufferGeometry,T.ShaderMaterial>
const screen=(g:T.BufferGeometry,fs:string,uniforms:Record<string,T.IUniform>):Stage=>{
  const pass=new T.Mesh(g,new T.ShaderMaterial({vertexShader:triangle,fragmentShader:fs,uniforms,
    depthTest:false,depthWrite:false,toneMapped:fs===composite}))
  pass.frustumCulled=false
  return pass
}

export class Finish{
  // Program preparation borrows the world pass's colour space and sample count.
  readonly target:T.WebGLRenderTarget
  private readonly shade:T.WebGLRenderTarget
  private readonly size=new T.Vector2()
  private readonly camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
  private readonly pixel=new T.Vector2()
  private readonly small=new T.Vector2()
  private readonly air=new Air()
  private readonly pin=lightBuffer(2)
  private readonly soft=lightBuffer()
  private readonly pinStep=new T.Vector2()
  private readonly softStep=new T.Vector2()
  private readonly threshold:Stage
  private readonly spread:Stage
  private readonly range=new T.Vector2()
  private readonly slope=new T.Vector2()
  private readonly principal=new T.Vector2()
  private readonly vertical=new T.Vector3()
  private readonly occlusion:Stage
  private readonly finish:Stage
  private constructor(samples:number){
    const sceneDepth=new T.DepthTexture(1,1,T.UnsignedIntType)
    this.target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthTexture:sceneDepth,samples,
      minFilter:T.LinearFilter,magFilter:T.LinearFilter})
    this.shade=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,format:T.RGBAFormat,count:2,depthBuffer:false,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter})
    this.shade.textures[1].format=T.RGBAFormat
    this.shade.textures[1].minFilter=this.shade.textures[1].magFilter=T.LinearFilter
    const plane=new T.BufferGeometry()
    plane.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
    const common={sceneDepth:{value:sceneDepth},pixel:{value:this.pixel},sampleSize:{value:this.small},
      clipRange:{value:this.range},slope:{value:this.slope},principal:{value:this.principal}}
    this.occlusion=screen(plane,contact,{...common,sceneColor:{value:this.target.texture},vertical:{value:this.vertical}})
    const airMap=this.pin.textures[1]
    airMap.format=T.RGFormat;airMap.minFilter=airMap.magFilter=T.NearestFilter
    this.threshold=screen(plane,daylight,{...common,...this.air.uniforms,source:{value:this.target.texture},texel:{value:this.pixel}})
    this.spread=screen(plane,diffuse,{source:{value:this.pin.texture},texel:{value:this.pinStep}})
    this.finish=screen(plane,composite,{...common,...this.air.uniforms,rayLight:{value:airMap},rayStep:{value:this.pinStep},detailed:{value:true},sceneColor:{value:this.target.texture},
      smallLight:{value:this.pin.texture},softLight:{value:this.soft.texture},blurStep:{value:this.softStep},
      shade:{value:this.shade.texture},reflection:{value:this.shade.textures[1]}})
  }
  static supported(gl:WebGL2RenderingContext){
    if(!gl.getExtension('EXT_color_buffer_float'))return
    const samples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES) as Int32Array
    return samples?.includes(4)?new Finish(4):undefined
  }
  render(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,detailed=true,sky?:Sky){
    const {x,y}=renderer.getDrawingBufferSize(this.size)
    const w=Math.ceil(x/2),h=Math.ceil(y/2)
    this.target.setSize(x,y)
    // Drawing directly to the canvas changes Three's output colour space
    // and tone mapping defines on every material. Keep the scene target
    // stable and reduce the low tier to one shared display transform.
    this.finish.material.uniforms.detailed.value=detailed
    this.target.resolveDepthBuffer=detailed
    this.shade.setSize(w,h)
    this.pin.setSize(Math.ceil(w/2),Math.ceil(h/2))
    this.soft.setSize(Math.ceil(w/4),Math.ceil(h/4))
    this.pinStep.set(1/this.pin.width,1/this.pin.height)
    this.softStep.set(1/this.soft.width,1/this.soft.height)
    this.pixel.set(1/x,1/y)
    this.small.set(1/w,1/h)
    this.range.set(camera.near,camera.far)
    screenProjection(camera,this.slope,this.principal)
    this.vertical.set(0,1,0).transformDirection(camera.matrixWorldInverse)
    const before=renderer.info.autoReset
    try{
      renderer.info.autoReset=false
      renderer.info.reset()
      renderer.setRenderTarget(this.target)
      renderer.render(scene,camera)
      if(detailed){
        renderer.setRenderTarget(this.shade)
        renderer.render(this.occlusion,this.camera)
        this.air.bind(camera,sky)
        renderer.setRenderTarget(this.pin)
        renderer.render(this.threshold,this.camera)
        renderer.setRenderTarget(this.soft)
        renderer.render(this.spread,this.camera)
      }
      renderer.setRenderTarget(null)
      renderer.render(this.finish,this.camera)
    }finally{
      renderer.setRenderTarget(null)
      renderer.info.autoReset=before
    }
  }
}

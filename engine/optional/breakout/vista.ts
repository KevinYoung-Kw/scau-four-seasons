// SPDX-License-Identifier: MIT
import type {ExtraHost} from '../../src/app/extraApi'
import type {FieldArt} from './air'
import type {Vec} from '../../src/content/schema'
import type {Texture,Vector4} from 'three'
import {clamp} from '../../src/kernel/math'
import {loadSkyline,shell,shellFragment,shellVertex} from './skyline'

// A borrowed albedo + relief pair drives a georeferenced surface beyond the
// live scenery. The usual campus terrain, water, and buildings stay on top.
export function overflight({world:w,view:v,gfx:T}:ExtraHost,art:FieldArt,landing:Vec){
  const far=v.camera.far
  let closed=false
  const group=new T.Group()
  v.scene.add(group)
  const blend={value:0},day={value:1},haze={value:v.sky.fog.color},sun={value:new T.Vector3()}
  const ready=loadSkyline()
  const tile={value:null as Texture|null},localHeight={value:null as Texture|null},localBounds={value:null as Vector4|null}
  const detail={value:0}
  v.transit?.prepareLanding(landing)
  void v.transit?.overview().then(data=>{
    if(!data||closed)return
    const [x,z,X,Z]=data.bounds
    localBounds.value=new T.Vector4(0,0,1,1)
    const topo=art.keep(new T.PlaneGeometry(X-x,Z-z,v.software?325:640,v.software?206:400))
    topo.rotateX(-Math.PI/2);topo.translate((x+X)/2,0,(z+Z)/2)
    const positions=topo.getAttribute('position'),s=w.space.navigation.outdoor!.data
    for(let i=0;i<positions.count;i++)positions.setY(i,s.height(positions.getX(i),positions.getZ(i)))
    const full={value:0}
    const uniforms={base:{value:data.colour},heights:{value:data.relief},blend,day,haze,sun,full,
      tile,localHeight,localBounds,detail,
      bounds:{value:[x,z,1/(X-x),1/(Z-z)]}}
    const surface=art.keep(new T.ShaderMaterial({
      uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:`
        uniform sampler2D heights;
        uniform float full;
        varying vec2 at;
        varying vec3 point;
        void main(){
          at=vec2(uv.x,1.-uv.y);
          point=position;
          // The relief texture includes narrow trees and roof ledges.
          // Filter at the overview grid's footprint to avoid isolated spikes.
          vec2 stepUV=vec2(${v.software?'3.85':'2.05'})/vec2(3200.,1984.);
          float elevation=.32*texture2D(heights,at).r;
          elevation+=.17*(texture2D(heights,at+stepUV).r+texture2D(heights,at-stepUV).r);
          stepUV.y=-stepUV.y;
          elevation+=.17*(texture2D(heights,at+stepUV).r+texture2D(heights,at-stepUV).r);
          point.y=elevation*(255./1.62)-40.;
          float d=length(point.xz-cameraPosition.xz);
          // Limit jagged ridgelines over high roofs in the overview mesh.
          float above=clamp(point.y-position.y,0.,6.5);
          point.y=mix(mix(position.y,point.y,.64),position.y+.64*above,full)
            -mix(5.,.38,smoothstep(42.,143.,d));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
        }`,
      fragmentShader:`
        varying vec2 at;
        varying vec3 point;
        uniform sampler2D base,heights,tile,localHeight;
        uniform float blend,day,detail;
        uniform vec4 localBounds,bounds;
        uniform vec3 sun,haze;
        float grade(vec2 pos,vec2 uv,float amount){
          float h=texture2D(heights,uv).r;
          if(amount<=0.)return h;
          return mix(h,texture2D(localHeight,(pos-localBounds.xy)*localBounds.zw).r,amount);
        }
        void main(){
          float d=length(point-cameraPosition);
          vec3 c=texture2D(base,at).rgb;
          vec2 st=(point.xz-localBounds.xy)*localBounds.zw;
          vec2 margin=min(st,1.-st)/max(vec2(.00001),localBounds.zw);
          float local=detail*smoothstep(8.,31.,min(margin.x,margin.y));
          if(local>0.)c=mix(c,texture2D(tile,st).rgb,local);
          float h=grade(point.xz,at,local);
          float shade=0.;
          for(int i=1;i<=4;i++){
            float l=float(i*i)*1.55;
            float b=grade(point.xz+sun.xz*l,at+sun.xz*l*bounds.zw,local);
            shade=max(shade,smoothstep(.003,.019,(b-h)-l*sun.y*.00635));
          }
          c=pow(c,vec3(2.03))*mix(vec3(.13,.18,.24),vec3(1.22,1.15,1.12),day)*(1.-.29*shade);
          vec3 air=haze*vec3(.82,.93,1.);
          c=mix(c,air,.055+.88*smoothstep(210.,1240.,d));
          float edge=min(min(at.x,at.y),min(1.-at.x,1.-at.y));
          gl_FragColor=vec4(c,blend*smoothstep(.0,.034,edge)*(1.-smoothstep(1040.,1390.,d)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }))
    const mesh=new T.Mesh(topo,surface)
    mesh.renderOrder=-8;mesh.frustumCulled=false
    group.add(mesh)
    void ready.then(bytes=>{
      if(closed||!bytes.length||bytes.length%28)return
      const walls=art.keep(new T.ShaderMaterial({uniforms,transparent:true,side:T.DoubleSide,
        forceSinglePass:true,vertexShader:shellVertex,fragmentShader:shellFragment}))
      const buildings=new T.Mesh(shell(T,art,bytes),walls)
      buildings.frustumCulled=false;buildings.renderOrder=-7
      group.add(buildings);full.value=1
    })
  })
  function draw(alt:number){
    const f=clamp((alt-11)/52)
    const near=f>0&&alt<170?v.transit?.landingAt(landing):undefined
    if(near){
      tile.value=near.colour;localHeight.value=near.relief;localBounds.value=near.bounds
      detail.value=clamp((170-alt)/62)
    }else{
      tile.value=localHeight.value=null;detail.value=0
    }
    v.activityVista=group.children.length?f:0
    group.visible=f>0
    blend.value=f;day.value=v.sky.day
    sun.value.copy(v.sky.sun.position).sub(v.sky.sun.target.position).normalize()
    const depth=f?1450:far
    if(v.camera.far!==depth){v.camera.far=depth;v.camera.updateProjectionMatrix()}
  }
  return {draw,dispose(){
    closed=true;draw(0);v.activityVista=undefined;group.removeFromParent()
  }}
}

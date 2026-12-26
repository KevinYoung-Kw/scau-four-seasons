// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Season,Sky} from '../sky'
import type {Precipitation} from '../precipitation'
import {treeFog} from '../lighting/rangeFog'
import {twigs} from './atlas'
import {leafEdge} from './coverage'

export const seasons:Record<Season,number>={spring:0,summer:1,autumn:2,winter:3}
const wind=/*glsl*/`
uniform float windClock,windStrength;
uniform vec3 windEye;
#ifdef WUSHAN_CROWN
  uniform vec2 bandReach;
  varying vec3 stage;
#endif
#ifndef WUSHAN_CROWN
  attribute float bankRoot;
#endif
vec3 gust(vec3 p){
  #ifndef WUSHAN_CROWN
    // Lower just the open edge, narrowing its grip under the turf.
    // Colour, depth and shadow passes all use this same position.
    if(p.y<-.2 && bankRoot>0.){
      p.y-=1.125*bankRoot/instanceMatrix[1].y;
      p.xz*=1.-.61*smoothstep(0.,.62,bankRoot);
    }
  #endif
  vec3 root=instanceMatrix[3].xyz;
  // Crown habit varies per specimen. The lower bole remains at the
  // measured location, so the collision trunk and skirt still line up.
  // A negative wash height marks a cluster on an authored branch.
  bool trained=instanceColor.b<-.5;
  float habit=trained?0.:instanceColor.g-.5;
  float top=smoothstep(1.82,8.2,p.y);
  p.y+=habit*1.83*top;
  p.xz*=1.+habit*.126*top;
  p.xz+=vec2(.31*habit,.12*sin(habit*21.))*top;
  vec3 u=(instanceMatrix*vec4(p,1.)).xyz;
  float power=(trained?.52*smoothstep(.0,.8,length(p)):smoothstep(1.35,10.,p.y))*(1.-smoothstep(45.,124.,distance(root,windEye)));
  float wave=dot(u.xz,vec2(-.165,.061))+windClock*1.35;
  float a=.058*sin(wave)+.019*sin(2.31*wave+1.7)+.014*cos(dot(u,vec3(1.35,.77,.53))+windClock*3.7);
  vec3 drift=vec3(a,.27*a,-.38*a);
  #ifdef WUSHAN_CROWN
    // The breeze travels through a block of trees before it reaches the
    // next one. Only the tip of a spray responds to the finer gusts.
    float distanceXZ=distance(root.xz,windEye.xz);
    float nearby=1.-smoothstep(5.,18.,distanceXZ);
    // The blue channel is the last band containing this spray. Fade the
    // omitted sprays only, using the same distance in the shadow pass.
    float reach=color.b<.5?bandReach.x:bandReach.y;
    stage.x=color.b>1.5?0.:smoothstep(.59,.95,distanceXZ/reach);
    stage.y=1.-smoothstep(.26,.86,distanceXZ/bandReach.x);
    stage.z=smoothstep(.76,1.,distanceXZ/bandReach.x);
    float tip=smoothstep(.074,.49,mod(uv.y,.5));
    float flutter=sin(dot(u,vec3(-1.42,.81,.34))+windClock*4.31);
    float bend=.017*flutter+.015*sin(wave*2.44+habit*9.14);
    drift+=nearby*tip*vec3(bend,.61*bend,-.31*bend+.011*flutter);
  #endif
  drift*=power*windStrength;
  return p+vec3(dot(drift,normalize(instanceMatrix[0].xyz)),drift.y,dot(drift,normalize(instanceMatrix[2].xyz)));
}
`
const botanical=/*glsl*/`
uniform float season,sunPower,cloud;
uniform vec3 leafTint,sunDirection,sunLight;
varying vec3 green,pigment;
varying float petals,distant;
void grow(){
  mat3 basis=mat3(instanceMatrix);
  // A fan can turn inside a non-uniform ellipsoid. Use cofactors
  // instead of assuming orthogonal columns. Plant scales are positive.
  mat3 normalBasis=mat3(cross(basis[1],basis[2]),cross(basis[2],basis[0]),cross(basis[0],basis[1]));
  vec3 n=normalize(normalBasis*normal);
  vec3 world=(instanceMatrix*vec4(position,1.)).xyz;
  vec3 view=normalize(world-cameraPosition);
  float species=instanceColor.r,variation=instanceColor.g;
  float sun=max(.0,dot(n,sunDirection)*.85+.245);
  float through=max(.0,dot(sunDirection,view));
  float lit=.31+.39*max(.0,n.y)+.24*cloud;
  vec3 light=leafTint*lit+sunLight*sunPower*(sun*.936+through*through*.19);
  float age=clamp(.21+color.g*.53+variation*.33,0.,1.);
  vec3 leaf=mix(vec3(.047,.124,.053),vec3(.204,.261,.061),age);
  if(species==1.)leaf*=vec3(.65,.78,.83);
  if(species==2.)leaf*=vec3(1.13,1.08,.93);
  if(species==4.)leaf=mix(vec3(.043,.139,.044),vec3(.244,.285,.054),age);
  if(species==5.)leaf*=vec3(.65,.77,.58);
  if(season==1.)leaf*=vec3(.77,.92,.97);
  if(season==2.)leaf*=vec3(1.08,.92,.94);
  if(season==3.)leaf*=vec3(1.2,.93,.87);
  if(species==4.&&season>=2.){
    vec3 bronze=mix(vec3(.25,.066,.021),vec3(.71,.231,.036),age);
    leaf=mix(leaf,bronze,season==3.?.78+.20*variation:.43+.16*variation);
  }
  if(season==2.&&species==2.)leaf=mix(leaf,vec3(.68,.314,.039),variation*.54);
  vec3 flower=mix(vec3(.67,.019,.106),vec3(1.,.461,.69),age);
  petals=0.;
  if(season==0.&&(species==3.||species==6.||species==7.)){
    petals=.85+.15*variation;
    if(species==6.)flower=mix(vec3(1.,.372,.023),vec3(1.,.825,.271),age);
    if(species==7.)flower=mix(vec3(.91,.71,.63),vec3(1.,.98,.93),age);
  }
  if(season==1.&&species==2.){
    flower=mix(vec3(.75,.045,.027),vec3(1.,.24,.031),age);
    petals=.52+.27*variation;
  }
  if(season==2.&&species==8.){flower*=vec3(.98,.57,.67);petals=.95;}
  green=leaf*light*color.r;
  pigment=flower*light*color.r;
  distant=smoothstep(39.,160.,distance(cameraPosition,world));
}
`
const coverage=/*glsl*/`
varying vec3 stage;
float clusters(vec2 uv,float tint){
  float taper=(1.-stage.x)*(1.+stage.x*(1.62*tint-1.));
  // Thin the interior of the longest sprays when the terminal twigs are
  // visible up close. Keep their outer silhouette and leave palms intact.
  if(uv.x>.75)taper*=1.-stage.y*(1.-smoothstep(.287,.85,fract(uv.y*2.)))*.88;
  return taper;
}
`
// Thin only the foreground between a chase lens and its subject. Keep
// collision, crown shade, shadow maps and reflection geometry intact. One
// ray and one radius per view, no ray casting against thousands of cards.
const ray=/*glsl*/`
varying vec3 toLeaf;
uniform vec4 followPoint;
uniform vec3 windEye;
float visibility(float width){
  if(followPoint.w<=0.||distance(windEye,cameraPosition)>.035)return 1.;
  vec3 line=followPoint.xyz-windEye;
  float span=max(.01,dot(line,line));
  float t=dot(line,toLeaf)/span;
  if(t>=1.02)return 1.;
  float depth=t*sqrt(span);
  float border=.54+min(1.14,.17*sqrt(span));
  float radius=.62+followPoint.w*min(1.,max(.0,1.28*t));
  float side=length(toLeaf-t*line)/width;
  float outer=smoothstep(radius*.76,radius+border,side);
  return max(outer,smoothstep(.84,1.02,t))*smoothstep(.31,1.18,depth);
}
`
const position=/*glsl*/`
  #include <project_vertex>
  toLeaf=(instanceMatrix*vec4(transformed,1.)).xyz-cameraPosition;
`
const blades=coverage+/*glsl*/`
varying vec3 green,pigment;
varying float petals,distant;
`
export function materials(compact:boolean,noise:T.Texture,weather:Precipitation,veil:T.IUniform<T.Vector4>){
  const atlas=twigs(compact)
  // Match treeBand. Finish at 95% of the nominal radius, before even
  // the earliest seeded transition into the next tier (95.7%).
  const bandReach=compact?new T.Vector2(19,58):new T.Vector2(31,86)
  const follow={value:new T.Vector4(0,0,0,0)}
  const u={veil,skyTint:weather.uniforms.skyTint,followPoint:follow,bandReach:{value:bandReach},windEye:{value:new T.Vector3()},windClock:{value:0},
    windStrength:{value:1},surfaceNoise:{value:noise},cloud:{value:0},
    sunPower:{value:1},sunLight:{value:new T.Color()},sunDirection:{value:new T.Vector3()},
    leafTint:{value:new T.Color()},season:{value:0},wet:{value:0}}
  const canopy=new T.MeshBasicMaterial({fog:false,map:atlas,alphaTest:.34,alphaToCoverage:!compact,vertexColors:true,side:T.DoubleSide})
  canopy.onBeforeCompile=p=>{
    Object.assign(p.uniforms,u)
    p.vertexShader='#define WUSHAN_CROWN\nvarying vec3 toLeaf;\n'+wind+botanical+p.vertexShader.replace('#include <begin_vertex>','vec3 transformed=gust(position);grow();').replace('#include <project_vertex>',position)
    p.fragmentShader=ray+blades+treeFog(p.fragmentShader).replace('#include <map_fragment>',`
      vec4 tuft=texture2D(map,vMapUv);
      // Suppress the streaks from nearly edge-on cards. The atlas cells
      // are square in texels but twice as tall in UV space. Estimate their
      // projected compression from the two screen derivatives.
      vec2 a=dFdx(vMapUv)*vec2(2.,1.),b=dFdy(vMapUv)*vec2(2.,1.);
      float shape=2.*abs(a.x*b.y-a.y*b.x)/max(1.e-12,dot(a,a)+dot(b,b));
      float edgeMask=mix(.21,1.,smoothstep(.089,.54,shape));
      if(vMapUv.y<.5&&vMapUv.x>.25&&vMapUv.x<.75)edgeMask=1.;
      vec3 info=clamp(tuft.rgb/max(.44,tuft.a),.0,1.);
      diffuseColor.a=tuft.a*(1.+.61*distant)*mix(edgeMask,1.,distant)*clusters(vMapUv,info.r)*visibility(1.);
      float bloom=petals*smoothstep(.12,.88,info.g);
      float bright=smoothstep(.34,.93,info.r);
      vec3 blossom=pigment*mix(vec3(.91,.54,.74),vec3(1.07,1.12,1.05),bright);
      vec3 shade=green*mix(vec3(.76,.84,1.01),vec3(1.12,1.1,.97),bright);
      vec3 tone=mix(shade,blossom,bloom);
      vec3 twig=green*vec3(1.13,.54,.55);
      diffuseColor.rgb=mix(tone,twig,info.b)*(.153+1.31*info.r);
    `).replace('#include <color_fragment>','').replace('#include <alphatest_fragment>',leafEdge)
  }
  const barkFrame='varying vec3 stem; varying vec2 seed; varying float palm; varying vec2 wash;\n'
  const bark=new T.MeshLambertMaterial({vertexColors:true,fog:false})
  bark.onBeforeCompile=p=>{
    Object.assign(p.uniforms,u)
    p.vertexShader='varying vec3 toLeaf;\n'+wind+barkFrame+p.vertexShader
      .replace('#include <project_vertex>',position)
      .replace('#include <begin_vertex>',`
        vec3 transformed=gust(position);
        // Keep the grain in the still trunk frame. A broad specimen has
        // more fissures around its circumference at comparable spacing.
        vec3 scale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        stem=(position.y<-.2?transformed:position)*clamp(scale,vec3(.76),vec3(1.9));
        palm=instanceColor.r==5.?1.:0.;
        wash=vec2(position.y*scale.y,instanceColor.b);
        seed=fract(instanceColor.g*vec2(17.618,23.319));
        vColor.rgb=color;
      `)
    p.fragmentShader=ray+'uniform sampler2D surfaceNoise; uniform float wet;\n'+barkFrame+treeFog(p.fragmentShader)
      .replace('#include <opaque_fragment>',`
        float dither=fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        if(visibility(.53)<dither)discard;
        #include <opaque_fragment>
      `)
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        // Two oblique projections break up streaks at grazing angles. Use
        // the existing mipmapped terrain noise for both plates and pores.
        vec2 along=vec2(stem.x+.67*stem.z,stem.y+.17*stem.z);
        vec2 across=vec2(stem.z-.58*stem.x,stem.y-.13*stem.x);
        vec3 patches=texture2D(surfaceNoise,(along+across*.55)*.014+seed).rgb-.5;
        vec3 moss=texture2D(surfaceNoise,across*.051+patches.rg*.006+seed).rgb-.5;
        vec4 grain=texture2D(surfaceNoise,(along+patches.rg*.052+moss.gb*.019)*vec2(.237,.033)+seed)-.5;
        vec4 chips=texture2D(surfaceNoise,(across+moss.rg*.015+patches.bg*.039)*vec2(.303,.047)+seed)-.5;
        vec4 flakes=texture2D(surfaceNoise,(across+.24*along+moss.gr*.019+grain.rg*.008)*vec2(.77,.31)+seed)-.5;
        vec4 pores=texture2D(surfaceNoise,(along+.29*across+chips.gr*.004)*vec2(2.38,1.39)+seed)-.5;
        float texel=max(length(dFdx(stem)),length(dFdy(stem)));
        float closeUp=1.-smoothstep(.006,.026,texel);
        float fine=1.-smoothstep(.0011,.0067,texel);
        float split=grain.r+chips.g*.67+moss.b*.143+flakes.r*.15+pores.a*.074;
        float crack=(1.-smoothstep(.012,.103,abs(split)))*smoothstep(-.23,.19,chips.b+.49*grain.b);
        float lip=smoothstep(.07,.26,split);
        float layer=patches.g*.34+moss.r*.39+grain.g*.415+chips.r*.425;
        float flecks=(flakes.b*.354+flakes.g*.294)*closeUp+(pores.g*.39+pores.r*.196)*fine;
        float chaff=smoothstep(.17,.36,flakes.r+grain.a*.48+pores.b*.36);
        float ring=abs(fract(stem.y*7.3+.28*patches.r+.13*moss.g+.027*grain.b)-.5);
        float band=1.-smoothstep(.04,.23,ring);
        float rings=1.-smoothstep(.013,.087,ring);
        float fibre=1.+layer+flecks+(lip*.25+chaff*.19-crack*.54)*closeUp;
        float scar=(.11*band-(.48+.21*chips.r+.24*grain.g)*rings)*(1.-smoothstep(.019,.083,texel));
        float skin=mix(fibre,1.01+scar+.59*layer+flecks*.85,palm);
        diffuseColor.rgb*=max(.23,skin)*(.81+.22*smoothstep(-.121,.88,stem.y));
        float lichen=smoothstep(.244,.422,moss.b+patches.b*.42+grain.b*.28+flakes.g*.36+pores.r*.24);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.199,.212,.154)*(1.+flecks),lichen*(.53-.21*palm));
        if(wash.y>0.){
          float paint=1.-smoothstep(-.014,.009,wash.x-wash.y+chips.g*.061+grain.b*.026);
          vec3 lime=vec3(.668,.632,.56)*(.93+.28*grain.g+.17*pores.b+.22*patches.r);
          diffuseColor.rgb=mix(diffuseColor.rgb,lime,.88*paint);
        }
        diffuseColor.rgb*=mix(vec3(1.),vec3(.91,.953,1.04),palm)*(1.-.18*wet);
        // Height in metres. Fade its gradient after differentiation so
        // derivatives of the pixel footprint never enter the normal.
        float relief=.00364*layer+.00012*flakes.b+
          mix(.00078*lip-.00147*crack-.00035*chaff,.00051*band-.00144*rings,palm);
      `).replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec3 bx=cross(dy,normal),by=cross(normal,dx);
        float det=dot(dx,bx);
        vec3 slope=(dFdx(relief)*bx+dFdy(relief)*by)*sign(det)/max(abs(det),1.e-9);
        float facing=smoothstep(.167,.50,dot(normal,normalize(vViewPosition)))*closeUp;
        normal=normalize(normal-facing*slope*min(1.,.42/max(.001,length(slope))));
      `)
  }
  const depth=(leaves:boolean)=>{
    const mat=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,
      ...(leaves?{map:atlas,alphaTest:.42,side:T.DoubleSide}:{})})
    mat.vertexColors=leaves
    mat.onBeforeCompile=p=>{
      Object.assign(p.uniforms,u)
      if(leaves)p.fragmentShader=coverage+p.fragmentShader.replace('#include <map_fragment>',`
        vec4 mask=texture2D(map,vMapUv);
        float tint=clamp(mask.r/max(.44,mask.a),0.,1.);
        float sunward=(1.-stage.z)*(1.+stage.z*(2.*tint-1.));
        diffuseColor.a=mask.a*clusters(vMapUv,tint)*sunward;
      `)
      p.vertexShader=(leaves?'#define WUSHAN_CROWN\n':'')+wind+p.vertexShader.replace('#include <begin_vertex>','vec3 transformed=gust(position);')
    }
    return mat
  }
  return {grove:u,bark,canopy,atlas,follow:follow.value,woodDepth:depth(false),canopyDepth:depth(true),
    update(time:number,sky:Sky,eye:T.Vector3){
      u.windEye.value.copy(eye)
      u.windClock.value=time
      u.windStrength.value=1+weather.uniforms.rainfall.value*.87
      u.wet.value=weather.uniforms.wetness.value
      u.sunDirection.value.subVectors(sky.sun.position,sky.sun.target.position).normalize()
      u.sunLight.value.copy(sky.sun.color)
      u.sunPower.value=sky.outdoorSun*.334
      u.leafTint.value.copy(sky.leafTint)
      u.cloud.value=sky.overcast
      u.season.value=seasons[sky.season]
    }}
}

import {paving as metric} from '../content/landscape'
import {laneHeader,laneColour} from './grounds/lanes'
import {finishHeader,finishStone} from './sitePaint'
import {meadow,paving,shade,soil} from './groundPaint'
// SPDX-License-Identifier: MIT
// Material codes belong to the imported campus. The engine only supplies
// daylight, shadows, canopy exposure and weather. Vertex paint and the two
// sign atlases arrive in sRGB. Convert once before applying any lighting.
import {rangeFog} from './lighting/rangeFog'
import {room} from './lighting/room'
import {fixtureShadows} from './fixtureShadows'
import {firstWall} from './shellPlan'
import {bayVertex,bayFinish} from './skylineBays'
import {wallBand} from './sitePigments'
import {backingCorner} from './surfaceLayers'
import {latheVertex,latheStone,latheLighting} from './latheMaterial'
import {exterior,wall} from './exterior'
import {glazing,pane} from './glazing'
import {distantShadow} from './lighting/skyline'
import {imprint} from './lighting/imprint'
import {street} from './lighting/streetShader'
import {rainUniforms} from './precipitation'
import {beamVertex,beamFragment} from './vehicleBeam'

export const vertex=/*glsl*/`
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 ink;
#ifndef LABEL
  attribute float paneCorner;
  varying vec3 panel;
#endif
varying vec4 paint;
varying vec3 point,relative;
uniform vec3 sunDir;
void main(){
  paint=ink;
  #ifndef LABEL
    bool backing=paneCorner>${backingCorner}.;
    if(backing)panel=vec3(0.);
    else if(paneCorner>=${firstWall}.){
${bayVertex}
    }else if(paneCorner>255.){
${latheVertex}
    }else panel=vec3(mod(paneCorner,2.),mod(floor(paneCorner*.5),2.),floor(paneCorner*.25));
  #endif
  vec4 localPoint=vec4(position,1.);
  #ifdef USE_INSTANCING
    localPoint=instanceMatrix*localPoint;
  #endif
  vec4 world=modelMatrix*localPoint;
  point=world.xyz;
  // CPU-composed modelView subtracts the camera in double precision
  // before uploading the chunk transform. Multiplying P*V first loses
  // the depth difference between millimetre grout and a distant tread.
  vec4 view=modelViewMatrix*localPoint;
  relative=view.xyz*mat3(viewMatrix);
  ${beamVertex}
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    vDirectionalShadowCoord[0]=directionalShadowMatrix[0]*vec4(point+sunDir*.016,1.);
  #endif
  gl_Position=projectionMatrix*view;
  #ifndef LABEL
    // Depth order only, not a geometric offset. Leave a few 24-bit
    // depth units between survey underlay, lawn, asphalt, and markings.
    float kind=floor(ink.a*255.+.5);
    if(ink.b==0.&&(kind==4.||kind==7.||(kind>=100.&&kind<=103.))){
      panel=vec3((ink.rg*255.-128.)/127.,-1.);
      paint.rgb=(kind==4.?vec3(153.,183.,97.):kind==7.?vec3(99.,127.,66.):vec3(174.,170.,153.))/255.;
    }
    float rank=kind==9.?8.:(kind==4.||kind==7.)?6.:kind==5.?3.:0.;
    // Original trim, joints and backing share k0, often the exact
    // plane as well. Keep the dark ink in front of its light substrate.
    // Limit the depth bias as a depth unit expands with view distance.
    if(kind==0.||kind>=100.)rank=clamp((dot(paint.rgb,vec3(.30,.59,.11))-.65)*15.,-3.,3.);
    // A dark joint backing sits behind the stone. Preserve its original
    // close-up depth. At distance, retire the dark trim preference and
    // keep a few depth units in reserve for the facing layer.
    float taper=min(1.,1600./max(1.,view.z*view.z));
    if(backing&&projectionMatrix[2][3]!=0.){
      // Perspective projection derivative, in mm per 24-bit depth unit.
      float spacing=view.z*view.z*1.1920928955e-4/max(.000001,abs(projectionMatrix[3][2]));
      float relativeError=spacing/(paneCorner-${backingCorner}.);
      float reserve=min(3.,4./max(.001,relativeError));
      rank=mix(rank,reserve/taper,smoothstep(.02,.085,relativeError));
    }
    // Signed curved eave mortar. Clamp the retreat to a real depth of
    // about one centimetre with the campus camera, including distant LODs.
    if(kind==96.)rank=5.5;
    if(kind==97.){
      // Across adjacent quantised blocks, the same elevation can land
      // up to a millimetre apart. Preserve the reveal at arm's length.
      float metric=.0058*abs(projectionMatrix[3][2])/max(.0025,view.z*view.z);
      rank=max(5.5,metric/1.1920928955e-7);
    }
    if(kind==98.)rank=-3.5;
    if(kind==99.)rank=0.;
    gl_Position.z+=gl_Position.w*(rank*1.1920928955e-7)*taper;
  #endif
}`

export const fragment=rainUniforms+soil+rangeFog+/*glsl*/`
#include <common>
#include <shadowmap_pars_fragment>
${beamFragment}
${room}
${distantShadow}
${imprint}
${street}
varying vec4 paint;
varying vec3 point,relative;
uniform vec3 sunDir,lightColor;
uniform float day,sunPower,cloud;
uniform sampler2D label,surfaceNoise;
#ifndef LABEL
${glazing}
${finishHeader}
${fixtureShadows}
${latheStone}
#endif

float seed(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
#ifndef LABEL
${exterior}
${laneHeader}
#endif
float visibility(float d){
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    if(d>=28.)return 1.;
    DirectionalLightShadow light=directionalLightShadows[0];
    float s=getShadow(directionalShadowMap[0],light.shadowMapSize,light.shadowIntensity,
      light.shadowBias,light.shadowRadius,vDirectionalShadowCoord[0]);
    return mix(s,1.,smoothstep(19.,27.,d));
  #else
    return 1.;
  #endif
}
// Keep mortar and joints below a pixel from turning into stripes on a
// distant wall. The projection follows the dominant axis of each face.
float joints(vec2 uv,vec2 metres,float line,float pixel){
  vec2 cells=uv/metres;
  cells.x+=.5*mod(floor(cells.y),2.);
  vec2 edge=(.5-abs(fract(cells)-.5))*metres;
  return 1.-min(1.,line/max(.002,pixel))*(1.-smoothstep(.0,line+pixel,min(edge.x,edge.y)));
}
void main(){
  vec3 n=normalize(cross(dFdx(relative),dFdy(relative)));
  float d=length(relative);
  vec3 eye=normalize(-relative);
  float k=floor(paint.a*255.+.5),alpha=1.;
  vec3 tint=paint.rgb;
  #ifdef LABEL
    vec4 post=texture2D(label,paint.xy);
    if(post.a<.35)discard;
    tint=post.rgb;
  #endif
  #ifndef LABEL
    bool plantedEdge=k>=100.&&k<=103.;
    if(panel.z<-.001&&(plantedEdge||k==4.||k==7.)){
      vec2 slope=panel.xy/max(.001,-panel.z);
      vec3 grade=vec3(slope.x,sqrt(max(.001,1.-dot(slope,slope))),slope.y);
      n=normalize(mix(n,grade,.958*min(1.,-panel.z)));
    }
    if(plantedEdge||k>=96.&&k<=99.)k=0.;
    bool siteStone=k>=80.&&k<=87.;
    float lathe=k==19.?floor(panel.y*.25+.5):0.;
    if(lathe>.5){
      vec3 axis=normalize(panel-vec3(0.,lathe*4.,0.));
      n=dot(n,axis)<0.?-axis:axis;
    }
  #endif
${laneColour}
  float up=smoothstep(.6,.9,n.y);
  float facing=1.-clamp(dot(n,eye),0.,1.);
  float close=1.-smoothstep(9.,48.,d);
  float cosine=max(0.,dot(n,sunDir));
  vec2 field=transportAt(point,n);
  float sky=smoothstep(.016,.94,field.r);
  float lamp=field.g*(2.88/(1.+field.g*2.38));
  float bounce=sqrt(max(0.,field.r));
  float direct=visibility(d);
  #ifdef SKYLINE
    direct=min(direct,cityShadow(point,n,cosine,d));
  #endif
  float exposure=smoothstep(.015,.57,field.r);
  float sun=cosine*sunPower*direct*mix(.008,1.,exposure);
  vec3 ambient=mix(vec3(.071,.108,.19),vec3(.277,.346,.465),day);
  ambient*=.78+.295*n.y+.205*cloud;
  vec3 fill=vec3(.072,.066,.059)*(.89+.20*n.y)+vec3(.063,.081,.113)*day;
  vec3 pool=vec3(1.,.875,.715)*lamp*(.59+.25*n.y);
  ambient=mix(fill,ambient,.25*sky+.75*bounce)+pool;
  // Neutral light returning from lit tables, floors and partitions.
  // Apply before contact occlusion and only where the bake found lamps.
  ambient+=vec3(.142,.162,.166)*sqrt(lamp)*(1.-sky)*(.85-.29*n.y);
  ambient+=vec3(.072,.08,.087)*day*(1.-sky)*min(1.,bounce*3.2);
  vec3 specular=vec3(0.);
  vec3 emitted=vec3(0.);
  float smoothness=0.;
  float coat=0.;
  vec2 uv=abs(n.y)>.64?point.xz:vec2(abs(n.z)>abs(n.x)?point.x:point.z,point.y);
  float pixel=clamp(length(fwidth(uv))*.56,.001,.75);
  vec3 fleck=texture2D(surfaceNoise,uv*.153).rgb-.5;
  vec3 scale=texture2D(surfaceNoise,uv*.016).rgb-.5;
  float variation=texture2D(surfaceNoise,uv*.00108).r-.5;
  float fine=clamp(.56+variation*.28+scale.x*.11,0.,1.);
  #ifndef LABEL
    if(lathe>.5){
${latheLighting}
    }else if(k>=88.&&k<=95.){
      if(k==93.){
        // Translucence through leaves, using the same sky light as the stone.
        tint*=1.+.16*fleck.r;
        ambient+=vec3(.038,.092,.015)*day;
        sun+=.067*(1.-cosine)*day;
      }else if(k==92.){
        tint*=.8+fleck.r*.28+scale.b*.12;
      }else{
        vec2 cell=k==89.?${metric.clay.vec}:k==88.?${metric.slab.vec}:${metric.edge.vec};
        float joint=joints(uv,cell,k==89.?.0044:.0034,pixel);
        vec2 tile=uv/cell;tile.x+=.5*mod(floor(tile.y),2.);
        float varied=seed(floor(tile))-.5;
        tint*=.957+close*(.095*fleck.g+.085*scale.b+.098*varied)-(1.-joint)*.29;
        if(k==91.){
          float rail=abs(fract(uv.x/.041)-.5);
          tint*=.39+.61*smoothstep(.12,.18,rail);
        }
        smoothness=.13+.17*fine+.24*wetness;
        specular+=skyTint*(.012+.044*pow(facing,4.))*smoothness;
      }
    }else if(k==3.){
      // The surface mesh is now shared with physics. Keep only the old
      // vertical spillway faces. Discarding the top avoids coplanar seams.
      if(abs(n.y)>.001)discard;
      vec2 stream=point.xz+vec2(weatherTime*.23,-weatherTime*.125);
      float wave=texture2D(surfaceNoise,stream*vec2(.004,.052)).b-.5;
      float ripple=sin(stream.x*3.3+stream.y*6.4+wave*2.);
      float noise=wave*.23+ripple*.031;
      smoothness=.79;
      tint=mix(tint,vec3(.177,.364,.381),.36);
      specular+=skyTint*clamp(.06+facing*facing*.40+noise*.56,.03,.69);
      specular+=day*(1.-cloud*.84)*vec3(1.,.84,.65)*
        pow(clamp(dot(reflect(-eye,normalize(n+vec3(noise*.18,0.,noise))),sunDir),0.,1.),124.);
      specular+=skyTint*dropsOnWater(point.xz)*close*.16;
    }else if(k==1.&&panel.z<-.5){
${bayFinish}
    }else if(k==6.||k==70.||panel.z>.5){
      if(k==11.){
${wallBand}
      }else{
${pane}
      }
    }else if(k==4.||k==7.||k==8.||k==9.){
${meadow}
    }else{
      int id=pigment(paint.rgb);
${paving}
      else tint*=1.+(scale.x*.044+fleck.g*.051)*close;
      #ifdef LIUYI_LANES
        if(pitchCover>0.)tint=mix(tint,vec3(236.,233.,217.)/255.,pitchCover);
        if(crossCover>0.)tint=mix(tint,vec3(228.,192.,76.)/255.,crossCover*.91);
      #endif
      if(k>=40.&&k<=42.){
        tint*=.83+.17*joints(uv,vec2(.79,.47),.005,pixel);
        tint*=1.+(seed(floor(uv/vec2(.79,.47)))-.5)*.045;
      }
${wall}
      if(k==0.&&lightWeight>.001&&d<78.){
        if(lamp>.003)emitted=luminaire(paint.rgb,field.g);
        float polish=up*(1.-sky)*smoothstep(.57,.82,tint.r)*close;
        if(polish>.01){
          float grout=joints(uv,vec2(.82),.0032,pixel);
          tint*=1.-.165*polish*(1.-grout);
          smoothness=polish*(.62+.12*fleck.r);
          coat=polish*(.093+.246*facing*facing)*grout;
          float rim=.016+.182*pow(facing,3.8);
          specular+=(pool*1.65+vec3(.095,.108,.12)+skyTint*bounce)*smoothness*rim;
        }
      }
      if(up>.02&&wetness>.001&&(k==5.||k==0.||k>=40.)){
        float wet=min(1.,up*wetGround(point.xz)*sky*filmCover);
        smoothness=max(smoothness,wet*(.47+.47*fine+.084*scale.b));
        coat=max(coat,wet*close*(.127+.44*facing*facing)*(.79+scale.g*.42+fleck.b*.18));
        tint*=1.-wet*.153;
        specular+=skyTint*smoothness*(.014+.312*pow(facing,3.1));
        if(d<15.)specular+=skyTint*wet*dropsOnWater(uv)*close*.056;
      }
    }
${finishStone}
    #ifdef SITE_FINISH
    if(plantedEdge){
      float weight=clamp((paint.a*255.-100.)/3.,0.,1.);
      float lip=smoothstep(.0,.94,weight*(1.03+.21*scale.g+.19*fleck.x));
      vec3 stone=tint;
      tint=vec3(.600,.718,.380);
      k=4.;
      ${meadow}
      vec3 humus=mix(vec3(.42,.342,.241),vec3(.36,.397,.215),clamp(.6+fleck.r,0.,1.));
      tint=mix(mix(stone,humus,.62*lip),tint,smoothstep(.04,.935,lip));
      specular*=1.-lip;
      coat*=1.-lip;
      smoothness*=1.-lip;
      k=0.;
    }
    #endif
${shade}
    #ifdef FIXTURE_SHADOWS
      if(fixtureCount>0&&n.y>.992&&d<21.&&(k==5.||k==0.||siteStone)){
        vec2 shade=fixtureVisibility(point,reflectedSun)*(1.-smoothstep(14.,21.,d));
        ambient*=1.-.64*shade.x;
        sun*=1.-.91*shade.y*day*smoothstep(.045,.16,reflectedSun.y);
        specular*=1.-.7*shade.x;
        coat*=1.-.59*shade.x;
      }
    #endif
  #else
    ambient+=vec3(.155+.41*(1.-day));
  #endif
  #ifndef LABEL
    if((k==0.||siteStone)&&n.y>.94&&d<49.){
      float occ=obstruction(point)*(1.-smoothstep(28.,49.,d));
      ambient*=1.-vec3(.69,.665,.635)*occ;
      sun*=1.-.35*occ;
      specular*=1.-.53*occ;
      coat*=1.-.46*occ;
    }
  #endif
  vec3 base=sRGBTransferEOTF(vec4(max(vec3(.0),tint),1.)).rgb;
  vec3 lit=base*(ambient+lightColor*sun);
  lit+=sky*streetLight(point,n,eye,base,smoothness*wetness);
  if(k==30.)lit+=vec3(2.85,2.2,1.48)*streetGain;
  #if NUM_SPOT_LIGHTS > 0
    lit+=base*projectedLight(relative,n);
  #endif
  float glint=pow(max(0.,dot(n,normalize(sunDir+eye))),mix(22.,78.,smoothness));
  lit+=specular+smoothness*glint*.39*sun*lightColor;
  lit+=emitted;
  float fog=rangeFog(d);
  // Nearby enclosed surfaces sit in clear air. The view through a
  // window keeps its weather and the distant streaming veil is unchanged.
  fog*=1.-.91*(1.-exposure)*(1.-smoothstep(28.,65.,d));
  gl_FragColor=vec4(mix(lit,skyTint,fog),alpha+coat);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

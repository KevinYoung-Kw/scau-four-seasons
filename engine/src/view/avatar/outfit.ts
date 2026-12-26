// SPDX-License-Identifier: MIT
import { CanvasTexture, Color, DataTexture, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, SRGBColorSpace, Vector3, type Texture } from 'three'

import {garmentLayers,garmentUniforms,lowerCloth} from './separates'
import {ShirtStrain,drapeField,drapeVertex} from './drape'
import {clothSurface,combedHair,complexion,exposedSkin,fibres,workDetail,surfaceNormal,tailoring} from './surface'
import {cutPattern,technicalCloth} from './layers'
import {jersey,workwear} from './garment'
import {silkPrint} from './filament'
import type {Persona} from '../../systems/persona'
import {campusPatch,collectionCut,collectionCloth,sleeveNormal} from './collection'
import {pineCloth} from './pine'
import {daywearCloth} from './daywear'

export type OutfitId=Persona['outfit']
export type AvatarOutfit=OutfitId|'campus'|'sport'
export function outfitId(value:AvatarOutfit):OutfitId{
  return value==='sport'?'court':value==='campus'?'home':value
}

/** The badge and number share an atlas. The bounds below are in the rest
 * pose, so the design bends with the athlete instead of sliding over the UVs. */
function printing(){
  if(typeof document==='undefined')return new DataTexture(new Uint8Array(4),1,1)
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=512
  const c=sheet.getContext('2d')!
  c.textAlign='center'
  c.textBaseline='middle'
  c.fillStyle=c.strokeStyle='#fff7e2'
  c.lineJoin='round'
  c.font='bold 34px Arial, sans-serif'
  for(let i=0;i<6;i++){
    const a=i-2.5
    c.save()
    c.translate(256+39*a,47+a*a*1.77)
    c.rotate(a*.091)
    c.fillText('WUSHAN'[i],0,0)
    c.restore()
  }
  // Outlined block type in a fixed aspect ratio, including on Android.
  const figures=[
    [[132,116],[161,87],[216,87],[245,116],[245,279],[216,308],[161,308],[132,279]],
    [[166,126],[172,120],[205,120],[211,126],[211,269],[205,275],[172,275],[166,269]],
    [[270,87],[381,87],[381,119],[320,308],[282,308],[346,120],[303,120],[303,146],[270,146]]
  ]
  c.beginPath()
  for(const polygon of figures){
    for(const [i,[x,y]] of polygon.entries())if(i===0)c.moveTo(x,y);else c.lineTo(x,y)
    c.closePath()
  }
  c.lineWidth=11;c.strokeStyle='#efd088';c.stroke()
  c.lineWidth=8;c.strokeStyle='#084039';c.stroke()
  c.fill('evenodd')
  c.lineWidth=4;c.strokeStyle='#fff7e2'
  // Small woven crest for both shirts, below the back print in the atlas.
  c.beginPath()
  c.moveTo(205,382);c.lineTo(307,382);c.lineTo(300,449)
  c.quadraticCurveTo(295,464,256,482);c.quadraticCurveTo(217,464,212,449)
  c.closePath();c.stroke()
  c.beginPath()
  c.moveTo(226,400);c.lineTo(241,447);c.lineTo(256,413);c.lineTo(271,447);c.lineTo(286,400)
  c.lineWidth=8;c.stroke()
  const texture=new CanvasTexture(sheet)
  texture.flipY=false
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return texture
}

// Every body cut from one source samples the same ink and threads. Keep
// the choice of print, fit, expression and colour private to the wearer.
type Fabric={printed:Texture;fibreMap:Texture;silk?:Texture;vintage?:Texture;users:number}
const fabrics=new WeakMap<Texture,Fabric>()
function borrowFabric(source:Texture){
  let shared=fabrics.get(source)
  if(!shared){
    shared={printed:printing(),fibreMap:fibres(),users:0}
    fabrics.set(source,shared)
  }
  shared.users++
  return shared
}

// Median of the uncovered Mint arms and neck after the skin grain pass.
// Compare both midtones in linear space, once per change, never per pixel.
const mintSkin=new Color(0xdaad9e)
export function outfit(texture:Texture){
  const material=new MeshStandardMaterial({roughness:.86,metalness:0,map:texture})
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  const fabric=borrowFabric(texture),{printed,fibreMap}=fabric,badge={value:printed}
  let released=false
  const strain=new ShirtStrain(),separates=garmentLayers()
  const collection={value:0},skinGain={value:new Vector3(-1,0,0)},tone=new Color()
  const uniform={value:0},mouth={value:0},layers={value:new Vector3()},eyes={value:new Vector3()},soaked={value:new Vector3(-.15,-.15,0)}
  // Skin, shadow and reflected silhouette resolve the same sleeve corners.
  const shape=(shader:string)=>drapeField+cutPattern+collectionCut+'attribute float sleeve;\n'+shader
    .replace('#include <begin_vertex>','#include <begin_vertex>\n'+drapeVertex+
      '\ntransformed+=overlayer(position,sleeve);\nif(collection>0)transformed+=cutSuit(position,sleeve);')
  depth.onBeforeCompile=program=>{
    program.uniforms.strain=strain
    program.uniforms.scapula=strain.scapula
    program.uniforms.layers=layers
    program.uniforms.collection=collection
    program.uniforms.pocketOpen=mouth
    program.vertexShader=shape(program.vertexShader)
  }
  material.customProgramCacheKey=()=>'wushan-kit'
  material.onBeforeCompile=program=>{
    Object.assign(program.uniforms,separates.uniforms)
    program.uniforms.printed=badge
    program.uniforms.skinGain=skinGain
    program.uniforms.collection=collection
    program.uniforms.fibreMap={value:fibreMap}
    program.uniforms.sport=uniform
    program.uniforms.layers=layers
    program.uniforms.pocketOpen=mouth
    program.uniforms.strain=strain
    program.uniforms.scapula=strain.scapula
    program.uniforms.gaze=eyes
    program.uniforms.soaked=soaked
    program.vertexShader='varying vec4 kit; varying float waterHeight;\n'+shape(program.vertexShader)
      .replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\n'+sleeveNormal)
      .replace('#include <begin_vertex>','#include <begin_vertex>\nkit=vec4(position,sleeve);')
      .replace('#include <skinning_vertex>','#include <skinning_vertex>\nwaterHeight=(mat3(modelMatrix)*transformed).y;')
    program.fragmentShader=garmentUniforms+drapeField+'uniform int collection; uniform sampler2D fibreMap; uniform sampler2D printed; uniform float sport; uniform vec3 gaze, soaked, layers, skinGain; varying float waterHeight; varying vec4 kit;\n'+program.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
      vec3 p=kit.xyz;
      float x=abs(p.x),arm=kit.w;
      vec3 original=diffuseColor.rgb;
      float brightness=dot(original,vec3(.299,.587,.114));
      float skin=smoothstep(.06,.2,(original.r-original.b)/max(.03,original.r));
      bool torso=p.y>.867 && p.y<1.512 && (arm<.47||p.y>1.197);
      ${clothSurface}
      if(torso){
        vec3 cloth=vec3(.84,.753,.598);
        vec3 green=vec3(.016,.118,.095);
        if(sport>.5){
          cloth=vec3(.018,.154,.124);
          // Narrow raglan piping runs from the neckline to each sleeve.
          float seam=x+.366*(p.y-1.464)-.087;
          float band=smoothstep(-.004,.002,seam);
          cloth=mix(cloth,green,band);
          float thread=(1.-smoothstep(.001,.0034,abs(seam)))*smoothstep(1.213,1.236,p.y);
          cloth=mix(cloth,vec3(.88,.646,.241),.90*thread);
          if(p.z>.081&&p.y>1.132&&p.y<1.409&&x<.124){
            vec2 t=vec2(.5+p.x/.314,(1.409-p.y)*2.34);
            vec4 decal=texture2D(printed,t);
            vec2 edge=abs(t-vec2(.5,.32));
            float interior=1.-smoothstep(.935,1.,max(edge.x/.387,edge.y/.32));
            cloth=mix(cloth,decal.rgb,decal.a*interior);
          }
        }else{
          float hem=1.-smoothstep(.001,.003,abs(p.y-.924));
          cloth*=1.-.075*hem;
        }
        if(p.z<-.023&&abs(p.x+.083)<.036&&abs(p.y-1.309)<.036){
          vec2 t=vec2(.5-(p.x+.083)/.223,.844-(p.y-1.309)/.224);
          vec4 decal=texture2D(printed,t);
          vec2 edge=abs(t-vec2(.5,.844));
          float interior=1.-smoothstep(.119,.15,max(edge.x,edge.y));
          cloth=mix(cloth,sport>.5?decal.rgb:green,decal.a*interior);
        }
        if(p.x>.086&&p.x<.127&&p.z<-.04&&abs(p.y-.913)<.007)
          cloth=sport>.5?vec3(.79,.555,.19):green;
        ${tailoring}
        if(collection==0){
          ${jersey}
        }
      }
      ${workDetail}
      ${workwear}
      if(p.y<.018)diffuseColor.rgb*=vec3(.22,.24,.26);
      ${complexion}
      ${combedHair}
      if(collection==10){
        ${pineCloth}
      }else if(collection>=5){
        ${daywearCloth}
      }else if(collection>0){
        ${collectionCloth}
      }else{
        ${technicalCloth}
      }
      ${lowerCloth}
      if(arm<.14&&x>.126&&p.y>.685&&p.y<.868){
        // Bartacks, a rolled edge and paired topstitching, all in bind
        // coordinates so the seams follow leg flexion and the hip.
        float fromLip=p.y-.839-.31*(p.z-.018);
        float front=1.-smoothstep(.048,.072,abs(p.z-.01));
        float wrap=smoothstep(.139,.172,x)*front;
        float occlusion=1.-smoothstep(.002,.009+texel,abs(fromLip));
        float rim=1.-smoothstep(.002,.006+texel,abs(fromLip+.008));
        float thread=1.-smoothstep(.0005,.002+texel,abs(abs(fromLip+.014)-.002));
        float tack=smoothstep(.038,.05,abs(p.z-.01))*(1.-smoothstep(.006,.01,abs(fromLip+.006)));
        diffuseColor.rgb*=1.+wrap*(.24*rim-.61*occlusion);
        diffuseColor.rgb+=vec3(.036,.039,.04)*wrap*(.53*rim+.89*thread+.4*tack);
        relief+=wrap*(.0028*rim-.0028*occlusion+.00056*thread);
      }
      ${exposedSkin}
      // Use posed height for submersion and bind height for retained
      // moisture so a wet sleeve stays wet when the arm comes back up.
      float under=smoothstep(-.031,.019,soaked.x-waterHeight);
      float damp=smoothstep(-.108,.039,soaked.y-p.y+.067*grain.a);
      float wet=max(under,max(.72*damp,.48*soaked.z));
      float cloth=max(cotton,float(p.y<.871&&arm<.22));
      diffuseColor.rgb*=1.-wet*(.093+.30*cloth);
      polish*=1.-wet*(.476-.17*cloth);
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=polish;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n'+surfaceNormal)
  }
  return {material,depth,fibreMap,strain,setSeparates:separates.set,
    dispose(){
      if(released)return
      released=true
      material.dispose();depth.dispose()
      if(--fabric.users===0){
        fabrics.delete(texture)
        printed.dispose();fibreMap.dispose()
        fabric.vintage?.dispose();fabric.silk?.dispose()
      }
    },
    // The caller supplies the portrait’s unlit sRGB midtone.
    setComplexion(rgb?:Vector3){
      const gain=skinGain.value
      if(!rgb||!Number.isFinite(rgb.x+rgb.y+rgb.z)){gain.set(-1,0,0);return}
      gain.copy(rgb).clampScalar(0,1)
      tone.setRGB(gain.x,gain.y,gain.z,SRGBColorSpace)
      gain.set(tone.r/mintSkin.r,tone.g/mintSkin.g,tone.b/mintSkin.b)
    },
    setPocket(u:number){mouth.value=u},
    setEyes(x:number,y:number,blink:number){eyes.value.set(x,y,blink)},
    setWet(depth:number,height:number,rain:number){soaked.value.set(depth,height,rain)},
    setOutfit(value:AvatarOutfit|'track',kite=false){
      const style=value==='track'?'varsity':outfitId(value)
      collection.value=value==='track'?4:style==='weave'?1:style==='varsity'?2:style==='expedition'?3:
        style==='scholar'?5:style==='kapok'?6:style==='mist'?7:style==='sprig'?8:style==='relay'?9:style==='pine'?10:0
      badge.value=typeof document==='undefined'?printed:style==='weave'?(fabric.silk??=silkPrint()):
        style==='varsity'&&value!=='track'?(fabric.vintage??=campusPatch()):printed
      uniform.value=Number(style==='court')
      layers.value.set(uniform.value,Number(style==='trail'),Number(kite))
    }}
}

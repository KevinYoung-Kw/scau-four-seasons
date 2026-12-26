// SPDX-License-Identifier: MIT
// Filter original sub-pixel glyphs as a linear, mipmapped material. The
// existing panel stays in place with its original face and instance IDs.
import * as T from 'three'
import {decodeBase64} from '../app/base64'
export type Card={node:string;size:number[];rect:number[];inks:string;pixels:string;meshes:(string|number)[][]}
const bound=new WeakSet<T.Mesh>()
export function unpackCard(card:Card){
  const [w,h]=card.size
  if(w!==768||h!==432||card.rect.length!==4||!card.rect.every(Number.isFinite)||
    card.rect[2]<=0||card.rect[3]<=0||card.inks.length>350_000||card.pixels.length>2*w*h*1.34)
    throw Error('Unexpected display raster')
  const palette=decodeBase64(card.inks),pixels=decodeBase64(card.pixels)
  const n=palette.length/4,width=n<=256?1:2
  if(!Number.isInteger(n)||n<1||n>65535||pixels.length!==w*h*width)throw Error('Unexpected display palette')
  // Copy all four channels at once. Both views have the same native byte
  // order. Only the two-byte palette indices have a specified endianness.
  const ink=new Uint32Array(palette.buffer),data=new Uint32Array(w*h)
  for(let i=0,j=0;i<pixels.length;i+=width,j++){
    const slot=width===1?pixels[i]:pixels[i]+256*pixels[i+1]
    if(slot>=n)throw Error('Invalid ink')
    data[j]=ink[slot]
  }
  return new Uint8Array(data.buffer)
}
export function displayInk(root:T.Object3D,cards:Card[]){
  let applied=0
  const groups=new Map<string,T.InstancedMesh[]>()
  root.traverse(o=>{
    if(!(o instanceof T.InstancedMesh))return
    const name=o.userData.name??o.parent?.userData.name
    if(!groups.has(name))groups.set(name,[])
    groups.get(name)!.push(o)
  })
  for(const card of cards){
    const meshes=groups.get(card.node)
    if(!meshes||meshes.length!==card.meshes.length||meshes.some(o=>bound.has(o)))continue
    const parts=card.meshes.map(([material,faces,n,copies])=>meshes.find(o=>o.material instanceof T.MeshStandardMaterial&&
      o.material.name===material&&o.geometry.index?.count===3*Number(faces)&&o.geometry.getAttribute('position').count===n&&o.count===copies))
    const [o,light]=parts
    if(!o||!parts.every(Boolean)||o.material instanceof Array||!(o.material instanceof T.MeshStandardMaterial)||
      o.material.name!=='paint'||card.meshes.length>2||light&&card.meshes[1][0]!=='light')continue
    const [w,h]=card.size
    const ink=new T.DataTexture(unpackCard(card),w,h,T.RGBAFormat)
    ink.generateMipmaps=true
    ink.anisotropy=4
    ink.minFilter=T.LinearMipmapLinearFilter
    ink.magFilter=T.LinearFilter
    ink.needsUpdate=true

    const [left,bottom,width,height]=card.rect,g=o.geometry,index=g.index!,position=g.getAttribute('position')
    const uv=new Float32Array(position.count*2).fill(-1)
    for(let j=12;j<18;j++){
      const i=index.getX(j)
      uv[2*i]=T.MathUtils.clamp((position.getZ(i)-left)/width,0,1)
      uv[2*i+1]=T.MathUtils.clamp((position.getY(i)-bottom)/height,0,1)
    }
    g.setAttribute('displayUV',new T.BufferAttribute(uv,2))
    // A draw range keeps raycast ordinals and the original GLB buffers.
    g.setDrawRange(0,36)
    // Distance culling can toggle visibility again. The emissive pigment
    // is now in the atlas, so keep its old glyph primitives out of draws.
    if(light){light.visible=false;light.geometry.setDrawRange(0,0)}
    const original=o.material,m=original.clone(),old=original.onBeforeCompile
    const key=original.customProgramCacheKey()+'-display-ink-v1'
    m.customProgramCacheKey=()=>key
    // siteStream owns textures on the material and releases them at eviction.
    Object.assign(m,{displayInk:ink})
    m.onBeforeCompile=(s,r)=>{
      old.call(m,s,r)
      s.uniforms.displayInk={value:ink}
      s.vertexShader='attribute vec2 displayUV; varying vec2 inkUV;\n'+s.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\ninkUV=displayUV;')
      s.fragmentShader='uniform sampler2D displayInk; varying vec2 inkUV;\n'+s.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
        vec4 glyphs=texture2D(displayInk,inkUV);
        if(inkUV.x>=-.001){
          diffuseColor.rgb=glyphs.rgb;
          totalEmissiveRadiance+=vec3(.57,.68,.74)*glyphs.a;
        }`)
    }
    o.material=m
    for(const part of meshes)bound.add(part)
    applied++
  }
  return applied
}

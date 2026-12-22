// SPDX-License-Identifier: MIT
import type {Group,BufferGeometry,Material} from 'three'
import type {ExtraHost} from '../../src/app/extraApi'
import type {Vec} from '../../src/content/schema'
import {expandAsset} from './compressed'

type Graphics=ExtraHost['gfx']
declare const __OUTING_PLANE__:Record<string,string>
// Only release our own geometry. Rendered campus items and equipment share
// geometry, textures and programs with the campus view.
export class FieldArt{
  private owned=new Set<{dispose():void}>()
  private palette=new Map<number,Material>()
  private disposed=false
  private unit
  private ball
  constructor(readonly T:Graphics){
    this.unit=this.keep(new T.BoxGeometry())
    this.ball=this.keep(new T.SphereGeometry(1,20,12))
  }
  keep<T extends {dispose():void}>(resource:T){if(this.disposed)resource.dispose();else this.owned.add(resource);return resource}
  tint(color:number){
    if(!this.palette.has(color))this.palette.set(color,this.keep(new this.T.MeshStandardMaterial({color,roughness:.85,metalness:.025})))
    return this.palette.get(color)!
  }
  part(parent:Group,shape:BufferGeometry,color:number,p:Vec,size:Vec){
    const m=new this.T.Mesh(shape,this.tint(color))
    m.position.fromArray(p);m.scale.fromArray(size);parent.add(m)
    return m
  }
  block(parent:Group,color:number,p:Vec,size:Vec){return this.part(parent,this.unit,color,p,size)}
  ellipse(parent:Group,color:number,p:Vec,size:Vec){return this.part(parent,this.ball,color,p,size)}
  plane(){
    const {T}=this,root=new T.Group(),props:Group[]=[]
    const assets=__OUTING_PLANE__
    const grain=this.keep(T.materialMap(assets['metal_plate_02_rough.webp'],4))
    const normal=this.keep(T.materialMap(assets['metal_plate_02_nor_gl.webp'],4))
    const patina=this.keep(T.materialMap(assets['metal_plate_02.webp'],7))
    const finishes:Record<string,number>={ivory:0xede8d7,paint:0x28514a,rubber:0x1c2325,accent:0xc6682e,metal:0x93928c,light:0xf7de92,glass:0x214458}
    void expandAsset(assets['commuter.glb.gz']).then(T.decodeCarryModel).then(scene=>{
      scene.updateMatrixWorld(true)
      scene.traverse(part=>{
        if(part.name.startsWith('propeller')&&part.children.length)props.push(part as Group)
        if(!(part instanceof T.Mesh))return
        const src=part.material,name=src.name
        const painted=['paint','ivory','accent'].includes(name)
        this.keep(part.geometry)
        T.textileUV(part,.77)
        this.keep(part.geometry)
        this.keep(src)
        const material=this.keep(new T.MeshStandardMaterial({
          color:finishes[name]??0xdcdad1,metalness:name==='metal'?.64:painted?.22:.05,
          normalMap:painted?normal:null,roughnessMap:painted?grain:null,metalnessMap:painted?patina:null,
          roughness:name==='rubber'?.92:name==='glass'?.16:.77
        }))
        if(name==='light')material.emissive.setHex(0x824d18)
        material.normalScale.set(.22,.22)
        // Use metre coordinates from the unscaled GLB for insignia, access
        // panels and leading edges. Keep the original propeller pivots.
        if(painted||name==='glass'){
          const coord=part.geometry.getAttribute('position')
          const values=new Float32Array(coord.count*3),vertex=new T.Vector3()
          for(let i=0;i<coord.count;i++){
            vertex.fromBufferAttribute(coord,i).applyMatrix4(part.matrixWorld)
            values.set(vertex.toArray(),i*3)
          }
          part.geometry.setAttribute('aircraftCoord',new T.Float32BufferAttribute(values,3))
          material.customProgramCacheKey=()=>'commuter-'+name
          material.onBeforeCompile=shader=>{
            shader.vertexShader='attribute vec3 aircraftCoord; varying vec3 wing;\n'+shader.vertexShader
              .replace('#include <begin_vertex>','#include <begin_vertex>\nwing=aircraftCoord;')
            shader.fragmentShader='varying vec3 wing;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
              #include <color_fragment>
              vec3 ivory=vec3(.83,.817,.722),gold=vec3(.94,.43,.106),jade=vec3(.021,.117,.106);
              float x=abs(wing.x),y=wing.y,z=wing.z;
              // Wing-tip visibility bands and removable inspection panels.
              if(${name==='paint'?'true':'false'}){
                if(x>1.12&&z>-.52){
                  if(x>5.55)diffuseColor.rgb=gold;
                  else if(x>5.22||(x>4.99&&x<5.06))diffuseColor.rgb=ivory;
                  float seam=min(abs(z+.14),abs(fract(x*.82+.5)-.5));
                  diffuseColor.rgb*=mix(.48,1.,smoothstep(.002,.012,seam));
                  if(z>1.64-x*.154)diffuseColor.rgb=mix(diffuseColor.rgb,ivory,.21);
                }
                if(z<-3.36&&y>2.21){
                  if(y>3.04)diffuseColor.rgb=gold;
                  if(y>2.83&&y<2.98)diffuseColor.rgb=ivory;
                }
              }
              if(${name==='ivory'?'true':'false'}){
                if(x<1.02){
                  float band=abs(y-1.328+.047*z);
                  if(band<.088)diffuseColor.rgb=jade;
                  if(band>.105&&band<.143)diffuseColor.rgb=gold;
                  float seam=abs(fract(z*1.34+.24)-.5);
                  diffuseColor.rgb*=mix(.82,1.,smoothstep(.0,.009,seam));
                  if(z>4.17)diffuseColor.rgb=jade;
                }
                if(x>1.15&&z>2.72)diffuseColor.rgb=mix(jade,ivory,.07);
              }
              if(${name==='glass'?'true':'false'})diffuseColor.rgb+=vec3(.06,.13,.2)*smoothstep(1.6,2.32,y);
            `)
          }
        }
        if(name==='paint'||name==='ivory')material.emissive.setHex(name==='paint'?0x0c211e:0x37342d)
        part.material=material
        part.castShadow=part.receiveShadow=true
      })
      if(this.disposed)return
      scene.position.y=-1.31
      root.add(scene)
    })
    return {root,props}
  }
  // Arched ram-air canopy. Each cell has a rounded top, a lower skin, open
  // leading edge and closed outer ribs. Lines terminate at the harness.
  wing(primary:number){
    const {T}=this,root=new T.Group(),cols=[primary,0xeee4cb,0x253939]
    const points:number[][]=[[],[],[]],lines:number[]=[],seams:number[]=[]
    const vertex=(u:number,v:number,lower=false):Vec=>{
      const x=(u-4.5)/4.5
      const bulge=Math.abs(Math.sin(u*Math.PI))
      const arch=Math.sqrt(Math.max(.1,1-.72*x*x))
      return [3.7*x,3.25+arch*2.3+(lower?-.11*bulge:.42+.13*bulge)*Math.sqrt(1-v)-.27*v*v+.012*Math.sin(v*23+u*3)*bulge,(v-.48)*2.78+.57*x*x]
    }
    function quad(list:number[],a:Vec,b:Vec,c:Vec,d:Vec){list.push(...a,...b,...c,...a,...c,...d)}
    for(let k=0;k<9;k++){
      const paint=points[k===0||k===8?2:k===2||k===6?1:0]
      for(let j=0;j<8;j++){
        const u=k+j/8,r=u+.125
        for(let i=0;i<8;i++){
          const v=i/8,b=v+.125
          quad(paint,vertex(u,v),vertex(u,b),vertex(r,b),vertex(r,v))
          quad(paint,vertex(u,v,true),vertex(r,v,true),vertex(r,b,true),vertex(u,b,true))
          if(!j||k===8&&j===7){
            const x=!j?u:r
            quad(points[2],vertex(x,v),vertex(x,b),vertex(x,b,true),vertex(x,v,true))
            seams.push(...vertex(x,v),...vertex(x,b))
          }
        }
      }
    }
    for(const u of [0,1,2,3,4,5,6,7,8,9])for(const v of [.14,.45,.81]){
      const side=u<4.5?-1:1
      const joint:Vec=[side*(.4+.12*Math.abs(u-4.5)),2.85,(v-.46)*.74]
      lines.push(...vertex(u,v,true),...joint,...joint,side*.22,1.29,.07)
    }
    const hem=this.keep(new T.BufferGeometry())
    hem.setAttribute('position',new T.Float32BufferAttribute(seams,3))
    root.add(new T.LineSegments(hem,this.keep(new T.LineBasicMaterial({color:0x805943}))))
    for(let i=0;i<3;i++){
      const geometry=this.keep(new T.BufferGeometry())
      geometry.setAttribute('position',new T.Float32BufferAttribute(points[i],3))
      geometry.computeVertexNormals()
      const cloth=T.fabricMaps()
      const fabric=this.keep(new T.MeshStandardMaterial({color:cols[i],side:T.DoubleSide,roughness:.99,
        map:cloth.linen,normalMap:cloth.ripstop,roughnessMap:cloth.grain,metalness:0}))
      fabric.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
          // Retain the cloth's luminance variation without dyeing the canopy green.
          float luma=dot(texture2D(map,vMapUv).rgb,vec3(.2126,.7152,.0722));
          diffuseColor.rgb*=clamp(luma*1.74,.78,1.16);
          vec2 fabricUV=vRoughnessMapUv;
          vec2 rip=abs(fract(fabricUV*vec2(36.,48.))-.5);
          float weave=1.-smoothstep(.025,.078,min(rip.x,rip.y));
          float fade=1.-smoothstep(.015,.16,length(fwidth(fabricUV)));
          diffuseColor.rgb*=1.-.07*weave*fade;
        `)
      }
      const piece=new T.Mesh(geometry,fabric)
      T.textileUV(piece,.33)
      root.add(piece)
    }
    const cords=this.keep(new T.BufferGeometry())
    cords.setAttribute('position',new T.Float32BufferAttribute(lines,3))
    root.add(new T.LineSegments(cords,this.keep(new T.LineBasicMaterial({color:0x243435}))))
    return root
  }
  beacon(code:string){
    const {T}=this,root=new T.Group()
    const line=this.keep(new T.MeshBasicMaterial({color:0x6cffbc,side:T.DoubleSide,transparent:true,opacity:.95,depthWrite:false}))
    const halo=new T.Mesh(this.keep(new T.RingGeometry(2.61,2.8,64)),line)
    halo.rotation.x=-Math.PI/2;halo.position.y=.065
    const beam=this.keep(new T.MeshBasicMaterial({color:0x6cfecb,side:T.DoubleSide,transparent:true,opacity:.1,depthWrite:false}))
    const fence=new T.Mesh(this.keep(new T.CylinderGeometry(2.69,2.69,1.37,48,1,true)),beam)
    fence.position.y=.71
    const canvas=document.createElement('canvas');canvas.width=canvas.height=128
    const c=canvas.getContext('2d')!
    c.beginPath();c.roundRect(9,9,110,110,30);c.fillStyle='#132e32';c.fill()
    c.strokeStyle='#7dffd0';c.lineWidth=7;c.stroke()
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#eeffdd';c.font='900 80px Arial';c.fillText(code,64,69)
    const map=this.keep(new T.CanvasTexture(canvas));map.colorSpace=T.SRGBColorSpace
    const marker=new T.Sprite(this.keep(new T.SpriteMaterial({map,transparent:true,depthWrite:false})))
    root.add(halo,fence,marker)
    return {root,marker,beam,line}
  }
  dispose(){this.disposed=true;for(const obj of this.owned)obj.dispose();this.owned.clear()}
}

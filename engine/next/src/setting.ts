// SPDX-License-Identifier: MIT
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {unpack,type Atlas,type SurfaceData,type Page} from '../../src/content/surface'
import {decodeFragment,type Fragment} from '../../src/view/pageGeometry'
import {alignJoints} from '../../src/view/joints'
import {twigs} from '../../src/view/botany/atlas'
import {tree,family,families} from '../../src/view/botany/forms'
import {bytes,dist,type XZ} from './ground'
import {h,site,seats,additions} from './court'

function grove(s:SurfaceData,scene:T.Scene){
 const leaf=twigs(true)
 const foliage=new T.MeshLambertMaterial({side:T.DoubleSide,map:leaf,alphaTest:.32})
 foliage.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',[
    'vec4 a=texture2D(map,vMapUv);',
    'diffuseColor.a=a.a;',
    'vec3 greens=mix(vec3(.027,.093,.037),vec3(.34,.56,.079),pow(a.r,1.75));',
    'diffuseColor.rgb=mix(mix(greens,vec3(.16,.096,.06),a.b),vec3(.99,.56,.62),a.g);'
   ].join('\n'))
 }
 const bark=new T.MeshLambertMaterial({vertexColors:true})
 const groups=[0,1,2].flatMap(level=>families.map(kind=>{
   const shape=tree(kind,level,true)
   const pair=[new T.InstancedMesh(shape.leaves,foliage,340),new T.InstancedMesh(shape.wood,bark,340)]
   for(const m of pair){m.count=0;m.frustumCulled=false;m.castShadow=!level;m.receiveShadow=true;scene.add(m)}
   return [pair]
 })).flat()
 let last:XZ={x:Infinity,z:Infinity}
 const matrix=new T.Matrix4(),scale=new T.Vector3()
 return (eye:XZ)=>{
   if(dist(eye,last)<4)return
   last={x:eye.x,z:eye.z}
   for(const pair of groups)for(const m of pair)m.count=0
   const b=s.trees
   for(let i=0;i<b.length;i+=6){
     const x=b[i],y=b[i+1],z=b[i+2],d=(eye.x-x)**2+(eye.z-z)**2
     if(d>145**2)continue
     const level=d<28**2?0:d<59**2?1:2
     matrix.makeRotationY(i*.249).scale(scale.set(b[i+3]*.25,b[i+4]*.1,b[i+3]*.24)).setPosition(x,y,z)
     const pair=groups[level*families.length+family(b[i+5])]
     for(const m of pair)if(m.count<340)m.setMatrixAt(m.count++,matrix)
   }
   for(const pair of groups)for(const m of pair){m.visible=m.count>0;m.instanceMatrix.needsUpdate=true}
 }
}
const rgb=Array.from({length:256},(_,i)=>Math.round(255*new T.Color(i/255,0,0).convertSRGBToLinear().r))
function style(){
 const m=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
 m.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec3 groundPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngroundPoint = (modelMatrix * vec4(position,1.)).xyz;')
   shader.fragmentShader='varying vec3 groundPoint;\n'+shader.fragmentShader.replace('#include <color_fragment>',[
    '#include <color_fragment>',
    'vec2 uv=groundPoint.xz;',
    'float grit=fract(52.982*fract(dot(floor(uv*125.),vec2(.06711056,.00583715))))-.5;',
    'vec2 cell=uv*vec2(1.32,2.64);cell.x+=mod(floor(cell.y),2.)*.5;',
    'vec2 grid=min(fract(cell),1.-fract(cell))/max(fwidth(cell),vec2(.001));',
    'float seam=1.-smoothstep(.04,.76,min(grid.x,grid.y));',
    'vec3 face=normalize(cross(dFdx(groundPoint),dFdy(groundPoint)));',
    'float paving=step(.9,abs(face.y))*step(1.995,groundPoint.y)*step(groundPoint.y,2.04)*step(625.,groundPoint.x)*step(546.,groundPoint.z);',
    'diffuseColor.rgb*=(1.+grit*.067 - seam*paving*.2);'
   ].join('\n'))
 }
 return m
}
function distance(b:Page,p:XZ){return Math.max(0,b[4]-p.x,p.x-b[7],b[6]-p.z,p.z-b[9])}
export class Setting{
 private paint=style()
 private materials:T.Material[]=[this.paint,new T.MeshPhongMaterial({color:0x579dba,specular:0xaedbec,shininess:65,side:T.DoubleSide})]
 private loaded=new Map<Page,T.Group>()
 private wait=new Set<Page>()
 private last:XZ={x:Infinity,z:Infinity}
 private forest:(p:XZ)=>void
 private east:{o:T.Object3D,b:T.Box3,lab:boolean}[]=[]
 errors:string[]=[]
 constructor(private scene:T.Scene,private meta:Atlas,private data:SurfaceData){
   this.forest=grove(data,scene)
   for(let i=0;i<meta.textures.length;i++){
     const tex=new T.TextureLoader().load('labels'+i+'.webp')
     tex.colorSpace=T.SRGBColorSpace;tex.flipY=false
     this.materials.push(new T.MeshLambertMaterial({map:tex,side:T.DoubleSide,alphaTest:.35}))
   }
 }
 async eastLab(){
   const file=await bytes('east.bin')
   const {scene:building}=await new GLTFLoader().parseAsync(file.buffer as ArrayBuffer,'')
   building.updateMatrixWorld(true)
   building.traverse(o=>{
     if(!(o instanceof T.Mesh))return
     let ancestor:T.Object3D|null=o
     while(ancestor&&!ancestor.userData.siteZone)ancestor=ancestor.parent
     const lab=ancestor?.userData.siteZone==='lab'
     o.receiveShadow=true
     if(o.material.transparent){o.material.depthWrite=false;o.material.forceSinglePass=true}
     const b=new T.Box3().setFromObject(o)
     this.east.push({o,b,lab})
   })
   this.scene.add(building)
 }
 async page(p:Page){
   if(this.loaded.has(p)||this.wait.has(p))return
   this.wait.add(p)
   try{
    const key=p[11],s=this.data,group=new T.Group()
    const {header,data}=unpack<Fragment[]>(await bytes('pages/'+key+'.bin'))
    let at=0,start=0
    for(const [index,part] of header.entries()){
      const [num,x,y,z,scale,mat]=part
      const decode=decodeFragment(data,at,part)
      let out=decode.next()
      while(!out.done)out=decode.next()
      const {position:v,ink}=out.value;at=out.value.at
      s.layers?.elevation?.adjust(key,start,v)
      s.layers?.cuts?.render(key,index,start,v,true)
      s.layers?.roadbed?.render(key,index,start,v)
      if(!mat&&ink instanceof Uint8Array){
       alignJoints(s.shape.joins,v,x,y,z,scale)
       s.layers?.fit?.render(key,index,start,v,ink)
       if(p[0]===0)s.alignRoad?.(v,x,y,z,scale)
      }
      start+=num
      const geom=new T.BufferGeometry()
      const pos=new Float32Array(v.length)
      for(let i=0;i<v.length;i++)pos[i]=v[i]*scale
      geom.setAttribute('position',new T.BufferAttribute(pos,3))
      geom.computeVertexNormals()
      if(!mat){
        const colors=new Uint8Array(v.length)
        for(let i=0,k=0;i<ink.length;i+=4,k+=3){
          const type=ink[i+3]
          let r=ink[i],g=ink[i+1],b=ink[i+2]
          if(!b&&(type===4||type===7||type>=100&&type<=103)){
           ;[r,g,b]=type===4?[163,192,94]:type===7?[96,133,72]:[190,183,163]
          }
          colors[k]=rgb[r];colors[k+1]=rgb[g];colors[k+2]=rgb[b]
        }
        geom.setAttribute('color',new T.BufferAttribute(colors,3,true))
      }else if(mat>=2){
        const uv=new Float32Array(num*6)
        for(let j=0;j<uv.length;j+=2){uv[j]=ink[j*2];uv[j+1]=ink[j*2+1]}
        geom.setAttribute('uv',new T.BufferAttribute(uv,2))
      }
      const m=new T.Mesh(geom,this.materials[mat])
      m.position.set(x,y,z)
      m.receiveShadow=true;m.castShadow=!p[0]&&!mat
      m.matrixAutoUpdate=false;m.updateMatrix()
      group.add(m)
    }
    this.loaded.set(p,group);this.scene.add(group)
   }catch(e){this.errors.push(String(e));console.error(e)}
   finally{this.wait.delete(p)}
 }
 async boot(p:XZ){
   await Promise.all(this.meta.pages.filter(b=>distance(b,p)<[81,35,15][b[0]]).map(b=>this.page(b)))
 }
 update(p:T.Vector3){
   this.forest(p)
   for(const {o,b,lab} of this.east){
     const d=b.distanceToPoint(p)
     o.visible=d<(lab?20:142)
     o.castShadow=d<21&&!lab
   }
   if(dist(this.last,p)<6&&this.wait.size===0&&this.last.x!==Infinity)return
   const queue:Page[]=[]
   for(const b of this.meta.pages){
     const d=distance(b,p),range=[185,79,34][b[0]],g=this.loaded.get(b)
     if(g){
       if(d>range+100){
         this.scene.remove(g);g.traverse(m=>{if(m instanceof T.Mesh)m.geometry.dispose()})
         this.loaded.delete(b)
       }else g.visible=d<range
     }else if(d<range+25&&!this.wait.has(b))queue.push(b)
   }
   if(queue.length===0){this.last={x:p.x,z:p.z};return}
   queue.sort((a,b)=>distance(a,p)+a[0]*29-distance(b,p)-b[0]*29)
   for(const b of queue.slice(0,Math.max(0,4-this.wait.size)))void this.page(b)
 }
}
export function light(scene:T.Scene,renderer:T.WebGLRenderer){
 const sun=new T.DirectionalLight(0xffeed3,2.15)
 scene.add(sun,sun.target,new T.HemisphereLight(0xe1f4ff,0xffeeeb,1.73))
 sun.castShadow=true
 Object.assign(sun.shadow.camera,{left:-16,right:16,bottom:-16,top:16,near:1,far:90})
 sun.shadow.mapSize.setScalar(2048)
 sun.shadow.normalBias=.018;sun.shadow.bias=-.00022;sun.shadow.radius=2.1
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
 scene.fog=new T.FogExp2(0xddeffe,.009)
 const sky=new T.Mesh(new T.SphereGeometry(245,32,24),new T.ShaderMaterial({
   side:T.BackSide,depthWrite:false,
   vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:['varying vec3 v;void main(){vec3 d=normalize(v);float t=smoothstep(-.09,.7,d.y);',
   'vec3 c=mix(vec3(.85,.919,1.),vec3(.088,.437,.90),pow(t,.42));',
   'c+=vec3(.32,.24,.12)*pow(max(0.,dot(d,normalize(vec3(-18.,39.,21.)))),26.);gl_FragColor=vec4(c,1.);',
   '#include <colorspace_fragment>','}'].join('\n')
 }))
 scene.add(sky)
 return (p:T.Vector3)=>{
   sky.position.copy(p)
   sun.target.position.copy(p).multiplyScalar(16).round().multiplyScalar(1/16)
   sun.position.set(-18,39,21).add(sun.target.position)
 }
}
export function props(scene:T.Scene){
 const mat=(color:number)=>new T.MeshStandardMaterial({color})
 const steel=mat(0x234955),oak=mat(0xd6904e),paint=mat(0x3a8588),ivory=mat(0xfff4df),deck=mat(0xb1bdbe),amber=mat(0xffba3f)
 const box=(m:T.Material,x:number,y:number,z:number,w:number,l:number,d:number)=>{
   const obj=new T.Mesh(new T.BoxGeometry(w,l,d),m)
   obj.position.set(x,y,z);obj.receiveShadow=obj.castShadow=true;scene.add(obj);return obj
 }
 for(const {x,z} of seats){
   for(const k of [-1,1]){
     box(steel,x+k*.68,h+.206,z,.065,.41,.41)
     box(steel,x+k*.68,h+.565,z-.24,.054,.48,.05)
   }
   for(let i=0;i<4;i++)box(oak,x,h+.408,z-.18+i*.12,1.85,.053,.109)
   for(let j=0;j<2;j++)box(oak,x,h+.62+.125*j,z-.226,1.85,.11,.066)
 }
 const [lx,lz,lw,ld,lh]=site.ledge
 box(paint,lx,h+(lh-.06)/2,lz,lw,lh-.06,ld)
 box(oak,lx,h+lh-.035,lz,lw+.016,.07,ld+.016)
 for(const j of [-1,1])box(steel,lx+j*(lw/2-.08),h+lh*.49,lz,.15,lh*.98,ld+.018)
 for(const j of [-1,1])for(const k of [0,.25]){
   const q=box(ivory,lx+.127*j,h+lh*.54+k,lz+ld/2,.336,.059,.023)
   q.rotation.z=-j*.65
 }
 const [x,z,w,l,t]=site.vault
 box(paint,x,h+(t-.06)/2,z,w,t-.06,l)
 box(steel,x,h+.08,z,w+.03,.16,l+.03)
 box(oak,x,h+t-.033,z,w+.08,.066,l+.08)
 for(let i=-1;i<2;i++)box(ivory,x+i*.8,h+.41,z+.39,.25,.061,.014)
 for(const [id,x,y,z,w,l,d] of additions){
   if(id.startsWith('bay'))box(id==='bay-top'?steel:deck,x,y,z,w,l,d)
   if(id.startsWith('threshold'))box(amber,x,y,z,w,l,d)
 }
 const [u,v]=site.depot
 for(const s of [-1,1]){
   box(paint,u,h+.5,v+s*2.28,10,1,.08)
   box(amber,u,h+1.22,v+s*2.28,10,.106,.08)
   for(let i=-2;i<=2;i++)box(steel,u+i*2.46,h+1.65,v+s*2.36,.16,3.3,.24)
   for(const k of [-1,1])box(amber,u+s*5.013,h+1.6,v+k*2.36,.03,3.2,.18)
 }
 const sign=document.createElement('canvas');sign.width=1024;sign.height=128
 const ctx=sign.getContext('2d')!;ctx.fillStyle='#163343';ctx.fillRect(0,0,1024,128)
 ctx.fillStyle='#fff4dc';ctx.font='bold 62px sans-serif';ctx.textAlign='center'
 ctx.fillText('五 山  /  车 辆 服 务 站     01',512,85)
 const map=new T.CanvasTexture(sign);map.colorSpace=T.SRGBColorSpace
 for(const s of [-1,1]){
   const plate=new T.Mesh(new T.PlaneGeometry(4.9,.61),new T.MeshLambertMaterial({map}))
   plate.position.set(u+s*5.15,h+3.09,v);plate.rotation.y=s*Math.PI/2;scene.add(plate)
 }
}

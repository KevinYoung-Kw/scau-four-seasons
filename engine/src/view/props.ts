import * as T from 'three'
import {collectionBike,wheelieBin} from './vehicle/collection'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {material} from '../content/materials'
import {latheMesh} from '../content/lathe'
import type {Entity,Vec} from '../content/schema'
import {flightCase,softRound} from './art/equipment'
import {portableArt} from './art/portable'
import {sideline} from './art/sideline'
import {racket} from './badmintonKit'
import {timberCase,rubberBall} from './art/cargo'
import {takeaway} from './art/takeaway'
import {pickupCounter} from './art/pickupCounter'
import {football} from './art/football'
import {campusCart} from './vehicle/cart'
import {racketGrip,racketSize} from '../systems/racket'

function basketball(color:string){
  const c=document.createElement('canvas');c.width=768;c.height=384
  const pen=c.getContext('2d')!
  pen.fillStyle=color;pen.fillRect(0,0,c.width,c.height)
  // Draw the grooves in spherical coordinates. The pole of a panel never
  // acquires the horizontal seam or cap of a conventional ball texture.
  const img=pen.getImageData(0,0,c.width,c.height),data=img.data
  for(let y=0;y<c.height;y++){
    const theta=y*Math.PI/c.height
    for(let x=0;x<c.width;x++){
      const u=x*2*Math.PI/c.width
      const a=Math.sin(u)*Math.sin(theta),b=Math.cos(theta),z=Math.cos(u)*Math.sin(theta)
      const dist=Math.min(Math.abs(b),Math.abs(a),Math.abs(Math.abs(z)-(.28+.46*b*b)))
      const groove=dist<.021
      const speckle=(Math.sin(192*u+Math.PI*(Math.floor(y/4)%2))+Math.cos(theta*188))*.054
      const shade=groove?.12:1+speckle-Math.max(0,.033-dist)*14
      const off=(y*c.width+x)*4
      for(let i=0;i<3;i++)data[off+i]=data[off+i]*shade+(groove?9:0)
    }
  }
  pen.putImageData(img,0,0)
  pen.save();pen.translate(111,147);pen.rotate(-.15)
  pen.font='italic 900 14px Arial';pen.textAlign='center';pen.fillStyle='#ffe7c1';pen.fillText('WU SHAN',0,0);pen.restore()
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return new T.MeshStandardMaterial({map,roughness:.73,bumpMap:map,bumpScale:.0006})
}
export function prop(e:Entity){
  if(e.view?.kind==='collectionBike')return collectionBike()
  if(e.view?.kind==='wheelieBin')return wheelieBin(e.view.color==='#14835e')
  const b=e.body!,group=new T.Group(),kind=e.view!.kind,color=e.view!.color
  const finish=b.surface?material[b.surface]:null
  if(b.shape==='ball'){
    if(kind==='football'){
      group.add(football(b.radius,color));return group
    }
    if(e.tags?.includes('softRound')){
      group.add(softRound(b.radius,color??'#cfef42'))
      return group
    }
    if(kind==='sphere'&&b.surface==='rubber'){
      group.add(rubberBall(b.radius,color??'#73ad46',material.rubber.roughness))
      return group
    }
    group.add(new T.Mesh(new T.SphereGeometry(b.radius,36,24),kind==='ball'?basketball(color||'#dd642b'):new T.MeshStandardMaterial({color,roughness:finish?.roughness??1,metalness:finish?.metalness??0})))
    return group
  }
  if(b.shape==='lathe'){
    const g=new T.BufferGeometry(),{vertices,indices}=latheMesh(b)
    g.setAttribute('position',new T.BufferAttribute(vertices,3))
    g.setIndex(new T.BufferAttribute(indices,1))
    g.computeVertexNormals()
    group.add(new T.Mesh(g,new T.MeshStandardMaterial({color:color??'#827569',roughness:finish?.roughness??.8,metalness:finish?.metalness??0})))
    return group
  }
  const [x,y,z]=b.size
  if(kind==='cart')return campusCart()
  if(kind==='takeaway')return takeaway(b.size,color)
  if(kind==='pickupCounter')return pickupCounter(b.size,color)
  if(kind==='sideline')return sideline(b.size,color??'#19716e')
  if(kind==='case')return flightCase(b.size,color??'#244446')
  if(kind==='camera'||kind==='blaster')return portableArt(kind,b.size,e.view!.design,color)
  if(kind==='racket'){
    const bat=racket(new T.Color(color??'#fc7443').getHex(),false)
    bat.scale.set(x/racketSize[0],y/racketSize[1],z/racketSize[2])
    bat.position.fromArray(racketGrip(y))
    group.add(bat)
    return group
  }
  function box(size:Vec,p:Vec,paint:string|number,metal=false){
    const m=new T.Mesh(new RoundedBoxGeometry(...size,1,.012),new T.MeshStandardMaterial({color:paint,roughness:metal?.46:finish?.roughness??.75,metalness:metal?.35:finish?.metalness??0}))
    m.position.fromArray(p);group.add(m)
  }
  const wood=color||'#bc7443'
  if(kind==='bench'){
    for(let i=-1;i<=1;i++)box([x,.063,z/3-.009],[0,(y-.063)*.5,i*z/3],wood)
    for(const s of [-1,1]){
      for(const t of [-1,1])box([.052,y-.065,.05],[.39*x*s,-.032,t*.35*z],0x2e423f,true)
      box([.062,.04,.84*z],[.39*x*s,-y/2+.02,0],0x3a4542,true)
    }
    box([.89*x,.063,.046],[0,y/2-.095,0],0x3a4542,true)
  }else if(kind==='crate'){
    group.add(timberCase(b.size,wood,finish?.roughness))
  }else{
    const fill=e.view!.footing??0
    box([x,y+fill,z],[0,-fill/2,0],color||'#687d75')
  }
  return group
}

const texture=()=>{
  const c=document.createElement('canvas');c.width=c.height=128
  const pen=c.getContext('2d')!,g=pen.createRadialGradient(64,64,0,64,64,64)
  g.addColorStop(0,'rgba(255,255,255,.94)');g.addColorStop(.44,'rgba(255,255,255,.38)');g.addColorStop(1,'rgba(255,255,255,0)')
  pen.fillStyle=g;pen.fillRect(0,0,128,128)
  return new T.CanvasTexture(c)
}
let dot:T.Texture
export function contact(){
  dot??=texture()
  const mat=new T.MeshBasicMaterial({color:0x1c110b,transparent:true,map:dot,depthWrite:false,opacity:.5,polygonOffset:true,polygonOffsetFactor:-1})
  const mesh=new T.Mesh(new T.PlaneGeometry(),mat)
  mesh.rotation.x=-Math.PI/2
  return mesh
}

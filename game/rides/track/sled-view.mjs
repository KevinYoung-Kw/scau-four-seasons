// SPDX-License-Identifier: MIT
import * as T from 'three'
import {originalId,trolleyDepth} from './sled.mjs'
import {mergeGeometries} from './examples/jsm/utils/BufferGeometryUtils.js'

// Original lab trolley. Merge by material before binding the face, ballast
// and frame to the same deformable structure as the other test articles.
export function sledMesh(p){
  const root=new T.Group()
  const V=T.Vector3,all=new Map()
  const material=(color,metalness=.39,roughness=.51)=>new T.MeshStandardMaterial({color,metalness,roughness})
  const graphite=material(0x212d36),frame=material(0x3a4a53)
  const rim=material(0x9da3a2,.74,.32),rubber=material(0x191d22,.04,.83)
  const amber=material(0xe6aa29),foil=material(0xebeff0,.38,.49)
  const axis=new V(0,1,0)
  function add(g,m,x=0,y=0,z=0){
    if(!all.has(m))all.set(m,[])
    all.get(m).push(g.translate(x,y,z))
  }
  function box(m,x,y,z,w,h,d){
    add(new T.BoxGeometry(w,h,d,Math.ceil(w/.09),Math.ceil(h/.09),Math.ceil(d/.1)),m,x,y,z)
  }
  function frameTube(a,b,r=.032){
    const start=new V(...a),end=new V(...b),dir=end.clone().sub(start)
    const g=new T.CylinderGeometry(r,r,dir.length(),10,Math.ceil(dir.length()/.11))
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(axis,dir.normalize()))
    const mid=start.lerp(end,.5)
    add(g,frame,mid.x,mid.y,mid.z)
  }
  box(frame,0,.354,.055,1.1,.14,3.65)
  for(let i=0;i<3;i++)box(graphite,0,.505+i*.135,.38,1.02,.126,1.52)
  for(const s of [-1,1]){
    frameTube([s*.5,.43,-1.87],[s*.5,1.24,-1.29])
    frameTube([s*.5,1.24,-1.29],[s*.5,.43,-.3])
    frameTube([s*.5,.43,-1.87],[s*.5,.97,-1.87])
    frameTube([s*.5,.97,-1.87],[s*.5,.43,-.88])
    box(amber,s*.554,.315,.22,.016,.051,1.72)
    box(frame,s*.484,.707,.31,.039,.638,.09)
  }
  frameTube([-.5,1.24,-1.29],[.5,1.24,-1.29])
  frameTube([-.5,.92,-1.85],[.5,.92,-1.85])
  box(graphite,0,1.256,-1.29,.31,.111,.134)
  const mid=(p.floor+p.height)/2,height=p.height-p.floor
  box(frame,0,mid,-1.867,2*p.width-.017,height+.044,.072)
  if(p.id===originalId){
    // Main block and the raised bumper are separate deforming surfaces.
    const block=(x0,x1,y,h,bumper)=>{
      const g=new T.BoxGeometry(x1-x0-.001,h,1,5,Math.ceil(h/.072),5)
      const pos=g.attributes.position
      for(let k=0;k<pos.count;k++){
        const x=pos.getX(k)+(x0+x1)/2,t=.5-pos.getZ(k)
        const depth=trolleyDepth(p.id,x)-.102
        pos.setXYZ(k,x,pos.getY(k)+y,-1.89-(bumper?depth+.102*t:t*depth))
      }
      g.computeVertexNormals()
      add(g,bumper?rim:foil)
    }
    const cuts=[-p.width,-.4,0,.4,p.width]
    for(let i=0;i<cuts.length-1;i++){
      block(cuts[i],cuts[i+1],mid,height,false)
      block(cuts[i],cuts[i+1],p.floor+.051+.203/2,.203,true)
    }
    for(const x of [-.37,.37])box(rim,x,.436,1.34,.07,.04,.85)
    box(material(0xb83623),-.25,.58,1.42,.4,.265,.42)
    box(material(0x316897),.24,.59,1.42,.38,.28,.42)
    for(const x of [-.25,.24])box(graphite,x,.716,1.42,.048,.034,.45)
  }else for(let i=0;i<6;i++){
    const x=1.70*((i+.5)/6-.5)
    box(foil,x,.65,-2.16,1.7/6-.001,.6,.54)
    box(rim,x,.649,-2.155,1.7/6,.007,.539)
  }
  for(const [name,x,r,z,h] of p.wheels){
    const g=new T.Group()
    g.name=name;g.position.set(x,r,z)
    root.add(g)
    const side=Math.sign(x)
    function spin(mat,r0,w,at){
      const o=new T.Mesh(new T.CylinderGeometry(r0,r0,w,40).rotateZ(Math.PI*.5),mat)
      o.position.x=side*at
      g.add(o)
    }
    spin(rubber,r,2*h-.01,0)
    spin(rim,r*.65,2*h,0)
    spin(graphite,.152,.012,h)
    spin(rim,.063,.024,h)
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5
      const spoke=new T.Mesh(new T.BoxGeometry(.012,.158,.028),rim)
      spoke.position.set(side*(h+.008),.108*Math.cos(a),.108*Math.sin(a))
      spoke.rotation.x=a;g.add(spoke)
    }
    frameTube([0,r,z],[x,r,z],.05)
  }
  for(const [material,parts] of all){
    root.add(new T.Mesh(mergeGeometries(parts),material))
    for(const g of parts)g.dispose()
  }
  return root
}

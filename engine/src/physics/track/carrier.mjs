// SPDX-License-Identifier: MIT
import * as T from 'three'
import {coolerBox,channelFace} from './cooler.mjs'
const {min,max,abs,ceil}=Math

// Binding follows both sides of the cooling stack. Returns, recessed
// channels and side tanks share the same deformed grille, including when
// the cover is missing and the rear brackets take the residual load.
function coolingStack(body,B){
  const {width:w,y,s,height:H,depth:D}=B
  const materials=[
    [0x22292c,.39,.51],[0x343c3e,.55,.61],[0x647173,.64,.43],
    [0x101416,.13,.61],[0xb8b2a2,.76,.31],[0xac4b22,.36,.37]
  ]
  const parts=materials.map(()=>({p:[],index:[]}))
  function add(i,geo,x,h,z){
    const {p,index}=parts[i],off=p.length/3,pos=geo.attributes.position
    for(let j=0;j<pos.count;j++){
      const u=x+pos.getX(j),v=h+pos.getY(j)
      p.push(u,y+v,-s-z+pos.getZ(j)+.024*(u/w)**2)
    }
    for(const j of geo.index.array)index.push(off+j)
    geo.dispose()
  }
  const plate=(i,x,h,z,b,a,d)=>add(i,new T.BoxGeometry(b,a,d,ceil(b/.064),ceil(a/.039),ceil(d/.05)),x,h,z)
  const fastener=(x,h,z)=>{
    add(0,new T.CylinderGeometry(.012,.012,.005,10).rotateX(Math.PI/2),x,h,z)
    add(4,new T.CylinderGeometry(.008,.008,.009,6).rotateX(Math.PI/2),x,h,z+.004)
  }
  // Recessed face, coolant tubes, vertical folded-fin supports.
  plate(0,0,0,-D*.59,2*w-.054,H-.019,D*.79)
  for(let j=0;j<23;j++){
    const h=H*(j-11)/24
    plate(j%4?1:2,0,h,-.008,2*w-.051,.0038,.019)
  }
  for(let i=-6;i<=6;i++)plate(0,i*w*.136,0,.002,.006,H-.009,.006)
  for(const side of [-1,1]){
    plate(3,side*(w-.012),0,-.033,.058,H+.006,.088)
    plate(2,side*(w-.039),0,.001,.011,H,.023)
    plate(1,0,side*(H*.5-.005),-.024,w*2,.015,.055)
    for(let j=-4;j<=4;j++)plate(1,side*(w-.014),j*H*.1,.008,.029,.009,.008)
    const x=side*(w-.056)
    plate(1,x,H*.5+.013,-.006,.086,.041,.03)
    fastener(x,H*.5+.014,.01)
    fastener(x,-.5*H+.012,.008)
    // An open service lug, plus the return hose below its crimp.
    const path=new T.CatmullRomCurve3([
      new T.Vector3(x,.26*H,.025),new T.Vector3(x*.97,.38*H,-.025),
      new T.Vector3(x*.8,.48*H,-.037),new T.Vector3(x*.68,.56*H,-.025),
      new T.Vector3(x*.58,.56*H,.05)
    ])
    add(3,new T.TubeGeometry(path,16,.016,8,false),0,0,0)
    add(2,new T.CylinderGeometry(.019,.019,.018,12).rotateX(Math.PI/2),x*.58,.56*H,-.025)
    plate(5,x*.58,H*.56,-.038,.066,.033,.013)
  }
  // Upper mounting bar, locating pins and central latch, supported by
  // the two header ends. Visible through the gap when the bonnet folds.
  plate(0,0,.52*H,-.043,1.88*w,.046,.057)
  plate(2,0,.57*H,-.013,1.78*w,.006,.014)
  plate(1,0,.58*H,-.002,.142,.064,.027)
  plate(3,0,.624*H,.015,.049,.044,.017)
  for(const side of [-1,1]){
    fastener(side*.047,H*.57,.017)
    for(let i=1;i<4;i++)plate(3,side*i*w*.179,H*.525,-.011,w*.085,.019,.008)
  }
  for(let i=0;i<parts.length;i++){
    const {p,index}=parts[i],g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(p,3))
    g.setIndex(index);g.computeVertexNormals()
    const [color,metalness,roughness]=materials[i]
    const part=new T.Mesh(g,new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide}))
    part.name='cooling-stack-'+i
    part.userData.core=-1
    part.userData.cooling=true
    part.castShadow=part.receiveShadow=true
    part.frustumCulled=false
    body.add(part)
  }
}

// Secondary load path behind an exterior cover. Fit to the bounds of
// each car rather than drawing a flat grille across the missing fascia.
export function carrier(body,p,id,end){
  const dir=end?1:-1
  const key=end?'rear-cover':'skin'
  const panel=p.fittings.find(s=>s.key===key)
  if(!panel)return
  const bus=p.kind==='heavy',ev=id==='su7'
  const height=panel.size[1],h=panel.center[1],width=p.width
  const extent=end?p.tail:p.nose
  const d=min(.4,panel.size[2]*.71)
  const z=extent-d
  const low=h-height*.44,high=h+height*.43
  const y=h-height*.108
  const wide=width*(bus?.786:.655)
  const span=bus?.18:.125
  const colours=[
    [0x151a20,.33,.59],[0x272f35,.6,.48],[0x6b767c,.74,.36],
    [0xa8acaa,.78,.29],[0x0b0e10,.21,.68],[0xbe4816,.35,.5]
  ]
  const layers=colours.map(()=>({points:[],ids:[]}))
  function append(g,i,x,b,s){
    g.translate(x,b,dir*s)
    const {points,ids}=layers[i],n=points.length/3
    for(const a of g.attributes.position.array)points.push(a)
    for(const k of g.index.array)ids.push(k+n)
    g.dispose()
  }
  function box(i,x,b,s,w,H,L){
    append(new T.BoxGeometry(w,H,L,ceil(w/.063),ceil(H/.055),ceil(L/.065)),i,x,b,s)
  }
  function bolt(i,x,b,s,r,depth=.012){
    append(new T.CylinderGeometry(r,r,depth,6).rotateX(Math.PI*.5),i,x,b,s)
  }
  function pipe(i,r,points){
    const path=new T.CatmullRomCurve3(points.map(([x,b,s])=>new T.Vector3(x,b,s*dir)))
    append(new T.TubeGeometry(path,14,r,7,false),i,0,0,0)
  }
  // Bulkhead and lower tray. Leave a rebate above the lower splitter.
  box(4,0,h,z-.183,1.23*width,height*.855,.205)
  box(1,0,low+.018,z-.051,1.28*width,.029,.279)
  const cooling=!end&&coolerBox(p,id)
  if(cooling)coolingStack(body,cooling)
  else if(!end){
    box(0,0,h+.047,z-.051,1.10*width,height*.681,.102)
    for(let k=0;k<16;k++)box(k%4?1:2,0,low+.08+k*height*.043,z+.001,1.029*width,.006,.019)
    for(let k=-3;k<=3;k++)box(0,k*width*.144,h+.035,z+.007,.009,height*.684,.012)
  }
  // A rolled channel has two returns and a rib, not a solid slab.
  const face=cooling?channelFace(cooling):z+min(.116,.38*d)
  box(1,0,y,face-.029,wide*2,span,.046)
  box(2,0,y,face,wide*1.98,.78*span,.011)
  for(const sign of [-1,1]){
    box(1,0,y+sign*.145*span,face+.007,wide*1.97,.007,.008)
    box(3,0,y+sign*.417*span,face+.002,wide*1.986,.006,.018)
    const x=sign*width*(bus?.599:.448)
    // Crash boxes, folded ribs and flanged bolted ends.
    const start=z-.255
    box(1,x,y,(start+face)*.5,.137,span*1.11,face-start)
    for(let k=0;k<5;k++)box(k===4?2:0,x,y,face-.072-(face-start-.14)*k/4,.159,span*1.24,.017)
    box(1,x,y,face+.009,.15,span*1.33,.015)
    for(const a of [-1,1])for(const b of [-1,1]){
      bolt(0,x+.053*a,y+.39*span*b,face+.019,.016)
      bolt(3,x+.053*a,y+.39*span*b,face+.028,.01)
    }
    const post=sign*width*.546
    box(0,post,h+.05,z,.054,height*.65,.068)
    if(!end){
      box(1,sign*width*.568,high,z-.001,.19,.038,.15)
      pipe(ev&&sign>0?5:4,.013,[[post,y+.08,z-.1],[post,high,z+.04],
        [post*.7,high+.021,z+.051],[post*.57,high-.055,z+.038]])
      pipe(0,.022,[[post*.66,low+.043,z-.1],[post*.66,low+.043,z+.028],
        [post*.47,low+.065,z+.034],[post*.23,low+.068,z+.011]])
      bolt(2,post*.57,high-.055,z+.041,.028)
      bolt(0,post*.57,high-.055,z+.054,.021)
    }
    // Wheelhouse return and bracket, in the recess behind the lamp.
    box(4,sign*width*.624,h+.032,z-.028,.137,height*.707,.118)
    box(0,sign*width*.597,y-.047,z+.02,.052,.042,.127)
  }
  for(let i=0;i<layers.length;i++){
    const {points,ids}=layers[i]
    if(!ids.length)continue
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setIndex(ids);g.computeVertexNormals()
    const [color,metalness,roughness]=colours[i]
    const part=new T.Mesh(g,new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide}))
    part.name=key+'-reinforcement-'+i
    part.userData.core=dir
    part.castShadow=part.receiveShadow=true
    part.frustumCulled=false
    body.add(part)
  }
}

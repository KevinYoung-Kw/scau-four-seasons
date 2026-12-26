// SPDX-License-Identifier: MIT
import * as T from 'three'

// Build the test dummy on demand. Rendering only reads the world-space
// centres of the mass points, including during a seek or a slow replay.
export function mannequin(scene){
  let render
  return rider=>{
    if(!rider&&!render)return
    render??=create(scene)
    render(rider)
  }
}
function create(scene){
  const V=T.Vector3,root=new T.Group(),up=new V(0,1,0)
  scene.add(root)
  const paint=(color,roughness=.46,metalness=.06)=>new T.MeshStandardMaterial({color,roughness,metalness})
  const shell=paint(0xf0a51b,.38),gold=paint(0xffc51d,.34),rubber=paint(0x1b2227,.68)
  const link=paint(0x30383b,.38,.55),visor=paint(0x16252c,.17,.51),white=paint(0xf7eee0)
  const sphere=new T.SphereGeometry(1,22,14),rod=new T.CylinderGeometry(1,1,1,20)
  const mesh=(parent,geo,mat,x=0,y=0,z=0)=>{
    const m=new T.Mesh(geo,mat)
    m.position.set(x,y,z);m.castShadow=m.receiveShadow=true
    parent.add(m)
    return m
  }
  const oval=(parent,mat,w,h,d,x,y,z)=>{
    const m=mesh(parent,sphere,mat,x,y,z)
    m.scale.set(w,h,d)
    return m
  }
  const group=()=>{const a=new T.Group();root.add(a);return a}
  const mark=(parent,sign,radius,x,y,z)=>{
    for(let i=0;i<4;i++){
      const m=mesh(parent,new T.CircleGeometry(radius,12,i*Math.PI/2,Math.PI/2),i%2?white:rubber,x*sign,y,z)
      m.rotation.y=sign*Math.PI/2
    }
  }
  const cone=(a,b)=>new T.CylinderGeometry(a,b,1,24)
  const vector=new V(),transverse=new V(),normal=new V(),basis=new T.Matrix4()
  function frame(obj,axis){
    normal.crossVectors(transverse,axis).normalize()
    vector.crossVectors(axis,normal).normalize()
    obj.quaternion.setFromRotationMatrix(basis.makeBasis(vector,axis,normal))
  }
  function line(obj,a,b){
    vector.subVectors(b,a)
    obj.scale.y=vector.length()
    obj.position.copy(a).lerp(b,.5)
    obj.quaternion.setFromUnitVectors(up,vector.normalize())
  }
  const hips=group(),body=group(),skull=group()
  oval(hips,rubber,.185,.103,.112,0,.004,0)
  oval(body,link,.11,.12,.09,0,.117,0)
  for(let i=0;i<4;i++)oval(body,rubber,.128,.033,.097,0,.107+.034*i,0)
  const rib=mesh(body,cone(.164,.138),shell,0,.314,0)
  rib.scale.set(1,.216,.715)
  oval(body,shell,.189,.108,.122,0,.399,.003)
  oval(body,shell,.139,.056,.098,0,.215,0)
  oval(body,rubber,.116,.04,.086,0,.459,0)
  const spine=mesh(root,rod,link)
  spine.scale.set(.054,1,.054)
  oval(skull,gold,.143,.153,.151,0,.009,0)
  oval(skull,rubber,.135,.103,.151,0,-.044,-.014)
  oval(skull,visor,.138,.076,.103,0,-.013,-.073)
  oval(skull,gold,.133,.047,.109,0,-.094,-.069)
  oval(skull,gold,.14,.025,.113,0,.05,-.071)
  const limbs=[-1,1].map(s=>{
    mark(skull,s,.041,.143,0,.008)
    mark(body,s,.035,.162,.348,-.004)
    const arm=mesh(root,cone(.056,.069),shell),lower=mesh(root,cone(.038,.056),gold)
    const thigh=mesh(root,cone(.071,.087),shell),shin=mesh(root,cone(.048,.067),shell)
    const shoulder=oval(root,rubber,.079,.078,.074),elbow=oval(root,link,.064,.06,.062)
    const knee=group(),hip=oval(root,rubber,.09,.092,.086)
    oval(knee,link,.078,.077,.074,0,0,0)
    mark(knee,s,.032,.078,0,0)
    const fist=oval(root,rubber,.047,.058,.061)
    const heel=oval(root,rubber,.066,.077,.084)
    const shoe=mesh(root,cone(.054,.069),rubber)
    const toe=oval(root,rubber,.054,.052,.054)
    return (a,l)=>{
      shoulder.position.copy(a.shoulder);hip.position.copy(l.hip)
      knee.position.copy(l.knee);elbow.position.copy(a.elbow);fist.position.copy(a.hand)
      knee.quaternion.copy(body.quaternion)
      line(arm,a.shoulder,a.elbow);line(lower,a.elbow,a.hand)
      line(thigh,l.hip,l.knee);line(shin,l.knee,l.ankle)
      heel.position.copy(l.ankle);heel.quaternion.copy(body.quaternion)
      line(shoe,l.ankle,l.toe)
      toe.position.copy(l.toe)
    }
  })
  const axis=new V(),mid=new V()
  return rig=>{
    root.visible=!!rig
    if(!rig)return
    const [left,right]=rig.shoulders
    transverse.subVectors(right,left).normalize()
    mid.copy(left).lerp(right,.5)
    body.position.copy(rig.pelvis)
    frame(body,axis.subVectors(mid,rig.pelvis).normalize())
    hips.position.copy(rig.pelvis);hips.quaternion.copy(body.quaternion)
    line(spine,mid,rig.head)
    skull.position.copy(rig.head)
    frame(skull,axis.subVectors(rig.head,rig.chest).normalize())
    for(let i=0;i<2;i++)limbs[i](rig.arms[i],rig.legs[i])
  }
}

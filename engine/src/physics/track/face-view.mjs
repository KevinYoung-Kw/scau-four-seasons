// SPDX-License-Identifier: MIT
import * as T from 'three'
import {strips} from './barrier.mjs'

// Draw the same stroke the tyre and chassis feel. Only the thin outer
// foil crinkles. Do not place a second, uncrushed contact mesh behind it.
export function faceDisplay(scene){
  const stand=new T.Group()
  scene.add(stand)
  const plate=new T.MeshStandardMaterial({color:0x60788a,metalness:.48,roughness:.54})
  const brace=new T.MeshStandardMaterial({color:0x405965,metalness:.44,roughness:.48})
  const steel=new T.MeshStandardMaterial({color:0x222d33,metalness:.37,roughness:.57})
  const metal=new T.MeshStandardMaterial({color:0xe0e4e3,metalness:.32,roughness:.43,flatShading:true})
  const materials=[plate,brace,steel,metal]
  const box=new T.BoxGeometry(1,1,1)
  const attach=(m,x,y,s,w,h,d,geo=box)=>{
    const o=new T.Mesh(geo,m)
    o.position.set(x,y,-s)
    o.scale.set(w,h,d)
    o.castShadow=o.receiveShadow=true
    stand.add(o)
    return o
  }
  attach(steel,0,.055,95.04,.994,.11,1)
  attach(plate,0,.65,94.585,1,1.3,.09)
  attach(plate,0,.65,95.49,1,1.3,.10)
  attach(brace,0,1.25,95.04,1,.10,.86)
  for(const x of [-.44,0,.44]){
    for(const y of [.33,.85])attach(brace,x,y,95.04,.097,.075,1)
    for(const s of [-1,1])attach(plate,x,.642+s*.284,95.04,.091,.083,.99).rotation.x=s*.61
  }
  const pieces=[]
  for(let i=0;i<strips;i++){
    const x=(i+.5)/strips-.5,width=1/strips
    const tape=attach(metal,x,.365,94,width,.33,.09)
    const geo=new T.BoxGeometry(width,.65,.45,1,5,15)
    const pos=geo.attributes.position.setUsage(T.DynamicDrawUsage)
    pieces.push({tape,panel:attach(metal,x,.525,94.315,1,1,1,geo),base:pos.array.slice(),pos})
  }
  // Keep the original back-to-front sort for orbit shots through a
  // translucent barrier. In the opaque view all identical stampings
  // can share one box and one shadow submission per material.
  function pack(m,items){
    const mesh=new T.InstancedMesh(box,m,items.length)
    mesh.castShadow=mesh.receiveShadow=true
    function update(){
      items.forEach((part,i)=>{
        part.updateMatrix()
        mesh.setMatrixAt(i,part.matrix)
      })
      mesh.instanceMatrix.needsUpdate=true
    }
    update()
    stand.add(mesh)
    return {mesh,items,update}
  }
  const tapes=pack(metal,pieces.map(q=>q.tape))
  tapes.mesh.frustumCulled=false
  tapes.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const groups=[tapes,...[plate,brace].map(m=>pack(m,stand.children.filter(o=>o.material===m)))]
  let last,prev=0,solid
  return (face,opacity)=>{
    stand.visible=!!face
    if(!face)return
    if(solid!==(opacity===1)){
      solid=opacity===1
      for(const {mesh,items} of groups){
        mesh.visible=solid
        for(const part of items)part.visible=!solid
      }
    }
    for(const m of materials){
      m.transparent=true;m.opacity=opacity;m.depthWrite=opacity===1
    }
    if(last===face&&prev===face.work)return
    last=face;prev=face.work
    stand.position.x=face.x
    for(let i=0;i<strips;i++){
      const {tape,panel,base,pos}=pieces[i],cell=face.cells[i]
      const front=cell.skins[0].points[0].s,main=cell.skins[1].points[0].s
      tape.scale.z=main-front;tape.position.z=-(front+main)*.5
      const fold=(main-94.09)/.45
      for(let k=0;k<base.length;k+=3){
        const t=base[k+2]/.45+.5
        const wave=fold*Math.sin(Math.PI*t)
        const rib=Math.cos(Math.round(t*15)*Math.PI)
        const ripple=wave*(.011+.021*rib)
        pos.array[k]=base[k]+(i===0||i===strips-1?Math.sign(base[k])*ripple:0)
        pos.array[k+1]=base[k+1]+Math.sign(base[k+1])*ripple
        pos.array[k+2]=base[k+2]-.45*fold*t
      }
      pos.needsUpdate=true
      panel.geometry.computeVertexNormals()
    }
    tapes.update()
  }
}

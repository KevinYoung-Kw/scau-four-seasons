// SPDX-License-Identifier: MIT
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type {Vec} from '../content/schema'
import type {Carrier} from '../systems/campusBag'
import {fabricMaps,luggageModel} from './art/carryMaterials'

const finishes=new Map<string,T.MeshStandardMaterial>()
const shapes=new Map<string,T.BufferGeometry>()
const palette={
  pack:[0x4c6453,0x545f7d,0x7c624a,0x355d63],
  duffel:[0x285650,0x425b78,0x834837,0x65643d],
  kit:[0x923e31,0xac5039],
  cooler:[0x9f7247,0x407e74,0x916046],
  folio:[0x825e44,0x425f59,0x565773]
}
function skin(tint:number,metal=false){
  const id=tint+'-'+metal
  if(!finishes.has(id)){
    const weave=fabricMaps()
    const material=new T.MeshStandardMaterial(metal?
      {color:tint,roughness:.48,metalness:.65}:
      {color:tint,map:weave.thread,roughness:.99,roughnessMap:weave.grain,normalMap:weave.canvas,normalScale:new T.Vector2(.81,.81)})
    if(!metal)material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        float fibre=texture2D(map,vMapUv).g;
        diffuseColor.rgb*=clamp(.48+3.92*fibre,.68,1.28);
      `)
    }
    finishes.set(id,material)
  }
  return finishes.get(id)!
}
function form(width:number,height:number,depth:number,radius:number){
  const key=[width,height,depth,radius].join()
  if(!shapes.has(key))shapes.set(key,new RoundedBoxGeometry(width,height,depth,radius>.024?3:1,radius))
  return shapes.get(key)!
}
// Reuse a single set of soft handles and piping for every training bag.
function cord(parent:T.Group,key:string,points:Vec[],radius:number,color:number,flat=false){
  if(!shapes.has(key)){
    const path=new T.CatmullRomCurve3(points.map(q=>new T.Vector3(...q)))
    const tube=new T.TubeGeometry(path,points.length*5,radius,6,false)
    if(flat){
      const p=tube.getAttribute('position')
      for(let i=0;i<p.count;i++){
        const centre=path.getPointAt(Math.floor(i/7)/(points.length*5))
        p.setY(i,centre.y+(p.getY(i)-centre.y)*.26)
      }
      tube.computeVertexNormals()
    }
    shapes.set(key,tube)
  }
  const mesh=new T.Mesh(shapes.get(key),skin(color))
  mesh.castShadow=mesh.receiveShadow=true
  parent.add(mesh)
}
let shade:T.MeshBasicMaterial|undefined
function contact(){
  if(!shade){
    const c=document.createElement('canvas');c.width=c.height=96
    const ctx=c.getContext('2d')!,fill=ctx.createRadialGradient(48,48,6,48,48,48)
    fill.addColorStop(0,'#101711ac');fill.addColorStop(.55,'#151d1669');fill.addColorStop(1,'#10171100')
    ctx.fillStyle=fill;ctx.fillRect(0,0,96,96)
    shade=new T.MeshBasicMaterial({transparent:true,depthWrite:false,map:new T.CanvasTexture(c),polygonOffset:true,polygonOffsetFactor:-1})
    shapes.set('shadow',new T.PlaneGeometry())
  }
  const m=new T.Mesh(shapes.get('shadow'),shade)
  m.rotation.x=-Math.PI/2;m.position.y=.004
  return m
}
const strap=0x262d2b,trim=0x373e38,brass=0xb6965b,ivory=0xe6d8b4
export function drawChest(p:Vec,kind:Carrier='pack',yaw=0,worn=false){
  const root=new T.Group(),lid=new T.Group(),colors=palette[kind]
  const tint=colors[Math.abs(Math.floor(p[0]*3+p[2]*5))%colors.length]
  root.position.fromArray(p);root.rotation.y=yaw;root.add(lid)
  function piece(parent:T.Group,color:number,at:Vec,dims:Vec,round=.008,metal=false){
    const mesh=new T.Mesh(form(...dims,round),skin(color,metal))
    mesh.castShadow=mesh.receiveShadow=true
    mesh.position.fromArray(at);parent.add(mesh)
    return mesh
  }
  const bag=kind==='pack'||kind==='duffel'
  const folder=kind==='folio',small=kind==='kit'
  const w=bag?.68:folder?.51:small?.45:.47,h=bag?.32:folder?.32:small?.27:.36,d=bag?.39:folder?.135:.29
  if(!worn){
    const shadow=contact()
    shadow.scale.set(w*1.62,d*1.93,1);root.add(shadow)
  }
  if(bag){
    const pack=kind==='pack'
    const colors:Record<string,number>={Brown:0x704f36,Green:strap,Gold:brass,LightGreen:tint,canvas:tint,metal:brass,dark:strap}
    void luggageModel(pack?'hiking':'duffel').then(template=>{
      const obj=template.clone()
      obj.traverse(part=>{
        if(!(part instanceof T.Mesh))return
        const name=part.material.name
        part.material=skin(colors[name]??tint,name==='metal'||name==='Gold')
      })
      root.add(obj)
    })
    // An opening zipper pull with a woven label, separate from the
    // GLB hierarchy. The stored models remain shareable across the campus.
    if(!pack){
      cord(root,'handle-a',[[-.246,.3,.101],[-.237,.334,.063],[-.162,.354,-.032],[-.02,.353,-.091],[.127,.327,-.063],[.204,.339,.006],[.246,.3,.101]],.022,strap,true)
      cord(root,'handle-b',[[-.245,.3,-.118],[-.228,.329,-.088],[-.124,.362,.064],[.06,.38,.104],[.176,.353,.032],[.247,.3,-.117]],.022,strap,true)
      piece(root,trim,[0,.296,-.02],[.625,.008,.018],.004)
      piece(root,brass,[.16,.303,-.02],[.044,.008,.012],.003,true)
      for(const side of [-1,1]){
        const x=side*.358
        cord(root,'side-'+side,[[x,.049,-.10],[x,.204,-.10],[x,.22,-.087],[x,.22,.049],[x,.204,.06],[x,.049,.06]],.005,trim)
        piece(root,tint,[x,.117,-.02],[.019,.169,.161],.009)
        piece(root,strap,[x,.183,-.02],[.024,.013,.164],.005)
        piece(root,ivory,[side*.369,.126,-.012],[.003,.034,.055],.001)
        piece(root,trim,[side*.371,.13,-.012],[.002,.005,.04],.001)
        piece(root,brass,[side*.372,.174,.017],[.004,.023,.009],.002,true)
      }
    }
    lid.position.set(pack?.102:.202,pack?.38:.265,pack?.186:.158)
    piece(lid,brass,[0,-.014,0],[.023,.046,.012],.004,true)
    piece(lid,ivory,[0,-.065,.001],[.024,.071,.008],.003)
    if(pack)piece(root,trim,[0,.014,-.005],[.375,.029,.235],.014)
    return {root,lid}
  }
  piece(root,tint,[0,h*.46,0],[w,h*.91,d],.044)
  piece(root,strap,[0,.027,0],[w+.008,.054,d+.012],.021)
  if(folder){
    piece(root,ivory,[0,.29,0],[.436,.052,.095],.008)
    piece(root,0xc3aa78,[.008,.307,-.012],[.403,.023,.062],.006)
  }
  piece(root,trim,[0,h*.885,0],[w+.009,.026,d+.009])
  lid.position.set(0,h*.9,-d/2)
  piece(lid,tint,[0,.021,d/2],[w+.006,.067,d+.018],.029)
  piece(lid,strap,[0,.092,d/2],[.176,.022,.048])
  for(const dir of [-1,1]){
    piece(lid,strap,[dir*.084,.069,d/2],[.022,.063,.048])
    piece(root,trim,[dir*w*.34,h*.465,0],[.03,h*.79,d+.01])
    piece(root,brass,[dir*w*.34,h*.635,d/2+.011],[.046,.051,.017],.006,true)
    piece(root,strap,[dir*w*.34,h*.64,d/2+.022],[.025,.032,.01])
  }
  piece(root,tint,[0,h*.43,d/2+.006],[w*.54,h*.5,.037],.018)
  piece(root,trim,[0,h*.60,d/2+.027],[w*.48,.008,.004])
  if(small){
    for(const side of [-1,1]){
      const z=side*(d/2+(side===1?.029:.003))
      piece(root,ivory,[0,h*.395,z],[.094,.031,.007])
      piece(root,ivory,[0,h*.395,z],[.031,.094,.007])
    }
  }else{
    piece(root,ivory,[0,h*.406,d/2+.03],[.094,.05,.008])
    piece(root,trim,[0,h*.416,d/2+.036],[.061,.006,.004])
  }
  return {root,lid}
}

// SPDX-License-Identifier: MIT
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import type {Entity,Vec} from '../../content/schema'
import {delta} from '../../kernel/math'
import {hitch,eyeHeight} from '../../systems/collection'
import {binHandle} from '../../systems/binGeometry'

// Batch each rigid part separately, keeping axle and fork pivots in metres.
const tyre=0x23262a, chrome=0xbdc8c7, mint=0x95cead, cream=0xfff2d4, trim=0x205450
const up=new T.Vector3(0,1,0)
function part(){
  const pieces:T.BufferGeometry[]=[]
  function add(g:T.BufferGeometry,c:number,p:Vec){
    const shape=g.index?g.toNonIndexed():g
    shape.deleteAttribute('uv')
    const color=new T.Color(c),n=shape.getAttribute('position').count
    const rgb=new T.BufferAttribute(new Float32Array(n*3),3)
    for(let i=0;i<n;i++)rgb.setXYZ(i,color.r,color.g,color.b)
    shape.setAttribute('color',rgb)
    pieces.push(shape.translate(...p))
  }
  function box(p:Vec,size:Vec,c:number,r=0,angle=0){
    const g=r?new RoundedBoxGeometry(...size,2,r):new T.BoxGeometry(...size)
    add(g.rotateX(angle),c,p)
  }
  function rod(a:Vec,b:Vec,r:number,c:number){
    const v=new T.Vector3(...a),d=new T.Vector3(...b).sub(v)
    const g=new T.CylinderGeometry(r,r,d.length(),12)
    v.addScaledVector(d,.5)
    add(g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,d.normalize())),c,v.toArray())
  }
  function mesh(name:string,origin:Vec=[0,0,0]){
    const g=mergeGeometries(pieces)
    g.translate(-origin[0],-origin[1],-origin[2])
    const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.56,metalness:.09}))
    m.position.set(...origin);m.name=name
    return m
  }
  return {add,box,rod,mesh}
}
// Right-hand clamp seats in the vehicle mesh frame, in metres. Each pair
// lands on the rigid rear frame or bumper at both mesh resolutions.
// The axle kits instead fasten to the stationary ends of the rear spindle.
export const clampSeats:Record<string,Vec>={
  f76Pearl:[.075,.6,.763],f76Ruby:[.105,.8,.855],f76Cloud:[.105,.8,.828],
  f76Plum:[.105,.8,.801],f76Maple:[.105,.75,1.032],
  blue:[.075,.7,.531],yellow:[.075,.65,.410],moped:[.075,.55,.626],
  f76Arrow:[.12,.3,2.079],f76Furrow:[.12,.6,1.117],
  f76Orchard:[.21,.6,1.514],f76Post:[.21,.65,1.332],
  hsCanopyTrike:[.292,.422,1.214],hsparcel42:[.3,.385,2.993],s76zijing:[.21,.55,2.448],coach:[.21,.6,4.281],
  wagon:[.3,.6,2.426],fastback:[.3,.6,2.405],hatch:[.3,.6,2.316],
  sedan:[.3,.6,2.488],so7:[.21,.4,2.493],cove:[.21,.5,2.493]
}
const spindles:Record<string,number>={f76Gale:.080,f76Breeze:.072,cycle:.055}
export function towBracket(e:Entity){
  const spec=e.ride!,key=e.view?.asset??e.id
  const kit=part(),steel=0x35434b,edge=0x8d9da0,brass=0xe3a348
  const z=delta(hitch(e),e.view?.offset??[0,0,0])[2]+.053
  const tube=spec.cabin ? .024:.016
  const joint=(at:Vec,r=tube*1.24)=>kit.add(new T.SphereGeometry(r,12,8),steel,at)
  let base:number
  if(spec.cart){
    // Cantilever from two collars on the right upright, outside the
    // operator's walking space. The deck behind the heels remains open.
    base=.69
    const elbow:Vec=[.445,base,.45],end:Vec=[.445,base,z]
    for(const y of [.55,.81]){
      const rail:Vec=[.199,y,.038+(y-.297)*161/626]
      kit.rod(rail,elbow,tube,steel)
      joint(rail,.026)
    }
    kit.rod(elbow,end,tube,steel)
    kit.rod(end,[0,base,z],tube,steel)
    joint(elbow);joint(end)
  }else{
    const axle=spindles[key]
    const [x,y,rear]=axle&&spec.rearHub?[axle,spec.rearHub[1],spec.rearHub[2]]:clampSeats[key]??[.09,.55,z-.17]
    const width=axle?x+.04:x
    base=axle ? .57:y
    kit.rod([-width,base,z],[width,base,z],tube,steel)
    for(const sign of [-1,1]){
      const corner:Vec=[sign*width,base,z]
      if(axle){
        const socket:Vec=[sign*width,y,rear]
        kit.rod([sign*(axle-.006),y,rear],socket,.022,edge)
        kit.rod(socket,corner,tube,steel)
        joint(socket)
      }else{
        const foot:Vec=[sign*x,y,rear]
        // A flanged socket spans the small contour differences between
        // the simplified body and its close-up replacement.
        const depth=key==='f76Arrow' ? .043:.014
        kit.rod([foot[0],y,rear-.008],[foot[0],y,rear+depth],tube*1.86,edge)
        kit.rod(foot,corner,tube,steel)
      }
      joint(corner)
      kit.rod(corner,[0,Math.min(base+width*1.6,eyeHeight-.06),z],tube*.68,steel)
    }
  }
  joint([0,base,z])
  kit.rod([0,base,z],[0,eyeHeight,z],tube*1.12,steel)
  kit.rod([0,base+.012,z],[0,base+.059,z],tube*1.38,edge)
  kit.rod([-.065,eyeHeight,z],[.065,eyeHeight,z],.019,edge)
  for(const s of [-1,1]){
    kit.rod([s*.049,eyeHeight,z],[s*.068,eyeHeight,z],.026,steel)
    for(let i=-1;i<=1;i++)kit.add(new T.TorusGeometry(.022,.005,7,14).rotateY(Math.PI/2),brass,[s*.034+i*.010,eyeHeight,z])
  }
  return {mesh:kit.mesh('Collection.Bracket.'+key),z}
}

function wheel(name:string){
  const w=part()
  for(const [r,t,c] of [[.174,.036,tyre],[.139,.012,chrome],[.126,.005,tyre]]){
    w.add(new T.TorusGeometry(r,t,10,36).rotateY(Math.PI/2),c,[0,0,0])
  }
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6
    w.rod([0,0,0],[0,.14*Math.cos(a),.14*Math.sin(a)],.009,chrome)
  }
  w.rod([-.044,0,0],[.044,0,0],name==='RearWheel'?.097:.047,trim)
  w.rod([-.061,0,0],[.061,0,0],.028,chrome)
  return w.mesh(name)
}
export function collectionBike(){
  const group=new T.Group(),f=part(),h=part()
  // Both mudguards have a swept radius of 246 mm around hubs 578 mm
  // from the origin. End the deck and battery before either wheel well.
  f.box([0,.173,.012],[.337,.122,.558],mint,.052)
  f.box([0,.238,-.041],[.31,.023,.396],tyre,.012)
  for(let i=-3;i<=3;i++)f.box([i*.036,.25,-.041],[.009,.005,.38],0x505958)
  f.box([0,.41,.22],[.285,.428,.151],cream,.044,-.061)
  f.box([0,.421,.22],[.29,.263,.113],mint,.026,-.061)
  f.rod([0,.52,.253],[0,.76,.224],.036,chrome)
  f.box([0,.721,.217],[.30,.096,.317],0x694637,.05)
  f.box([0,.683,.218],[.292,.046,.313],cream,.022)
  f.box([0,.564,.56],[.302,.078,.31],0x76513a,.036)
  f.box([0,.508,.552],[.324,.067,.422],mint,.03)
  f.box([0,.505,.768],[.186,.055,.025],0xd83b28,.016)
  f.box([0,.717,.719],[.265,.156,.074],cream,.036,.12)
  f.box([0,.726,.689],[.23,.13,.05],0x72513c,.024,.12)
  // The backrest is permanent. The telescoping rail and its eyes only
  // appear while towing, including on the separate patrol bike.
  const rack=part()
  for(const s of [-1,1]){
    f.rod([s*.155,.506,.709],[s*.155,.819,.782],.014,trim)
    rack.rod([s*.155,.819,.782],[s*.125,eyeHeight,.824],.017,chrome)
    f.rod([s*.158,.501,.53],[s*.155,.718,.758],.012,chrome)
    rack.add(new T.TorusGeometry(.032,.007,7,18),trim,[s*.085,eyeHeight,.824])
    for(let i=-2;i<=2;i++)rack.add(new T.TorusGeometry(.023,.006,7,14).rotateY(Math.PI/2),0xd99c4e,[s*.085+i*.011,eyeHeight,.824])
  }
  rack.rod([-.14,eyeHeight,.824],[.14,eyeHeight,.824],.017,trim)
  const fitting=rack.mesh('Collection.Rail')
  fitting.visible=false
  group.add(fitting)
  f.box([0,.414,-.318],[.239,.501,.066],mint,.028,-.38)
  f.box([0,.435,-.356],[.224,.384,.018],cream,.008,-.38)
  f.rod([0,.615,-.397],[0,.619,-.444],.044,trim)
  h.rod([-.073,.533,-.46],[.073,.533,-.46],.026,chrome)
  for(const side of [-1,1]){
    const x=side*.112
    f.rod([x,.19,.247],[x,.21,.578],.036,mint)
    f.rod([x,.21,.578],[x,.493,.656],.019,chrome)
    f.rod([x,.21,.578],[x,.508,.35],.019,trim)
    f.rod([side*.155,.714,.756],[side*.108,.714,.744],.011,chrome)
    h.rod([side*.073,.21,-.578],[side*.073,.54,-.46],.019,chrome)
    h.rod([0,.958,-.354],[side*.211,1.04,-.324],.016,chrome)
    h.rod([side*.19,1.04,-.324],[side*.328,1.04,-.294],.021,tyre)
    h.rod([side*.185,1.036,-.334],[side*.31,1.016,-.379],.007,chrome)
    h.rod([side*.07,.533,-.46],[side*.108,.68,-.635],.01,trim)
    h.rod([side*.073,.21,-.578],[side*.035,.21,-.578],.019,chrome)
    f.rod([x,.21,.578],[side*.045,.21,.578],.026,chrome)
  }
  for(const [z,b] of [[.578,f],[-.578,h]] as const){
    const cover=new T.TorusGeometry(.232,.014,10,36,Math.PI)
    b.add(cover.rotateY(Math.PI/2).scale(3.35,1,1),mint,[0,.21,z])
  }
  h.rod([-.115,.682,-.515],[.115,.682,-.515],.011,trim)
  h.rod([0,.682,-.426],[0,.682,-.515],.014,trim)
  h.rod([0,.51,-.465],[0,.98,-.355],.035,chrome)
  h.box([0,.805,-.407],[.105,.265,.092],mint,.04,.25)
  h.rod([0,.969,-.344],[0,.969,-.47],.087,mint)
  h.rod([0,.969,-.466],[0,.969,-.488],.075,chrome)
  h.rod([0,.969,-.485],[0,.969,-.498],.063,0xfff9df)
  // Open wire basket with a rolled rim and a painted front badge.
  h.box([0,.666,-.629],[.349,.024,.241],cream,.012)
  for(const sign of [-1,1]){
    for(let i=-6;i<=6;i++)h.rod([i*.028,.67,-.63+sign*.115],[i*.031,.861,-.63+sign*.137],.004,cream)
    for(let i=-4;i<=4;i++)h.rod([sign*.169,.67,-.63+i*.027],[sign*.188,.861,-.63+i*.03],.004,cream)
    for(let i=0;i<4;i++){
      const x=.169+i*.0064,y=.68+i*.06,d=.116+i*.007,r=i===3?.011:.005
      h.rod([-x,y,-.63+sign*d],[x,y,-.63+sign*d],r,cream)
      h.rod([sign*x,y,-.63-d],[sign*x,y,-.63+d],r,cream)
    }
  }
  h.box([0,.764,-.764],[.162,.068,.02],trim,.01)
  h.box([0,.764,-.776],[.078,.014,.008],cream)
  const fork=new T.Group(),axle:Vec=[0,.55,-.455]
  fork.name='Steering';fork.position.set(...axle)
  const front=wheel('FrontWheel'),rear=wheel('RearWheel')
  front.position.set(0,.21,-.578).sub(fork.position);rear.position.set(0,.21,.578)
  const bars=h.mesh('Bars');bars.position.sub(fork.position)
  fork.add(front,bars);group.add(f.mesh('Frame'),fork,rear)
  return group
}

const labels=new Map<boolean,T.MeshBasicMaterial>()
function label(green:boolean){
  if(!labels.has(green)){
    const c=document.createElement('canvas');c.width=256;c.height=300
    const g=c.getContext('2d')!
    g.fillStyle='white';g.textAlign='center';g.strokeStyle='white';g.lineWidth=5
    g.strokeRect(5,5,246,290)
    g.lineWidth=7
    if(green){
      g.beginPath();g.moveTo(92,105);g.bezierCurveTo(62,57,126,58,168,28)
      g.bezierCurveTo(169,84,150,114,92,105);g.lineTo(142,61);g.stroke()
    }else{
      for(let i=0;i<3;i++){
        g.save();g.translate(128,79);g.rotate(i*2*Math.PI/3)
        g.beginPath();g.moveTo(-32,-4);g.lineTo(-6,-46);g.lineTo(15,-12)
        g.lineTo(1,-17);g.moveTo(15,-12);g.lineTo(17,-28);g.stroke();g.restore()
      }
    }
    g.font='bold 44px sans-serif';g.fillText(green?'厨余垃圾':'其他垃圾',128,178)
    g.font='bold 20px sans-serif';g.fillText(green?'FOOD WASTE':'RESIDUAL WASTE',128,214)
    g.fillRect(25,234,206,3);g.font='22px sans-serif';g.fillText('五 山  校 园',128,271)
    const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
    labels.set(green,new T.MeshBasicMaterial({map,alphaTest:.42}))
  }
  return new T.Mesh(new T.PlaneGeometry(.273,.32),labels.get(green))
}
// One continuous rounded rectangle from the foot, over the rolled lip and
// down the inside. No cap across the mouth, even in the distant view.
function shell(b:ReturnType<typeof part>,paint:number,rim:number){
  const liner=0x24282a
  const rings:T.Vector3[][]=[]
  function ring(y:number,w:number,d:number,r:number,color:number){
    const row:T.Vector3[]=[]
    for(let corner=0;corner<4;corner++){
      const x=corner===0||corner===3?w-r:r-w,z=corner<2?d-r:r-d
      for(let i=0;i<=5;i++){
        const a=(corner+i/5)*Math.PI/2
        row.push(new T.Vector3(x+r*Math.cos(a),y,z+r*Math.sin(a)))
      }
    }
    const prev=rings.at(-1)
    rings.push(row)
    if(!prev)return
    const g=new T.BufferGeometry().setFromPoints([...prev,...row]),index:number[]=[]
    const n=row.length
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      index.push(i,n+i,j,j,n+i,n+j)
    }
    g.setIndex(index);g.computeVertexNormals()
    b.add(g,color,[0,0,0])
  }
  ring(-.477,.26,.265,.036,paint)
  ring(-.451,.274,.279,.043,paint)
  ring(.359,.291,.296,.047,paint)
  ring(.376,.295,.3,.049,liner)
  ring(.431,.298,.303,.051,liner)
  ring(.438,.308,.311,.054,paint)
  ring(.472,.308,.311,.054,rim)
  ring(.481,.3,.304,.05,rim)
  ring(.481,.285,.289,.038,rim)
  ring(.471,.277,.282,.034,liner)
  ring(.35,.276,.281,.034,liner)
  ring(-.443,.259,.264,.032,liner)
  b.box([0,-.458,0],[.526,.04,.536],liner,.016)
}
export function wheelieBin(green:boolean){
  const root=new T.Group(),b=part(),paint=green?0x14835e:0x45484e,rim=green?0x1e9b74:0x52565a
  shell(b,paint,rim)
  // Rubber contact pads under the rim take up the space beside the handle.
  for(const side of [-1,1])for(const end of [-1,1]){
    b.box([side*.172,.451,end*.303],[.17,.067,.033],tyre,.009)
  }
  // With both bins tilted the following rim rests 58 cm lower on the
  // leading shell. Keep the centre clear for the label and the knot.
  for(const side of [-1,1]){
    b.box([side*.196,-.002,.278],[.081,.59,.076],paint,.017)
    b.box([side*.196,-.123,.311],[.079,.203,.018],tyre,.008)
  }
  b.box([0,.452,.302],[.22,.044,.036],rim,.012)
  b.box([0,-.427,.278],[.157,.103,.021],tyre,.008)
  b.box([0,-.445,.292],[.126,.022,.052],chrome,.009)
  const {y,z,radius,tieX}=binHandle
  b.rod([-.256,y,z],[.256,y,z],radius,tyre)
  for(const side of [-1,1])for(let i=-2;i<=2;i++){
    b.add(new T.TorusGeometry(.022,.005,6,14).rotateY(Math.PI/2),0xd99c4e,[side*tieX+i*.01,y,z])
  }
  for(const s of [-1,1]){
    b.rod([s*.226,.459,-.286],[s*.226,y,z],radius,rim)
    b.box([s*.245,.199,.29],[.02,.355,.025],paint,.008,.021)
    b.rod([s*.271,-.419,-.196],[s*.306,-.419,-.196],.101,tyre)
    b.rod([s*.302,-.419,-.196],[s*.311,-.419,-.196],.057,0x65696a)
    b.rod([s*.305,-.419,-.196],[s*.316,-.419,-.196],.021,chrome)
    b.box([s*.171,-.492,.163],[.074,.056,.094],paint,.016)
  }
  const body=b.mesh('Bin'),front=label(green)
  front.position.set(0,.12,.293);front.rotation.x=.021
  root.add(body,front)
  for(const s of [-1,1]){
    const side=label(green)
    side.rotation.set(.021,s*Math.PI/2,0,'YXZ')
    side.position.set(s*.288,.126,0);root.add(side)
  }
  return root
}

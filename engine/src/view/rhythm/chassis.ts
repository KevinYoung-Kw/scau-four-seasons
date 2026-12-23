// SPDX-License-Identifier: MIT
import * as T from 'three'
import {mergeGeometries,toCreasedNormals} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {rounded} from '../art/moulding'
import type {Vec} from '../../content/schema'
import {twin} from '../../systems/rhythm/dimensions'
import {angle} from '../../systems/rhythm/songs'
import {paper} from './ink'
import {bassGrille,carpet,coin,dial,glowTexture,hardware,hull,lacquer,marquee,speaker,spine,surround,type Covers} from './decals'

// Design coordinates are in metres above the floor. +Z points towards
// the player. The pad mat extends past the case and is never a collider.
export const pitch=-.154,unit=twin.dialUnit,hub=twin.hub
const white='#fcfcf6',steel='#a6b3c8',smoke='#273448',rim='#d5e5ed',navy='#131b2d',ebony='#070e1c'
const berry='#f0233f',ruby='#a90836',red='#ff334b',sun='#ffcc27'
const panelZ=(h:number)=>.091+(h-hub)*Math.tan(pitch)
export const axis=(i:number):Vec=>[(i?1:-1)*twin.halfSpacing,hub-twin.size[1]/2,twin.glassZ]
export const texture=(art:HTMLCanvasElement)=>{
  const tex=new T.CanvasTexture(art)
  tex.colorSpace=T.SRGBColorSpace
  return tex
}
export function display(art:HTMLCanvasElement,name:string){
  const mat=new T.MeshBasicMaterial({map:texture(art),toneMapped:false})
  mat.name='Ink.'+name
  return mat
}
function join(parts:T.BufferGeometry[]){
  const g=mergeGeometries(parts)
  for(const p of parts)p.dispose()
  return g
}

// The bright caps have independent spring travel. Each unit has a marked
// top and a continuous bevel. Its UVs use the same space as the glass.
export function padGeometry(lane:number){
  const a=-angle(lane),w=.108,h=.164,r=.018
  const s=new T.Shape()
  s.moveTo(-w/2+r,-h/2)
  s.lineTo(w/2-r,-h/2);s.quadraticCurveTo(w/2,-h/2,w/2,-h/2+r)
  s.lineTo(w/2,h/2-r);s.quadraticCurveTo(w/2,h/2,w/2-r,h/2)
  s.lineTo(-w/2+r,h/2);s.quadraticCurveTo(-w/2,h/2,-w/2,h/2-r)
  s.lineTo(-w/2,-h/2+r);s.quadraticCurveTo(-w/2,-h/2,-w/2+r,-h/2)
  const raw=new T.ExtrudeGeometry(s,{depth:.017,curveSegments:5,bevelEnabled:true,
    bevelSize:.0055,bevelThickness:.005,bevelSegments:3}).translate(0,0,-.011).rotateZ(a)
  const p=raw.attributes.position,n=raw.attributes.normal,uv=raw.attributes.uv
  const front:number[]=[],edge:number[]=[]
  const x=.431*Math.cos(a),y=.431*Math.sin(a)
  for(let i=0;i<p.count;i++){
    uv.setXY(i,p.getX(i)+x+.5,p.getY(i)+y+.5)
    if(!(i%3)){
      const group=n.getZ(i)>.999&&p.getZ(i)>.01?front:edge
      group.push(i,i+1,i+2)
    }
  }
  raw.clearGroups();raw.setIndex([...front,...edge])
  raw.addGroup(0,front.length,0);raw.addGroup(front.length,edge.length,1)
  return {geometry:raw,x,y}
}
export function chassis(root:T.Group,art:Covers){
  const shell:T.BufferGeometry[]=[],lights:T.BufferGeometry[]=[]
  const batch=(g:T.BufferGeometry,tint:string,at:Vec,rot:Vec=[0,0,0],led=false)=>{
    g.clearGroups()
    if(rot[2])g.rotateZ(rot[2])
    if(rot[0])g.rotateX(rot[0])
    if(rot[1])g.rotateY(rot[1])
    g.translate(...at)
    const m=g.index?g.toNonIndexed():g
    if(m!==g)g.dispose()
    m.deleteAttribute('uv')
    const {position:p}=m.attributes,paint=new T.Color(tint),rgb=new Float32Array(p.count*3)
    for(let i=0;i<p.count;i++)paint.toArray(rgb,3*i)
    m.setAttribute('color',new T.BufferAttribute(rgb,3))
    ;(led?lights:shell).push(m)
  }
  const box=(w:number,h:number,d:number,x:number,y:number,z:number,t:string,r=.007,rx=0,on=false)=>
    batch(rounded([w,h,d],r,r>.023?3:r>.014?2:1),t,[x,y-1.1,z],[rx,0,0],on)
  function panel(name:string,mat:T.MeshBasicMaterial,w:number,h:number,x:number,y:number,z:number,rx=0,ry=0,round=false){
    const mesh=new T.Mesh(round?new T.CircleGeometry(w*.5,64):new T.PlaneGeometry(w,h),mat)
    mesh.position.set(x,y-1.1,z);mesh.rotation.set(rx,ry,0,'YXZ')
    mesh.name='Ripple.'+name
    root.add(mesh)
    return mesh
  }
  const die=(path:T.Shape,w:number,x:number,c:string,bevel=.008)=>{
    const extrusion=new T.ExtrudeGeometry(path,{depth:w-2*bevel,bevelEnabled:true,curveSegments:18,bevelSize:bevel,
      bevelThickness:bevel,bevelSegments:4}).translate(0,-1.1,bevel-w/2)
    batch(toCreasedNormals(extrusion,Math.PI*.29),c,[x,0,0],[0,Math.PI/2,0])
  }
  const disk=(r:number,x:number,y:number,z:number,d:number,t:string,rx=0,ry=0,on=false)=>
    batch(new T.CylinderGeometry(r,r,d,36).rotateX(Math.PI/2),t,[x,y-1.1,z],[rx,ry,0],on)
  // Two steel shells. Profile tapers nearly 22 cm between the toe and
  // the fascia. The dark back plates and bolt-on wings follow that slope.
  const body=new T.Shape()
  body.moveTo(.397,.105);body.lineTo(-.222,.105);body.lineTo(-.222,.201)
  body.lineTo(.077,1.841);body.lineTo(.077,2.032)
  body.quadraticCurveTo(.077,2.082,.105,2.082)
  body.lineTo(.347,2.082);body.quadraticCurveTo(.397,2.073,.397,2.008);body.closePath()
  die(body,1.944,0,smoke,.015)
  const wing=display(hull(),'Flank')
  const vent=display(hardware(),'Vent')
  const grille=display(speaker(),'Speaker')
  const face=display(surround(),'Surround')
  const bass=display(bassGrille(),'Bass')
  for(const sign of [-1,1]){
    const id=sign<0?'L':'R',x=sign*.505
    die(body,.035,sign*.982,navy)
    box(.955,1.76,.029,x*.955,1.075,-.403,navy,.012)
    box(.905,1.194,.009,x*.955,.76,-.415,smoke,.004)
    panel('Vent.'+id,vent,.4,.4,x,1.679,-.420,0,Math.PI)
    panel('Flank.'+id,wing,.38,1.593,sign*1.001,.979,-.177,0,sign*Math.PI/2)
    // Side lighting sits in a recessed, dark carrier.
    box(.018,1.487,.075,sign*1.001,1.004,panelZ(1.004)-.062,navy,.008,pitch)
    box(.012,1.384,.022,sign*1.008,1.025,panelZ(1.025)-.062,'#ff3152',.005,pitch,true)
    for(const u of [-1,1])for(const z of [-.29,.204]){
      const px=x+.373*u
      box(.108,.053,.112,px,.081,z,steel,.009)
      disk(.042,px,.043,z,.064,'#101420',0,0)
      disk(.019,px,.043,z+.032,.006,steel)
    }
  }
  // Broad perforated kick panels with recessed bass drivers, status
  // strip and individual aluminium toe pieces.
  box(1.995,.277,.739,0,.215,-.018,ebony,.022)
  box(1.988,.245,.237,0,.204,.294,navy,.017)
  box(1.971,.012,.116,0,.331,.357,steel,.005)
  box(1.899,.008,.016,0,.32,.41,'#fff8e2',.003,0,true)
  box(1.898,.012,.022,0,.081,.399,'#6bfaff',.003,0,true)
  for(let i=0;i<2;i++){
    const x=i?.493:-.493
    panel('Bass.'+(i?'R':'L'),bass,.944,.202,x,.207,.4135)
    for(const u of [-1,1])for(const h of [.108,.307])disk(.005,x+.459*u,h,.416,.006,steel)
  }
  box(.017,.231,.015,0,.201,.41,smoke)
  // Woven mat. The 1.35 m installation depth includes this 51 cm walk-on part.
  box(1.981,.007,.638,0,.004,.611,'#181c2b',.003)
  panel('Mat',display(carpet(),'Mat'),1.96,.616,0,.008,.612,-Math.PI/2)
  box(1.995,.041,.075,0,.066,.315,'#0f1728',.01)
  for(const s of [-1,1])box(.137,.012,.166,.908*s,.016,.31,smoke,.005)
  // Four independent corner radii on the red overhanging acoustic hood.
  const hood=new T.Shape()
  hood.moveTo(.314,1.951);hood.lineTo(-.08,1.951)
  hood.lineTo(-.09,2.024)
  hood.quadraticCurveTo(-.096,2.063,-.227,2.078)
  hood.bezierCurveTo(-.316,2.091,-.282,2.182,-.157,2.182)
  hood.lineTo(.161,2.182);hood.quadraticCurveTo(.314,2.181,.314,2.069);hood.closePath()
  die(hood,1.98,0,berry,.018)
  box(1.926,.019,.059,0,2.063,.225,ruby,.008,-.15)
  box(1.845,.006,.044,0,2.066,.237,'#ffa0bc',.003,-.15,true)
  box(1.935,.147,.128,0,1.998,.162,ebony,.04,.114)
  for(let i=0;i<2;i++){
    const s=i?1:-1,id=i?'R':'L',x=.506*s
    for(const u of [-1,1]){
      const dx=x+u*.281
      disk(.054,dx,2.005,.229,.034,'#080f20',.114)
      batch(new T.TorusGeometry(.049,.003,8,52),'#78839c',[dx,.905,.247],[.114,0,0])
      panel('Speaker.'+id+(u===s?'.Outer':'.Inner'),grille,.091,.091,dx,2.005,.249,.114,0,true)
    }
    for(let k=-9;k<=9;k++)box(.009,.036+.02*Math.cos(k*.72),.014,x+.021*k,2.001,.228,
      k%3?'#384254':'#667182',.004,.14)
    box(.32,.013,.021,x,1.963,.227,i?'#ff6b5d':'#42fbff',.005,.14,true)
  }
  // Overhead video screens, sculpted return fins and large end medallions.
  box(1.938,.353,.302,0,1.811,.014,ruby,.056)
  box(1.99,.305,.198,0,1.809,.096,red,.051)
  const headers=[]
  for(let i=0;i<2;i++){
    const s=i?1:-1,x=s*.504,id=i?'R':'L'
    box(.802,.298,.066,x,1.8,.193,navy,.029,.057)
    box(.762,.261,.027,x,1.802,.222,ebony,.013,.057)
    const ctx=paper(1152,384),mat=display(ctx.canvas,'Video.'+id)
    headers.push({ctx,tex:mat.map!,revision:''})
    panel('Video.'+id,mat,.735,.245,x,1.803,.239,.057)
    box(.758,.005,.011,x,1.665,.226,'#ffa52b',.002,0,true)
    for(let j=0;j<6;j++){
      box(.059,.012,.021,.946*s,1.737+j*.029,.199,ruby,.005)
      box(.052,.005,.022,.946*s,1.741+j*.029,.202,'#ffede8',.002,0,true)
    }
    disk(.143,s*.987,1.816,.04,.033,berry,0,s*Math.PI/2)
    disk(.13,s*1.004,1.816,.04,.018,sun,0,s*Math.PI/2)
    panel('Dial.'+id,display(dial(i),'Dial.'+id),.235,.235,s*1.014,1.816,.04,0,s*Math.PI/2,true)
  }
  // Central player identification rail. The large lens, illuminated
  // selectors, card reader and coin return are modelled, not silhouettes.
  box(.202,1.346,.155,0,1.012,panelZ(1.012)+.027,white,.024,pitch)
  box(.176,1.18,.012,0,1.002,panelZ(1.002)+.105,rim,.005,pitch)
  panel('Console',display(spine(),'Console'),.157,.807,0,1.276,panelZ(1.276)+.115,pitch)
  box(.149,.182,.041,0,.616,panelZ(.616)+.11,steel,.01,pitch)
  panel('Coin',display(coin(),'Coin'),.102,.178,0,.616,panelZ(.616)+.132,pitch)
  box(.09,.021,.021,0,.611,panelZ(.611)+.139,ebony,.006,pitch)
  box(.076,.005,.005,0,.611,panelZ(.611)+.15,'#e3e8ff',.002,pitch)
  box(.061,.052,.032,0,.481,panelZ(.481)+.117,ebony,.01,pitch)
  for(let i=0;i<2;i++){
    const x=i?.033:-.033
    disk(.026,x,1.342,panelZ(1.342)+.119,.012,navy,pitch)
    disk(.021,x,1.342,panelZ(1.342)+.129,.013,i?'#ff334b':'#1eb5ff',pitch,0,true)
    disk(.011,x,.772,panelZ(.772)+.113,.008,steel,pitch)
  }
  box(.164,.146,.111,0,1.746,.214,white,.036)
  for(const [r,z,t] of [[.044,.268,smoke],[.036,.273,ebony],[.024,.278,'#214574'],[.013,.283,navy]] as const)
    disk(r,0,1.752,z,.01,t)
  disk(.006,-.01,1.766,.286,.004,'#94fcfa',0,0,true)
  disk(.005,.062,1.706,.269,.004,'#6ee54f',0,0,true)
  for(const s of [-1,1])for(let i=0;i<3;i++)
    box(.065,.008,.008,s*(.103+i*.085),2.014,.237,[sun,'#ff466d','#64feff'][i],.003,.114,true)
  box(.372,.134,.061,0,1.909,.249,sun,.022)
  const sign=display(marquee(art),'Marquee')
  panel('Marquee',sign,.36,.123,0,1.909,.282)

  for(let i=0;i<2;i++){
    const id=i?'R':'L',s=i?1:-1,x=.54*s,base=.991,h=1.307,z=panelZ(base)
    // ABS service door with powder-coated return, a headphone jack and a
    // recessed volume control immediately below the percussion assembly.
    box(.892,h,.11,x,base,z-.056,white,.029,pitch)
    panel('Surround.'+id,face,.86,1.277,x,base,z+.003,pitch)
    for(const u of [-1,1]){
      const dx=x+.401*u
      for(const height of [.396,.825,1.589]){
        disk(.0064,dx,height,panelZ(height)+.004,.004,steel,pitch)
        box(.009,.002,.002,dx,height,panelZ(height)+.007,navy,.0005,pitch)
      }
    }
    box(.187,.076,.033,x,.739,panelZ(.739)+.018,smoke,.015,pitch)
    disk(.016,x-.048,.74,panelZ(.74)+.035,.014,steel,pitch)
    disk(.009,x-.048,.74,panelZ(.74)+.044,.008,ebony,pitch)
    disk(.026,x+.042,.74,panelZ(.74)+.047,.029,navy,pitch)
    box(.0025,.013,.004,x+.042,.752,panelZ(.74)+.061,white,.001,pitch)
    for(let k=0;k<5;k++)box(.006,.004,.011,x-.32*s,.421+k*.019,panelZ(.421+k*.019)+.002,steel,.002,pitch)
    // All ring dimensions live in the same normalised metre used for
    // touch picking. Rendered glass is inset behind the segmented fader.
    const pos=axis(i)
    const at=(g:T.BufferGeometry,t:string,on=false)=>batch(g.scale(unit,unit,unit),t,pos,[pitch,0,0],on)
    const disc=(r:number,atZ:number,d:number,t:string,on=false)=>
      at(new T.CylinderGeometry(r,r,d,112).rotateX(Math.PI/2).translate(0,0,atZ),t,on)
    const lip=(r:number,atZ:number,d:number,t:string,on=false)=>
      at(new T.TorusGeometry(r,d,7,112).translate(0,0,atZ),t,on)
    disc(.505,-.091,.062,'#b5c5db')
    disc(.51,-.058,.069,white)
    disc(.497,-.024,.022,steel)
    disc(.485,-.013,.012,white)
    lip(.501,-.021,.012,rim);lip(.492,-.011,.006,'#f6ffff',true)
    lip(.366,-.005,.009,ebony);lip(.372,.001,.003,'#ffffff',true)
    for(let j=0;j<8;j++){
      const a=-angle(j)
      const local=(geo:T.BufferGeometry,r:number,h:number,c:string,on=false)=>
        at(geo.translate(r,0,h).rotateZ(a),c,on)
      const led=j%2?'#fcfcd3':'#fff0ae'
      // Eight separate translucent sectors, each with two breaks in the
      // light pipe. Small fasteners are moulded into the surrounding ring.
      at(new T.RingGeometry(.376,.488,20,1,a-.385,.77).translate(0,0,.001),white)
      for(const off of [-1,1]){
        const pos=a+off*.288
        at(new T.RingGeometry(.39,.474,8,1,pos-.077,.154).translate(0,0,.003),'#e2edf1')
        for(const h of [.397,.444,.461]){
          at(new T.RingGeometry(h,h+.004,11,1,pos-.081,.162).translate(0,0,.004),
            h===.444?led:steel,h===.444)
        }
        at(new T.CylinderGeometry(.008,.008,.007,10).rotateX(Math.PI/2)
          .translate(.425,0,.005).rotateZ(pos),steel)
        at(rounded([.01,.002,.002],.0006,1).translate(.425,0,.009).rotateZ(pos),smoke)
      }
      at(rounded([.113,.003,.009],.001,1).translate(.431,0,-.001).rotateZ(a+Math.PI/8),steel)
      local(rounded([.139,.197,.014],.006,1),.431,.006,'#c6bfa3')
      local(rounded([.131,.187,.012],.005,1),.431,.011,'#ffffba',true)
      local(rounded([.124,.179,.013],.005,1),.431,.012,'#964c06')
    }
    const glow=display(glowTexture('halo'),'Light')
    glow.transparent=true;glow.depthWrite=false;glow.blending=T.AdditiveBlending;glow.opacity=.11
    glow.color.set('#fffcb8')
    panel('Halo.'+id,glow,1.025,1.025,pos[0],hub,.207,pitch)
  }
  const shellMat=new T.MeshMatcapMaterial({matcap:texture(lacquer()),vertexColors:true,toneMapped:false})
  const cast=new T.Mesh(join(shell),shellMat)
  cast.castShadow=true;cast.name='Ripple.Chassis'
  const bars=new T.Mesh(join(lights),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}))
  bars.name=bars.material.name='Ripple.LED'
  root.add(cast,bars)
  const shade=display(glowTexture('shade'),'Shade')
  shade.transparent=true;shade.opacity=.59;shade.depthWrite=false
  panel('Shadow',shade,2.41,1.164,0,.002,-.01,-Math.PI/2)
  const pool=display(glowTexture('pool'),'Glow')
  pool.transparent=true;pool.blending=T.AdditiveBlending;pool.depthWrite=false;pool.opacity=.27
  panel('Reflections',pool,2.4,.83,0,.009,.402,-Math.PI/2)
  return {headers,sign:sign.map!,finish:shellMat.matcap}
}

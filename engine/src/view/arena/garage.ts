// SPDX-License-Identifier: MIT
import * as T from 'three'
import {boards,lamp,portals,rows as lamps,signDepth,signHeight,signY} from './garageFixtures'
import type {Entity} from '../../content/schema'
import {bays,garage as g,holes,flight,rampHeight} from '../../adapters/arenaGarage'
import {Shape,random,type XYZ} from '../grounds/shape'

const y=g.level,roof=g.soffit,pi=Math.PI
const ivoryCSS='#e3ede3'
const teal=0x187c77,amber=0xf7b748,navy=0x203747,ivory=0xe3ede3
const band=[0x157f7c,0x3277ab,0xcf743d,0x267968]
const zone=(z:number)=>z<513.25?0:z<533.65?1:z<554.05?2:3
const colour=(z:number)=>band[zone(z)]

function mesh(host:T.Group,shape:Shape,name:string){
  const part=new T.Mesh(shape.geometry(true),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false,side:T.DoubleSide}))
  part.name=name
  host.add(part)
}

function horizontal(shape:Shape,l:number,r:number,n:number,s:number,h:number,tint:number,gain=1){
  const i=shape.count
  for(const [x,z] of [[l,n],[l,s],[r,s],[r,n]])shape.point(x,h,z,tint,gain)
  shape.quad(i,i+1,i+2,i+3)
}

function riser(shape:Shape,left:number,right:number,front:number,bottom:number,top:number,tint:number){
  const i=shape.count
  for(const [x,h] of [[left,bottom],[right,bottom],[right,top],[left,top]])shape.point(x,h,front,tint)
  shape.quad(i,i+1,i+2,i+3)
}

// Use adjacent bands of paint instead of overlapping boxes. The north and
// south faces of each letter band are supplied by the sign atlas.
function belt(shape:Shape,x:number,z:number,w:number,d:number,bottom:number,top:number,tint:number,letters=false){
  const start=shape.count
  for(const h of [bottom,top])for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]])
    shape.point(x+a*w/2,h,z+b*d/2,tint,h===top?1:.81)
  for(let k=0;k<4;k++){
    if(letters&&k%2===0)continue
    const i=start+k,j=start+(k+1)%4
    shape.quad(i,j,j+4,i+4)
  }
}

// The atlas supplies the front face of the sign, and sometimes both faces.
function casing(shape:Shape,x:number,h:number,z:number,w:number,d:number,depth:number,yaw:number,tint:number,both=false){
  const i=shape.count,c=Math.cos(yaw),s=Math.sin(yaw)
  for(const t of [-depth/2,depth/2])for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]])
    shape.point(x+c*u*w/2+s*t,h+v*d/2,z-s*u*w/2+c*t,tint,v===1?1:.81)
  if(!both)shape.quad(i,i+1,i+2,i+3)
  for(let k=0;k<4;k++){
    const a=i+k,b=i+(k+1)%4
    shape.quad(a,b,b+4,a+4)
  }
}

/** Assemble sign faces into one texture and one draw per visibility group.
 * yaw = 0 reads from the south. Repeated faces share an atlas cell. */
class Panels {
  private cells=new Map<string,number>()
  private p:number[]=[]
  private uv:number[]=[]
  private idx:number[]=[]
  private canvas=document.createElement('canvas')
  private pen:CanvasRenderingContext2D
  constructor(compact:boolean){
    const size=compact?1024:2048
    this.canvas.width=this.canvas.height=size
    this.pen=this.canvas.getContext('2d')!
    this.pen.scale(size/2048,size/2048)
  }
  face(x:number,h:number,z:number,w:number,d:number,yaw:number,title:string,sub:string,tint=navy){
    const key=title+sub+tint,c=this.pen
    let i=this.cells.get(key)
    if(i===undefined){
      i=this.cells.size
      if(i>=32)throw Error('garage-sign-atlas')
      this.cells.set(key,i)
      c.save()
      c.translate((i%4)*512,Math.floor(i/4)*256)
      c.fillStyle='#'+tint.toString(16).padStart(6,'0');c.fillRect(0,0,512,256)
      c.fillStyle='#f8bf62';c.fillRect(10,10,492,9)
      c.fillStyle='#ffffef';c.textAlign='center';c.textBaseline='middle'
      c.font='800 '+(sub?109:163)+'px system-ui,"Microsoft YaHei",sans-serif'
      c.fillText(title,256,sub?103:132,472)
      if(sub){
        c.fillStyle='#d4eeea';c.font='600 55px system-ui,"Microsoft YaHei",sans-serif'
        c.fillText(sub,256,203,458)
      }
      c.restore()
    }
    const n=this.p.length/3
    for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
      const k=w*(u-.5)
      this.p.push(x+Math.cos(yaw)*k,h+(v-.5)*d,z-Math.sin(yaw)*k)
      this.uv.push((i%4+.012+.976*u)/4,1-(Math.floor(i/4)+.98-.96*v)/8)
    }
    this.idx.push(n,n+1,n+2,n,n+2,n+3)
  }
  // Use the spare rows below the entrance signs. Paint follows the actual
  // grade as one mipmapped surface, including both transitions at its ends.
  ramp(){
    const c=this.pen,top=Math.ceil(this.cells.size/4)*256+16,width=768,height=2048-top-16
    if(height<=0)throw Error('garage-sign-atlas')
    const length=g.end-g.entry,half=g.road/2
    c.save()
    c.fillStyle='#53616a';c.fillRect(0,top-16,width+32,height+32)
    c.translate(16+width/2,top);c.scale(width/g.road,height/length)
    c.fillStyle='#68767b'
    for(let z=.26;z<length;z+=.42)c.fillRect(.29-half,z,g.road-.58,.047)
    c.fillStyle='#f7b748'
    for(const side of [-1,1])c.fillRect(side*(half-.18)-.095,0,.19,length)
    c.fillStyle=ivoryCSS
    for(let z=.4;z<length-1;z+=2.7)c.fillRect(-.052,z,.104,1.15)
    for(const side of [-1,1])for(const z of [493.5,504.5,516]){
      c.save();c.translate(-side*1.5,z-g.entry);c.scale(1,side)
      c.fillRect(-.105,-.91,.21,1.2)
      c.beginPath();c.moveTo(-.52,.28);c.lineTo(.52,.28);c.lineTo(0,1.34);c.fill();c.restore()
    }
    const shade=c.createLinearGradient(0,498-g.entry,0,514-g.entry)
    shade.addColorStop(0,'#0000');shade.addColorStop(1,'#0000002b')
    c.fillStyle=shade;c.fillRect(-half-.1,-.25,g.road+.2,length+.5)
    c.restore()
    for(const [z,h] of flight){
      const n=this.p.length/3
      for(const side of [-1,1]){
        this.p.push(g.x+side*half,h,z)
        this.uv.push((16+(side+1)*width/2)/2048,1-(top+(z-g.entry)*height/length)/2048)
      }
      if(z>g.entry)this.idx.push(n-2,n,n+1,n-2,n+1,n-1)
    }
  }
  mount(root:T.Group){
    const tex=new T.CanvasTexture(this.canvas)
    tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    geo.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    geo.setIndex(this.idx)
    const part=new T.Mesh(geo,new T.MeshBasicMaterial({map:tex,toneMapped:false}))
    part.name='体育馆 · 分区导视'
    root.add(part)
  }
}

function passage(root:T.Group,entities:Entity[],compact:boolean){
  const works=new Shape(),panels=new Panels(compact)
  const steps=holes[0]
  for(const e of entities){
    const b=e.body
    if(b?.shape!=='box')continue
    const [x,h,z]=e.p,[w,d,l]=b.size
    if(e.stair){
      // The last tread already belongs to the parking floor.
      const top=h+d/2,front=z+l/2,left=x-w/2,right=x+w/2
      if(top<=y+.0001)continue
      const rise=(g.top-y)/g.steps
      horizontal(works,left,right,z-l/2,front-.064,top,0x9da5a5)
      horizontal(works,left,right,front-.064,front-.009,top,ivory)
      horizontal(works,left,right,front-.009,front,top,0x9da5a5)
      riser(works,left,right,front,top-rise,top-.059,0x8b9495)
      riser(works,left,right,front,top-.059,top-.013,0x65777a)
      riser(works,left,right,front,top-.013,top,0x9da5a5)
    }else if(e.id.includes('.parapet.')){
      works.block(x,h,z,w,d,l,0xc4cdca)
      works.block(x,h+d/2,z,w+.04,.065,l+.04,0x526770)
      if(l>w){
        // Wrap the raised band around both ends with the same reveal as
        // on its sides. A flush end shared the parapet's whole front face.
        if(x<holes[1].left-.22){
          const reveal=.0125
          works.block(x,.32,z,w+2*reveal,.34,l+2*reveal,teal)
        }
        for(let s=z-l/2+.3;s<z+l/2;s+=2.3)works.block(x,.94,s,.246,.1,.3,amber)
      }
    }else if(/\.wall\.(left|right|start)/.test(e.id)){
      belt(works,x,z,w,l,h-d/2,h+d/2,0x8d999c)
      if(e.id.includes('.start'))riser(works,x-w/2,x+w/2,z+l/2,roof,g.top,0x8d999c)
    }
  }
  for(const h of holes){
    works.block((h.left+h.right)/2,-.21,g.cover+.025,h.right-h.left,.62,.06,0x4f6067)
    for(let i=0;i<Math.floor((h.right-h.left)/.32);i++)
      works.block(h.left+.2+.32*i,-.36,g.cover-.009,.16,.17,.02,amber)
  }
  for(let j=1;j<flight.length;j++){
    const a=flight[j-1][0],b=flight[j][0]
    for(const k of [-1,1]){
      const side=g.x+k*(g.road/2-.006)
      const top=(z:number)=>rampHeight(z)+.53
      // Continuous waist stripe follows the fall, including the transitions.
      const at=works.count
      for(const [z,h] of [[a,0],[b,0],[b,.28],[a,.28]])
        works.point(side,top(z)+h,z,teal)
      works.quad(at,at+1,at+2,at+3)
      works.rod([side,top(a)+.33,a],[side,top(b)+.33,b],.032,.032,ivory)
    }
  }
  for(const s of [-1,1]){
    const x=g.stair+s*1.22
    for(let i=0;i<=g.steps;i+=3){
      const at=g.landing+i*g.tread,h=g.top-i*(g.top-y)/g.steps
      works.block(x,h+.42,at,.052,.91,.052,navy)
    }
    works.rod([x,g.top+.91,g.landing],[x,y+.91,g.landing+g.steps*g.tread],.047,.047,ivory,8)
    const pole=g.x+s*(g.road/2+.11)
    works.block(pole,1.52,g.entry+.23,.2,2.88,.25,navy)
    for(let j=0;j<4;j++)works.block(pole,.35+j*.31,g.entry+.09,.22,.15,.04,amber)
  }
  casing(works,g.x,3.47,portals[1].z,portals[1].width,1.02,.264,0,navy,true)
  works.block(g.x,portals[1].bottom+.016,portals[1].z,6.45,.032,portals[1].depth,0xf8e9cd)
  panels.face(g.x,3.47,g.entry+.098,6.55,1.02,pi,'P   体育馆地下车库','↓  出口     PARKING     入口  ↑')
  panels.face(g.x,3.47,g.entry+.362,6.55,1.02,0,'↑   出口    校道','EXIT    •    注意行人',teal)
  for(const x of [steps.left-.11,steps.right+.11])works.block(x,1.2825,g.landing+.15,.13,2.385,.13,navy)
  casing(works,g.stair,portals[0].bottom+.415,portals[0].z,portals[0].width,.83,portals[0].depth,0,teal,true)
  panels.face(g.stair,2.89,g.landing+.055,3.19,.83,pi,'P   步行入口','地下车库   ↓',teal)
  panels.face(g.stair,2.89,g.landing+.245,3.19,.83,0,'←  竞赛馆北门','MAIN ENTRANCE',teal)
  for(let i=0;i<8;i++)works.block(148.1+1.45*i,.106,493,.93,.014,.095,teal)
  for(const s of [-1,1])for(let i=0;i<2;i++)works.block(146.85+i*.26,.108,493+s*(i+.5)*.2,.3,.015,.18,teal)
  // Side marker is visible on the approach from the main entrance.
  works.block(164.21,1.07,490.7,.16,1.94,.18,navy)
  casing(works,164.21,2.65,490.7,1.3,1.22,.18,pi/2,0x176093,true)
  panels.face(164.12,2.65,490.7,1.3,1.22,-pi/2,'P','',0x176093)
  panels.face(164.30,2.65,490.7,1.3,1.22,pi/2,'P','',0x176093)
  panels.ramp()
  panels.mount(root)
  mesh(root,works,'体育馆 · 坡道及步梯')
}

function floor(root:T.Group,entities:Entity[],compact:boolean){
  // Floor markings, pools of light and contact shading are a single local
  // canvas. They consume no model download or per-bay draw calls.
  const w=g.east-g.west,d=g.south-g.cycleNorth
  const canvas=document.createElement('canvas')
  canvas.width=compact?2048:3584;canvas.height=Math.round(canvas.width*d/w)
  const c=canvas.getContext('2d',{alpha:false})!,rng=random(8271)
  c.scale(canvas.width/w,canvas.height/d);c.translate(-g.west,-g.cycleNorth)
  c.fillStyle='#58686b';c.fillRect(g.west,g.cycleNorth,w,d)
  const pool=(x:number,z:number,r:number,start:string,end:string)=>{
    const p=c.createRadialGradient(x,z,0,x,z,r)
    p.addColorStop(0,start);p.addColorStop(1,end)
    c.fillStyle=p;c.fillRect(x-r,z-r,2*r,2*r)
  }
  for(const z of [...lamps,487])for(let x=92;x<199;x+=8.55)pool(x,z,11,'#ffffff51','#eefffd00')
  c.fillStyle='#e0efe80c'
  for(let i=0;i<22000;i++)c.fillRect(g.west+rng()*w,g.cycleNorth+rng()*d,.03+rng()*.15,.03+rng()*.12)
  c.fillStyle='#17273335'
  for(let x:number=g.west;x<g.east;x+=8.55)c.fillRect(x,g.cycleNorth,.032,d)
  for(let z:number=g.cycleNorth;z<g.south;z+=5.1)c.fillRect(g.west,z,w,.028)
  c.textAlign='center';c.textBaseline='middle'
  for(const b of bays){
    const width=b.cycle?.86:g.bay,depth=b.cycle?2.25:g.length
    c.save();c.translate(b.x,b.z)
    if(b.side===1)c.rotate(pi)
    c.fillStyle=b.cycle?'#15706b':'#22363d4d'
    c.fillRect(-width/2,-depth/2,width,depth)
    c.strokeStyle=b.cycle?'#c4e6db':'#ebedde';c.lineWidth=b.cycle?.042:.085
    c.beginPath()
    c.moveTo(-width/2,depth/2);c.lineTo(-width/2,-depth/2);c.lineTo(width/2,-depth/2);c.lineTo(width/2,depth/2)
    c.stroke()
    c.fillStyle='#ffffff';c.font='bold '+(b.cycle?.21:.54)+'px system-ui'
    c.fillText(b.code,0,depth/2-.46,width-.16)
    if(!b.cycle){
      c.fillStyle='#eeb657'
      for(const i of [-1,1])c.fillRect(i*.76-.28,-depth/2+.73,.56,.14)
    }
    c.restore()
  }
  // The mint strip follows the short walking route to the stair.
  c.strokeStyle='#4c9380';c.lineWidth=1.15
  c.beginPath();c.moveTo(g.stair,511.2);c.lineTo(g.stair,523.7);c.lineTo(163.95,523.7);c.lineTo(163.95,567.9);c.stroke()
  // Follow the dotted line across the drive aisle, then north to E.
  c.save();c.strokeStyle='#78d9c7';c.lineWidth=.27;c.setLineDash([1.07,.53])
  c.beginPath();c.moveTo(g.stair,523.7);c.lineTo(119,523.7);c.lineTo(119,487);c.stroke()
  c.restore()
  c.setLineDash([1.4,1.12]);c.strokeStyle='#e4eecf';c.lineWidth=.073
  c.beginPath();c.moveTo(g.x,522);c.lineTo(g.x,569);c.stroke()
  c.setLineDash([])
  for(const z of lamps){
    for(const x of [102,135,153,182])for(const side of [-1,1]){
      c.save();c.translate(x,z+side*1.75);c.rotate(side===1?pi:0)
      c.fillStyle='#dee3d7';c.fillRect(-1,-.105,1.8,.21)
      c.beginPath();c.moveTo(.57,-.55);c.lineTo(1.58,0);c.lineTo(.57,.55);c.fill();c.restore()
    }
  }
  for(const z of [527,542,558])for(const s of [-1,1]){
    c.save();c.translate(g.x-1.52*s,z);c.rotate(s===1?pi:0)
    c.fillStyle='#e5efe3';c.fillRect(-.13,-.45,.26,1.68)
    c.beginPath();c.moveTo(-.58,-.4);c.lineTo(0,-1.61);c.lineTo(.58,-.4);c.fill();c.restore()
  }
  for(const z of [515,521,530,543,555,565]){
    const x=z<523?g.stair:163.95
    c.fillStyle=ivoryCSS;c.font='bold .9px system-ui';c.fillText('↑',x,z)
  }
  for(const e of entities)if(e.id.includes('.pier.'))pool(e.p[0],e.p[2],2,'#0b202174','#0b202100')
  for(let i=0;i<18;i++){
    c.strokeStyle='#1521250b';c.lineWidth=i*.115;c.strokeRect(g.west,g.cycleNorth,w,d)
  }
  const tex=new T.CanvasTexture(canvas)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8
  // Share the exact lower edge of the ramp. No parking surface underneath
  // the slope, even where the grade eases out to the last few millimetres.
  const road=holes[1],p:number[]=[],uv:number[]=[],idx:number[]=[]
  const tile=(l:number,r:number,n:number,s:number)=>{
    const i=p.length/3
    for(const [x,z] of [[l,n],[l,s],[r,s],[r,n]]){
      p.push(x,y,z)
      uv.push((x-g.west)/w,1-(z-g.cycleNorth)/d)
    }
    idx.push(i,i+1,i+2,i,i+2,i+3)
  }
  tile(g.cycleWest,g.cycleEast,g.cycleNorth,g.north)
  tile(g.west,road.left,g.north,g.south)
  tile(road.right,g.east,g.north,g.south)
  tile(road.left,road.right,g.end,g.south)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(idx)
  const part=new T.Mesh(geo,new T.MeshBasicMaterial({map:tex,toneMapped:false}))
  part.name='体育馆 · 停车分区地坪'
  root.add(part)
}

function interior(root:T.Group,entities:Entity[],compact:boolean){
  const parts=new Shape(),signs=new Panels(compact)
  const bx=(...p:Parameters<Shape['block']>)=>parts.block(...p)
  const w=g.east-g.west,cx=(g.east+g.west)/2
  // The retaining walls already own the vertical sides of the cut-outs.
  // Only the underside of the slab belongs here.
  const soffit=(l:number,r:number,n:number,s:number)=>horizontal(parts,l,r,n,s,roof,0x515e65,.81)
  // Capitals, beams and wall tops abut the slab without a second skin.
  const beam=(x:number,z:number,width:number,height:number,depth:number,tint:number)=>{
    belt(parts,x,z,width,depth,roof-height,roof,tint)
    horizontal(parts,x-width/2,x+width/2,z-depth/2,z+depth/2,roof-height,tint,.81)
  }
  let l:number=g.west
  for(const h of holes){
    soffit(l,h.left,g.cycleNorth,g.south)
    soffit(h.left,h.right,g.cycleNorth,h.start)
    soffit(h.left,h.right,g.cover,g.south)
    l=h.right
  }
  soffit(l,g.east,g.cycleNorth,g.south)
  for(const e of entities){
    if(e.body?.shape!=='box')continue
    const [x,,z]=e.p,[w,t,d]=e.body.size
    if(e.id.includes('.pier.')){
      let base=y
      const course=(to:number,tint:number,label=false)=>{
        belt(parts,x,z,w,d,base,to,tint,label)
        base=to
      }
      for(let k=0;k<3;k++){
        course(y+.113+k*.23,navy)
        course(y+.207+k*.23,amber)
      }
      course(y+.735,0xced7d1)
      course(y+1.335,colour(z))
      course(y+2.105,colour(z),true)
      course(y+2.485,colour(z))
      course(roof-.3,0xced7d1)
      beam(x,z,w+.24,.3,d+.24,0x889697)
      for(const s of [-1,1])signs.face(x,y+1.72,z+s*d/2,w,.77,s>0?0:pi,'ABCD'[zone(z)],'',colour(z))
    }else if(e.id.includes('.wall.')&&!/\.wall\.(left|right|start)/.test(e.id)){
      const wall=(a:number,b:number,tint:number)=>belt(parts,x,z,w,d,y+a,y+b,tint)
      wall(0,.435,0x374d53)
      wall(.435,.915,0xabb9ba)
      wall(.915,2.085,colour(z))
      wall(2.085,2.155,0xabb9ba)
      wall(2.155,2.245,ivory)
      wall(2.245,t,0xabb9ba)
    }
  }
  // Beam grid, sprinklers, cable trays, fluorescent battens and hangers.
  for(const z of [513.25,533.65,554.05,574.8]){
    if(z===513.25){
      beam(122,z,68,.42,.58,0x7a898c);beam(185,z,27,.42,.58,0x7a898c)
    }else beam(cx,z,w,.42,.58,0x7a898c)
  }
  for(let x=92;x<198;x+=8.55){
    const start=x>154&&x<173?522:492
    beam(x,(start+g.south)/2,.42,.24,g.south-start,0x64777d)
    for(const [i,tint] of [0xb65241,0x91a3a1].entries()){
      const offset=x+1.16+i*.19
      parts.rod([offset,-1.04,start],[offset,-1.04,g.south],.062,.062,tint)
    }
  }
  for(const z of [...lamps,487])for(let x=92;x<198;x+=8.55){
    if(z===487&&x>g.cycleEast||z===503&&x>155&&x<173)continue
    for(const k of [-1,1])belt(parts,x+k*1.08,z,.04,.04,-1.1275,roof,0xa1b1ae)
    bx(x,-1.1525,z,3.14,.05,.33,0x91a7a8)
    bx(x,-1.21,z,3.05,.065,.335,ivory)
    bx(x,-1.2575,z,3.14,.03,.33,0x91a7a8)
    bx(x,lamp.y,z,3.04,lamp.height,.225,0xfafffc)
  }
  for(const z of [512,518]){
    bx(g.x,-.68,z,2.74,.15,.26,0xe9feff)
    bx(g.stair,-.68,z,1.63,.15,.26,0xe9feff)
  }
  for(const {x,z,title,sub,yaw,ink,span,both} of boards){
    const axis=Math.abs(Math.cos(yaw))>.5
    casing(parts,x,signY,z,span,signHeight,signDepth,yaw,ink,both)
    for(const s of [-1,1])bx(x+(axis?s*span*.4:0),-.9,z+(axis?0:s*span*.4),.06,.8,.06,navy)
    signs.face(x+signDepth/2*Math.sin(yaw),signY,z+signDepth/2*Math.cos(yaw),span,signHeight,yaw,title,sub,ink)
    if(both)signs.face(x,signY,z-signDepth/2,span,signHeight,pi,'P   '+'ABCD'[zone(z)]+' 区','体育馆   /   PARKING',colour(z))
  }
  const plaque=(x:number,h:number,z:number,w:number,d:number,yaw:number,title:string,sub:string,tint:number)=>{
    const depth=.085,dx=Math.sin(yaw)*depth,dz=Math.cos(yaw)*depth
    casing(parts,x+dx/2,h,z+dz/2,w,d,depth,yaw,tint,true)
    signs.face(x+dx,h,z+dz,w,d,yaw,title,sub,tint)
  }
  for(const [j,z] of lamps.entries()){
    for(const s of [-1,1])plaque(s>0?g.west:g.east,y+1.58,z,4.8,1.16,s*pi/2,
      'ABCD'[j]+'  区','体育馆地下车库',colour(z))
  }
  plaque(g.x,y+1.83,g.south,5.8,1.51,pi,'D  区   /   体育馆','停车后沿绿色步道前往北门',teal)
  for(let i=0;i<64;i+=2)for(const s of [-1,1]){
    const x=92+(i+.5)*.86,z=487+s*4.05
    for(const t of [-1,1])bx(x+t*.54,y+.335,z,.05,.67,.06,ivory)
    bx(x,y+.7,z,1.15,.06,.06,amber)
  }
  signs.mount(root)
  mesh(root,parts,'体育馆 · 车库结构与吊顶')
  floor(root,entities,compact)
}

export function arenaGarage(scene:T.Scene,entities:Entity[],compact:boolean){
  const pieces=entities.filter(e=>e.id.startsWith('arena.garage.'))
  const outside=new T.Group(),inside=new T.Group()
  outside.name='体育馆 · 车库入口';inside.name='体育馆 · 地库'
  scene.add(outside,inside)
  return (eye:T.Vector3)=>{
    outside.visible=pieces.length>0&&Math.abs(eye.x-g.x)<148&&Math.abs(eye.z-506)<142
    inside.visible=outside.visible&&(eye.y<-.08||eye.y<9&&Math.abs(eye.x-164)<20&&eye.z<515)&&
      eye.x>g.west-5&&eye.x<g.east+5&&eye.z>466&&eye.z<583
    if(outside.visible&&!outside.children.length)passage(outside,pieces,compact)
    if(inside.visible&&!inside.children.length)interior(inside,pieces,compact)
  }
}

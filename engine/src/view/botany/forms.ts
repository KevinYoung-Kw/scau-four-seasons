// SPDX-License-Identifier: MIT
import * as T from 'three'
import {leafBase} from './atlas'
import {Shape,random,type XYZ} from '../grounds/shape'

import {families,type Family} from '../../content/landscape'
export {families,family,type Family} from '../../content/landscape'
/** Garden trunks start 6 mm below the planted box. The picker resolves the
 * exact instance translation and species, including on stepped ground. */
export function groveRoot(index:number,centerY:number,height:number){
  return {y:centerY-height*.5-.006,code:[0,1,3,0,3,1,0][index%7]}
}
const tau=Math.PI*2
type Rand=()=>number
type SprayCounts=[near:number,middle?:number,far?:number]
const point=([x,y,z]:XYZ,a:number,r:number,h:number):XYZ=>[x+r*Math.sin(a),y+h,z+r*Math.cos(a)]
const mix=(a:XYZ,b:XYZ,t:number):XYZ=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]

class Leaves{
  constructor(private centreY=5.94){}
  private p:number[]=[]
  private n:number[]=[]
  private uv:number[]=[]
  private tone:number[]=[]
  private indices:number[]=[]
  // Two flanks joined at a raised central vein. A palm frond also bends
  // longitudinally, following the same arc as its rachis.
  leaf(at:XYZ,w:number,h:number,angle:number,slope:number,frame:number,gain:number,
       phase:number,ribs=1,curve=0,lastBand=2){
    const x=Math.cos(angle),z=-Math.sin(angle),d=Math.cos(slope),v=Math.sin(slope)
    // Roll the cross-section about the shoot instead of turning every
    // lower branch into a horizontal shelf when seen at walking height.
    const palm=frame===5||frame===6,cypress=frame===4
    const bank=(phase-.5)*(cypress?1.84:palm?.29:2.05)
    const normal=new T.Vector3((at[0]-z*d*h*.54)*.67,(at[1]+v*h*.54-this.centreY)*.48,(at[2]+x*d*h*.54)*.67).normalize()
    const rootV=.5*(1-leafBase(frame)/512)
    const u0=(frame&3)*.25,v0=frame<4?.5:0
    for(let i=0;i<=ribs;i++){
      const t=i/ribs,offset=t*h,arch=4*t*(1-t)
      const curl=bank*(palm?1:1.47-.98*t)
      const c=Math.cos(curl),s=Math.sin(curl)
      const wx=x*c+z*v*s,wy=d*s,wz=z*c-x*v*s
      const root=this.p.length/3
      for(let j=0;j<3;j++){
        const k=j-1,r=k*w*.5
        // Gather the flank towards the middle of this shoot, then let it
        // hang below the centreline. Bend relative to the branch's own
        // pitch and roll, so a vertical spray has real depth from below.
        const side=Math.abs(k),fold=(phase-.5)*k
        const span=palm?r:r*(.94+.157*arch+.114*fold)
        const along=palm?offset:offset+h*side*(.096-.222*t+.041*fold)
        const lean=along*d-(palm?Math.abs(r)*.125:0)
        const drop=palm?0:Math.abs(r)*(cypress?.23:.36+.12*t-.24*fold)
        this.p.push(at[0]+wx*span-z*lean+(x*s-z*v*c)*drop,
          at[1]+wy*span+along*v+curve*arch*.25-(palm?Math.abs(r)*.16:d*c*drop),
          at[2]+wz*span+x*lean+(z*s+x*v*c)*drop)
        this.n.push(normal.x+wx*k*.56,normal.y+(t-.3)*.53+wy*k*.47-side*.21,normal.z+wz*k*.56)
        // RGB stores brightness, stable phase and the final visible tier.
        this.tone.push(gain*(.61+.464*t+.103*arch),phase,lastBand)
        this.uv.push(u0+.125+k*.122,v0+rootV+(.494-rootV)*t)
      }
      if(i>0)for(let k=root-3;k<root-1;k++)this.indices.push(k,k+1,k+4,k,k+4,k+3)
    }
  }
  geometry(){
    const g=new T.BufferGeometry()
    g.setIndex(this.indices)
    for(const [k,a] of [['position',this.p],['normal',this.n],['color',this.tone],['uv',this.uv]] as const)
      g.setAttribute(k,new T.Float32BufferAttribute(a,k==='uv'?2:3))
    g.computeBoundingSphere()
    return g
  }
}

/** A single unit crown for a hand-shaped branch. The source model supplies
 * centre, radii and orientation. Retain the inner fans at every distance.
 * All meshes use the same folded-leaf UV, wind and cutout shadow as Forest. */
export function branchCrown(compact:boolean){
  const leaves=new Leaves(0),rand=random(38170)
  const n=compact?31:52
  for(let i=0;i<n;i++){
    const az=i*2.39996323+rand()*.43
    const vertical=i<13?.42*Math.sin(i*13.8):Math.asin(rand()*1.91-.96)
    const start=i<13?.01:.23+.21*rand()
    const p=point([0,0,0],az,start*Math.cos(vertical),start*Math.sin(vertical))
    const fan=az+.62*(rand()-.5),tilt=vertical+.52*(rand()-.46)
    const extent=(.96+.25*rand())-start
    const width=(i<13?1.52:1.08)*(.8+rand()*.32)
    const gain=(.78+.21*Math.sin(tilt)+rand()*.17)*(i<13?.75:1)
    leaves.leaf(p,width,extent,fan,tilt,rand()<.48?0:1,gain,rand(),1,0,i<13?2:i<31?1:0)
  }
  return leaves.geometry()
}

class Tree{
  readonly wood=new Shape()
  readonly leaves=new Leaves()
  private rand:Rand
  private turn:number
  private bark:number
  private thick:number
  private get near(){return this.band===0}
  constructor(private kind:Family,private band:number,private seed:number,private compact:boolean){
    this.rand=random(seed)
    this.turn=this.rand()*tau
    this.bark=kind==='palm'?0x917d64:kind==='cypress'?0x81573d:kind==='banyan'?0x786658:0x705c49
    this.thick=kind==='palm'?.199:kind==='banyan'?.202:.18
  }
  private stem(t:number):XYZ{
    const a=this.turn+t*1.6,r=this.kind==='banyan'?.47:this.kind==='palm'?.24:.29
    return [Math.sin(a)*t*r,10*t,Math.cos(a)*t*r]
  }
  private rod(a:XYZ,b:XYZ,r:number,k:number,n=5,tint=this.bark){
    // Overlap a few millimetres at elbow joints. Open-ended tubes with a
    // changing local axis otherwise leave conspicuous cracks in silhouettes.
    this.wood.rod(mix(a,b,-.016),mix(a,b,1.02),r,k,tint,n)
  }
  // A common set of rings runs from the underground flare into the crown.
  // Sharing vertices across the old segment boundaries prevents cut ends on
  // the sunward side. Lobes fade upwards and continue into banyan fluting.
  private bole(palm:boolean,last:number){
    const n=this.compact?10:12,wide=this.kind==='banyan'
    // A short flare below the collar follows the buttresses before the
    // buried end narrows into a steep bank. Keep the visible trunk intact.
    const levels=[-.38,-.138,.012,.16,.36,.71,1.2,1.88,2.68,3.46,4.32,5.59,6.65,7.46,last*10]
    const lobes=Array.from({length:n},(_,i)=>{
      const a=tau*i/n+this.turn
      return Math.max(0,.47+.38*Math.sin(5*a)+.26*Math.sin(3*a+1.32)+.19*Math.sin(2*a+.38))
    })
    for(let j=0;j<levels.length;j++){
      const y=levels[j],t=y/10,base=this.stem(t),start=this.wood.count
      const spread=Math.exp(-Math.max(.0,y)*3.77)*(y<-.2?1.32:y<0?1.16:1)
      const taper=palm?.91+.081*Math.cos(7.1*t):1.02-1.04*t*t
      for(let i=0;i<n;i++){
        const a=i*tau/n+Math.sin(y*.88)*.087+y*.063
        const rib=lobes[i]
        const root=spread*(palm?.18+rib*.13:.24+rib*1.30)
        const flute=(rib-.5)*(wide?.26:.079)+.035*Math.sin(3*a+y*2)
        const r=this.thick*Math.max(.058,taper+root+flute)
        const rise=Math.sin(a*3+y)*.033*Math.max(0,1-.3*y)
        this.wood.point(...point(base,a,r,rise),palm&&y>7?0x788356:this.bark,
          (.95+.086*Math.sin(a*4.8+this.turn))*(1-.13*spread))
        if(j){
          const next=start+(i+1)%n
          this.wood.quad(start+i-n,next-n,next,start+i)
        }
      }
    }
  }
  private trunk(){
    const palm=this.kind==='palm',root=this.thick,last=palm?.78:.92
    if(this.near)return this.bole(palm,last)
    if(this.band===2){
      this.rod([0,-.17,0],this.stem(.463),root,.142,3)
      this.rod(this.stem(.463),this.stem(palm?.79:.92),.142,.068,3)
      return
    }
    const stages=[-.03,.14,.45,last]
    const taper=(t:number)=>root*(palm?.9+.08*Math.cos(7*t):1-.94*t*t)
    for(let j=1;j<stages.length;j++){
      const a=stages[j-1],b=stages[j]
      this.rod(this.stem(a),this.stem(b),j===1?root*1.38:taper(a),taper(b),6)
    }
  }
  /** Quadratic tapered limbs, with the section frame transported along the
   * branch. The flared first ring sits inside the trunk. */
  private limb(from:XYZ,bend:XYZ,to:XYZ,r:number,tip:number,n:number){
    const section=new T.Vector3(1,0,0)
    for(const [j,t] of [0,.19,.56,1].entries()){
      const a=mix(from,bend,t),b=mix(bend,to,t),c=mix(a,b,t)
      const axis=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize()
      if(Math.abs(axis.dot(section))>.96)section.set(0,0,1)
      section.addScaledVector(axis,-section.dot(axis)).normalize()
      const turn=new T.Vector3().crossVectors(axis,section)
      const radius=(r+(tip-r)*t)*(1+.36*Math.exp(-13*t)),start=this.wood.count
      for(let i=0;i<n;i++){
        const ang=i*tau/n,u=radius*Math.cos(ang),v=radius*Math.sin(ang)
        this.wood.point(c[0]+section.x*u+turn.x*v,c[1]+section.y*u+turn.y*v,c[2]+section.z*u+turn.z*v,
          this.bark,.95+.061*Math.cos(ang*3))
        if(j){
          const next=start+(i+1)%n
          this.wood.quad(start+i-n,next-n,next,start+i)
        }
      }
    }
  }
  /** Every spray starts at a real piece of wood. The lower centre vertex
   * coincides with the first opaque pixels in the corresponding atlas cell.
   * Keep the branch seed independent of the number of secondary leaves. */
  private spray(at:XYZ,a:number,tilt:number,w:number,h:number,gain:number,counts:SprayCounts,seed:number,frame?:number){
    const n=counts[this.band]??0,[,middle=0,far=0]=counts
    const rand=random(seed),bloom=this.kind==='flower'
    for(let j=0;j<n;j++){
      const heading=a+(j===0?-.579:j===1?.734:0)+.54*(rand()-.5)
      const pitch=tilt+(j===0?.547:j===1?-.35:.051)+.733*(rand()-.5)
      const f=frame??(bloom?2:rand()<.52?0:1)
      this.leaves.leaf(at,w*(.91+.18*rand()),h*(.93+.13*rand()),heading,pitch,
        f,gain*(.84+.27*rand()),rand(),1,0,j<far?2:j<middle?1:0)
    }
  }
  private spread(){
    const bloom=this.kind==='flower',wide=this.kind==='banyan',n=wide?10:bloom?8:9
    const thick=this.thick
    for(let j=0;j<n;j++){
      const seed=this.seed+7291*(j+1),rand=random(seed),u=j/(n-1)
      const a=this.turn+2.4*j+rand()*.47,low=(wide?.225:.255)+.48*u+.056*rand()
      const start=this.stem(low)
      const y=(wide?5.29:bloom?5.54:5.76)+3.11*u+rand()*.77
      const r=(wide?3.44:3.12)*(1-.59*u*u)*(.81+.27*rand())
      const elbow=point(start,a-.14+rand()*.32,r*.31,(y-start[1])*(.42+rand()*.24))
      const fork=point(elbow,a+.16,r*.31,(y-elbow[1])*.53)
      const gain=.65+.45*u,tilt=.54+.19*u
      // The same primary sprays survive in every band. Place them around
      // the trunk's axis and aim through the outer fork, so approaching a
      // tree reveals secondary branching inside a persistent silhouette.
      const axis=this.stem(low+(y*.1-low)*.665)
      const spread=Math.atan2(y-axis[1],r)
      for(const sign of [-1,1]){
        const randomLeaf=random(seed+317+sign*58)
        const azimuth=a+sign*(.16+.41*randomLeaf())
        const pitch=spread+.32+.12*sign+.26*(randomLeaf()-.5)
        const height=Math.hypot(y-axis[1],r)+.98
        this.leaves.leaf(axis,wide?3.16:3.04,height,azimuth,pitch,
          bloom?3:7,gain*(.88+.18*randomLeaf()),.11+.78*randomLeaf())
      }
      if(this.band===2)continue
      if(!this.near){
        this.rod(start,fork,thick*.57,.039,3)
      }else this.limb(start,elbow,fork,thick*(.71-.16*u),thick*.31,6)
      this.spray(fork,a+.41,.317,2.17,1.82,gain*.87,[1,1],seed+1251)
      for(const sign of [-1,1]){
        const b=a+sign*(.23+.26*rand())
        const bud=point(fork,b,r*(.32+.18*rand()),y-fork[1]+.66*(rand()-.46))
        this.rod(fork,bud,thick*.34,.022,this.near?4:3)
        const shared=!wide&&sign===1?2:1
        this.spray(bud,b,tilt,2.17,1.64,gain,[2,shared],seed+257*sign)
        // Sample both terminal twigs in the same order in the middle
        // band so its opposite bud sees the same random sequence.
        for(let k=0;k<2;k++){
          const d=b+sign*(k?.64:-.48)
          const end=point(bud,d,.24+.55*rand(),.45+rand()*.58-(wide&&j<3?.83:.28))
          const span=1.33+.38*rand()
          if(!this.near)continue
          this.rod(bud,end,.026,.009,3)
          this.spray(end,d,tilt-.196,span,1.28,gain*1.07,[this.compact||wide&&k===1?1:2],seed+sign*(91+k*29))
        }
        if(this.near&&(!wide||j<4)&&sign===1){
          const hinge=mix(mix(start,elbow,.56),mix(elbow,fork,.56),.56)
          const middle=mix(hinge,fork,.57)
          const tail=point(middle,b+.63,.45+rand()*.46,.21+rand()*.57)
          this.rod(middle,tail,.039,.013,3)
          this.spray(tail,b+.63,.39,1.3,1.24,.59+.18*u,[2],seed+2621)
        }
      }
    }
    const top=this.stem(.872)
    this.spray(top,this.turn,.45,2.8,1.59,1.05,[2,2,2],this.seed+18,bloom?2:0)
    this.spray(top,this.turn+Math.PI,.65,2.8,1.59,1.05,[2,2],this.seed+47,bloom?2:0)
  }
  private cypress(){
    for(let j=0;j<24;j++){
      const rand=random(this.seed+7283*(j+1))
      const t=j/24,start=this.stem(.223+.713*t)
      const radius=.348+2.35*(1-t**1.66)+.173*Math.sin((t-.14)*tau)
      const a=this.turn+j*2.4,r=(.875+rand()*.23)*radius
      const fall=.48*(1-t)+.11*rand()
      const tip=point(start,a,r,.27*rand()-.05+(.77*t-.17))
      const bend=point(start,a-.31,r*.49,-fall)
      const middle=mix(mix(start,bend,.56),mix(bend,tip,.56),.56)
      const side=.74+.88*r,gain=.66+.34*t
      const pitch=.264+t*.41+.113*Math.sin(j*3.61)
      this.leaves.leaf(start,side*1.74,1.118*r+.86,a,pitch,4,gain,rand())
      if(this.band===2||(!this.near&&j%4===3))continue
      if(this.near)this.limb(start,bend,tip,.072-.043*t,.009,3)
      else this.rod(start,tip,.063-.043*t,.012,3)
      const count=this.near?4:2
      for(let i=0;i<count;i++){
        const b=a+((i&1)?1:-1)*(1.02+rand()*.58)
        const loc=i<2?tip:middle
        this.leaves.leaf(loc,side*.74,.81+.24*r,b,.38+.51*rand()+t*.49,4,
          gain*(.79+.48*rand()),rand(),1,0,i<2&&j%4!==3?1:0)
      }
    }
    this.spray(this.stem(.92),this.turn,1.13,1.32,1.12,.98,[3,3,3],this.seed+92,4)
  }
  private palm(){
    const n=22,start=this.stem(.757)
    for(let j=0;j<n;j++){
      const t=j/n,a=this.turn+j*2.4+this.rand()*.27
      const d=(4.22-2.68*t*t)*(.83+.27*this.rand()),h=-2.17+4.34*t+.23*Math.sin(j)
      const tip=point(start,a,d,h),length=Math.hypot(d,h),bend=4.84*(1-t)+.54
      // Keep fronds at every elevation, from the drooping skirt to the top.
      const tier=j*7%n,phase=this.rand()
      if(tier>=(this.near?22:this.band===1?16:9))continue
      if(this.near){
        let from=start
        for(let k=1;k<=3;k++){
          const u=k/3,to=mix(start,tip,u)
          to[1]+=bend*u*(1-u)
          this.rod(from,to,.048-.012*(k-1),.048-.012*k,3,0x82923a)
          from=to
        }
      }
      this.leaves.leaf(start,tier<9?1.56:1.19,length,a,Math.atan2(h,d),
        j%2?5:6,.77+.39*t,phase,3,bend,tier<9?2:tier<16?1:0)
    }
  }
  build(){
    this.trunk()
    if(this.kind==='palm')this.palm()
    else if(this.kind==='cypress')this.cypress()
    else this.spread()
    return {wood:this.wood.geometry(),leaves:this.leaves.geometry()}
  }
}

/** All templates use a four metre crown radius and a ten metre stem frame.
 * Instance transforms supply survey dimensions, direction and root height. */
export function tree(kind:Family,band:number,compact:boolean){
  return new Tree(kind,band,82109+families.indexOf(kind)*4877,compact).build()
}

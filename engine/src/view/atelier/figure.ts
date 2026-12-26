// SPDX-License-Identifier: MIT
import {BufferAttribute,Vector3,type BufferGeometry} from 'three'
import {ramp} from './surface'

// In metres on the clothed, common topology. +Z faces the back. Interpolate
// a continuous displacement field, not UV islands or material/sleeve ids.
// Calibration: art/atelier/qiao.body.json and the two CC0 body sections.
const shoulderInset=.031,elbowInset=.006
// Shorten along the two forearm axes; both palms stay in scale with their
// finger roots. frameRig samples exactly this map when it computes a bind.
export const forearmTrim=.019
const shorten=forearmTrim/Math.hypot(.042,.2,.044)
const palmSize=.90
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const square=(x:number)=>x*x
export function frameWeight(frame=1){
  return Number.isFinite(frame)?1-Math.max(0,Math.min(1,frame)):0
}

// The grip pins the length of the palm but retains its fitted width.
export function palmWidth(frame=1){return 1-(1-palmSize)*frameWeight(frame)}

export function frameOffset(x:number,y:number,z:number,v:Vector3){
  const u=Math.abs(x),sign=Math.sign(x)
  if(y>=1.48||y<=.108)return v.set(0,0,0)
  // Keep the shoe grounded. The wrist and palm are handled in their own frame below.
  const thigh=ramp(y,.765,.537),shin=ramp(y,.507,.27),shoe=ramp(y,.11,.238)
  const belt=ramp(y,.848,1.102)*ramp(y,1.355,1.123)
  const hip=ramp(y,.572,.81)*ramp(y,1.073,.876)
  const ribs=ramp(y,1.08,1.254)*ramp(y,1.459,1.312)
  const shoulder=ramp(y,1.274,1.382)*ramp(y,1.487,1.406)
  const sternum=1-ramp(y,1.398,1.476)
  const centre=.03+shin*.027
  const calf=thigh*shoe
  // Jeans follow the waistline and seat, then taper about each leg. A
  // separate inner-leg falloff avoids fusing the front seam above the knee.
  const leg=(u-.114)*(.133+.024*shin)*calf
  const flank=u*(.221*belt+.156*ribs+.014*hip)+leg
  let dx=-lerp(flank,.172*u,shoulder)
  let dy=.005*belt-.016*ramp(u,.075,.214)*shoulder
  const front=ramp(z,.058,-.053)
  // Fabric spans the sternum. Blend over the ribs and clavicle instead
  // of placing a pair of hard peaks underneath every shirt and jacket.
  const chest=ramp(y,1.055,1.245)*ramp(y,1.433,1.228)
  const drape=.0085+.008*ramp(square((u-.066)/.112),1,0)
  let dz=-(z-centre)*(.105*belt+.014*ribs+.144*calf+.055*hip)
    +.008*hip+.0065*calf+.002*ribs*ramp(z,.06,.162)-drape*chest*front
  // Inside upper sleeve follows the side seam. From the armhole out,
  // taper about the relocated shoulder and elbow, never across the neck.
  const root=ramp(y,1.105,1.365)
  const t=Math.min(1,Math.max(0,(y-.905)/.2))
  const radius=lerp(1-palmSize,.299,ramp(y,.912,1.049))-.095*ramp(y,1.192,1.382)
  const axis=lerp(.293-.042*t,.192,root)
  const hand=ramp(u,.196,.238)*ramp(y,.671,.711)*ramp(y,1.015,.932)
  const arm=1-(1-hand)*(1-ramp(u,axis-.111,axis-.04)*ramp(y,.675,.722))
  const inset=lerp(elbowInset*ramp(y,.91,1.105),shoulderInset,root)
  const shortenBy=shorten*ramp(y,1.114,.927)
  const width=-(u-axis)*radius-inset-.042*shortenBy
  const depth=-(z-lerp(.028+.044*t,.052,root))*radius+.044*shortenBy
  const drop=dy*shoulder+.2*shortenBy+Math.max(0,.905-y)*(1-palmSize)
  dx=lerp(dx,width,arm)
  dz=lerp(dz,depth,arm)
  dy=lerp(dy,drop,arm)
  const rim=ramp(y,1.48,1.442)*lerp(sternum,1,ramp(u,.068,.154))
  return v.set(dx*sign,dy,dz).multiplyScalar(rim)
}

// For a deformed surface, transform each split normal by the cofactor of
// its local Jacobian. This retains the source's cloth seams and soft folds.
// Only the shared rest mesh incurs this work, never a pose or slider edit.
export function frameMorph(g:BufferGeometry){
  const P=g.getAttribute('position'),N=g.getAttribute('normal')
  const d=new BufferAttribute(new Float32Array(P.count*3),3)
  const dn=new BufferAttribute(new Float32Array(P.count*3),3)
  d.name=dn.name='bodyFrame'
  const v=new Vector3(),n=new Vector3(),f=new Vector3()
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  const h=.00035
  for(let i=0;i<P.count;i++){
    const x=P.getX(i),y=P.getY(i),z=P.getZ(i)
    frameOffset(x,y,z,v)
    if(v.lengthSq()===0)continue
    d.setXYZ(i,v.x,v.y,v.z)
    frameOffset(x+h,y,z,a).sub(frameOffset(x-h,y,z,v)).multiplyScalar(.5/h);a.x++
    frameOffset(x,y+h,z,b).sub(frameOffset(x,y-h,z,v)).multiplyScalar(.5/h);b.y++
    frameOffset(x,y,z+h,c).sub(frameOffset(x,y,z-h,v)).multiplyScalar(.5/h);c.z++
    n.fromBufferAttribute(N,i).normalize()
    f.crossVectors(b,c).multiplyScalar(n.x).addScaledVector(v.crossVectors(c,a),n.y)
      .addScaledVector(v.crossVectors(a,b),n.z).normalize().sub(n)
    dn.setXYZ(i,f.x,f.y,f.z)
  }
  return [d,dn] as const
}

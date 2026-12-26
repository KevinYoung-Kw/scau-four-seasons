// SPDX-License-Identifier: MIT
import {NoseJoint} from './nose.mjs'
import {Foil} from './foil.mjs'
import {sample} from './panels.mjs'
// The two pylons support ONE mainplane. An endplate can separate from the
// mainplane, never stay independently parented to the car.
const {abs,sin,cos,hypot,min,max,sign}=Math
const clip=(x,a,b)=>min(b,max(a,x))
const sides=[-1,1]
const origin=2.47, height=.157
// All collision paths consult the same surviving load paths, including
// kerb support and a second impact with a moving car.
export function missingWing(car,x){
  return abs(x)>.12&&(car.wing.drop||car.wing.severed[sign(x)]||abs(x)>.56&&car.breaks[sign(x)])
}
export function wingState(){
  return {nose:new NoseJoint(),mounts:{'-1':true,1:true},roll:0,rate:0,drop:null,
    x:0,y:height,s:origin,events:[],flaps:[],splits:[],severed:{},pose:{},offset:{}}
}
function release(car,wing,side,wall){
  const {yaw}=car,c=cos(yaw),d=sin(yaw)
  const rx=wing.x+.688*side,rs=wing.s
  const [x,s]=car.point(rx,rs)
  const vx=car.u+car.rate*(rs-car.cg),vs=car.v-car.rate*rx
  const y=wing.y+car.y+(rs-car.cg)*car.pitch+rx*car.roll+.688*side*sin(wing.roll)
  const speed=wall.speed??min(33,max(0,-(wall.nx*(c*vx+d*vs)+wall.ns*(c*vs-d*vx))))
  const kick=side?side*speed*.26:0
  const piece={side,step:car.steps,x,s,y,yaw,roll:car.roll+wing.roll,pitch:car.pitch,
    vx:c*(vx+kick)+d*vs,vs:c*vs-d*(vx+kick),vy:car.dy+speed*(side?.13:.035),
    spin:car.rate-side*speed*.31,tumble:wing.rate+side*speed*.19,
    tip:car.dp,fold:0,rest:false,grounded:false}
  const strike=max(speed,min(car.peakImpact,38)*.68)
  if(strike>2){
    // Carbon fibres come from the torn spar at the section seam. The
    // detached mainplane remains in the deformable wing solve.
    const [tx,ts]=car.point(wing.x+.435*side,rs)
    car.debris.onPart({x:tx,y,z:-ts,nx:wall.nx,nz:-wall.ns,
      vx:c*vx+d*vs,vy:car.dy,vz:d*vx-c*vs,rim:side},'carbon',strike,side?1.4:2.7)
  }
  wing.events.push({step:car.steps,side,speed})
  return piece
}

export function stepWing(car,walls,dt){
  const wing=car.wing, rails=car.rails
  if(!wing)return
  // Keep free driving cheap. Wake the flexible mesh just before the first
  // frontal contact. It remains in world space for the rest of the run.
  let created=false
  if(!car.foil&&(rails.slice(0,9).some(q=>q.peer)||walls.some(w=>{
    const dx=car.x-w.x,ds=car.s-w.s
    const gap=dx*w.nx+ds*w.ns
    const approach=w.nx*sin(car.yaw)+w.ns*cos(car.yaw)
    return gap>0&&gap<3.26&&approach<-.3&&abs(dx*w.ns-ds*w.nx)<w.half+3
  }))){
    car.foil=new Foil(car,walls)
    created=true
  }
  if(!wing.drop){
    const mid=rails[4]
    for(const side of sides){
      if(wing.severed[side])continue
      const root=rails[4+side],tip=rails[4+3*side]
      const wall=tip.wall||root.wall||mid.wall||tip.peer||root.peer||mid.peer||rails[4+4*side].peer||rails[4+2*side].peer
      if(!wall)continue
      // A distal break is local. A bending moment from a one-sided blow
      // also loads the pylon even when the nose is still clear of the wall.
      const stroke=max(tip.plastic,rails[4+4*side].plastic)
      if(stroke>.118&&!car.breaks[side]){
        car.breaks[side]=release(car,wing,side,wall)
        car.noseLoss=max(.48,car.noseLoss)
      }
      const demand=.65*root.plastic+.35*mid.plastic+.36*max(0,stroke-root.plastic)
      if(demand>.342)wing.mounts[side]=false
    }
    // After both lateral spars tear, the short central section takes
    // the entire axial load. The pylon bases then shear together.
    if(car.breaks[-1]&&car.breaks[1]&&mid.plastic>.276&&min(rails[3].plastic,rails[5].plastic)>.26)
      wing.mounts[1]=wing.mounts[-1]=false
    const supported=sides.filter(i=>wing.mounts[i])
    // Follow the same interpolated nose location as the upper pylon ends.
    const anchor=supported.length===1?supported[0]*.063:0
    const mount=car.structure.frame.sample(anchor,.187,2.59,wing.offset)
    car.structure.frame.shell.apply(anchor,.187,2.59,mount)
    car.structure.panels.adjust(0,anchor,.187,-2.59,mount)
    sample(car.structure.zones[0],anchor,2.59,.187,wing.pose)
    wing.x=mount.dx
    wing.y=height+mount.dy+.43*wing.pose.fold
    wing.s=origin+mount.ds-wing.pose.q
    if(supported.length===1){
      const side=supported[0]
      wing.rate+=dt*(side*19-3*wing.rate)
      wing.roll=clip(wing.roll+wing.rate*dt,-.036,.036)
      wing.y-=anchor*sin(wing.roll)
      // Once the hanging span touches down the surviving mount is in peel.
      if(abs(wing.roll)>=.036&&car.speed>2)wing.mounts[side]=false
    }
    if(!wing.mounts[1]&&!wing.mounts[-1]){
      const first=rails.slice(0,9).find(q=>q.wall||q.peer)
      const wall=first?.wall||first?.peer||{nx:0,ns:0}
      wing.drop=release(car,wing,0,wall)
      car.noseLoss=1
    }
  }
  if(car.foil&&!created)car.foil.step(car,dt)
}

// The resting height comes from the lowest surviving node, including any
// permanent material fold, not the original bounding box.
export function groundSupport(f){
  return f.support??0
}

// SPDX-License-Identifier: MIT
// A sensitivity sweep changes the inertia of ONE test article. It must
// never rebuild the crush rails, tyre carcass, shell or joints from its
// new weight. Keep the same CG, axle split and radii of gyration. The
// suspension starts level at its new static preloads. This is a controlled
// mass variation, not a prediction of a specific payload's location.
export function testProfile(p,kg){
  if(kg==null||kg===p.mass)return p
  if(p.trolley||!Number.isFinite(kg)||kg<p.mass*.65||kg>p.mass*1.6)
    throw RangeError('试验质量须在基准的 65% 到 160% 之间，标准台车质量固定')
  const k=kg/p.mass
  return {...p,mass:kg,yawI:k*p.yawI,pitchI:k*p.pitchI,rollI:k*p.rollI}
}

// Horizontal translational quantities immediately BEFORE the first
// contact step. Components share world axes even in opposed or side
// impacts. Only the independent articulated rider is added to the vehicle.
// Wheel spin, yaw and other rotational energy are deliberately excluded.
export function motion(car){
  const c=Math.cos(car.yaw),s=Math.sin(car.yaw)
  const x=c*car.u+s*car.v,z=c*car.v-s*car.u
  const bodyKg=car.p.mass
  let massKg=bodyKg,px=x*bodyKg,ps=z*bodyKg,twice=(x*x+z*z)*bodyKg
  if(car.rider)for(const p of car.rider.nodes){
    // Mounted nodes follow the chassis pose until the impact releases
    // the articulated solver. Their stored velocities are still zero.
    const m=1/p.im,vx=car.rider.active?p.vx:x,vs=car.rider.active?-p.vz:z
    px+=vx*m;ps+=vs*m;twice+=m*(vx*vx+vs*vs)
    massKg+=m
  }
  return {bodyKg,massKg,speedKmh:car.speed*3.6,pxKNs:px*.001,psKNs:ps*.001,
    momentumKNs:Math.hypot(px,ps)*.001,energyKJ:twice*.0005}
}

// All relative translation is an upper bound for a central, fully
// inelastic impact between two isolated bodies. An offset collision
// retains rotation, sliding and rebound. A fixed barrier takes momentum.
export function incoming(car,other){
  const a=motion(car),b=other?motion(other):null
  const px=a.pxKNs+(b?.pxKNs??0),ps=a.psKNs+(b?.psKNs??0)
  const energyKJ=a.energyKJ+(b?.energyKJ??0)
  const movingFrameKJ=b?500*(px*px+ps*ps)/(a.massKg+b.massKg):0
  return {a,b,netKNs:Math.hypot(px,ps),energyKJ,
    relativeKJ:Math.max(0,energyKJ-movingFrameKJ)}
}

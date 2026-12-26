// SPDX-License-Identifier: MIT
// Data terms and changes: next/licenses/traversal-NOTICE.txt.
// Rebuild separately with python3 next/tools/mocap.py --traversal.
import {Vector3} from 'three'
import clips from '../data/traversal.json'

export type ParkourClip=keyof typeof clips
type Route='vault'|'mount'|'ledge'
type Points=Record<string,Vector3>
const keys=clips.runVault.keys
const clamp=(t:number)=>Math.max(0,Math.min(1,t))
const blend=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
const points=():Points=>Object.fromEntries(keys.map(k=>[k,new Vector3()]))

// Preserve the recorded timing of the approach, weight transfer and
// recovery. The flying interval is wider for an 82 cm platform than for
// the 20 cm taped marker in the running take. Units here are 60 Hz ticks.
const windows={
  run:[[0,18],[.106,30],[.178,38],[.304,51],[.414,56],[.64,67],[.882,79],[.935,89],[1,99]],
  still:[[0,16],[.106,29],[.178,36],[.304,57],[.414,58],[.64,69],[.882,82],[.935,94],[1,108]],
  mount:[[0,19],[.13,30],[.184,35],[.388,51],[.49,59],[.74,85],[.936,110],[1,116]],
  ledge:[[0,29],[.36,29],[.57,35],[.627,47],[.69,59],[.81,85],[.96,110],[1,116]]
}
type Knots=number[][]
// The weighted harmonic mean vanishes at a plateau. This avoids both
// overshoot at the grip and velocity jumps across the time warp.
function rate(keys:Knots,i:number){
  const a=keys[Math.max(0,i-1)],b=keys[i],c=keys[Math.min(keys.length-1,i+1)]
  const x=b[0]-a[0],y=c[0]-b[0],l=(b[1]-a[1])/x,r=(c[1]-b[1])/y
  if(!x)return r
  if(!y)return l
  return l*r<=0?0:3*(x+y)/((2*y+x)/l+(2*x+y)/r)
}
function value(keys:Knots,t:number){
  for(let i=1;i<keys.length;i++){
    const [x,y]=keys[i-1],[X,Y]=keys[i]
    if(t>X)continue
    const d=X-x,u=clamp((t-x)/d)
    return y+(Y-y)*blend(u)+d*u*(1-u)*((1-u)*rate(keys,i-1)-u*rate(keys,i))
  }
  return keys[keys.length-1][1]
}

export function traversalTiming(kind:Route,speed:number,distance:number){
  const run=kind==='vault'&&speed>2.2
  const lead=Math.ceil(Math.max(0,distance-.4)*(run?12:21))
  const keys=kind==='ledge'
    ? [[0,0],[9,.068],[22,.179],[31,.257],[36,.32],[52,.415],[70,.539],[88,.66],[102,.758],[119,.875],[138,1]]
    :kind==='mount'
    ? [[0,0],[11,.13],[16,.184],[34,.388],[44,.492],[65,.70],[84,.86],[97,1]]
    :run
    ? [[0,0],[12,.106],[20,.178],[33,.304],[45,.499],[56,.692],[66,.88],[74,.943],[81,1]]
    : [[0,0],[13,.106],[20,.178],[40,.304],[51,.499],[62,.692],[72,.88],[82,.943],[92,1]]
  for(const p of keys)p[0]+=lead*blend(p[1]/.15)
  return {run,gripTicks:kind==='ledge'?36+lead:0,ticks:keys[keys.length-1][0],
    progress:(frame:number)=>value(keys,frame)}
}

// One bank per rig. The returned vectors are overwritten on the next call.
// The near lip is the origin in metres. X anatomical left, Y up, Z forward.
// Data is a pose reference only. Contact anchors and the capsule remain
// authoritative when the measured wall differs from the captured obstacle.
export function makeParkour(){
  const pose=points(),hang=points()
  function read(name:ParkourClip,frame:number,out:Points){
    const {frames,topRange,height,offset,delta}=clips[name]
    const f=Math.max(0,Math.min(frame,frames.length-1))
    const i=Math.floor(f),a=frames[i],b=frames[Math.min(i+1,frames.length-1)]
    const u=f-i,travel=f/frames.length
    const x=offset[0]+travel*delta[0],y=offset[1]-height,z=offset[2]+travel*delta[2]-topRange[0]
    for(let j=0;j<keys.length;j++){
      const k=j*3
      out[keys[j]].set(x+a[k]+(b[k]-a[k])*u,
        y+a[k+1]+(b[k+1]-a[k+1])*u,z+a[k+2]+(b[k+2]-a[k+2])*u)
    }
    return out
  }
  function sample(kind:Route,t:number,clock=0,run=true){
    const key=kind==='vault'?(run?'run':'still'):kind
    read(kind==='vault'?(run?'runVault':'standVault'):'rampClimb',value(windows[key],t),pose)
    if(kind==='ledge'&&t<.57){
      // Mirror the short backward swing in time. The full bar swing
      // would move both legs through a solid wall.
      const f=(.5-.5*Math.cos(clock*3.35))*(clips.barHang.frames.length-1)
      read('barHang',f,hang)
      const w=1-blend((t-.36)/.21)
      for(const key of keys)pose[key].lerp(hang[key],w)
    }
    return pose
  }
  // The alternate standing and single-hand vaults can be sampled directly
  // in source time. Event indices are zero-based, end frames exclusive.
  return Object.assign(sample,{
    clip:(name:ParkourClip,t:number)=>read(name,clamp(t)*(clips[name].frames.length-1),pose),
    metadata:(name:ParkourClip)=>clips[name]
  })
}

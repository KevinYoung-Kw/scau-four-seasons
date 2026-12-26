// SPDX-License-Identifier: MIT
// Reversible transfers for the uncovered / step-through fleet. Time t is
// supplied by Game in either direction. Everything after the approach is
// evaluated in the moving chassis frame. +X is left, +Z forward.
import type {Motor} from '../drive'
import type {Person} from '../sim'
import {ankleY,seatHipY,type PoseFrame} from '../pose'
import {clamp,delta,dist,local,type P} from '../ground'
import type {Mount,Vec} from './schema'
import {seated} from './contact'
import {bar} from './bar'

type Key=[number,number,number,number]
const smooth=(t:number,a:number,b:number)=>{
  const u=clamp((t-a)/(b-a))
  return u*u*(3-2*u)
}
const mix=(a:number,b:number,u:number)=>a+(b-a)*u
// Monotone Hermite interpolation. Tangents vanish at a reversal and on
// both ends of a planted interval. Pass through intermediate points
// without stopping the body at every sample.
function follow(t:number,...keys:Key[]):Vec{
  let i=0
  while(i+2<keys.length&&keys[i+1][0]<t)i++
  const from=keys[i],to=keys[i+1],dt=to[0]-from[0],u=clamp((t-from[0])/dt)
  const axis=(j:number)=>{
    const slope=(k:number)=>(keys[k+1][j]-keys[k][j])/(keys[k+1][0]-keys[k][0])
    const tangent=(k:number)=>{
      if(k===0||k===keys.length-1)return 0
      const a=slope(k-1),b=slope(k)
      return a*b>0?2*a*b/(a+b):0
    }
    return mix(from[j],to[j],u*u*(3-2*u))+dt*u*(1-u)*((1-u)*tangent(i)-u*tangent(i+1))
  }
  return [axis(1),axis(2),axis(3)]
}

function frame(c:Motor,index:number,landing:P){
  const mount=c.mount!,seat=mount.seats[index]
  const xz=local(c,c.yaw,landing)
  const side=Math.sign(xz.x)||Math.sign(seat.exit[0])||1
  const ground=landing.y-c.at(xz.x,0,xz.z).y
  const race=mount.kind==='race',tractor=mount.kind==='tractor'
  // Approach the tractor forward of the rear mudguard. A trike can only
  // be entered through the gap between the seat box and the handlebars.
  const fx=(seat.feet[0][2]+seat.feet[1][2])*.5
  const edge=race?.891:tractor?.779:.612
  const z=race?seat.hip[2]:tractor?fx+.104:fx-(mount.id==='hsCanopyTrike'?.087:.04)
  return {mount,seat,side,ground,race,tractor,edge,z}
}

export function special(c:Motor,a:Person,t:number,index:number,start:P,landing:P,arrivalAngle:number,reverse:boolean):void{
  const {seat,side,ground,race,tractor,edge,z}=frame(c,index,landing)
  const [hx,hy,hz]=seat.hip
  const sideOn=race?1.19:tractor?1.28:1.12
  // Translate the pelvis, not the foot origin. The single seat datum
  // gives exactly the same anchor as the subsequent seated simulation.
  const edgeKey:Key=[.32,edge,ground+seatHipY-.039,z]
  const seated:Key=[.963,side*hx,hy,hz]
  const hip=race?
    follow(t,edgeKey,[.422,.756,.846,z],[.535,.545,1.25,z+.038],
      [.633,.364,1.382,z+.06],[.727,.089,1.216,z+.041],[.827,.019,mix(.755,.862,clamp((hy-.18)*4)),z+.029],seated):
    tractor?
      follow(t,edgeKey,[.409,.69,ground+.803,z],[.511,.537,1.115,z],
        [.62,.345,1.301,z-.041],[.726,.162,1.262,z-.148],[.836,.047,1.134,hz+.127],seated):
      follow(t,edgeKey,[.48,.538,ground+.764,z],[.59,.387,hy+.025,z-.032],
        [.748,.158,hy+.048,hz+.072],[.85,.041,hy+.036,hz+.021],seated)
  const base=reverse?landing:start
  const door=c.at(side*hip[0],hip[1]-seatHipY,hip[2])
  if(t<.32){
    const u=smooth(t,0,.32)
    door.x=mix(base.x,door.x,u);door.z=mix(base.z,door.z,u)
    door.y=mix(base.y,door.y,u)
  }
  const inward=c.yaw-side*sideOn
  const walking=dist(base,landing)>.18&&!reverse?Math.atan2(landing.x-base.x,landing.z-base.z):inward
  const face=arrivalAngle+delta(walking-arrivalAngle)*smooth(t,0,.129)
  const align=face+delta(inward-(arrivalAngle+delta(walking-arrivalAngle)))*smooth(t,.13,.327)
  a.yaw=align+side*sideOn*smooth(t,race?.353:.382,race?.746:.819)+(seat.yaw??0)*smooth(t,.75,.963)
  a.sit=smooth(t,race?.663:tractor?.574:.39,.963)
  a.speed=t>0&&t<.32?Math.min(5,dist(a,door)*60):0
  a.travel+=a.speed/60
  a.place(door)
}

function soles(t:number,out:boolean,goal:Vec,edge:number,z:number,y:number,kind:Mount['kind']):Vec{
  const start:Key=[.321,edge+(out?.062:-.063),y,z+(out?.096:-.096)]
  const end:Key=[out?.962:.938,...goal]
  const wait=(at:number):Key=>[at,start[1],start[2],start[3]]
  if(kind==='race'){
    // Inner foot steps onto the sidepod. Cross the ring one shoe at a
    // time, toes forward, before lowering into the narrow footwell.
    return out?follow(t,wait(.414),
      [.504,.786,.384,z+.112],[.567,.523,.642,.139],[.599,.504,.642,.139],
      [.695,.292,1.002,.176],[.747,.116,.831,.249],[.824,.083,.556,.403],[.894,.078,.292,.567],end):
      follow(t,start,[.379,.784,.439,z-.103],[.445,.568,.612,-.061],
        [.507,.568,.612,-.061],[.597,.355,1.022,.01],[.672,-.052,.893,.186],
        [.771,-.079,.61,.358],[.855,-.079,.336,.53],end)
  }
  if(kind==='tractor'){
    // The lower cast step is separate from the black upper running board.
    return out?follow(t,wait(.409),[.514,.667,.425,z+.065],
      [.604,.432,.692,z+.047],[.693,goal[0],goal[1],goal[2]],end):
      follow(t,start,[.376,.638,.371,z-.052],[.424,.486,.3485,-.097],
        [.502,.486,.3485,-.097],[.6,.304,.748,-.105],[.685,.023,.865,-.178],
        [.784,goal[0],goal[1],goal[2]],end)
  }
  // A trike has no separate step. Keep the outside foot on the ground
  // until the inside foot is on the board, in front of the seat box.
  return out?follow(t,wait(.491),[.572,.525,goal[1]+.046,z+.062],
    [.659,.336,goal[1]+.095,goal[2]],[.816,...goal],end):
    follow(t,start,[.399,.397,goal[1]+.099,goal[2]],[.482,.118,goal[1],goal[2]],
      [.521,.118,goal[1],goal[2]],[.682,...goal],end)
}

export function specialSupports(a:Person,c:Motor,index:number,t:number,landing:P):Partial<PoseFrame>{
  const {mount,seat,side,ground,race,tractor,edge,z}=frame(c,index,landing)
  // Undo the same YXZ bank the render anchor applies. Otherwise the
  // shoes would inherit pitch and roll twice during a sloped transfer.
  const bank=smooth(t,.48,.81)
  const cp=Math.cos(c.pitch*bank),sp=Math.sin(c.pitch*bank)
  const cr=Math.cos(c.roll*bank),sr=Math.sin(c.roll*bank)
  const relative=([x,y,z]:Vec):Vec=>{
    const p=c.at(side*x,y,z),q=local(a,a.yaw,p)
    const h=p.y-a.y,b=h*cp+q.z*sp
    return [q.x*cr+b*sr,b*cr-q.x*sr,q.z*cp-h*sp]
  }
  function foot(i:number):Vec{
    const [x,y,f]=seat.feet[i]
    const toe=soles(t,(i===0?1:-1)===side,[side*x,y,f],edge,z,ground,mount.kind)
    toe[1]+=ankleY
    return relative(toe)
  }
  function hand(i:number):Vec{
    const own=(i===0?1:-1)===side
    const [x,y,f]=mount.steering.grips[i]
    const grip:Vec=[side*x,y+.009,f-.066]
    if(race){
      // The hand above the outer leg stays on the near cockpit rim until
      // both feet clear it. The other hand takes the far rail first.
      const rail=mount.id==='f76Arrow26'?.912:.865
      return relative(own?
        follow(t,[.515,.517,.85,.245],[.626,.285,rail+.072,.112],
          [.746,.285,rail+.072,.112],[.857,.2,rail+.027,.182],[.96,...grip]):
        follow(t,[.515,.31,.878,-.12],[.65,.078,rail+.176,.177],
          [.757,-.25,rail+.071,.1],[.793,-.25,rail+.071,.1],[.939,...grip]))
    }
    if(tractor)return relative(own?
      follow(t,[.38,.41,1.183,-.492],[.547,.41,1.183,-.492],
        [.667,.38,1.396,-.334],[.812,...grip]):
      follow(t,[.38,.198,1.31,-.276],[.565,.138,1.389,-.122],
        [.7,-.084,1.356,-.142],[.845,...grip]))
    const wrist=bar(mount,i,c.steer)
    wrist[0]*=side
    // The far hand travels over the cluster. Ease down onto each
    // grip only as the torso comes around to face the fork.
    if(own){
      const swing=1-smooth(t,.406,.527)
      wrist[0]+=.114*swing
      wrist[2]-=.131*swing
      wrist[1]+=.156*(1-smooth(t,.447,.555))+
        (mount.id==='f76Post'?.072:mount.id==='hsCanopyTrike'?.05:.027)*(1-smooth(t,mount.id==='f76Post'?.63:.559,.785))
      return relative(wrist)
    }
    return relative(follow(t,[.37,.401,1.082,z-.183],[.591,.128,y+.136,f-.202],
      [.754,wrist[0]+.034,wrist[1]+.082,wrist[2]-.041],
      [.801,wrist[0],wrist[1]+.03,wrist[2]],[.852,...wrist]))
  }
  const settled=seated(c,index)
  const finish=(goal:Vec,p:Vec):Vec=>{
    const w=smooth(t,race||tractor?.846:.953,.963)
    return [mix(goal[0],p[0],w),mix(goal[1],p[1],w),mix(goal[2],p[2],w)]
  }
  const ankle=(n:number)=>finish(foot(n),settled.mountFeet![n])
  const wrist=(n:number)=>{
    const h=hand(n)
    // Hands first hover above the rim. Do not drive a wrist towards the
    // ground while the pelvis is still balancing on top of the sidepod.
    if(race){
      h[1]=Math.max(h[1],.895)
      h[2]=Math.max(h[2],.155)
    }
    return finish(h,settled.mountHands![n])
  }
  return {
    transfer:t,openMount:true,
    mountFeet:[ankle(0),ankle(1)],mountPlant:smooth(t,.212,.319),
    mountHands:[wrist(0),wrist(1)],mountHold:race?smooth(t,.563,.841):tractor?smooth(t,.367,.747):smooth(t,.286,.538)
  }
}

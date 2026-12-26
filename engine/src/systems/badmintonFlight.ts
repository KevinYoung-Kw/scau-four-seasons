// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {clamp} from '../kernel/math'
import {DT,G} from '../kernel/protocol'
import type {BadmintonShot} from './badminton'

/** A shuttlecock dissipates speed far faster than a ball. k is drag per
 * metre, with terminal speed sqrt(g/k). Integrate the quadratic term in
 * closed form for each step, splitting the gravity impulse either side. */
export const shuttleDrag=.184
export const corkRadius=.013
export const netHeight=(offset:number)=>1.524+.026*(offset/3.05)**2
export type Shuttle={p:Vec;v:Vec}
export function fly(q:Shuttle){
  const p=q.p,v=q.v
  const vy=v[1]-.5*G*DT
  const s=1/(1+DT*shuttleDrag*Math.hypot(v[0],vy,v[2]))
  const h=.5*DT*(1+s)
  p[0]+=v[0]*h;p[1]+=vy*h;p[2]+=v[2]*h
  v[0]*=s;v[1]=vy*s-.5*G*DT;v[2]*=s
}

/** Sweep the line segment through the sagged net and the floor. The
 * first actual contact, not a target selected at impact, awards the point. */
export function advance(q:Shuttle,center:Vec,crossed:boolean){
  const {p}=q,x=p[0],y=p[1],z=p[2],floor=center[1]+corkRadius
  fly(q)
  const tGround=p[1]<=floor&&p[1]<y?clamp((y-floor)/(y-p[1])):Infinity
  const tNet=crossed||p[0]===x?Infinity:(center[0]-x)/(p[0]-x)
  if(tNet>=0&&tNet<=Math.min(1,tGround)){
    const up=y+(p[1]-y)*tNet,side=z+(p[2]-z)*tNet
    const offset=Math.abs(side-center[2])
    const cord=netHeight(offset)+center[1]
    if(offset<=3.05+corkRadius&&up-corkRadius<=cord){
      p[0]=center[0];p[1]=up;p[2]=side
      return 'net'
    }
    if(tGround>1)return 'crossed'
  }
  if(tGround<=1){
    p[0]=x+(p[0]-x)*tGround;p[1]=floor;p[2]=z+(p[2]-z)*tGround
    return 'landed'
  }
  return 'flying'
}

// Fit a speed on a fixed launch angle with the same numerical rule used
// during play. Cap the drive: a late low smash may genuinely hit the tape.
export function speedFor(distance:number,height:number,slope:number,limit:number){
  let low=1.5,high=limit/Math.sqrt(1+slope*slope)
  for(let i=0;i<11;i++){
    const trial=(low+high)*.5
    const q:Shuttle={p:[0,height,0],v:[trial,trial*slope,0]}
    for(let step=0;step<400&&q.p[0]<distance&&q.p[1]>corkRadius;step++)fly(q)
    if(q.p[0]<distance)low=trial
    else high=trial
  }
  return (low+high)*.5
}
export function launch(p:Vec,target:Vec,center:Vec,shot:BadmintonShot,serve:boolean,effort=1):Vec{
  const dx=target[0]-p[0],dz=target[2]-p[2],length=Math.max(.1,Math.hypot(dx,dz))
  const height=p[1]-center[1],low=shot==='smash'&&!serve
  const limit=(low?56:shot==='clear'?44:32)*effort
  let slope=shot==='clear'?1.04:low?-.105:.02
  // A high contact from the baseline needs a flatter drive than the
  // same stroke at the net. Test it with the same drag model as live play.
  // A stretched or late smash does not get this correction.
  if(shot!=='clear'&&(!low||height>=2.08)){
    const d=length*Math.abs(p[0]-center[0])/Math.max(.01,Math.abs(dx))
    const ceiling=low?.02:1.1
    const clearance=low?1.602:1.72
    for(let i=0;i<(low?4:9);i++){
      const h=speedFor(length,height,slope,limit)
      const q:Shuttle={p:[0,height,0],v:[h,h*slope,0]}
      for(let k=0;k<300&&q.p[0]<d&&q.p[1]>corkRadius;k++)fly(q)
      if(q.p[1]>clearance||slope>=ceiling)break
      const correction=clamp((clearance+(low?.03:.07)-q.p[1])/Math.max(.3,d)*1.25,low?.009:.09,.38)
      slope=Math.min(ceiling,slope+correction)
    }
  }
  const h=speedFor(length,height,slope,limit)
  return [h*dx/length,h*slope,h*dz/length]
}

export function predict(q:Shuttle,center:Vec,meetHeight=1.66){
  const tmp:Shuttle={p:[...q.p],v:[...q.v]}
  let crossed=false,hitsNet=false,meet:Vec|undefined,at=0
  const attack=Math.sign(q.v[0])||1
  for(let n=1;n<=450;n++){
    const event=advance(tmp,center,crossed)
    if(event==='crossed')crossed=true
    if(crossed&&!meet&&tmp.v[1]<0&&tmp.p[1]<center[1]+meetHeight){
      meet=[tmp.p[0]+attack*.54,center[1],tmp.p[2]+attack*.16]
      at=n
    }
    if(event==='net'||event==='landed'){
      hitsNet=event==='net'
      return {landing:tmp.p,meet,at,ticks:n,hitsNet}
    }
  }
  return {landing:tmp.p,meet,at,ticks:450,hitsNet}
}

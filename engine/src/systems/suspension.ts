// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import {G,type Axles,type Corners,type Vehicle} from '../kernel/protocol'
import type {Physics} from '../kernel/physics'
import {approach,clamp,delta,dot,forward,right,vadd} from '../kernel/math'
import {toVehicle} from './riding'
import {tyre} from './axles'
import {tyreSection} from './tyreSection'
import {cornerSteer,frontTrack,rearTrack as rearSpacing} from './cabin'

type Spec=NonNullable<Entity['ride']>
export type RoadFit={p:Vec;pitch:number;roll:number;springs:Corners;axles?:Axles}
export const springTravel=.155
export const strutLimit=(s:Spec)=>s.cart?.022:s.cabin?.springTravel??springTravel
/** Fit the chassis to three or four independent round contacts. A sloping road
 * contributes pitch and roll. A diagonal curb is absorbed by the four
 * springs without twisting the shell. A wheel hanging over a deep lip
 * can extend only to its droop limit, never pull the body into the floor. */
export function roadFit(p:Physics,s:Spec,foot:Vec,base:Vec,yaw:number,
 v:Pick<Vehicle,'yaw'|'pitch'|'roll'|'springs'|'axles'>,steer:number,speed:number,dt:number,loadRoll:number,park=false):RoadFit|string{
  const track=frontTrack(s),rearTrack=rearSpacing(s),r=s.wheelRadius,b=s.wheelbase
  const rf=s.frontRadius??r
  const stroke=strutLimit(s)
  const parkedPitch=s.cart?.415:.18
  const zf=s.frontHub![2],zr=s.rearHub![2]
  const y:Corners=[0,0,0,0],vy:Corners=[0,0,0,0]
  const descent=Math.min(0,speed*Math.sin(v.pitch))
  let deck:{id:string;normal:Vec;point:Vec}|undefined
  let loose=0
  for(let i=0;i<4;i++){
    if(i===1&&!track){
      y[1]=y[0];vy[1]=vy[0]
      if(loose&1)loose|=2
      continue
    }
    const x=(i%2?1:-1)*(i<2?track:rearTrack)*.5,z=i<2?zf:zr
    const r=i<2?rf:s.wheelRadius
    const local:Vec=[x,r+(v.springs?.[i]??0),z]
    if(s.cart&&i<2){
      const turn=cornerSteer(s,steer,i)
      local[0]+=Math.sin(turn)*s.cart.trail
      local[2]+=(Math.cos(turn)-1)*s.cart.trail
    }
    const hub=toVehicle(local,yaw,v.pitch,v.roll)
    const to=vadd(base,hub)
    if(park){
      const hit=p.support(to,s.cart?.195:.045,r+.64)
      if(!hit||Math.abs(hit.y-base[1])>.58)return 'road.edge'
      y[i]=hit.y+r+.003
      if(!i||deck){
        const tri=s.cabin?.trike
        const tread=tri?(i<2?tri.front:tri.rear[i-2]):s.cabin?.tyres?.[i]
        const n=p.deckNormal?.(hit.id,to,hit.y,r+(tread?.width??0)*.5)
        if(!n||n[1]===1||i&&hit.id!==deck!.id)deck=undefined
        else if(!i)deck={id:hit.id,normal:n,point:[to[0],hit.y,to[2]]}
      }
    }else{
      // A rolling wheel on a downhill already has vertical velocity. If
      // reset to zero on every supported tick it falls behind the road,
      // repeatedly declaring the steering axle airborne on a modest grade.
      const old=v.axles
      const vertical=old?.falling?.[i]||(old&&(old.air&(i<2?1:2))?(i<2?old.front:old.rear):descent)
      const section=tyreSection(s,i,yaw,v.pitch,v.roll,steer)
      const heading=yaw+(section||s.cart?cornerSteer(s,steer,i):i<2?steer:0)
      // Yaw leaves hub height unchanged. Only the kerb retry needs the
      // previous horizontal position as well.
      const bottom=foot[1]+hub[1]-r
      let hit=tyre(p,to,r,heading,bottom,speed,vertical,dt,.024,section)
      // A stationary hub ray can sit below a kerb already under the
      // tread's shoulder. Resolve that existing compression separately
      // from the tiny first rolling step in either direction. Never give
      // a new obstacle the extra travel, or lift an airborne axle.
      if(typeof hit==='string'&&hit!=='road.edge'&&speed&&Math.abs(speed)<.6&&!old?.air){
        const from=vadd(foot,toVehicle(local,v.yaw,v.pitch,v.roll))
        const rest=tyre(p,from,r,heading,bottom,0,0,dt,stroke,section)
        if(typeof rest!=='string'&&!rest.loose){
          const compression=rest.y+r-from[1]
          if(compression>.024&&compression<=stroke)
            hit=tyre(p,to,r,heading,bottom,speed,vertical,dt,compression,section)
        }
      }
      if(typeof hit==='string')return hit
      y[i]=hit.y+r
      vy[i]=hit.vy
      if(hit.loose)loose|=1<<i
    }
  }
  // Once the whole rigid cart is in flight, a difference between the
  // front and rear drop times must not keep stretching its wheelbase.
  // Carry the average vertical speed, then use a shared ballistic arc.
  if(s.cart&&loose===15){
    const vertical=clamp((vy[0]+vy[1]+vy[2]+vy[3])*.25,-22,0)
    const h=foot[1]+(vertical+G*dt*.5)*dt
    return {p:[base[0],h,base[2]],pitch:approach(v.pitch,0,dt),roll:approach(v.roll,0,.8*dt),
      springs:[0,0,0,0],axles:{front:vertical,rear:vertical,air:3,falling:[vertical,vertical,vertical,vertical]}}
  }
  // If every contact lies on the same inclined slab, place the local
  // tyre plane directly on it. A horizontal parking pose otherwise
  // produces a suspension kick before the first throttle input.
  if(deck){
    const {point,normal:n}=deck
    const pitch=Math.atan2(-dot(n,forward(yaw)),n[1])
    const roll=Math.asin(clamp(-dot(n,right(yaw)),-1,1))
    if(Math.abs(pitch)>parkedPitch||Math.abs(roll)>.18)return 'road.edge'
    const h=base[1]+dot(n,delta(point,base))/n[1]
    return {p:[base[0],h+.003,base[2]],pitch,roll,springs:[0,0,0,0]}
  }
  // A loaded right wheel must not reset its left neighbour to the
  // chassis descent on every substep. Keep individual free fall until
  // contact. The axle mask still controls traction, not this state.
  const falling:Corners|undefined=loose?[0,0,0,0]:undefined
  if(falling)for(let i=0;i<4;i++)if(loose&(1<<i))falling[i]=clamp(vy[i],-22,0)
  // Hubs at the front and rear of an axle pair define the best-fit plane.
  // Limit unbalanced diagonal travel before adding the lateral load shift.
  const twist=track?(y[0]-y[1]-y[2]+y[3])*.25:0
  const excess=Math.max(0,Math.abs(twist)-stroke*.66)*2
  if(excess){
    if(twist>0){y[1]+=excess;y[2]+=excess;loose|=6}
    else {y[0]+=excess;y[3]+=excess;loose|=9}
  }
  const front=(y[0]+y[1])/2,rear=(y[2]+y[3])/2
  // On a bank the difference in radii contributes dr*cos(pitch)*cos(roll).
  // Remove the lateral component of the surface normal before finding pitch.
  let slope=Math.asin(clamp((front-rear)/b,-1,1))
  if(rf!==r){
    const side=(y[1]-y[0]+y[3]-y[2])/(track+rearTrack)
    const length=Math.sqrt(Math.max(.01,1-side*side))
    const angle=Math.asin(clamp((front-rear)/(length*Math.hypot(b,rf-r)),-1,1))-Math.atan2(rf-r,b)
    slope=Math.asin(length*Math.sin(angle))
  }
  const pitch=s.cart?clamp(slope,-.47,.47):slope
  const bank=Math.asin(clamp((y[1]-y[0]+y[3]-y[2])/((track+rearTrack)*Math.cos(pitch)),-1,1))
  // Never turn a surface-angle threshold into a speed governor. At the
  // suspension limits the unloaded wheels simply leave the road.
  const roll=clamp(bank+loadRoll,-.215,.215)
  const sn=Math.sin(pitch),cs=Math.cos(pitch),up=cs*Math.cos(roll)
  const h=rear+zr*sn-r*up
  const offset:Corners=[0,0,0,0]
  for(let i=0;i<4;i++)offset[i]=y[i]-h-(i%2?1:-1)*.5*(i<2?track:rearTrack)*cs*Math.sin(roll)-(i<2?rf:r)*up+(i<2?zf:zr)*sn
  const lift=Math.max(0,Math.max(...offset)-stroke*up)
  if(park&&(Math.abs(pitch)>parkedPitch||Math.abs(bank)>.18||excess>.04))return 'road.edge'
  for(let i=0;i<4;i++){
    const d=(offset[i]-lift)/up
    if(d< -stroke)loose|=1<<i
    offset[i]=clamp(d,-stroke,stroke)
  }
  const fit:RoadFit={p:[base[0],h+lift,base[2]],pitch,roll,springs:offset}
  const air=((loose&3)===3?1:0)|((loose&12)===12?2:0)
  if(air||falling)fit.axles={front:clamp((vy[0]+vy[1])*.5,-22,4.7),rear:clamp((vy[2]+vy[3])*.5,-22,4.7),
    air,...falling&&{falling}}
  return fit
}

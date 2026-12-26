// SPDX-License-Identifier: MIT
import site from './site.json'
import {off,type Box} from './ground'
export {site}
export const h=2.024
export const seats=site.benches.map(([x,z,yaw],id)=>({x,z,yaw,id,free:true}))
export const waypoints=site.places.map(([x,z])=>({x,z}))
export const additions:Box[]=[]
for(const s of seats){
 additions.push(['seat'+s.id,s.x,h+.217,s.z,1.85,.434,.47,s.yaw])
 const q=off(s,s.yaw,0,-.24)
 additions.push(['back'+s.id,q.x,h+.55,q.z,1.85,.52,.08,s.yaw])
}
const [x,z,w,l,t]=site.vault
additions.push(['vault',x,h+t/2,z,w,t,l,0])
const [lx,lz,lw,ld,lh]=site.ledge
additions.push(['practice-wall',lx,h+lh/2,lz,lw,lh,ld,0])
const [u,v]=site.depot
// Freestanding, open-ended event bay. Door clearances and curb strips
// are part of the same authored geometry used by the camera and wheels.
for(const k of [-1,1]){
 additions.push(['bay-wall'+k,u,h+1.65,v+k*2.36,10,3.3,.15,0],
 ['threshold'+k,u+k*4.78,h+.041,v,.23,.082,4.55,0])
}
additions.push(['bay-top',u,h+3.4,v,10.28,.2,4.94,0])

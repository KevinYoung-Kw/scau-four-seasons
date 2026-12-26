// SPDX-License-Identifier: MIT
import {Vector3} from 'three'
import type {Motor} from '../drive'
import {dist,local,type P,type Ground} from '../ground'
import type {Mount} from './schema'

export function availability(g:Ground,c:Motor,index:number,side=0){
 const m=c.mount!,seat=m.seats[index]
 if(!seat)return
 const [x,y,z]=seat.exit
 const target=c.at(side&&(m.kind==='bike'||m.kind==='board')?Math.abs(x)*side:x,y,z)
 const floor=g.floor(target.x,target.z,target.y+.44,2)
 if(!isFinite(floor)||Math.abs(floor-target.y)>.64)return
 target.y=floor
 if(!g.safe(target))return
 if(seat.door===undefined)return target
 const d=m.doors[seat.door],pivot=new Vector3(...d.hinge),axis=new Vector3(...d.axis).normalize()
 const v=new Vector3(...d.handle).sub(pivot)
 let last=c.at(...d.handle)
 for(let j=0;j<=7;j++){
   const p=v.clone().applyAxisAngle(axis,d.angle*j/7).add(pivot)
   if(d.slide)p.addScaledVector(new Vector3(...d.slide),j/7)
   const end=c.at(p.x,p.y,p.z)
   if(!g.clear(c.at(...d.hinge),end,.094)||j>0&&!g.clear(last,end,.094))return
   last=end
 }
 return target
}
export function approachSeat(g:Ground,c:Motor,a:P,index:number){
 const m=c.mount!,seat=m.seats[index]
 if(!seat||Math.abs(c.speed)>1.1||dist(c,a)>m.length/2+3.6)return
 const q=local(c,c.yaw,a)
 // Reject a direct route through the body even when only the other side
 // is within reach. Narrow saddles may be approached from behind.
 const saddle=m.kind==='bike'||m.kind==='board'
 if(!saddle&&(Math.abs(seat.exit[0])>.1?q.x*seat.exit[0]<=0:q.z*seat.exit[2]<=0))return
 const p=availability(g,c,index,Math.sign(q.x))
 if(!p||dist(a,p)>2.64||Math.abs(a.y-p.y)>.54)return
 if(!g.clear({...a,y:a.y+.69},{...p,y:p.y+.69},.2))return
 return p
}
export function seatName(m:Mount,index:number){
 if(m.kind==='cart')return index?'前座':'推车'
 if(!index)return m.pedals?'骑行':'驾驶'
 if(m.kind==='bus')return '乘客席 '+index
 if(m.kind==='bike')return '后座'
 if(m.seats.length===3)return index===1?'中座':'副驾'
 return ['驾驶','副驾','左后座','右后座'][index]??'乘客席'
}

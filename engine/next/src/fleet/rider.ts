// SPDX-License-Identifier: MIT
import {dist,type P} from '../ground'
import type {Person} from '../sim'
import type {Motor} from '../drive'
import type {Mount} from './schema'
import {seated} from './contact'
import {saloon,saloonSupports} from './saloon'
import {shuttle,shuttleSupports,journey,cartPush} from './shuttle'
import {special,specialSupports} from './special'
import {saddle,saddleSupports} from './saddle'
import {helmetBike,helmetRoute,helmetSupports,inBasket} from './helmet'

export function seconds(m:Mount,i:number,from:P,to:P){
 const walk=dist(from,to)
 if(helmetBike(m))return 5.22+walk*.57
 switch(m.kind){
   case 'bus':case 'cart':return journey(m,i)+walk/1.65
   case 'race':case 'tractor':return 3.04+walk*.59
   case 'bike':case 'board':return 1.89+walk*.57
   default:return 2.12+walk*.58
 }
}
export function rider(c:Motor,a:Person,t:number,i:number,start:P,end:P,yaw:number,reverse:boolean,keepOpen=false){
 const kind=c.mount!.kind
 if(kind==='car')return saloon(c,a,t,i,start,end,yaw,reverse,keepOpen)
 if(helmetBike(c.mount!)){
   if(reverse&&t>.97&&Math.abs(c.speed)>2.5)inBasket.add(c)
   if(!inBasket.has(c))return helmetRoute(c,a,t,start,end,yaw,reverse)
   if(t===1)inBasket.delete(c)
 }
 const action=kind==='bus'||kind==='cart'?shuttle:kind==='bike'||kind==='board'?saddle:special
 action(c,a,t,i,start,end,yaw,reverse)
}
export function attachments(a:Person,c:Motor,i:number,t:number,end:P,reverse=false,keepOpen=false){
 const kind=c.mount!.kind
 if(helmetBike(c.mount!)&&!inBasket.has(c)&&t<1)return helmetSupports(a,c,t,end)
 if(kind==='bike'||kind==='board')return saddleSupports(a,c,i,t,end)
 if(t===1&&kind==="cart"&&i===0)return cartPush(c,a)
 if(t===1)return seated(c,i)
 if(kind==='car')return saloonSupports(a,c,i,t,end,reverse,keepOpen)
 if(kind==='bus'||kind==='cart')return shuttleSupports(a,c,i,t,end)
 return specialSupports(a,c,i,t,end)
}

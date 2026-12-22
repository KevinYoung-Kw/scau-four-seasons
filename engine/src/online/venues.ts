// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import type {Sport,Offer} from './types'

// Coordinates from the campus packs. Tests resolve each ID and check its position.
export const venues:Record<Sport,{id:string;point:Vec;title:string;host:string;actor:string}>={
 badminton:{id:'sport.bird.4',point:[210.67,11.47,545.13],title:'综合体育馆 · 四楼 4 号场',host:'阿澄',actor:'sport.bird.chen'},
 football:{id:'liuyi.kickoff',point:[-280.37655,-2.858,-587.55477],title:'六一运动场',host:'阿潘',actor:'liuyi.team.pan'}
}
export const court:Vec=[204.55,11.47,543.67]
export const stops={
 west:{id:'errand.west',point:[-1142.23834,2.202,-441.76488] as Vec,who:'小宁',name:'西园二楼',actor:'town.ning'},
 steps:{id:'errand.steps',point:[99.67908,.112,468.71778] as Vec,who:'阿禾',name:'体育馆门口',actor:'town.he'}
}

/** A single line for a server announcement and a late joiner's reply. */
export function invitationLine(o:Offer,name:string){
  if(o.sport==='badminton'){
    if(o.format==='practice')return '我来陪你热个身。'
    return o.format==='doubles'?name+'想打羽毛球双打，一起来吗？':
      '四号场空了，跟'+name+'打局羽毛球？'
  }
  if(o.format==='practice')return '来，传两脚，先热热身。'
  return o.format==='together'?'去六一踢五人制，跟'+name+'一队？':
    name+'在六一等你，来踢场五人制？'
}
export function capacity(o:Offer){
  if(o.format==='practice')return 1
  return o.sport==='football'?6:o.format==='doubles'?4:2
}
export function enrollment(o:Offer){
  return [o.host,...(o.guest?[o.guest]:[]),...o.extra]
}

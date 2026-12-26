// SPDX-License-Identifier: MIT
import {ico,esc,type Icon} from '../ui/icons'
import {defaultEndpoint,endpoint,sharedAddress} from './link'
import type {RoomFrame} from './types'

/** The service owns the capacity. Legacy rooms without a limit have six seats. */
export function roomOccupancy(frame:Pick<RoomFrame,'actors'|'lobby'>){
  let count=0
  for(const actor of frame.actors)if(!actor.bot)count++
  return count?count+' / '+(frame.lobby?.capacity??6):''
}

export const btn=(action:string,html:string,kind='',aria='')=>'<button type="button" class="'+kind+'" data-wl="'+esc(action)+'"'+(aria?' aria-label="'+esc(aria)+'"':'')+'>'+html+'</button>'

/** Keep the focused row and scroll position when a score, seat or listing changes. */
const rendered=new WeakMap<HTMLElement,string>()
export function fill(el:HTMLElement,html:string){
  if(rendered.get(el)!==html){
    const current=el.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.wl:undefined
    el.innerHTML=html;rendered.set(el,html)
    if(current){
      const same=[...el.querySelectorAll<HTMLButtonElement>('[data-wl]:enabled')].find(x=>x.dataset.wl===current)
      same?.focus({preventScroll:true})
    }
  }
  el.hidden=!html
}

export const row=(key:string,symbol:Icon,title:string,detail='',cls='')=>btn(key,
  ico(symbol)+'<strong>'+esc(title)+'</strong>'+(detail?'<small>'+esc(detail)+'</small>':'')+ico('more'),'wl-option '+cls)

export const emblems:Record<string,Icon>={'榕风':'trees','木棉':'flower','青禾':'wheat','晚樱':'bloom','知夏':'leaf','照野':'evening'}
const motifs=Object.values(emblems)
export const seal=(name:string)=>{
  if(Object.hasOwn(emblems,name))return ico(emblems[name])
  let seed=0
  for(const c of name)seed=(seed*31+c.codePointAt(0)!)>>>0
  return ico(motifs[seed%motifs.length])
}

// All references are fixed SVGs. No asset path or attribute comes from the network.
const sportPaths={
  badminton:'<path d="m14 31 5-23 5-2 4 4 5 1 1 5 5 2 1 5-22 13m-4-5 5 5m-5-5-4 4a4 4 0 0 0 6 6l4-5M17 32l11-22M19 34l15-18M17 22l10 8"/>',
  football:'<circle cx="24" cy="24" r="18"/><path d="m24 16 8 6-3 9H19l-3-9 8-6Zm0 0V10l-6-3m6 3 6-3M16 22l-6-2-3 5m3-5 1-7m21 9 6-2 3 5m-3-5-1-7M19 31l-4 5 3 5m-3-5-5-1m19-4 4 5-3 5m3-5 5-1"/>',
  parcel:'<path d="M9 21h30l-1 18H10L9 21Zm-2 0v-5h34v5m-29-5 4-6h16l4 6M19 10V6h10v4M10 29h28m-18-2h8v6h-8z"/>'
}
export const pictogram=(kind:keyof typeof sportPaths)=>
 '<svg class="wl-sport" viewBox="0 0 48 48" stroke="currentColor" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+sportPaths[kind]+'</svg>'

type Origin=Pick<Location,'protocol'|'host'|'hostname'|'port'|'origin'|'pathname'>
const local=(host:string)=>['127.0.0.1','localhost','[::1]'].includes(host)
export function startingAddress(loc:Origin){
  if(loc.origin==='https://kevinyoung-kw.github.io'&&loc.pathname==='/scau-wushan/play.html')return sharedAddress
  if(loc.hostname.endsWith('.github.io')||loc.hostname==='wushan.kw-aigc.cn')return ''
  return defaultEndpoint(loc)
}
export function place(address:string,loc:Origin){
  if(!address.trim())return '尚未连接'
  if(address===sharedAddress)return '五山公共服务'
  try{
    const host=new URL(endpoint(address))
    if(local(host.hostname))return loc.protocol==='file:'?'本机服务':'本机试玩'
    return host.protocol==='ws:'?'局域网':'自建服务'
  }catch{return '检查地址'}
}
export function invitation(loc:Origin,address:string,code:string){
  // A separate LAN server may serve *only* frames. Never invent an HTTP
  // destination for it, nor send a file: path to another player's device.
  const here=(loc.protocol==='https:'?'wss://':'ws://')+loc.host+'/room'
  const web=['http:','https:'].includes(loc.protocol)&&(address===here||address===sharedAddress)&&address===startingAddress(loc)
  const self=web&&local(loc.hostname)
  const value=web?loc.origin+loc.pathname+'#room='+code:code
  return {value,web,self,qr:web&&!self&&value.length<=512}
}

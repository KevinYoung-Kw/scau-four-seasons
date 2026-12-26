// SPDX-License-Identifier: MIT
import {esc,ico,distance} from './icons'
import {approaching,enRoute,journey,nearestStation,platform,services} from '../systems/shuttleService'
import {hailPoint} from '../systems/shuttleCall'
import {dist,plane} from '../kernel/math'
import type {World} from '../kernel/world'
import {pill} from './controls'

export const shuttleId='fleet.zijing'
const id=shuttleId,line=services.get(id)!
function duration(seconds?:number){
  if(seconds===undefined)return '前方受阻'
  if(seconds<=3)return '即将到站'
  if(seconds<60)return '约 '+Math.ceil(seconds)+' 秒'
  return '约 '+Math.round(seconds/6)/10+' 分钟'
}
function trip(w:World,index:number){
  const v=w.state.vehicles[id],a=w.actor,at=w.position(id),s=v.service,aboard=a.seated?.host===id
  const range=dist(at,a.p),close=range<5.5
  const selected=line.stops[index],walk=plane(a.p,platform(id,index)!)
  const here=s?.phase==='boarding'&&s.stop===index
  const booked=s?.pickup===index,drop=s?.drop===index
  const eta=s&&approaching(id,s,at,index,w.state.tick)
  const bus=s&&journey(id,s)
  let title=selected.name,info=walk<3?'已在候车点':'距你 '+distance(walk)
  let status=s?(s.phase==='boarding'?bus!.stop+' · 停靠中':bus!.label):'暂停营运'
  let actions=''
  const nav=pill('bus-pin:'+index,'nav','去候车点')
  const seats=pill('seats:'+id,'bench','选座')
  const cancel=pill('bus-cancel','close','取消')
  if(aboard){
    title=selected.name+(drop?' · 到站下车':'')
    info=here?'已到站':duration(eta?.seconds)
    if(s&&!here&&!s.exit)actions=drop?cancel:pill('bus-exit:'+index,'flag','到站下车',true)
    actions+=pill('stand','up',bus?.action??'下车',!actions)
    if(s?.drop!==undefined&&!drop)status='目的地 · '+line.stops[s.drop].name
  }else if(a.riding||a.seated||a.transition){
    title=a.riding===id?'小巴驾驶中':'当前行程'
    info='';actions=pill('garage','car','查看行程',true)
  }else if(close&&!bus?.moving){
    const slot=w.seatChoice()?.seat
    title=s?.phase==='boarding'?bus!.stop:'临时停靠'
    info=slot?.host===id?'可上车':'请靠近右侧踏步'
    actions=slot?.host===id?pill('passenger:'+slot.slot,'bus','乘坐',true)+seats:
      pill('seats:'+id,'bench','选择座位',true)+pill('mark:'+id,'nav','找车')
  }else if(s?.hail){
    title=s.phase==='paused'?'已靠站':'正在减速'
    info='距你 '+distance(range)
    actions=pill('mark:'+id,'nav','找车',true)+cancel
  }else if(s&&hailPoint(w,id)){
    title='小巴驶近';info='距你 '+distance(range)
    actions=pill('bus-hail','hand','招手拦车',true)+nav
  }else if(!s){
    info='距你 '+distance(range)
    title='小巴未发车'
    actions=pill('mark:'+id,'nav','找车',true)
  }else if(booked){
    const walkIn=enRoute(id,s,a.p)
    info=walkIn?distance(walk):here?'等候 '+Math.ceil(eta!.departure)+' 秒':s.callAt!==undefined?'正在调车':duration(eta?.seconds)
    status=walkIn?'靠近车站后接你':here?'小巴已到站':'前往'+selected.name+'接你'
    actions=pill('bus-pin:'+index,'nav','去候车点',true)+cancel
  }else{
    if(s.pickup!==undefined)status='已呼叫 · '+line.stops[s.pickup].name
    actions=pill('bus-call:'+index,'call',s.pickup!==undefined?'改到此站':here?'等我上车':'呼叫小八',true)+nav
  }
  return {status,title,info,actions,at:s?.phase==='boarding'?s.stop:-1,booked:s?.drop??s?.pickup,
    role:aboard?'下车站':'上车站'}
}

/** The five station controls and preview keep their identity while the bus
 * moves. Replace action buttons only when the available operation changes. */
export class ShuttlePage{
  private index=0
  private buttons=''
  private last=''
  constructor(private w:World){}
  open(){
    const a=this.w.actor,s=this.w.state.vehicles[id]?.service
    this.index=s?.drop??s?.pickup??(s&&a.seated?.host===id?(s.stop+1)%line.stops.length:nearestStation(id,a.p))
    this.last=''
  }
  html(){
    if(!this.w.state.vehicles[id])return '<p>当前地图没有校巴服务</p>'
    const t=trip(this.w,this.index)
    this.buttons=t.actions
    return '<section class="shuttle-app"><header><span>04</span><div><b>校园环线</b><small>紫荆小巴</small></div>'+
      '<em>'+ico('bus')+'<strong>'+esc(t.status)+'</strong></em></header>'+
      '<div class="bus-image"><canvas class="bike-preview" aria-label="拖动查看紫荆小巴" tabindex="0"></canvas></div>'+
      '<div class="bus-line" role="group" aria-label="选择'+t.role+'">'+line.stops.map(({name},i)=>
        '<button type="button" data-action="bus-stop:'+i+'" class="bus-stop" aria-pressed="'+(i===this.index)+'"><i></i>'+esc(name)+'</button>').join('')+
      '</div><div class="bus-tray"><section><b>'+esc(t.title)+'</b><span>'+esc(t.info)+'</span></section><div>'+t.actions+'</div></div></section>'
  }
  live(panel:HTMLElement,index?:number){
    const root=panel.querySelector<HTMLElement>('.shuttle-app')
    if(!root)return false
    if(index!==undefined&&line.stops[index])this.index=index
    const t=trip(this.w,this.index),tag=[this.index,...Object.values(t)].join('|')
    if(tag===this.last)return false
    this.last=tag
    const set=(selector:string,text:string)=>{
      const el=root.querySelector(selector)!
      if(el.textContent!==text)el.textContent=text
    }
    set('header strong',t.status);set('.bus-tray b',t.title);set('.bus-tray span',t.info)
    root.querySelectorAll('.bus-stop').forEach((button,i)=>{
      button.setAttribute('aria-pressed',String(i===this.index))
      button.classList.toggle('at',i===t.at)
      button.classList.toggle('booked',i===t.booked)
    })
    if(t.actions!==this.buttons){
      const row=root.querySelector('.bus-tray div')!
      this.buttons=t.actions;row.innerHTML=t.actions
    }
    return true
  }
}

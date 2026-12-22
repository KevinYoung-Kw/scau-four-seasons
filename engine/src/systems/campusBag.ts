// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {plane} from '../kernel/math'
import type {Fact} from '../kernel/events'
import {campusItems,bagLimit,lockerLimit,take,collect,moveItems,validStock,type Stock} from './inventory'

// Use authored destination IDs for multi-floor navigation. The basement
// locker has no travel anchor and is reached with a normal map pin.
export type Carrier='pack'|'duffel'|'folio'|'cooler'|'kit'
export interface Stash {p:Vec;kind?:Carrier;yaw?:number;name:string;anchor?:string;items:Stock}
export function withinReach(w:World,{p}:Stash){
  const a=w.actor
  if(!a.grounded||a.riding||a.seated||a.transition||Math.abs(a.p[1]-p[1])>.86||plane(a.p,p)>2.9)return false
  return !w.physics.cast([a.p[0],a.p[1]+1.17,a.p[2]],[p[0],p[1]+.48,p[2]],.04,['player',a.held??''])
}
export interface Everyday {
  v:1;bag:Stock;locker:Stock;energy:number;distance:number;stashes:Stash[];rewards:string[]
}
export const everydayKey='wushan.campus.bag.1'
export function newDay():Everyday{
  return {v:1,bag:{water:1,bread:1,notebook:1},locker:{milk:2,fruit:1,postcard:1},energy:62,distance:0,rewards:[],stashes:[
    {p:[97.369,0.116,465.858],kind:'duffel',yaw:-0.312,name:'西北广场 · 林风亭',anchor:'arena.point.plaza',items:{sports:1,bar:1,towel:1}},
    {p:[144.78,0.116,517.68],kind:'pack',yaw:0.1,name:'北门厅 · 寄存背包',anchor:'arena.point.lobby',items:{milk:1,keys:1,whistle:1}},
    {p:[145.323,0.116,539.067],kind:'duffel',yaw:0.494,name:'主球场 · 训练包',anchor:'arena.point.court',items:{tape:2,shuttle:1,ticket:1}},
    {p:[116.715,0.116,495.986],kind:'pack',yaw:2.5,name:'树伞步道 · 骑行包',anchor:'arena.point.westWalk',items:{water:2,gloves:1,torch:1}},
    {p:[173.794,-4.684,533.409],kind:'kit',yaw:-1.795,name:'地下车库 · 急救包',items:{map:1,power:1}},
    {p:[-539.207,4.486,50.35],kind:'folio',yaw:2.699,name:'图书馆信息楼 · 中庭',anchor:'district.infobldg.lobby',items:{book:1,notebook:1,ruler:1,pen:2,years:1}},
    {p:[903.84,-6.894,-225.736],kind:'cooler',yaw:0.501,name:'食品学院 · 活动室',anchor:'district.sichuangfood.food',items:{milk:2,fruit:1,candy:3}},
    {p:[-321.396,-11.174,430.387],kind:'folio',yaw:0.651,name:'鄱阳湖 · 南栈桥',anchor:'district.poyang.south',items:{sketch:1,pencil:2,postcard:1}},
    {p:[-1143.543,2.206,-440.986],kind:'cooler',yaw:0.749,name:'西园 · 二楼取餐口',anchor:'errand.west',items:{rice:1,tea:1,biscuit:2}},
    {p:[-117.865,6.664,-608.583],kind:'cooler',yaw:-2.179,name:'燕山 8 栋 · 咖啡小院',anchor:'district.ys8.cafe',items:{coffee:1,bread:2,film:1}},
    {p:[150.986,2.98,442.617],kind:'pack',yaw:3.193,name:'树木园 · 正门',anchor:'garden.gate',items:{specimen:1,lens:1,compass:1,orchid:1}},
    {p:[-1229.147,-5.211,-376.543],kind:'pack',yaw:0.359,name:'西湖 · 步桥北口',anchor:'huashan.bridge',items:{camera:1,kite:1,film:2}},
    {p:[-549.425,-8.614,-731.495],kind:'kit',yaw:0.647,name:'校医院 · 门诊入口',anchor:'district.hospital.entry',items:{bandage:2,cold:1,care:1}},
    {p:[844.993,-8.284,-266.947],kind:'folio',yaw:2.146,name:'启林南 37 栋 · 展厅',anchor:'district.qilin37.gallery',items:{drive:1,cable:2,radio:1,card:1}},
    {p:[700.465,-3.064,445.078],kind:'duffel',yaw:1.259,name:'东区游泳场 · 池岸',anchor:'district.eastpool.deck',items:{towel:1,water:2,flask:1}},
    {p:[566.488,0.176,304.159],kind:'duffel',yaw:0.316,name:'东区运动场 · 西看台',anchor:'district.weststand.north',items:{stopwatch:1,pads:1,sports:1,watch:1}},
    {p:[1050.161,-6.911,652.055],kind:'pack',yaw:2.96,name:'泰山 18 栋 · 创客空间',anchor:'district.maker18.north',items:{drive:1,headset:1,power:1}},
    {p:[-96.084,4.796,295.597],kind:'duffel',yaw:2.141,name:'田家炳体育馆 · 南门厅',anchor:'district.tianjiabing.vestibule',items:{vest:1,gloves:1,bar:1}},
    {p:[829.866,-4.784,-297.363],kind:'cooler',yaw:1.461,name:'启林南 40 栋 · 连廊',anchor:'district.qilin40.gallery',items:{juice:1,candy:2,pin:1,coin:1}},
  ]}
}
// The campus owns location and appearance. Restore only the contents of
// previously known sites, and give new sites their authored initial stock.
const legacyNames:Record<string,string>={
  '西北广场 · 林风亭':'广场补给箱',
  '北门厅 · 寄存背包':'北门寄存箱',
  '主球场 · 训练包':'球场装备箱',
  '树伞步道 · 骑行包':'骑行补给箱',
  '地下车库 · 急救包':'地下车库寄存箱'
}
export function readDay(raw:string|null){
  if(!raw)return newDay()
  const s:Everyday=JSON.parse(raw)
  if(s?.v!==1||!validStock(s.bag,campusItems,bagLimit)||!validStock(s.locker,campusItems,lockerLimit)||
     !Number.isFinite(s.distance)||s.distance<0||s.distance>=40||!Number.isSafeInteger(s.energy)||s.energy<0||s.energy>100||
     s.rewards!==undefined&&(!Array.isArray(s.rewards)||!s.rewards.every(v=>typeof v==='string'&&v.length<=160))||
     !Array.isArray(s.stashes)||s.stashes.length>96||!s.stashes.every(row=>row&&typeof row.name==='string'&&row.name.length<=30&&
       Array.isArray(row.p)&&row.p.length===3&&row.p.every(n=>Number.isFinite(n)&&Math.abs(n)<5000)&&validStock(row.items,campusItems,lockerLimit)))
    throw Error('无法识别背包记录')
  const defaults=newDay()
  for(const site of defaults.stashes){
    const saved=s.stashes.find(x=>x.name===site.name||x.name===legacyNames[site.name])
    if(saved)site.items=saved.items
  }
  return {v:1 as const,bag:s.bag,locker:s.locker,energy:s.energy,distance:s.distance,stashes:defaults.stashes,rewards:s.rewards??[]}
}

// Top up only the site's own food and drink at campus midnight. Items
// left by the player, unique finds and full boxes must stay untouched.
export function restock(day:Everyday,events:readonly Fact[]){
  if(!events.some(e=>e.type==='time.hour'&&e.data?.hour===0&&e.origin!=='debug'))return 0
  let total=0
  const sites=newDay().stashes
  for(const [i,site] of day.stashes.entries()){
    const supply:Stock={}
    for(const [id,n] of Object.entries(sites[i].items)){
      const missing=n-(site.items[id]??0)
      const kind=campusItems.get(id)?.kind
      if(missing>0&&(kind==='food'||kind==='drink'))supply[id]=missing
    }
    total+=collect(supply,site.items,campusItems,lockerLimit)
  }
  return total
}

// Once per activity in the current backpack history.
// Listen to existing result facts, not to scene names or button presses.
export function earnKeepsake(day:Everyday,events:readonly Fact[]){
  const won:string[]=[]
  for(const e of events){
    if(e.origin==='debug')continue
    const id=e.type==='errand.completed'?'postcard':e.type==='story.completed'?'album':
      e.type==='badminton.finished'&&Number(e.data?.player)>Number(e.data?.opponent)?'medal':
      e.type==='activity.completed'&&e.target==='player'?(e.subject.startsWith('sport.')?'trophy':'badge'):undefined
    if(!id)continue
    const source=e.type==='badminton.finished'?e.target:e.subject
    if(!source||day.rewards.includes(source))continue
    const item={[id]:1}
    if(moveItems(item,day.locker,id,1,campusItems,lockerLimit)){
      day.rewards.push(source);won.push(campusItems.get(id)!.name)
    }
  }
  return won
}
export function dayAction(s:Everyday,op:string,id:string,at?:Stash){
  const t=campusItems.get(id)
  if(op==='gather'&&at){
    const n=collect(at.items,s.bag,campusItems,bagLimit)
    return n?'已收下 '+n+' 件物品':'背包容量不足'
  }
  if(!t)return '请选择物品'
  if(op==='use'){
    if(!['drink','food','aid'].includes(t.kind)||s.energy>=100||!take(s.bag,id))return '现在用不上'
    const value=Math.min(t.power,100-s.energy)
    s.energy+=value
    return t.name+' · 活力 +'+value
  }
  const from=op==='get'?s.locker:op==='pick'?at?.items:s.bag
  const to=op==='store'?s.locker:op==='put'?at?.items:s.bag
  if(!from||!to||!moveItems(from,to,id,1,campusItems,to===s.bag?bagLimit:lockerLimit))return '没有足够的空间或物品'
  return t.name+' · '+(op==='store'?'已存入储物柜':op==='put'?'已放回原处':'已装入背包')
}

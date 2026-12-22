// SPDX-License-Identifier: MIT
import type {Stock,Limit,Catalog} from '../../src/systems/inventory'
import type * as Inventory from '../../src/systems/inventory'
export type Goods=typeof Inventory
export type End='extract'|'champion'|'out'|'quit'
export type Tally={id:string;end:End;place:number;tags:number;seconds:number;value:number;bonus:number;exit:string;finds:Stock;task:boolean}
export type Profile={
  schema:1;credits:number;locker:Stock;loadout:Stock;found:string[];runs:number;titles:number;escaped:number;tags:number
  active?:string;latest?:Tally
}
export const key='wushan.outing.profile.1'
export const bag:Limit={grams:9500,slots:10}
export const prep:Limit={grams:3500,slots:4}
export const locker:Limit={grams:400000,slots:320}
export function catalogue(inv:Goods):Catalog{
  return new Map([...inv.campusItems,...inv.catalogOf([
    ['pods','彩弹补充筒','refill',1,180,4,85],['permit','车库通行券','pass',2,15,1,310],
    ['token','联赛金章','keepsake',5,110,1,5800],['record','赛场记录卡','keepsake',3,15,2,725]
  ])])
}
export const storeIds=['water','bar','tea','bandage','care','pads','vest','pods','permit']
export const budget=1600
export function newProfile():Profile{
  return {schema:1,credits:budget,locker:{care:1,bandage:2,pads:1,water:2,pods:2},loadout:{},found:[],runs:0,titles:0,escaped:0,tags:0}
}
export function readProfile(raw:string|null,inv:Goods,types:Catalog){
  if(!raw)return newProfile()
  const p:Profile=JSON.parse(raw)
  if(!p||p.schema!==1||!inv.validStock(p.locker,types,locker)||!inv.validStock(p.loadout,types,prep)||
    !Array.isArray(p.found)||!p.found.every(id=>types.has(id))||
    (p.active!==undefined&&typeof p.active!=='string')||
    ![p.credits,p.runs,p.titles,p.escaped,p.tags].every(n=>Number.isSafeInteger(n)&&n>=0)||
    p.latest&&(!inv.validStock(p.latest.finds,types,bag)||!['extract','out','quit','champion'].includes(p.latest.end)))throw Error('旧版储物记录无法识别，未覆盖原文件')
  return p
}
export function manage(p:Profile,inv:Goods,types:Catalog,op:string,id:string){
  const t=types.get(id)
  if(!t||p.active)return '当前无法操作'
  if(op==='sell'&&inv.take(p.locker,id)){p.credits+=t.price;return '已售出 '+t.name}
  if(op==='buy'&&storeIds.includes(id)){
    const price=cost(types,id)
    if(p.credits<price)return '余额不足，可以轻装出发'
    if(!inv.moveItems({[id]:1},p.locker,id,1,types,locker))return '储物柜已满'
    p.credits-=price;return '已购入 '+t.name
  }
  if(op==='equip'&&inv.moveItems(p.locker,p.loadout,id,1,types,prep))return '已放入出发包'
  if(op==='return'&&inv.moveItems(p.loadout,p.locker,id,1,types,locker))return '已放回储物柜'
  return '空间不足或没有物品'
}
export const cost=(types:Catalog,id:string)=>Math.ceil(types.get(id)!.price*1.4)
export function deploy(p:Profile,id:string){
  if(p.active||!id||p.latest?.id===id)throw Error('已经出发')
  const stock={...p.loadout}
  p.loadout={};p.active=id;p.runs++
  return stock
}
export type Finish={id:string;end:End;place:number;tags:number;seconds:number;exit:string;items:Stock;searched:number}
export function finish(p:Profile,f:Finish,inv:Goods,types:Catalog):Tally{
  if(p.latest?.id===f.id)return p.latest
  if(!p.active||f.id!==p.active||!inv.validStock(f.items,types,bag))throw Error('对局编号或背包无效')
  const won=f.end==='champion',success=won||f.end==='extract'
  const finds=success?{...f.items}:{},task=success&&f.searched>=3
  const value=inv.measure(finds,types).value,unloaded={...finds}
  let bonus=success?(won?2400:240)+(task?600:0)+f.tags*75:0
  if(won){p.titles++;unloaded.token=(unloaded.token??0)+1}
  if(success){
    p.escaped++
    for(const id of Object.keys(unloaded))if(!p.found.includes(id))p.found.push(id)
    inv.collect(unloaded,p.locker,types,locker)
    bonus+=inv.measure(unloaded,types).value
  }
  p.tags+=f.tags;p.credits+=bonus
  delete p.active
  const {id,end,place,tags,seconds,exit}=f
  return p.latest={id,end,place,tags,seconds,exit,value,bonus,finds,task}
}
export class PersonalStore{
  data:Profile
  private snapshot:string|null
  constructor(private db:Pick<Storage,'getItem'|'setItem'>,private inv:Goods,private types:Catalog){
    this.snapshot=db.getItem(key)
    this.data=readProfile(this.snapshot,inv,types)
  }
  // One serialized replacement covers withdrawal and settlement. Reject a
  // second tab's stale view instead of paying the same haul twice.
  write<T>(change:(p:Profile)=>T){
    if(this.db.getItem(key)!==this.snapshot)throw Error('另一窗口已更新进度，请重新打开游戏')
    const next=structuredClone(this.data),result=change(next),text=JSON.stringify(next)
    readProfile(text,this.inv,this.types)
    this.db.setItem(key,text)
    this.data=next;this.snapshot=text
    return result
  }
}

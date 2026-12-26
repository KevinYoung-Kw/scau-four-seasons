// SPDX-License-Identifier: MIT
import {cleanNick,maxNick,validNick} from '../content/studentName'
import {genderOf,lookbook} from '../content/portraitPresets'
import {portraitVariation,regions} from '../content/portraitVariation'
import {portraitRanges,type Portrait} from '../content/portrait'
import {playerHeight} from '../systems/playerPortrait'

type Gender=ReturnType<typeof genderOf>
type Axis=keyof typeof portraitRanges
const features=new Set<Axis>([...regions.bone,...regions.upper,...regions.lower,...regions.nose,...regions.ears])
// Give the first row three visibly different silhouettes under the same
// hair and light. New presets automatically fill subsequent pages.
const openingRow:Record<Gender,string[]>={female:['pear','shore','citrus'],male:['harbor','oak','dawn']}
export const facesFor=(gender:Gender)=>{
  const order=openingRow[gender]
  const rank=(id:string)=>order.includes(id)?order.indexOf(id):order.length
  return lookbook.filter(f=>f.gender===gender).sort((a,b)=>rank(a.id)-rank(b.id))
}
const student=(model:Portrait):Portrait=>({...model,model:'atelier',height:playerHeight,
  attire:model.attire==='authored'?'pine':model.attire})
export type ContactPrint={model:Portrait,preset?:string}

/** Try one shape on the live student. Hair, skin, body, pigments and outfit
 * are separate decisions. A preset does not copy a resident or their name. */
export function tryFace(current:Portrait,id:string):ContactPrint{
  const pick=facesFor(genderOf(current)).find(f=>f.id===id)
  if(!pick)throw Error('缺少这个脸型')
  const model={...current,look:pick.model.look}
  for(const k of features)model[k]=pick.model[k]
  return {model,preset:id}
}
export function firstPrint(gender:Gender,stored?:Portrait):ContactPrint{
  const list=facesFor(gender),model=student(stored??list[0].model)
  const preset=list.find(f=>f.model.look===model.look&&[...features].every(k=>f.model[k]===model[k]))?.id
  return {model,preset}
}
export function shufflePrint(current:ContactPrint,seed:number):ContactPrint{
  const gender=genderOf(current.model)
  return {model:student(portraitVariation(current.model,seed,'cast',1,{gender}))}
}

// Accept a legacy character name without creating a second room identity.
export function nickname(raw:string){
  const trimmed=cleanNick(raw.replace(/[\p{Cc}\p{Cf}<>]/gu,''))
  const value=Array.from(trimmed).slice(0,maxNick).join('').trim()
  return validNick(value)?value:'五山同学'
}
export function printNumber(p:Portrait){
  let sum=2166136261
  for(const k of [...features].sort())sum=Math.imul(sum^Math.round(p[k]*1e4),16777619)
  return 'WS·'+String((sum>>>0)%1000000).padStart(6,'0')
}

// The number belongs to this browser's issued memento. Old saves only
// stored the portrait, so recover their printed number before an edit.
export function issuedNumber(raw:unknown,prior?:Portrait){
  return typeof raw==='string'&&/^WS·[0-9]{6}$/.test(raw)?raw:prior?printNumber(prior):undefined
}

export const covers=new Map([['hall','行政楼'],['ningyin','宁荫湖'],['gate','华农牌坊'],['lake','洪泽湖']])
export function opening(route:string,params:URLSearchParams,known:boolean,preview=false){
  if(params.get('open')==='map')return false
  if(route==='admission')return true
  if(known||preview||params.has('character')||params.has('capture')||params.has('debug'))return false
  return !route||route==='campus'||(covers.has(route)&&params.has('season'))
}

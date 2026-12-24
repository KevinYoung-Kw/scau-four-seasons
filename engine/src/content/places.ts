// SPDX-License-Identifier: MIT
import type {Entity,PlaceAlias,WorldDef} from './schema'

/** Ordinary spelling variants affect discovery, never destination IDs.
 * A missing wing number must not cause a substitution from a nearby plot. */
function folded(raw:string){
  const digits='〇一二三四五六七八九'
  return raw.normalize('NFKC').toLowerCase().replace(/幢/g,'栋')
    .replace(/第([一二三四五六七八九十\d]+)教学大?楼/g,'教$1')
    .replace(/(教)([一二三四五六七八九])(?![一二三四五六七八九十])/g,(_,a,n)=>a+digits.indexOf(n))
    .replace(/[\s·]/g,'').replace(/^([a-z]{2})[-_‐‑‒–—]?(\d{1,3})$/,(_,p,n)=>p+n.padStart(3,'0'))
    .replace(/[一二三四五六七八九十]+(?=栋|号楼)/g,n=>{
      if(!n.includes('十'))return [...n].map(s=>digits.indexOf(s)).join('')
      const [t,u]=n.split('十')
      return String((t?digits.indexOf(t):1)*10+(u?digits.indexOf(u):0))
    })
    .replace(/区?(?:学生)?宿舍(?=\d)/g,'').replace(/区(?=\d+[a-z]?栋)/g,'').replace(/食堂/g,'饭堂')
}
export function placeMatcher(raw:string){
  const q=raw.normalize('NFKC').trim().toLowerCase(),key=folded(q)
  return (s?:string)=>!!s&&(s.normalize('NFKC').toLowerCase().includes(q)||!!key&&folded(s).includes(key))
}

type Match=ReturnType<typeof placeMatcher>
type Reference={alias:PlaceAlias;outline:string}
const registry=new WeakMap<WorldDef,Map<string,Reference>>()

function landing(def:WorldDef,id:string){
  let index=registry.get(def)
  if(!index){
    index=new Map()
    for(const e of def.entities)for(const alias of e.plot?.aliases??[]){
      if(alias.kind==='corridor'&&alias.entry)index.set(alias.entry,{outline:e.plot!.key,alias})
    }
    registry.set(def,index)
  }
  return index.get(id)
}
// A player knows the building or the sport before they know a spawn label.
// Use the most specific labelled hall on this floor. Never guess a venue
// from the closest straight-line distance (there may be another storey).
const sportsNames=new WeakMap<WorldDef,Map<string,string[]>>()
function sports(def:WorldDef){
  const cached=sportsNames.get(def)
  if(cached)return cached
  const names=new Map<string,string[]>()
  const halls=def.entities.filter(e=>e.zone?.place&&/体育馆|竞赛馆|篮球馆|羽毛球馆/.test(e.name))
    .sort((a,b)=>(b.zone?.priority??0)-(a.zone?.priority??0))
  const baskets=def.entities.filter(e=>e.ring?.accept==='basketball')
  const contains=(hall:Entity,e:Entity)=>hall.zone!.size.every((span,k)=>Math.abs(e.p[k]-hall.p[k])<=span*.5)
  for(const e of def.entities)if(e.anchor?.travel){
    const hall=halls.find(v=>contains(v,e))
    const words:string[]=[]
    if(hall)words.push(hall.name,'体育馆',hall.name.replace(/竞赛馆/g,'体育馆'))
    if(e.court?.sport==='badminton')words.push('羽毛球场','打羽毛球')
    if(hall&&(e.court||/篮球场|主球场/.test(e.name))&&baskets.some(r=>contains(hall,r)))
      words.push('篮球馆','体育馆篮球场','打篮球','投篮')
    if(words.length)names.set(e.id,words)
  }
  sportsNames.set(def,names)
  return names
}
export function namedPlot(e:Entity){return !!(e.plot?.inventory.length||e.plot?.aliases?.length)}
export function matchesPlace(def:WorldDef,e:Entity,match:Match){
  if(match(e.id)||match(e.name)||e.anchor?.aliases?.some(match)||e.plot?.inventory.some(match))return true
  if(e.anchor?.travel&&sports(def).get(e.id)?.some(match))return true
  if(e.ride){
    const badge=e.view?.badge
    if(badge&&(match(badge.name)||match(badge.category)))return true
    if(e.ride.cart)return ['手推车','购物车','推车','手推购物车','cart','trolley'].some(match)
    const number=e.name.split(' · ')[1]??''
    if(number&&[number+'号车','车牌'+number,'#'+number].some(match))return true
    if(e.ride.cabin){
      const aliases=e.tags?.includes('coach')?'校巴 校车 校园巴士 大巴 班车 公交 客车 coach bus':
        e.ride.cabin.trike?'三轮车 电三轮 电动三轮车 三轮货车 trike':'汽车 轿车 四轮 car'
      const asset=e.view?.asset??''
      const kind:Record<string,string>={wagon:'SUV 高顶车 旅行车',fastback:'溜背 轿跑 轿车',sedan:'三厢 轿车',hatch:'两厢 掀背'}
      return [asset,...aliases.split(' '),...(kind[asset]?.split(' ')??[])].some(match)||match(e.name.replace(' · ',''))
    }
    if(e.tags?.includes('street')&&match(e.name.split(' · ').at(-1)?.replace(/\s/g,'')))return true
    const type=e.ride.pedals?'单车 自行车 cycle':'电车 电动自行车 电动车 电瓶车 moped'
    if(type.split(' ').some(t=>match(t+number))||match(e.name.replace(' · ','')+'号车'))return true
  }
  const check=(a:PlaceAlias)=>match(a.name)||match(a.code)
  if(e.plot?.aliases?.some(check))return true
  const ref=e.anchor&&landing(def,e.id)
  return !!ref&&check(ref.alias)
}

/** The phone and Agent get matching scopes. A shared outline and a named
 * corridor are independently selectable, even when they share a survey ID. */
export function placeEvidence(def:WorldDef,e:Entity,match?:Match){
  const ref=e.anchor&&landing(def,e.id)
  if(ref)return {scope:'model-corridor',outline:ref.outline,match:{...ref.alias}} as const
  const p=e.plot
  if(!p)return
  const names=p.aliases??[]
  const hit=match?names.find(a=>match(a.name)||match(a.code)):undefined
  const key=hit?.kind??names[0]?.kind
  const shared=key==='group'||key==='corridor'||!hit&&names.some(a=>a.kind==='group')
  const scope=shared?'group-only':hit&&['point','component','landmark'].includes(hit.kind)?hit.kind:
    p.inventory.length?'assigned':key??'unnamed'
  return {scope,outline:p.key,inventory:p.inventory.slice(),candidates:p.candidates.slice(),
    match:hit?{...hit}:undefined} as const
}

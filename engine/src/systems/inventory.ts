// SPDX-License-Identifier: MIT
// Counts are always whole units, weights are integer grams. Inventories belong
// to the caller (ordinary campus, event locker, individual outing or a cache).
export type Stock = Record<string,number>
export type Limit = {slots:number;grams:number}
export type Effect = 'food'|'drink'|'aid'|'guard'|'refill'|'pass'|'keepsake'|'supply'
export type Item = {id:string;name:string;kind:Effect;quality:number;grams:number;stack:number;price:number;power:number}
export type Catalog = ReadonlyMap<string,Item>
export const bagLimit:Limit={slots:12,grams:12000}
export const lockerLimit:Limit={slots:160,grams:180000}

export function catalogOf(rows:readonly (readonly [string,string,Effect,number,number,number,number,number?])[]):Catalog{
  const out=new Map<string,Item>()
  for(const [id,name,kind,quality,grams,stack,price,power=0] of rows){
    if(!/^[a-z][a-z0-9-]{0,35}$/.test(id)||id==='constructor'||out.has(id)||
      ![quality,grams,stack,price,power].every(Number.isSafeInteger)||quality<0||quality>5||
      grams<1||stack<1||price<0||power<0)throw Error('物品定义无效 '+id)
    out.set(id,Object.freeze({id,name,kind,quality,grams,stack,price,power}))
  }
  return out
}
export function measure(items:Stock,types:Catalog){
  let slots=0,grams=0,value=0,count=0
  for(const [id,n] of Object.entries(items)){
    const item=types.get(id)
    if(!item||!Number.isSafeInteger(n)||n<=0||n>9999)throw Error('物品数据无效')
    slots+=Math.ceil(n/item.stack);grams+=n*item.grams;value+=n*item.price;count+=n
  }
  return {slots,grams,value,count}
}
export function validStock(input:unknown,types:Catalog,limit:Limit):input is Stock{
  if(!input||typeof input!=='object'||Array.isArray(input))return false
  try{
    const total=measure(input as Stock,types)
    return total.slots<=limit.slots&&total.grams<=limit.grams
  }catch{return false}
}
export function room(items:Stock,id:string,types:Catalog,limit:Limit){
  const item=types.get(id)
  if(!item)return 0
  const {slots,grams}=measure(items,types),n=items[id]??0
  const inStack=(item.stack-n%item.stack)%item.stack
  return Math.max(0,Math.min(9999-n,inStack+(limit.slots-slots)*item.stack,Math.floor((limit.grams-grams)/item.grams)))
}
export function take(items:Stock,id:string,qty=1){
  if(!Number.isSafeInteger(qty)||qty<1||!Object.hasOwn(items,id)||items[id]<qty)return false
  items[id]-=qty
  if(!items[id])delete items[id]
  return true
}
export function moveItems(src:Stock,dst:Stock,id:string,n:number,types:Catalog,limit:Limit){
  if(src===dst||!types.has(id)||!Number.isSafeInteger(n)||n<1||n>room(dst,id,types,limit)||!take(src,id,n))return false
  dst[id]=(dst[id]??0)+n
  return true
}
export function collect(src:Stock,dst:Stock,types:Catalog,limit:Limit){
  let moved=0
  for(const id of Object.keys(src)){
    const n=Math.min(src[id],room(dst,id,types,limit))
    if(moveItems(src,dst,id,n,types,limit))moved+=n
  }
  return moved
}
export const qualities=['日常','实用','精良','稀有','珍品','典藏'] as const
export const labels:Record<Effect,string>={food:'食品',drink:'饮品',aid:'护理',guard:'防护',refill:'补给',pass:'凭证',keepsake:'收藏',supply:'用品'}
export const campusItems=catalogOf([
  ['water','山泉水','drink',0,530,4,18,22],['tea','柠檬红茶','drink',1,345,4,36,30],
  ['milk','华农酸奶','drink',1,220,5,52,32],['coffee','冷萃咖啡','drink',2,270,3,85,38],
  ['juice','荔枝果汁','drink',2,360,3,112,42],['sports','电解质水','drink',1,520,3,56,36],
  ['bread','菠萝包','food',0,95,6,20,18],['biscuit','牛乳饼干','food',0,105,6,25,16],
  ['rice','荷叶饭','food',1,420,2,80,45],['bar','五谷能量棒','food',1,68,6,48,24],
  ['fruit','红心番石榴','food',1,180,4,35,18],['candy','薄荷糖','food',0,30,8,10,8],
  ['bandage','弹性绷带','aid',1,85,5,75,27],['care','运动护理包','aid',2,280,3,180,60],
  ['tape','肌肉贴','aid',0,65,6,45,16],['cold','冷敷袋','aid',1,160,4,85,32],
  ['pads','训练护垫','guard',1,375,3,120,30],['vest','运动护具','guard',2,830,2,285,60],
  ['coin','纪念币','keepsake',2,35,5,320],['ticket','旧校运会票根','keepsake',1,5,8,65],
  ['book','植物志','supply',1,490,2,135],['lens','微距镜头','supply',3,470,1,1250],
  ['pen','签字笔','supply',0,15,8,15],['pencil','绘图铅笔','supply',0,18,8,20],
  ['notebook','方格手帐','supply',1,245,3,65],['ruler','比例尺','supply',0,50,4,25],
  ['drive','优盘','supply',2,28,4,195],['power','充电宝','supply',2,410,2,315],
  ['cable','充电线','supply',0,75,4,45],['radio','便携收音机','supply',2,360,2,350],
  ['watch','运动手表','supply',3,95,1,840],['camera','胶片相机','supply',3,655,1,1450],
  ['film','反转胶卷','supply',2,50,4,335],['postcard','五山明信片','keepsake',1,12,8,90],
  ['pin','紫荆花胸针','keepsake',3,30,2,1250],['album','校史影集','keepsake',3,670,1,1700],
  ['specimen','压花标本册','keepsake',3,350,1,920],['badge','老社团徽章','keepsake',2,25,6,360],
  ['sketch','校园手绘原稿','keepsake',4,120,1,3750],['years','百年校史纪念册','keepsake',4,885,1,4500],
  ['medal','金色接力奖章','keepsake',4,290,1,5300],['orchid','黄金紫荆花','keepsake',5,190,1,9800],
  ['card','初代校园卡','keepsake',5,12,1,12500],['keys','刻字钥匙扣','keepsake',1,45,5,80],
  ['stopwatch','计时器','supply',2,135,2,240],['whistle','金属哨子','supply',0,25,5,42],
  ['kite','风筝','supply',1,270,2,110],['torch','手电筒','supply',1,175,2,128],
  ['towel','速干毛巾','supply',0,110,3,44],['gloves','骑行手套','supply',1,125,3,135],
  ['headset','降噪耳机','supply',3,255,1,980],['compass','黄铜指南针','keepsake',3,210,2,1120],
  ['trophy','联赛奖杯','keepsake',4,1450,1,4800],['map','老校区地图','keepsake',2,95,3,385],
  ['flask','保温杯','supply',1,330,2,132],['shuttle','羽毛球筒','supply',1,185,3,105]
])

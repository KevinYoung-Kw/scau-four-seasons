// SPDX-License-Identifier: MIT
import {Apple,BookOpen,Backpack,Camera,Milk,Play,Ticket,KeyRound,Scroll,Package,Medal,BatteryCharging,HeartPulse,
  Shield,NotebookPen,Map,Headphones,Watch,Trophy,Compass,Leaf,Radio,Flashlight,Pen,Flower2,IdCard,HardDrive,
  CupSoda,Utensils,Archive,DoorOpen,Footprints,Plane,Mountain,ShoppingBag,Library,MoveRight,Plus,ArrowUpRight,
  PackageOpen,Check,Trash2,Download,X,ArrowLeft,ArrowRight,RotateCcw,MapPin,Timer,ChevronsRight,CircleDot,
  ClipboardList,Flag,Car,User,Users,MousePointer2,TriangleAlert,Gamepad2,Settings2,Star,HandCoins,Crosshair,
  Bike,Award,Heart,Eye,ChevronRight,Bandage,ArrowDownToLine,CircleHelp,Boxes,Coins} from 'lucide'
import {esc} from './icons'
import {labels,qualities,type Item,type Catalog,measure,type Limit,type Stock} from '../systems/inventory'

const drawings={bag:Backpack,play:Play,box:Package,locker:Archive,door:DoorOpen,food:Apple,book:BookOpen,camera:Camera,milk:Milk,ticket:Ticket,
  pass:KeyRound,keys:KeyRound,sketch:Scroll,medal:Medal,power:BatteryCharging,aid:HeartPulse,guard:Shield,notebook:NotebookPen,map:Map,
  headset:Headphones,watch:Watch,trophy:Trophy,compass:Compass,specimen:Leaf,radio:Radio,torch:Flashlight,pen:Pen,orchid:Flower2,
  card:IdCard,drive:HardDrive,drink:CupSoda,rice:Utensils,keepsake:Award,supply:Package,refill:Boxes,walk:Footprints,plane:Plane,
  peak:Mountain,shop:ShoppingBag,library:Library,move:MoveRight,plus:Plus,go:ArrowUpRight,open:PackageOpen,check:Check,trash:Trash2,
  download:Download,x:X,prev:ArrowLeft,next:ArrowRight,reset:RotateCcw,pin:MapPin,timer:Timer,fast:ChevronsRight,point:CircleDot,
  tasks:ClipboardList,flag:Flag,car:Car,player:User,users:Users,mouse:MousePointer2,warn:TriangleAlert,pad:Gamepad2,options:Settings2,
  star:Star,sell:HandCoins,sight:Crosshair,bike:Bike,heart:Heart,eye:Eye,chevron:ChevronRight,bandage:Bandage,drop:ArrowDownToLine,
  help:CircleHelp,coins:Coins}
type SymbolId=keyof typeof drawings
export function icon(id:string){
  const svg=Object.hasOwn(drawings,id)?drawings[id as SymbolId]:drawings.box
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+svg.map(([tag,attr])=>
    '<'+tag+' '+Object.entries(attr).map(([k,v])=>k+'="'+esc(v)+'"').join(' ')+'/>').join('')+'</svg>'
}
export const picture=(item:Item)=>icon(Object.hasOwn(drawings,item.id)?item.id:item.kind)
export const kg=(n:number)=>(n/1000).toFixed(n%1000?2:0)
export const number=(v:number)=>v.toLocaleString('zh-CN')
export const button=(op:string,label:string,symbol='',style='',disabled=false)=>
  '<button type="button" class="bag-btn '+style+'" data-bag="'+esc(op)+'"'+(disabled?' disabled':'')+'>'+(symbol?icon(symbol):'')+esc(label)+'</button>'
export const close=(op:string,label='关闭')=>'<button type="button" class="bag-x" aria-label="'+esc(label)+'" data-bag="'+esc(op)+'">'+icon('x')+'</button>'
export const gauge=(v:number,max:number)=>'<span class="bag-gauge"><i style="width:'+Math.min(100,100*v/max)+'%"></i></span>'
export function metrics(stock:Stock,types:Catalog,limit:Limit){
  const {slots,grams}=measure(stock,types)
  return '<div class="bag-meter"><span>'+icon('bag')+' '+slots+' / '+limit.slots+' 格</span><span>'+kg(grams)+' / '+kg(limit.grams)+' kg</span></div>'+gauge(grams,limit.grams)
}
export function grid(stock:Stock,types:Catalog,selected:string,slots=0,prefix='select'){
  const entries=Object.entries(stock),used=measure(stock,types).slots
  const cells=entries.flatMap(([id,n])=>{
    const t=types.get(id)!
    const totals=Array.from({length:Math.ceil(n/t.stack)},(_,i)=>Math.min(t.stack,n-i*t.stack))
    return totals.map(q=>'<button class="bag-item q'+t.quality+'" aria-pressed="'+(id===selected)+'" data-bag="'+prefix+':'+id+'" title="'+esc(t.name)+'"><i>'+picture(t)+'</i><b>'+esc(t.name)+'</b><span>×'+q+'</span></button>')
  })
  return '<div class="bag-grid">'+cells.join('')+'<i class="bag-slot"></i>'.repeat(Math.max(0,slots-used))+'</div>'
}
export function detail(t?:Item){
  if(!t)return '<div class="bag-empty">'+icon('bag')+'选择一件物品查看详情</div>'
  return '<div class="bag-detail q'+t.quality+'"><div class="bag-hero">'+picture(t)+'</div><div><small>'+qualities[t.quality]+'　/　'+labels[t.kind]+'</small><h3>'+esc(t.name)+'</h3>'+
    '<div>'+t.grams+' g　·　每格 '+t.stack+' 件</div></div></div>'
}

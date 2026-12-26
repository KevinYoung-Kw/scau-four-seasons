// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'

/** Metres in the vehicleFoot frame (+X right, +Z rear). The driver uses
 * ride.seat, including the control reference for standing vehicles.
 * passengers[i] is a cushion top and exits[i] its door/standing point.
 * The client still checks the ground there. */
export type VehicleSeats={
  name:string
  driver:Vec
  passengers:readonly Vec[]
  exits:readonly Vec[]
  kind:'bike'|'car'|'bus'|'other'
  accessory?:'pillion'
}
type Layout=Omit<VehicleSeats,'name'>
const vehicles=new Map<string,VehicleSeats>()

function layout(kind:Layout['kind'],driver:Vec,passengers:Vec[]=[],exits:Vec[]=[]):Layout{
  for(const point of [driver,...passengers,...exits])Object.freeze(point)
  return {kind,driver,passengers:Object.freeze(passengers),exits:Object.freeze(exits)}
}
function add(id:string,name:string,seats:Layout){
  vehicles.set(id,Object.freeze({name,...seats}))
}
function bike(driver:Vec,back?:Vec,kit=false):Layout{
  const seats=layout('bike',driver,back?[back]:[],back?[[.83,0,back[2]-.13]]:[])
  if(kit)seats.accessory='pillion'
  return seats
}

// Blue, yellow and Pearl need a separate saddle over the rear hub.
// The remaining doubles use existing upholstery. Maple's box, the
// unpadded cycle and the two stand-up decks have no passenger position.
const blue=bike([0,.775824,.28],[0,.692,.661],true)
const yellow=bike([0,.713671,.28],[0,.692,.661],true)
const cycle=bike([0,.8264801,.233])
const moped=bike([0,.8249999,.233],[0,.7472,.52])
add('fleet.blue','小蓝',blue)
add('fleet.yellow','小黄',yellow)
add('fleet.cycle','通勤单车',cycle)
add('fleet.moped','电动自行车',moped)
add('clean.mint','青柠清运车',bike([0,.777,.217],[0,.603,.56]))
add('fleet.pearl','白瓷',bike([0,.774,.176],[0,.73,.661],true))
add('fleet.ruby','木棉红',bike([0,.771,.174],[0,.8116,.64]))
add('fleet.maple','枫叶快送',bike([0,.759,.22]))
add('fleet.cloud','云钛',bike([0,.817,.182],[0,.8554,.60]))
add('fleet.plum','绛梅',bike([0,.838,.12],[0,.8494,.56]))
add('fleet.gale','南风',layout('other',[0,.93,.061]))
add('fleet.breeze','微澜',layout('other',[0,.875,.102]))
add('fleet.cart','西园 · 购物车',layout('other',[0,.88,.79]))
add('fleet.arrow','五山 26 方程式',layout('car',[0,.18,-.122]))
add('fleet.furrow','青禾',layout('car',[0,.929,.692]))
add('fleet.orchard','青穗',layout('car',[0,.76,-.389]))
add('fleet.post','木棉驿',layout('car',[0,.784,-.35]))
add('fleet.depot.canopy','蓝篷三轮车 · H9029',layout('car',[0,.825,-.27075]))
// The truck's two stitched inserts are only .342 m apart. Use the
// outboard one and leave the gear lever and centre of the bench clear.
add('fleet.parcel42','蓝色厢式轻卡',layout('car',[-.465,1.164,-1.9075],[[.541,1.159,-1.9075]],[[1.56,0,-2.0745]]))

// Front right, rear right, rear left. The seat moulds are defined in
// scripts/inspection/{street_cockpit,series/cabin}.py. Door points are
// the corresponding ride.cabin.entry positions, already in foot space.
function car(driver:Vec,back:Vec,doorX:number,frontZ:number,rearZ:number){
  return layout('car',driver,[[-driver[0],driver[1],driver[2]],back,[-back[0],back[1],back[2]]],
    [[doorX,0,frontZ],[doorX,0,rearZ],[-doorX,0,rearZ]])
}
function street(driver:Vec,z:number,doorX:number,frontZ:number,rearZ:number){
  return car(driver,[-driver[0]*.895,driver[1]-.028,z],doorX,frontZ,rearZ)
}
const wagon=street([-.416,.622,.044],.933,1.5375,.44662,.84262)
const sedan=street([-.402,.432,.069],.933,1.5085,.53875,.93475)
const hatch=street([-.399,.498,.069],.862,1.494,.486,.882)
const fastback=street([-.395,.414,.069],.862,1.5005,.51786,.91386)
const so7=car([-.417,.405,.061],[.334,.387,.841],1.535,.466,.866)
const cove=car([-.422,.538,.075],[.334,.52,.841],1.535,.466,.866)
add('fleet.so7','粟米 So七',so7)
add('fleet.cove','粟米 悠七',cove)
add('fleet.street.teaching-wagon','教二 · 浅灰高顶车',wagon)
add('fleet.street.teaching-fastback','教二 · 靛蓝轿车',fastback)
add('fleet.street.teaching-hatch','教二 · 石墨灰掀背',hatch)
add('fleet.street.teaching-sedan','教二 · 银白三厢',sedan)

// campus.shuttle76 slots plus ride.offset. Keep the relief driver's s01,
// the NPC's possible left-hand seats (shuttleService.guestSeat), and
// the backwards-facing tail bench free. Fill window seats first.
const mini:Vec[]=[[.42,.811,-.79],[-.42,.811,-.79],[.42,.811,.055],[.42,.811,.9],[.42,.82623,1.68]]
const middle=mini.filter(([x])=>x>0).map(([,y,z]):Vec=>[0,y,z])
add('fleet.zijing','紫荆小巴 · 04 号',layout('bus',[-.42,.82623,-1.635],[...mini,...middle],
  [-1.106,-1.106,-.379,.474,1.216,-1.106,-.379,.474,1.216].map(z=>[1.21,0,z])))

// coach.glb / cockpit has 8 rows of four .386 × .393 m cushions.
// Only the front doors open, even for riders from the back of the bus.
const rows:Vec[]=[],doors:Vec[]=[]
for(let i=0;i<8;i++)for(const x of [.855,-.855,.43,-.43]){
  rows.push([x,1.181,-2.1375+i*.817])
  doors.push([Math.sign(x)*1.77,0,Math.abs(x)>.5?-2.95:-3.68])
}
const coach=layout('bus',[-.49,1.208,-3.272],rows,doors)
add('fleet.coach.yuehan','粤汉路 · 南向校巴',coach)
add('fleet.coach.paifang','牌坊路 · 北向校巴',coach)

// Compact allowlist of the actual parking projections. Gaps are real.
// Never accept a vehicle by pattern, user-supplied model or plate alone.
function stock(seats:Layout,name:string,codes:string){
  for(const key of codes.split(/\s+/))add('fleet.stock.'+key,name+' · '+key,seats)
}
stock(blue,'小蓝',`001 009 010 013 014 015 018 019 022 023 025 026 027 029 030 031 033 034 036 037
  038 039 040 042 045 047 048 049 051 053 054 055 056 057 058 059 069 070 071 072 076 077 078
  096 097 098 099 102 103 104 110 111 116 117 118 119 121 122 125 126 127 128 130 131 132 138
  139 143 144 147 150 151 155 156 157 158 162 163 166 167 168 169 170 174 175 176 177 182 183
  186 191 193 194 195 196 197 198 202 203 204 205 206 208 209 210 213 214 215 219 223 225 226 227`)
stock(yellow,'小黄',`002 008 011 012 016 017 020 021 024 028 032 035 041 043 044 046 050 052 060 061
  062 063 064 065 066 067 068 073 074 075 079 080 081 084 085 086 087 088 089 090 091 092 093
  094 095 100 101 105 106 107 108 109 112 113 114 115 120 123 124 129 133 134 135 136 137 140
  141 142 145 146 148 149 152 153 154 159 160 161 164 165 171 172 173 178 179 180 181 184 185
  187 188 189 190 192 199 200 201 207 211 212 216 217 218 220 221 222 224`)
const pad=(n:number)=>String(n).padStart(2,'0')
function commuters(area:string,row:number,count:number,electric?:number){
  for(let i=1;i<=count;i++){
    const badge=area[0].toUpperCase()+pad(row)+pad(i)
    add('fleet.commuter.'+area+'-0'+pad(row)+'-'+pad(i),(i===electric?'电动自行车':'通勤单车')+' · '+badge,
      i===electric?moped:cycle)
  }
}
for(const [row,count,electric] of [[1,1],[9,3,1],[20,4,3],[22,1],[26,2],[29,1],[44,2],[45,4],[47,1]])
  commuters('life',row,count,electric)
commuters('pond',1,6)
commuters('hs',67,16)
function depot(key:string,code:number,seats:Layout){
  const name=seats===blue?'小蓝':seats===yellow?'小黄':seats===moped?'电动自行车':'通勤单车'
  add('fleet.depot.'+key,name+' · H90'+pad(code),seats)
}
const west=[blue,cycle,yellow,cycle,yellow,moped,blue,yellow,cycle,cycle,blue,yellow,blue,yellow,cycle,yellow,blue,blue,moped,blue]
west.forEach((s,i)=>depot('west-'+pad(i+1),i+1,s))
const east=[cycle,moped,yellow,cycle,yellow,moped,moped,moped]
east.forEach((s,i)=>depot(i<4?'east-'+pad(i+1):['dock','wall-west','wall-east','crest'][i-4],i+21,s))
const rice=[blue,yellow,yellow,blue,yellow,blue,yellow,yellow,yellow,blue]
rice.forEach((s,i)=>add('fleet.street.rice-'+pad(i+1),'稻香园 · '+(s===blue?'小蓝':'小黄')+' '+pad(i+1),s))
const garage={a19:hatch,b22:sedan,b47:wagon,c19:so7,c53:fastback,d22:sedan,d54:hatch,d60:cove,
  e015:blue,e032:yellow,e045:cycle,e068:cycle,e103:blue,e120:yellow}
for(const [code,s] of Object.entries(garage))add('fleet.garage.'+code,'体育馆地库 · '+code.toUpperCase(),s)

export function seatsFor(id:string):VehicleSeats|undefined{
  return vehicles.get(id)
}

// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
type XZ=[x:number,z:number]
// turnback is the inbound road bearing (radians) for a three-point turn.
// Metres, Y up. The centre of the body, player marker and queue are
// separate surveyed positions. All three use the same incoming lane.
type Station={name:string;at:Vec;platform:Vec;waiting:Vec;via:XZ[];turnback?:number}
export type Route={name:string;speed:number;stops:Station[]}

// Each stop owns the lane leading to the next stop. XZ survey points steer
// the rear axle. Height, suspension and obstacle response come from the road.
// The five names follow models/zijing_shuttle/station.py. Approach the south
// side of teaching block 4 via the vehicle road, never the pedestrian steps.
// Hold the outbound lane past the ruby moped. The opposite kerb at Dorm 9
// is also the last leg of the walk from Dorm 7.
// Through the pergola follow the two vehicle lanes at ±1.72 m. Finish
// shifting before the planter boxes. The original road survey centres are
// now the line of the upright supports, not safe waypoints for the mirrors.
const poyang:XZ[]=[[-406,303.4],[-471,302],[-508,295],[-546,285],[-572,278],[-595,275],[-610,276],[-625,278],[-646,283],[-674,294]]
// At the east landing start the northbound turn in the open branch
// before the striped planters. Keep the same stop and segment indices
// for riders resuming a checkpoint on either side of the span.
export const services:ReadonlyMap<string,Route>=new Map([['fleet.zijing',{
  name:'紫荆 04 · 校园环线',speed:7.8,stops:[
    {name:'泰山九栋',at:[921.062,-7.69,482.2],platform:[920.43,-8.7,480.34],waiting:[918.49,-8.59,480.31],via:[
      [903,482.06],[845,483],[827,483],[819.75,482.95],[817.6,494],[818.2,552],[818.7,651.8],[802,659.5],[760,639.6]]},
    {name:'教四',at:[751,2.48,636],platform:[751.02,1.46,634.04],waiting:[749.2,1.54,633.36],via:[
      [718,623.5],[666,614.5],[620.9,612.1],[618,484.7],[612,480.55],[566,479.52],[311,482.2],[297,482.08],[255,481.7],[235,480.4],[94,478.3],[51,478]]},
    {name:'经管学院',at:[-24,1.15,477.2],platform:[-24.69,0.03,475.36],waiting:[-26.63,-0.05,475.39],via:[
      [-126,476],[-139,479],[-175,479.6],[-185,478],[-198,467],[-210,450],[-217,432]]},
    {name:'教六',at:[-249,-2.1,396.3],platform:[-248.11,-3.09,394.55],waiting:[-249.44,-2.99,393.14],via:[
      [-291,352],[-291,303],[-320,303],[-346,303],...poyang,[-701,306],[-696.5,402]]},
    {name:'西南门',at:[-692,-4.9,443],turnback:-Math.PI,platform:[-693.74,-6,443.91],waiting:[-693.48,-6,445.83],via:[
      [-689,435],
      [-693,426],[-694,403],[-698,307],...poyang.slice().reverse(),[-346,303],[-320,303],
      [-141.9,303.4],[-139,315],[-138,454],[-138,478.2],[-126,484],[-63,484.7],[94,486],[235,486.1],[255,485.15],[297,485.52],[311,485.64],
      [566,482.42],[605,482.39],[811.1,482.32],[816.9,495],[817.7,553],[818.4,653],[824,658],[832,658],[841,649],[851,640],
      [956,639.4],[1059,638.9],[1150.6,638.2],[1154,626],[1159.9,486],[1147,483.5],[1058,483],[956,483],[938,482.9]]}
  ]
}]])

export function nextStation(line:Route,i:number){return line.stops[(i+1)%line.stops.length]}
export function lanes(line:Route){
  return line.stops.map(({at,via},i)=>[at,...via.map(([x,z]):Vec=>[x,0,z]),nextStation(line,i).at])
}

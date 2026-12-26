// SPDX-License-Identifier: MIT
import type {AmendedSample} from './roadRefinement'
import type {SurfaceData} from './surface'

// The existing OSM pitches have no replacement model. Bind their original
// geometry and limit the 50 cm halo to each of the two measured parcels.
export type CourtBeds={geometry:string;coarse:AmendedSample[];fine:AmendedSample[]}

export function checkCourtBeds(s:SurfaceData,beds:CourtBeds){
  const {x,z,step}=s.shape
  if(!beds||step!==2||!Array.isArray(beds.coarse)||!Array.isArray(beds.fine)||
     !beds.coarse.length||beds.coarse.length>1024||!beds.fine.length||beds.fine.length>5000)
    throw Error('Invalid court beds')
  for(const list of [beds.coarse,beds.fine]){
    const fine=list===beds.fine,scale=fine?4:1,cols=(s.cols-1)*scale+1
    let areas=0
    for(const row of list){
      if(!Array.isArray(row)||row.length!==3||!row.every(Number.isSafeInteger))throw Error('Invalid court grade')
      const [i,old,value]=row,u=x+(i%cols)*step/scale,v=z+Math.floor(i/cols)*step/scale
      if(u>680&&u<734&&v>336&&v<372)areas|=1
      else if(u>508&&u<564&&v>432&&v<464)areas|=2
      else throw Error('Court grade outside measured ground')
      if(fine?(old!==0||Math.abs(value)>30):Math.abs(value-old)>90)
        throw Error('Unbound court grade')
    }
    if(areas!==3)throw Error('Incomplete court beds')
  }
}

// Six columns at the west end of way 865195433. Local millimetres
// [east, south, top, bottom] preserve both measured wall thicknesses.
const columns=[
  [-9700,-18000,-1109,-1409],[-9400,-5200,-1318,-1618],[-9200,7700,-1181,-1481],
  [-9500,-11600,-1254,-1553],[-9400,-8400,-1313,-1613],[-9600,-14800,-1191,-1490],
]
const shell=new Set([648,659,662,665,667,670,672,673,674,675,676,677,679,684,695,728,
  734,737,738,739,740,741,742,743,745,748,751,759,770,771,774,775,776,777])

/** Match all original addresses, local frames and corner colours. The green
 * shoulder sits 22 mm below the paint. The old masonry behind it stays
 * welded by translating both endpoints of each affected column together. */
export function courtApron(key:string,chunk:number,i:number,x:number,y:number,z:number,q:number,
    old:number[],next:number[],ink:Uint8Array,paint:number){
  if(q!==.001||old.length!==9||next.length!==9)return false
  const basket=z===456&&(key==='1788d937ae56a7fd'&&(
    chunk===2&&x===520&&y===3&&i>=192&&i<272||chunk===7&&x===552&&y===2&&i>=619&&i<811)||
    key==='f0ed81f4163ca231'&&chunk===14&&x===496&&y===4&&i>=448&&i<464)
  const tennis=key==='ec4a37262530d077'&&z===360
  const west=tennis&&chunk===10&&x===696&&y===-2
  const east=tennis&&chunk===13&&x===744&&y===-3
  const stone=west&&shell.has(i)
  if(!basket&&!stone&&!(west&&i>=946&&i<1085||east&&i>=797&&i<858))return false
  let moved=false
  for(let j=0;j<3;j++){
    const a=paint+j*4,b=3*j,h=old[b+1],level=next[b+1]
    if(ink[a+3]!==0||next[b]!==old[b]||next[b+2]!==old[b+2])return false
    if(stone){
      if(ink[a]!==121||ink[a+1]!==123||ink[a+2]!==114)return false
      const pair=columns.find(([u,v])=>u===old[b]&&v===old[b+2])
      if(pair){
        if(h!==pair[2]&&h!==pair[3]||level!==h-1370-pair[2])return false
        moved=true
      }else if(level!==h)return false
    }else{
      if(ink[a]!==50||ink[a+1]!==108||ink[a+2]!==97)return false
      if(basket){
        if(h+y*1000!==290||level!==h+68)return false
      }else if(level+y*1000!==-3342||(west?h< -1410||h> -1117:h< -423||h> -396))return false
    }
  }
  return !stone||moved
}

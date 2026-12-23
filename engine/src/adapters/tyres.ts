// SPDX-License-Identifier: MIT
type Part={pivot?:number[];box:{min:number[];max:number[];size:number[]}}
export type Wheels={
  frontHub:number[];rearHub:number[];wheelRadius:number;frontRadius?:number
  parts:Record<string,Part>
}
type Section={width:number;outset:number}
type Single={width:number;offsetX:number}

function measure(spec:Wheels,asset:string,key:string,hub:number[],axle?:{track:number;side:number}){
  const part=spec.parts?.[key],box=part?.box
  const fail=()=>{throw Error('Check wheel dimensions for '+asset+' / '+key)}
  const pivot=part?.pivot??(!axle?hub:undefined)
  if(!part||!box||!pivot||![pivot,box.min,box.max,box.size,hub].every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)))return fail()
  const r=hub===spec.frontHub?spec.frontRadius??spec.wheelRadius:spec.wheelRadius
  const width=box.size[0],mid=(i:number)=>(box.min[i]+box.max[i])*.5
  const x=axle?axle.side*axle.track*.5:hub[0],limit=axle?axle.track:r*2
  if(!(width>0&&width<limit&&r>0)||!Number.isFinite(r)||
    box.size.some((v,i)=>v<=0||Math.abs(box.max[i]-box.min[i]-v)>.001)||
    Math.abs(mid(0)-pivot[0])>=limit*.5||Math.abs(pivot[0]-x)>.001||
    [1,2].some(i=>Math.abs(pivot[i]-hub[i])>.001||Math.abs(mid(i)-hub[i])>.004||
      Math.abs(box.size[i]-r*2)>.004))return fail()
  return {width,offsetX:+(mid(0)-pivot[0]).toFixed(7)}
}

/** Bounds are chassis local, including the hub cap. A steering pivot is
 * often inboard of the tyre centre. Do not infer tread width from radius. */
export function measureTyres(spec:Wheels&{track:number;rearTrack?:number;parts:Record<string,Part&{pivot:number[]}>},asset:string):[Section,Section,Section,Section]{
  const one=(key:string,side:number,hub:number[])=>{
    const track=hub===spec.rearHub?spec.rearTrack??spec.track:spec.track
    const {width,offsetX}=measure(spec,asset,key,hub,{side,track})
    return {width,outset:side*offsetX||0}
  }
  return [one('wheelFL',-1,spec.frontHub),one('wheelFR',1,spec.frontHub),
    one('wheelRL',-1,spec.rearHub),one('wheelRR',1,spec.rearHub)]
}

/** A single-track machine can have different front and rear sections.
 * Its lateral offsets share local +X, including on an asymmetric hub. */
export function measureBikeTyres(spec:Wheels,asset:string):[Single,Single]{
  return [measure(spec,asset,'FrontWheel',spec.frontHub),measure(spec,asset,'RearWheel',spec.rearHub)]
}

/** The single fork is chassis-centred. Rear sections retain their
 * measured signed offsets, as on a conventional four-wheel vehicle. */
export function measureTrikeTyres(spec:Wheels&{track:number},asset:string){
  const one=(key:string,side:number)=>{
    const {width,offsetX}=measure(spec,asset,key,spec.rearHub,{side,track:spec.track})
    return {width,outset:side*offsetX}
  }
  const rear:[Section,Section]=[one('wheelRL',-1),one('wheelRR',1)]
  return {front:measure(spec,asset,'FrontWheel',spec.frontHub),rear}
}

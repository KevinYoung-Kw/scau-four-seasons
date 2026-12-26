// SPDX-License-Identifier: MIT
import type {Quaternion} from 'three'

type Joints={
  memory:WebAssembly.Memory
  output:()=>number
  limit:(x:number,y:number,z:number,w:number,lo:number,hi:number,yMax:number,zMax:number)=>number
}
let loading:Promise<void>|undefined
let active:{clamp:Joints['limit'],result:Float32Array}|undefined

async function load(){
  // Read bytes so that static hosts serving .wasm as octet-stream also work.
  const response=await fetch('./joints.wasm')
  if(!response.ok)throw Error('joints.wasm HTTP '+response.status)
  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer())
  const wasm=instance.exports as Joints
  if(typeof wasm.limit!=='function')throw Error('Missing Jolt joint limiter')
  active={clamp:wasm.limit,result:new Float32Array(wasm.memory.buffer,wasm.output(),4)}
}

export async function initJoints():Promise<void>{
  if(!loading)loading=load().catch(e=>{loading=undefined;throw e})
  return loading
}

/**
 * Jolt cone in constraint space, radians. X twists in [twistMin,twistMax].
 * Y and Z specify the positive half-angles of the symmetric swing cone.
 * Returns Jolt's raw flags (X 1/2, Y 4/8, Z 16/32, elliptical boundary 60).
 * Preserve all components exactly when inactive or inside the limits.
 */
export function limit(q:Quaternion,twistMin:number,twistMax:number,swingY:number,swingZ:number):number{
  if(!active)return 0
  // Guard Jolt's finite unit-quaternion and ordered angle preconditions.
  if(!(twistMin>=-Math.PI&&twistMin<=twistMax&&twistMax<=Math.PI&&
       swingY>=0&&swingY<=Math.PI&&swingZ>=0&&swingZ<=Math.PI))return 0
  const n=q.lengthSq()
  if(!(n>0&&Number.isFinite(n)))return 0
  const k=Math.abs(n-1)>1e-6?1/Math.sqrt(n):1
  const {clamp,result}=active
  const mask=clamp(q.x*k,q.y*k,q.z*k,q.w*k,twistMin,twistMax,swingY,swingZ)
  if(mask)q.set(result[0],result[1],result[2],result[3])
  return mask
}

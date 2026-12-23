// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../../content/schema'

/** Author the cabinet at full size in metres. The physical box sets the
 * installation scale so the shell, switches, camera and contacts agree.
 * The extra 51 cm in front is a walkable mat, not part of the box. */
export const twin={
  size:[2.03,2.20,.84] as const,
  depthWithMat:1.35,
  halfSpacing:.509,
  hub:1.242,
  glassZ:.175,
  dialUnit:.816
}
export function uniformCabinet(size:Vec){
  const s=size[1]/twin.size[1]
  return Number.isFinite(s)&&s>0&&size.every((v,i)=>Math.abs(v/s-twin.size[i])<=.0001)
}
export function cabinetScale(e:Pick<Entity,'body'>){
  return e.body?.shape==='box'?e.body.size[1]/twin.size[1]:1
}

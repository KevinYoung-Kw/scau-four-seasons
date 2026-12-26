// SPDX-License-Identifier: MIT
import type {BufferAttribute} from 'three'

// A hidden frame or a reflection can leave an earlier write pending.
// Merge all changed items into one span until Three consumes the range.
export function upload(attribute:BufferAttribute,first:number,end:number){
  const start=first*attribute.itemSize,stop=end*attribute.itemSize
  const pending=attribute.updateRanges[0]
  if(pending){
    const last=Math.max(stop,pending.start+pending.count)
    pending.start=Math.min(start,pending.start)
    pending.count=last-pending.start
  }else attribute.addUpdateRange(start,stop-start)
  attribute.needsUpdate=true
}

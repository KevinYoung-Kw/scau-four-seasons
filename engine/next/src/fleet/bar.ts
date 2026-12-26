// SPDX-License-Identifier: MIT
import {Vector3} from 'three'
import type {Mount,Vec} from './schema'
import {steeringAngle} from './render'

// Rubber centre to wrist, relative to an unturned fork. Keep this in
// chassis space so the wrist, not just the marker, follows the tilted axis.
export function bar(m:Mount,i:number,steer:number):Vec{
  const s=m.steering, pivot=new Vector3(...s.pivot)
  const [x,y,z]=s.grips[i]
  // The canopy has a 63 mm tall square grip. Counter the slope of the
  // inside bar. The orchard rider slides the outside palm in by 20 mm
  // at half a radian to keep the thumb on the rubber at full extension.
  const close=(i?-1:1)*steer,away=Math.max(0,-close)
  const [out,lift,reach]=m.id==='hsCanopyTrike'?[.014,.072+.009*close,-.017]:
    m.id==='f76Post'?[.021,.061,-.020]:[.032-.025*away-.03*away*away,.057+.004*away-.019*Math.max(0,away-.36),-.028-.008*away]
  const grip=new Vector3(x+(i?-out:out),y+lift,z+reach)
  return grip.sub(pivot).applyAxisAngle(new Vector3(...s.axis).normalize(),steeringAngle(m,steer))
    .add(pivot).toArray()
}

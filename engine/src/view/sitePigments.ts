// SPDX-License-Identifier: MIT
// The low-detail survey and the streamed Blender building need to read as
// the same place. Only the private, not-yet-uploaded survey colours change.
// Keep source addresses, paint IDs, geometry, texture ownership and masks.
import type {Mesh} from 'three'
import type {PlacedModel} from '../content/modelRegions'
import type {SiteCut} from '../content/siteCuts'
import palette from './sitePalette.json'

type Recipe={
  sha256:string;owner:string;p:number[];pages:string[];glass:number
  wall?:{from:number;upper:number;lowerPane:number;splitDm:number
    edge?:{left:number;right:number;front:number;trim:number;glass:number}}
}
const recipes:Record<string,Recipe>=palette.entries
const [r,g,b]=palette.brick
const brick=r*65536+g*256+b

// A kind-11 wall has no pane. Its formerly empty paneCorner holds the
// brick upper edge in signed decimetres biased by 128. The existing shader
// splits an octet into bits 0, 1 and the remaining six bits. Reserve 0..3
// for untagged faces. No new per-vertex stream, program or texture.
export const wallBand=/*glsl*/`
        float sill=(dot(panel,vec3(1.,2.,4.))-128.)*.1;
        tint=mix(vec3(${r}.,${g}.,${b}.)/255.,tint,smoothstep(sill-pixel,sill+pixel,point.y));
`

// A survey quad can straddle chunks. Its two triangles share box midpoints,
// but their centroids can land on opposite sides of a storey or a pier.
function middle(p:Int16Array,i:number){
  return .5*(Math.min(p[i],p[i+3],p[i+6])+Math.max(p[i],p[i+3],p[i+6]))
}

export function siteFinish(record:PlacedModel,row:SiteCut['render'][number],mesh:Mesh){
  const recipe=recipes[record.asset],owner=record.owner
  if(!recipe||recipe.sha256!==record.sha256||recipe.owner!==owner.id||!recipe.pages.includes(row.page)||
    owner.yaw||owner.body?.rotation||recipe.p.some((v,i)=>v!==owner.p[i]))return
  const ink=mesh.geometry.getAttribute('ink'),corner=mesh.geometry.getAttribute('paneCorner')
  const position=mesh.geometry.getAttribute('position')
  if(!ink?.normalized||ink.itemSize!==4||!(ink.array instanceof Uint8Array)||
    'isInterleavedBufferAttribute'in ink||'isInterleavedBufferAttribute'in position||
    !corner||'isInterleavedBufferAttribute'in corner||corner.itemSize!==1||corner.normalized||
    position.itemSize!==3||!(position.array instanceof Int16Array)||
    ink.count!==position.count||corner.count!==position.count)return
  const a=ink.array,p=position.array,h=corner.array,{wall}=recipe
  for(const [start,n] of row.drop)for(let f=start;f<start+n;f++){
    const i=12*f,v=3*f,kind=a[i+3]
    const pane=(kind===6||kind===0)&&h[v]>=4&&h[v]<=255
    let color=recipe.glass
    if(wall){
      if(!pane){
        if((kind!==0&&kind!==11)||a[i]*65536+a[i+1]*256+a[i+2]!==wall.from)continue
        if(kind===11){
          if(h[v]||h[v+1]||h[v+2])continue
          h.fill(128+wall.splitDm,v,v+3)
        }
      }
      const base=mesh.position.y+mesh.scale.y*middle(p,9*f+1)<wall.splitDm*.1
      const edge=wall.edge,x=mesh.position.x+mesh.scale.x*middle(p,9*f)
      const pier=edge&&(x<edge.left||x>edge.right)&&mesh.position.z+mesh.scale.z*middle(p,9*f+2)>edge.front
      if(pane)color=base?wall.lowerPane:pier?edge.glass:recipe.glass
      else color=kind===11?wall.upper:pier?edge.trim:base?brick:wall.upper
    }else if(!pane)continue
    for(let k=i;k<i+12;k+=4){a[k]=color>>16;a[k+1]=color>>8&255;a[k+2]=color&255}
  }
}

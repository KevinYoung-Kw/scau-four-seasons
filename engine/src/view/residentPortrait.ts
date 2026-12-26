// SPDX-License-Identifier: MIT
import {BufferGeometry,type Mesh,type SkinnedMesh,type Vector4} from 'three'
import {resolvePortrait,type Portrait} from '../content/portrait'
import {clamp} from '../kernel/math'
import type {Cage} from './atelier/cage'
import {torso} from './atelier/torso'
import {neckRing,type NeckRing} from './atelier/join'
import type {HeadParts} from './atelier/shapesWire'
import {frameRig} from './atelier/frameRig'
import {complexion} from './atelier/fibre'
import {bindHead,eyelids} from './atelier/model'
import type {ModelSource} from '../app/bodyLibrary'
import {GuestSkin} from './avatar/guest'
import type {BodyRig} from './avatar/identity'
import type {outfit} from './avatar/outfit'

export type Looks={appearance?:Partial<Portrait>;overlay?:Partial<Portrait>}

/** A second index range, backed by the same immutable buffers. This is
 * owned and released with the pool's full-body geometry. The player's
 * first-person range and the old full heads never see this cut. */
export class PortraitRack{
  private crop?:ReturnType<typeof torso>
  private ring?:NeckRing
  constructor(readonly cage:Cage|undefined,readonly compact:boolean,readonly bodies?:ModelSource){}
  body(source:BufferGeometry,skin:SkinnedMesh,p?:Portrait){
    this.crop??=torso(source)
    this.crop.fit(skin,p)
  }
  collar(source:BufferGeometry){
    this.crop??=torso(source)
    return this.ring??=neckRing(this.crop.geometry)
  }
  dispose(){this.crop?.dispose();this.crop=undefined;this.ring=undefined}
}

function same(a:Portrait,b:Portrait){
  for(const key in a)if(a[key as keyof Portrait]!==b[key as keyof Portrait])return false
  return true
}

/** Attach once per skeleton and actual change, including an edit made
 * while the actor is parked. Tick, pose and distance never rebuild hair. */
export function portraitRig(rack:PortraitRack,rig:BodyRig,skin:SkinnedMesh,cloth:ReturnType<typeof outfit>){
  const full=skin.geometry,frame=frameRig(skin)
  const guest=rack.bodies&&new GuestSkin(rack.bodies,skin.parent!,rig)
  let authored:Looks['appearance'],edited:Looks['overlay'],current:Portrait|undefined
  let model:ReturnType<typeof bindHead>|undefined
  let id='',seed=0,x=0,y=0
  return {
    get active(){return current!==undefined},
    get shape(){return current},
    fit(row:Looks&{id:string},overlay=row.overlay,parts?:HeadParts){
      if(!rack.cage)return false
      if(id!==row.id){
        id=row.id
        let hash=2166136261
        for(let i=0;i<id.length;i++)hash=Math.imul(hash^id.charCodeAt(i),16777619)>>>0
        seed=(hash%65521)*32/65521
      }
      guest?.select(overlay?.model??row.appearance?.model)
      if(authored===row.appearance&&edited===overlay)return false
      authored=row.appearance;edited=overlay
      const p=authored||edited?resolvePortrait(authored,edited):undefined
      // Preset faces may be applied to a resident of any height. Honour
      // only explicit physical dimensions, as in community/stature.
      if(p)p.height=edited?.height??authored?.height??176
      if(current&&p&&same(current,p))return false
      model?.dispose();model=undefined
      current=p
      frame.fit(p?.bodyFrame,0,p)
      if(p){
        rack.body(full,skin,p)
        model=bindHead(rack.cage,p,rig,skin,!rack.compact,false,undefined,0,parts)
        skin.geometry.setDrawRange(0,model.cut)
        cloth.setComplexion(complexion(p))
      }else{
        rack.body(full,skin)
        cloth.setComplexion()
      }
      return true
    },
    outfit(meshes:Mesh[]){
      if(!guest)return
      guest.cover(model?[...meshes,model.head,model.hair]:meshes)
    },
    shade(near:boolean){model?.shade(near);guest?.shade(near)},
    // The face chart looks +Z while the skeleton looks -Z. Positive yaw
    // moves the pupil in +chart X; scale radians by the eyeball radius (mm).
    look(horizontal:number,vertical:number){x=horizontal*12;y=vertical*12},
    pose(time:number,speech?:number,greeting?:number,hit?:number,left=0,right=left,sharedLoad=false){
      if(!model)return
      frame.pose(left,right,sharedLoad)
      const age=speech??10,hello=greeting??10
      const speaking=clamp(age/.09)*clamp((2.48-age)/.41)
      const smile=clamp(hello/.38)*clamp((2.36-hello)/.91)
      // Follow the actual speaking/pointing take where present. A short
      // call during play has a speech clock but the hands stay on the toy.
      const e=rig.head.userData.expression as Vector4|undefined
      const t=age+.01*seed
      const syllable=speaking*(.37+.26*Math.sin(t*26)+.19*Math.sin(t*17+.5)+.11*Math.sin(t*37))
      const blink=Math.max(eyelids(time,seed),.85*clamp(1-(hit??1)/.38))
      const dx=x-3.6*(e?.y??0),dy=y+1.9*(e?.z??0),grin=Math.max(e?.x??0,.23*speaking,.58*smile)
      if(guest?.mounted)guest.expression({lookX:-dx/4,lookY:dy/2.15,blink,speak:Math.max(e?.w??0,syllable),smile:grin})
      else model.pose(dx,dy,blink,Math.max(e?.w??0,syllable),grin,time)
    },
    dispose(){guest?.dispose();frame.dispose();model?.dispose();model=undefined}
  }
}

export function coveredByHair(name:string){
  return name==='team-cap'||name==='court-band'||name==='storm-hood'||name==='reading-glasses'
}

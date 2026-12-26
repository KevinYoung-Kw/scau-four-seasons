// SPDX-License-Identifier: MIT
import {Group,Mesh,SkinnedMesh,Matrix4,Sphere,Vector3} from 'three'
import type {Portrait} from '../../content/portrait'
import type {BodyRig} from '../avatar/identity'
import {pigment,type Cage} from './cage'
import {faceSurface,headOffset,proportion,ramp} from './surface'
import {attachNeck,neckline} from './join'
import {fibre} from './fibre'
import {sway} from './sway'
import {hairLod} from './hairLod'
import {coiffure} from './hair'
import type {HeadParts} from './shapesWire'

const clamp=(x:number)=>Math.min(1,Math.max(0,x))
export function eyelids(time:number,seed:number){
  // Quicker downward sweep, a short seal, then a progressively gentler
  // opening. A stable stagger preserves performance timing on replay.
  const t=((time+seed*.719)%22.75+22.75)%22.75
  const start=t<5.4?2.47:t<9?6.21:t<14?11.87:t<18?15.53:21.62
  const u=t-start
  if(u<0||u>.304)return 0
  const amount=start===6.21?.62:1
  return amount*(ramp(u,0,.087)-ramp(u,.112,.297))
}
export function bindHead(c:Cage,p:Portrait,rig:BodyRig,skin:SkinnedMesh,fine:boolean,preview=false,dimensions=proportion(p),rise=0,parts?:HeadParts){
  const {ratio,vertical,lift}=dimensions
  const surface=parts?.face.hasAttribute('skinIndex')?parts.face:
    attachNeck(parts?.face??faceSurface(c,p),c,skin.geometry,ratio,vertical,lift,rise)
  const fibreSet=fibre(p,pigment(c)),{material}=fibreSet
  const head=new SkinnedMesh(surface,material)
  head.bind(skin.skeleton,new Matrix4())
  head.name='atelier-face'
  head.boundingSphere=new Sphere(new Vector3(0,1.54,0),.51)
  const hair=new Mesh(parts?.hair??coiffure(p,fine,c),material)
  hair.name='atelier-hair'
  hair.position.fromArray(headOffset)
  hair.scale.set(ratio*.001,vertical*.001,ratio*.001)
  hair.position.y+=lift
  hair.position.z+=.074*(ratio-1)
  hair.rotation.y=Math.PI
  const sockets=new Group(),style=new Group()
  sockets.name='atelier-body';style.name='atelier-anchor'
  sockets.add(head);style.add(hair)
  skin.parent!.add(sockets);rig.head.add(style)
  const detail=preview?undefined:hairLod(hair.geometry)
  const motion=sway(hair,rig,p)
  let near=true
  const cut=neckline(skin.geometry).count
  const eyes=head.morphTargetInfluences!
  return {
    head,hair,cut,
    // Editor-only local changes. Keep the haircut, its motion, neck rig
    // and expression weights mounted throughout an edit.
    refit(next:Portrait,sculpt:boolean){
      if(sculpt){
        const old=head.geometry
        head.geometry=attachNeck(faceSurface(c,next),c,skin.geometry,ratio,vertical,lift,rise)
        old.dispose()
      }
      fibreSet.repaint(next)
    },
    sculpt(enabled:boolean){
      fibreSet.clay.value=enabled?1:0
    },
    shade(on:boolean){
      near=on
      detail?.(on)
      hair.receiveShadow=head.receiveShadow=true
      head.castShadow=hair.castShadow=on
    },
    pose(x=0,y=0,blink=0,talk=0,smile=0,time=0){
      motion.update(time,near)
      eyes[0]=fibreSet.closeLid.value=clamp(blink)
      eyes[1]=clamp(talk);eyes[2]=clamp(smile)
      fibreSet.gaze.value.set(Math.min(4,Math.max(-4,x)),Math.min(2.15,Math.max(-2.15,y)))
    },
    dispose(){
      motion.dispose()
      style.removeFromParent();sockets.removeFromParent()
      head.geometry.dispose();hair.geometry.dispose();material.dispose()
    }
  }
}

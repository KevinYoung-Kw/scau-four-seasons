// SPDX-License-Identifier: MIT
import type {World} from '../kernel/world'
import type {Assets} from './assets'
import type {HUD} from '../ui/hud'
import {openBook} from '../ui/admission'
import {isPlayerPortrait,playerKit} from '../systems/playerPortrait'
import {covers} from './admissionLook'
import {enterWorld} from './entry'
import {rememberPrint} from './studentPrint'
import {renameStudent,storeStudent,type Student} from './studentProfile'
export {localStudent} from './studentProfile'

export function attachAdmission(w:World,data:Assets,hud:HUD,student:Student,route:string,capture:boolean,playing:()=>boolean){
  const cage=data.atelier,available=!!cage&&w.def.id==='campus'
  let book:ReturnType<typeof openBook>|undefined
  let unlock:(()=>void)|undefined
  // A click in this page creates a regular command. Loading a save, an
  // agent preview and a replay must never rewrite the player's preference.
  if(available&&!capture)w.events.subscribe(batch=>{
    if(playing()||!batch.some(f=>f.origin==='player'&&(f.type==='portrait.changed'&&f.subject==='player'||
      f.type==='appearance.changed'&&w.state.playerPortrait)))return
    student.portrait=w.state.playerPortrait&&{...w.state.playerPortrait}
    storeStudent(student)
  })
  function close(enter:boolean,committed=false){
    const old=book,release=unlock
    book=unlock=undefined
    if(enter&&!capture){
      student.seen=true;storeStudent(student)
    }
    try{old?.dispose(committed&&!capture)}finally{
      release?.()
      if(enter&&location.hash==='#admission'){
        try{history.replaceState(history.state,'',location.pathname+location.search)}catch{}
      }
      if(enter&&!capture)hud.introduceLook()
      if(committed&&!enter)hud.update(0,true)
    }
  }
  function open(enter=false){
    if(!available||!cage||hud.editing||playing())return false
    unlock=hud.lockAtelier()
    const cover=enter?covers.get(route):undefined
    const existing=w.state.playerPortrait
    const kit=playerKit(w.state.appearance)
    const draft=existing?{...existing,attire:kit}:undefined
    try{
      book=openBook({body:data.body,cage,profile:draft,alias:student.alias,folio:student.folio,enter,cover,
        cancel:()=>close(enter),shutter:()=>hud.sound.shutter(),
        error:reason=>{close(enter);hud.notice(reason)},
        apply:(alias,portrait,start,folio,print)=>{
          // Keep editing free of writes. Only the final confirmation affects
          // the world. Imported models remain selectable in the wardrobe.
          if(playing())return false
          if(!isPlayerPortrait(portrait))return false
          w.request({type:'appearance',model:'human',mask:false,
            ...(portrait.attire==='authored'?{}:{outfit:portrait.attire})})
          const facts=w.run({type:'portrait',id:'player',appearance:portrait,replace:true})
          if(!facts.some(f=>f.type==='portrait.changed'&&f.subject==='player'))return false
          student.folio=folio;student.seen=true
          student.portrait={...w.state.playerPortrait!}
          if(!capture)rememberPrint(student,print)
          if(!capture)renameStudent(student,alias)
          if(enter&&start)enterWorld(w,start)
          close(enter,true)
          return true
        }})
      return true
    }catch(error){
      close(enter)
      console.warn('Student portrait unavailable',error)
      hud.notice('照相馆暂时没开，稍后可以从手机设置再来。')
      return false
    }
  }
  if(available){
    hud.phone.school=true
    hud.onAdmission=()=>open()
  }
  return {start:()=>open(true),active:()=>!!book,open:()=>open()}
}

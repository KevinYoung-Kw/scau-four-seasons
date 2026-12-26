// SPDX-License-Identifier: MIT
import {Scene,Vector3} from 'three'
import {Turntable} from '../view/turntable'
import {createAvatar} from '../view/avatar'
import {initialPersona,type Persona} from '../systems/persona'
import {dress} from './wardrobe'
import {lights,studioLight,portraitLens} from '../ui/atelier/stage'
import {souvenir,type StudentSource} from '../ui/admission/print'
import {loadPrint,savePrint} from './printCache'
import type {View} from '../view/scene'
import type {Portrait} from '../content/portrait'
import {renameStudent,type Student} from './studentProfile'

type Print={model:string,paper:Promise<ImageData>}
const photos=new WeakMap<Student,Print>()

const signature=(student:Student,subject:Portrait|Persona|undefined)=>JSON.stringify([student.folio,subject])
// Only a confirmed sitting can replace the saved print.
export function rememberPrint(student:Student,paper:ImageData){
  const model=signature(student,student.portrait)
  photos.set(student,{model,paper:Promise.resolve(paper)})
  if(student.folio)savePrint(model,paper)
}

// Older profiles only contain the model. Pose a fitting-room copy for one
// exposure with the admission lens, using the renderer already in the world.
async function expose(view:View,profile:Portrait|undefined,style:Persona){
  const photo=document.createElement('canvas')
  const avatar=createAvatar(view.wardrobe.body)
  const rack=view.wardrobe.rack(avatar),surface=new Turntable(view.renderer,photo)
  const scene=new Scene()
  try{
    await avatar.ready
    avatar.firstPerson(false)
    if(!profile&&style.asset)await rack.select(style.asset)
    dress(avatar,profile?{model:'human',outfit:profile.attire==='authored'?'pine':profile.attire,reel:false}:style)
    view.fitStudent(avatar,profile)
    scene.add(avatar.root)
    studioLight(lights(scene,-1))
    for(let i=0;i<15;i++)avatar.update({dt:1/60,time:1.39,action:'free',speed:0,strafe:0,
      vertical:0,grounded:true,charge:0,release:0,steer:0,pitch:0,carry:null,ride:null,held:null,looking:0})
    avatar.rig.head.quaternion.identity()
    avatar.root.updateMatrixWorld(true)
    const point=avatar.rig.head.getWorldPosition(new Vector3())
    const lens=portraitLens(point,profile?.headSize??1,640/800)
    surface.paint(scene,lens,[640,800])
    if(photo.width!==640||view.renderer.getContext().isContextLost())throw Error('Portrait unavailable')
    return photo
  }finally{
    rack.stop();surface.dispose();avatar.dispose();scene.clear()
  }
}

export function studentPrint(student:Student,view:View):StudentSource{
  return {
    get alias(){return student.alias},
    rename:name=>renameStudent(student,name),
    onRename:listener=>{student.onRename=listener},
    async photograph(){
      const profile=student.portrait??view.w.state.playerPortrait
      const style=view.w.state.appearance??initialPersona
      const model=signature(student,profile??style),folio=student.folio
      let record=photos.get(student)
      if(record?.model!==model){
        const reprint=async()=>{
          const saved=folio&&await loadPrint(model)
          if(saved)return saved
          const photo=await expose(view,profile,style)
          return souvenir(document.createElement('canvas'),photo,folio,'')
        }
        record={model,paper:reprint()}
        photos.set(student,record)
      }
      try{return await record.paper}
      catch(e){
        if(photos.get(student)===record)photos.delete(student)
        throw e
      }
    }
  }
}

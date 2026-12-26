// SPDX-License-Identifier: MIT
import type {Portrait} from '../content/portrait'
import {isPlayerPortrait} from '../systems/playerPortrait'
import {issuedNumber,nickname} from './admissionLook'
import {suggestions,validNick} from '../content/studentName'

const shelf='wushan.student.1'
const previewKey='wushan.rooms.nickname.1'
type StorageIO=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export type Student={
  alias?:string;portrait?:Portrait;seen?:boolean;folio?:string
  onRename?:(name:string)=>void
}

export function storeStudent(student:Student,storage?:StorageIO){
  const {alias,portrait,seen,folio}=student
  try{
    const io=storage??localStorage
    io.setItem(shelf,JSON.stringify({alias,portrait,seen,folio}))
    return true
  }catch{return false}
}
export function renameStudent(student:Student,name:string,storage?:StorageIO){
  if(!validNick(name))return false
  if(student.alias!==name){
    student.alias=name
    student.onRename?.(name)
  }
  return storeStudent(student,storage)
}
export function localStudent(storage?:StorageIO):Student{
  const profile:Student={}
  let legacy:string|null=null
  try{
    const io=storage??localStorage
    legacy=io.getItem(previewKey)
    const raw=JSON.parse(io.getItem(shelf)??'null')
    if(raw&&typeof raw==='object'&&!Array.isArray(raw)){
      const portrait=isPlayerPortrait(raw.portrait)?raw.portrait:undefined
      profile.seen=raw.seen===true
      profile.portrait=portrait
      profile.folio=issuedNumber(raw.folio,portrait)
      if(typeof raw.alias==='string'&&raw.alias.trim())profile.alias=nickname(raw.alias)
    }
  }catch{/* A private tab can still keep one profile for this play session. */}
  // The original character always wins. A preview room name can fill a
  // missing name once, but never override a character or survive as a fork.
  if(!profile.alias){
    profile.alias=validNick(legacy)?legacy:suggestions([])[0]
    if(!storeStudent(profile,storage))return profile
  }
  if(legacy!=null)try{(storage??localStorage).removeItem(previewKey)}catch{}
  return profile
}

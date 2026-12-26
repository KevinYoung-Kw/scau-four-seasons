// SPDX-License-Identifier: MIT
import {renderSVG} from 'uqr'
import {ico} from '../ui/icons'
import {invitation} from './labels'
import {sharedAddress,type CampusLink} from './link'

/** The token lives in memory. Do not use a QR service, save a link to disk
 * or leave readable tokens in the hidden UI after the invitation closes. */
export class RoomShare{
  private get=(id:string)=>this.root.querySelector<HTMLElement>('#wl-'+id)!
  private generation=0
  constructor(private root:HTMLElement,private link:CampusLink,private note:(s:string)=>void){}
  open(){
    this.clear()
    const {value,web,self,qr}=invitation(location,this.link.endpoint,this.link.invite)
    const image=this.get('qr')
    image.hidden=!qr
    if(qr)image.innerHTML=renderSVG(value,{ecc:'M',border:4})
    this.get('share-name').textContent=self?'在另一个窗口加入':qr?'扫码加入房间':web?'分享邀请链接':'分享邀请码'
    this.get('share-help').textContent=self?
      '这个链接只在本机有效。要和朋友玩，请重开联机包，选「局域网发链接」，再用局域网网址开房。':
      web&&this.link.endpoint===sharedAddress?'朋友可直接扫码或打开链接，在校园里点「加入房间」。':
      web?'让朋友连上同一网络，打开邀请后点「加入房间」。':
      '朋友打开自己的游戏，使用同一房间服务，在「加入好友房」里粘贴邀请码。'
    this.get('share-view').querySelector('button')!.innerHTML=ico('copy')+(web?'复制邀请链接':'复制邀请码')
  }
  clear(){
    this.generation++
    this.get('qr').replaceChildren()
    const clipboard=this.get('copy') as HTMLInputElement
    clipboard.value='';clipboard.hidden=true
  }
  async copy(){
    const seq=this.generation
    const {value,web}=invitation(location,this.link.endpoint,this.link.invite)
    const label=web?'邀请链接':'邀请码'
    let copied=false
    if(navigator.clipboard?.writeText){
      try{await navigator.clipboard.writeText(value);copied=true}catch{}
    }
    if(seq!==this.generation)return
    // LAN http:// pages commonly have no async clipboard. Preserve a real
    // selection for the browser's copy menu when the fallback is denied.
    if(!copied){
      const input=this.get('copy') as HTMLInputElement
      input.value=value;input.hidden=false;input.focus();input.select()
      try{copied=document.execCommand('copy')}catch{}
      if(copied){
        input.value='';input.hidden=true
        this.get('share-view').querySelector('button')!.focus({preventScroll:true})
      }
    }
    this.note(copied?label+'已复制':'请手动复制选中的'+label)
  }
}

// SPDX-License-Identifier: MIT
import {styles,dyes,campusKits,portraitRanges,type Portrait} from '../../content/portrait'
import {genderOf} from '../../content/portraitPresets'
import {facesFor,type ContactPrint} from '../../app/admissionLook'
import {cuts,colors,label,type Axis} from '../atelier/catalogue'
import {clothes,colors as kits} from '../studio'
import {esc,ico} from '../icons'
import {rollIcon} from './print'

import {parts,fineControls,syncTuning} from './tuning'
export const modes=['脸型','微调','头发','穿搭']
const button=(action:string,content:string,chosen:boolean,name?:string)=>
  '<button type="button" data-id="'+action+'" aria-pressed="'+chosen+'"'+(name?' aria-label="'+esc(name)+'"':'')+'>'+content+'</button>'
export function range(title:string,key:Axis,v:number){
  const [min,max]=portraitRanges[key]
  return '<label class="ad-slider"><span>'+esc(title)+'</span><input type="range" aria-label="'+esc(title)+'" data-axis="'+
    key+'" min="'+min+'" max="'+max+'" step=".001" value="'+v+'"><output></output></label>'
}
export function track(input:HTMLInputElement){
  const n=Number(input.value),frac=(n-Number(input.min))/(Number(input.max)-Number(input.min))
  input.style.setProperty('--part',frac*100+'%')
  const out=input.nextElementSibling!
  out.textContent=String(Math.round(n*100))
  input.setAttribute('aria-valuetext',out.textContent)
}
export const controlNames=(gender:ReturnType<typeof genderOf>)=>
  button('male','男生',gender==='male')+button('female','女生',gender==='female')
export function controlTabs(mode:number){
  return modes.map((title,i)=>button('mode-'+i,title,mode===i)).join('')
}
export function renderPane(area:HTMLElement,print:ContactPrint,mode:number,part:number,group:number){
  const p=print.model
  if(mode===0){
    const deck=facesFor(genderOf(p))
    area.innerHTML='<div class="ad-faces" role="group" aria-label="预设脸型">'+
      deck.slice(group*3,group*3+3).map((f,i)=>{
        const n=String(group*3+i+1).padStart(2,'0')
        return button('face-'+f.id,'<canvas width="140" height="140" data-sample="'+f.id+'"></canvas>'+
          '<span>'+n+ico('check')+'</span>',f.id===print.preset,'脸型 '+n)
      }).join('')+'</div>'+
      '<div class="ad-groups"><button data-id="prev" aria-label="上一组脸型">'+ico('less')+'</button>'+
      Array.from({length:Math.ceil(deck.length/3)},(_,i)=>button('group-'+i,'<i></i>',i===group,'第 '+(i+1)+' 组脸型')).join('')+
      '<button data-id="next" aria-label="下一组脸型">'+ico('more')+'</button></div>'
  }else if(mode===1){
    area.innerHTML='<div class="ad-chips">'+parts.map(([name],i)=>button('part-'+i,name,i===part)).join('')+'</div>'+
      '<div class="ad-scroll">'+fineControls(p,part,k=>range(label[k],k,p[k]))+'</div>'
    syncTuning(area,p)
  }else if(mode===2){
    const list=styles.map(id=>button('cut-'+id,cuts[id],id===p.style)).join('')
    area.innerHTML='<div class="ad-cuts">'+list+'</div><div class="ad-dyes">'+dyes.map(id=>{
      const [name,color]=colors[id]
      return button('dye-'+id,'<i style="background:'+color+'"></i>',id===p.dye,name)
    }).join('')+'</div>'
    area.querySelector<HTMLElement>('.ad-cuts [aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  }else{
    area.innerHTML='<div class="ad-kits">'+campusKits.map(id=>button('kit-'+id,
      '<i style="background:'+kits[id]+'"></i>'+clothes[id],id===p.attire)).join('')+'</div>'
    area.querySelector<HTMLElement>('.ad-kits [aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  }
  area.querySelectorAll<HTMLInputElement>('input[data-axis]').forEach(track)
}
export function styleChange(p:Portrait,action:string,id:string):Portrait|undefined{
  if(action==='dye'){
    const dye=dyes.find(key=>key===id)
    if(dye)return {...p,dye,hairColor:'auto',tipColor:'auto',browColor:'auto',tint:0}
  }
  if(action==='cut'){
    const style=styles.find(key=>key===id)
    if(style)return {...p,style}
  }
  if(action==='kit'){
    const attire=campusKits.find(key=>key===id)
    if(attire)return {...p,attire}
  }
}
export const identity=(alias:string)=>'<div class="ad-name"><label for="ad-nick">昵称</label>'+
  '<input id="ad-nick" autocomplete="off" name="schoolAlias" aria-label="角色昵称" placeholder="五山同学" maxlength="32" value="'+esc(alias)+'">'+
  '<button data-id="alias" aria-label="换个昵称" type="button">'+rollIcon+'</button></div>'+
  '<div class="ad-gender" role="group" aria-label="角色形象"></div>'

// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {dist} from '../kernel/math'
import type {Answer,ExchangeLine} from '../ui/exchange'
import type {RoomFrame} from './types'
import {capacity,enrollment,invitationLine,stops,venues} from './venues'
import {handoff,remaining} from './layout'

/** Player-facing prompts are derived from the same authoritative frame as the
 * room sheet. No fabricated local NPC, mission or second subtitle channel. */
type Prompt={tag:string;name:string;speakerId:string;text:string;choices?:[string,string];later?:string;invite?:boolean}
const nameOf=(f:RoomFrame,id:string)=>f.actors.find(a=>a.id===id)?.name??'同学'
export function passingPrompt(f:RoomFrame,id:string,p:Vec,watch:boolean):Prompt|undefined{
  const o=f.offer,game=f.game
  if(o){
    const place=venues[o.sport],players=enrollment(o),tag=[o.sport,o.host,o.format].join('.')
    if(o.format==='practice'||remaining(f)<=0)return
    if(players.includes(id)){
      if(o.guest)return
      return {tag:tag+'.waiting',name:place.host,speakerId:place.actor,
        text:o.sport==='badminton'?'场地我占好了，等他们回个话。':'我去六一拿球，等人齐了叫你。'}
    }
    if(players.length>=capacity(o))return
    return {tag,name:place.host,speakerId:place.actor,text:invitationLine(o,nameOf(f,o.host)),invite:true,
      choices:['accept',o.sport==='badminton'?'好，去体育馆。':'好，去六一。'],later:'我晚点来。'}
  }
  const a=f.parcel,task=handoff(f,id,p)
  if(task==='take')return {tag:'take',speakerId:stops.west.actor,name:stops.west.who,
    text:'你们去体育馆吗？帮我给阿禾捎袋饭吧。',choices:['take','我来拿。'],later:'下次吧。'}
  if(a&&task==='receive')return {tag:'receive.'+a.offerUntil,speakerId:a.holder,name:nameOf(f,a.holder),
    text:'帮我接一下，袋里有汤。',choices:['receive','好，我接着。'],later:'等我一下。'}
  if(task==='offer')return {tag:'offer',speakerId:stops.west.actor,name:stops.west.who,
    text:'袋子有点烫，你俩轮着拿吧。',choices:['offer','帮我接一下。']}
  if(task==='deliver')return {tag:'deliver',speakerId:stops.steps.actor,name:stops.steps.who,
    text:'是小宁让你们捎来的？我正准备下去拿呢。',choices:['deliver','给，趁热吃。']}
  if(game&&watch&&game.phase!=='over'){
    const place=venues[game.sport]
    return {tag:'stand.'+game.sport,speakerId:place.actor,name:place.host,
      text:game.sport==='football'?'六一开球了，过来看看？':'四楼这边开打了，来场边看看？',
      choices:['watch','去场边看看。'],later:'我先逛逛。'}
  }
  if(!game&&!a){
    const sport=(['badminton','football'] as const).find(k=>dist(p,venues[k].point)<8)
    if(sport){
      const place=venues[sport]
      return {tag:'near.'+sport,speakerId:place.actor,name:place.host,
        text:sport==='badminton'?'四号场空着，叫朋友来打球吗？':'想踢球吗？我帮你凑人。',choices:['menu','我问问朋友。']}
    }
  }
}

/** Let the scene breathe. Dialogue waits for an available slot, fades once
 * and can still be answered from the companion icon. Changes to whole
 * seconds, player distance or roster order cannot reset its lifetime. */
export class PassingDialogue{
  private tag=''
  private line?:ExchangeLine
  private at?:number
  private duration=0
  private serial=0
  private dismissed=false
  dismiss(){this.dismissed=true}
  update(prompt:Prompt|undefined,now:number,available:boolean){
    if((prompt?.tag??'')!==this.tag){
      this.tag=prompt?.tag??'';this.at=undefined;this.dismissed=false;this.line=undefined
    }
    if(!prompt||this.dismissed||!available)return
    this.at??=now
    if(!this.line){
      const answers:Answer[]=[]
      if(prompt.choices)answers.push({label:prompt.choices[1],action:'room-answer:'+prompt.choices[0],
        key:'Enter',legend:'↵',padLegend:'→',variant:'join'})
      if(prompt.later)answers.push({label:prompt.later,action:'room-answer:decline',key:'Backspace',legend:'⌫',padLegend:'←',variant:'later'})
      this.line={speakerId:prompt.speakerId,name:prompt.name,text:prompt.text,answers,cause:-(++this.serial),defaultAction:answers[0]?.action}
      this.duration=prompt.invite?10000:answers.length?8400:3300
    }
    if(now-this.at<this.duration)return this.line
  }
}

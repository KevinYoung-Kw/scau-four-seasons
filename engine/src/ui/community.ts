// SPDX-License-Identifier: MIT
import type {Controls} from '../app/input'
import type {World} from '../kernel/world'
import {look,wave} from '../kernel/math'
import {HZ} from '../kernel/protocol'
import {remaining} from '../systems/handheld'
import {capacity} from '../content/loads'
import {ico} from './icons'
import {singlesTalk} from '../systems/singlesTalk'
import {Exchange,type Answer,type ExchangeLine} from './exchange'
import {teamTalk} from '../systems/football/dialogue'
import {SubtitleChannel} from './subtitles'

const set=(el:Element,s:string)=>{if(el.textContent!==s)el.textContent=s}
const pad=(n:number)=>('0'+n).slice(-2)
const clock=(secs:number)=>Math.floor(secs/60)+':'+pad(secs%60)
export class CommunityHud{
  readonly subtitles=new SubtitleChannel(window)
  private el=document.createElement('div')
  private asking=false
  get replying(){return this.asking}
  private readonly exchange:Exchange
  /** A passing invitation uses the same speaker and replies as local NPCs.
   * It never takes over movement, forces a camera cut or enters solo history. */
  invitation?:ExchangeLine
  invitationReady=false
  get inviting(){return !this.el.hidden&&this.exchange.element.classList.contains('passing')&&!this.exchange.element.hidden}
  invitationKey(code:string,repeat:boolean){
    return this.inviting&&this.exchange.key(code,repeat,id=>this.controls.onAction(id))
  }
  private choosing=false
  private sent?:{cause:number;tick:number}
  private get=(id:string)=>this.el.querySelector<HTMLElement>('.'+id)!
  private mark=-1
  constructor(private root:HTMLElement,private w:World,private controls:Controls){
    const el=this.el
    el.id='community'
    el.innerHTML=`
      <section class="escorting" hidden aria-label="圆廊对抗赛">
        <i aria-hidden="true">${ico('nav')}</i>
        <p aria-live="polite"><strong></strong><span></span></p>
        <button data-action="use" class="join" hidden><span></span><kbd>E</kbd></button>
        <button data-action="cancel" aria-label="退出组队">退出<kbd>X</kbd></button>
      </section>
      <section class="scoring" hidden aria-label="社团对抗赛">
        <div class="tableau"><strong>0</strong><div><time></time><small></small></div><strong>0</strong></div>
        <button data-action="cancel" aria-label="退出对局">${ico('close')}</button>
        <div class="supply"><span></span><small></small></div>
        <div class="point" hidden></div>
      </section>
      <section class="settled" hidden aria-live="polite"><strong></strong><p></p></section>`
    const speech=document.createElement('div')
    speech.className='courtside';speech.hidden=true;speech.setAttribute('aria-live','polite')
    speech.innerHTML='<strong></strong><span></span>'
    el.append(speech)
    this.exchange=new Exchange(el,()=>controls.usingPad)
    root.append(el)
  }
  replyKey(code:string,repeat:boolean){
    if(!this.asking)return false
    const phase=this.w.state.football?.phase
    const confirm=phase==='invite'&&code==='KeyF'||phase==='huddle'&&code==='KeyE'
    return this.exchange.key(confirm?'Enter':code,repeat,id=>this.controls.onAction(id))
  }
  action(cmd:string){
    const s=this.w.state.social
    if(!this.choosing&&!s?.reply)return false
    const sent=!!s?.reply&&this.sent?.cause===s.reply.cause&&this.sent.tick===this.w.state.tick
    if(!sent&&!this.asking&&!(cmd==='other'&&s?.reply?.aside?.step==='open'))return false
    if(this.choosing){
      if(cmd==='football'||cmd==='singles'||cmd==='cancel'||cmd==='escape'){
        this.controls.mouse.resume()
        this.asking=false
      }
      return false
    }
    if(!s?.reply)return false
    if(!['use','escape','cancel','decline','accept','other'].includes(cmd))return false
    // A second device can release a key in the same simulation step.
    // Never let it answer the next page before it has even been drawn.
    if(sent)return true
    const id=s.reply.id
    const reply=this.w.society.dialogue
    const choice=cmd==='other'?reply?.other?.choice:undefined
    if(cmd==='other'&&!choice)return false
    const yes=cmd==='use'||cmd==='accept'||!!choice
    // Keep the cursor on the choices when the first question just opens
    // another line. Resume capture within the user's final click/keypress.
    const aside=s.reply.aside
    const continues=aside?.step==='open'?!!choice:
      aside?.step==='reply'?!!aside.resume:
      s.reply.story?this.w.society.stories.continues(choice):
      !s.reply.page&&this.w.society.games.has(reply?.offer??'')
    if(!yes||!continues){
      this.controls.mouse.resume()
      this.asking=false
    }
    this.sent={cause:s.reply.cause,tick:this.w.state.tick}
    this.w.request(yes?{type:'talk',id,...choice&&{choice}}:{type:'cancel'})
    return true
  }
  frame(hidden:boolean,first=false,allowInvites=true){
    const s=this.w.state.social
    const t=this.w.state.tick,m=this.w.state.football
    const talk=teamTalk(m,this.w.football.current,t)
    const r=this.w.society.dialogue,q=s?.intro,b=s?.match,result=s?.result
    const aside=s?.reply?.aside
    const match=this.w.state.badminton
    const bird=match&&(!match.entry||t-match.since<208)&&singlesTalk(match,this.w.defs.get(match.venue))
    const pick=!!bird&&(match.phase==='invite'||match.phase==='finished')
    this.choosing=(!!talk||pick)&&!hidden
    const ask=this.choosing||(!!r?.offer||aside?.step==='reply')&&!hidden
    if(this.sent&&this.sent.tick!==t)this.sent=undefined
    if(ask!==this.asking){
      if(ask){
        if(this.choosing)this.controls.reset()
        this.controls.mouse.suspend()
      }
      else if(!hidden)this.controls.mouse.resume()
      this.asking=ask
    }
    this.root.classList.toggle('escorting-now',!!q&&!hidden)
    this.root.classList.toggle('in-dialogue',this.choosing||!!r&&!hidden)
    this.root.classList.toggle('on-court',!!b)
    if(this.el.hidden!==hidden)this.el.hidden=hidden
    // Advertise the same free slot to the room clock that we draw below.
    // A story or an ongoing solo match must not spend a new invitation.
    this.invitationReady=allowInvites&&!hidden&&!r&&!m&&!match&&!b&&!q&&!result&&!this.w.state.training&&
      !s?.coaching&&!s?.errands?.note&&!s?.journal?.cue
    const passing=this.invitationReady&&this.invitation
    this.exchange.element.classList.toggle('passing',!!passing)
    this.root.classList.toggle('hearing-invitation',!!passing)
    if(hidden)return this.subtitles.clear()
    const lead=this.get('escorting'),board=this.get('scoring'),end=this.get('settled')
    if(bird&&match){
      lead.hidden=board.hidden=end.hidden=true
      const speech=this.get('courtside')
      speech.hidden=pick
      if(pick){
        const finished=match.phase==='finished'
        this.exchange.show({speakerId:bird.id,name:bird.name,text:bird.text,cause:match.cause,
          defaultAction:'singles:'+(finished?match.level??'friendly':'friendly'),
          answers:[
            {label:'练习赛，先陪我拉几拍。',action:'singles:training',key:'1'},
            {label:'友谊赛，打打落点。',action:'singles:friendly',key:'2',variant:'join'},
            {label:'挑战赛，空当尽管打。',action:'singles:challenge',key:'3'},
            {label:finished?'谢啦，我先歇会儿。':'我先热个身。',action:'cancel',key:'X',variant:'later'}
          ]})
      }else{
        this.exchange.show()
        speech.classList.remove('visitor')
        set(speech.querySelector('strong')!,bird.name)
        set(speech.querySelector('span')!,bird.text)
      }
      this.subtitles.show(bird.id,bird.name,bird.text,pick?'dialogue':'match',match.cause,t)
      return
    }
    if(talk&&m){
      lead.hidden=board.hidden=end.hidden=this.get('courtside').hidden=true
      const {speaker,text,invite}=talk
      this.exchange.show({speakerId:speaker.id,name:speaker.name,text,cause:m.cause,
        defaultAction:invite?'football:start':'football:friendly',
        answers:invite?[
          {label:'行，算我一个。',action:'football:start',key:'E',variant:'join'},
          {label:'我先自己踢会儿。',action:'football:leave',key:'X',variant:'later'}
        ]:[
          {label:'先踢场练习赛。',action:'football:training',key:'1'},
          {label:'来场友谊赛吧。',action:'football:friendly',key:'2',variant:'join'},
          {label:'挑战赛，别放水。',action:'football:challenge',key:'3'},
          {label:'我再热个身。',action:'football:leave',key:'X',variant:'later'}
        ]})
      this.subtitles.show(speaker.id,speaker.name,text,invite?'dialogue':'lineup',m.cause,t)
      return
    }
    if(r&&s?.reply){
      const answers:Answer[]=[]
      if(ask)answers.push({label:r.answer??'好啊',action:'accept',key:'E',variant:'join'})
      if(r.other)answers.push({label:r.other.label,action:'other',key:'F',variant:'other'})
      if(ask&&!r.farewell)answers.push({label:aside?.step==='reply'||r.page==='story'?'先走了':'下次吧',action:'decline',key:'X',variant:'later'})
      this.exchange.show({speakerId:r.id,name:r.name,text:r.text,cause:s.reply.cause,
        defaultAction:ask?'accept':undefined,aside:!ask&&!!r.other,answers})
    }else this.exchange.show(passing||undefined)
    if(!s)return this.subtitles.clear()
    const goal=q?this.w.society.objective():this.w.society.coaching??this.w.society.errands.cue()??this.w.society.stories.note()
    lead.toggleAttribute('hidden',!goal||!!r)
    board.toggleAttribute('hidden',!b)
    if(goal){
      const errand=goal.phase==='errand'||goal.phase==='story'
      lead.setAttribute('aria-label',q?'圆廊对抗赛':errand?'校园委托':'投篮练习')
      lead.querySelector<HTMLButtonElement>('[data-action=cancel]')!.hidden=errand
      const a=this.w.actor
      const arrow=lead.querySelector('i')!,signal=lead.querySelector<HTMLButtonElement>('.join')!
      set(signal.querySelector('kbd')!,this.controls.usingPad?'Y':'E')
      set(lead.querySelector('[data-action=cancel] kbd')!,this.controls.usingPad?'B':'X')
      const spoken=!!goal.speaker
      lead.classList.toggle('spoken',spoken)
      lead.classList.toggle('eye-level',first&&spoken)
      const navigate=!spoken&&(goal.phase==='follow'||goal.phase==='cover')
      arrow.hidden=!navigate
      if(navigate)arrow.style.transform='rotate('+wave(a.yaw-look(a.p,goal.target)-Math.PI*.25).toFixed(3)+'rad)'
      signal.hidden=goal.action!=='use'
      lead.querySelector('p')!.hidden=!signal.hidden
      set(lead.querySelector('strong')!,goal.speaker??'')
      set(lead.querySelector('p span')!,signal.hidden?goal.label:'')
      set(signal.querySelector('span')!,signal.hidden?'':goal.label)
    }
    const speech=this.get('courtside')
    speech.toggleAttribute('hidden',!b?.call||t-b.call.tick>2.8*HZ||!!r)
    if(r&&s.reply)this.subtitles.show(r.id,r.name,r.text,'dialogue',s.reply.cause,t)
    else if(!speech.hidden&&b?.call){
      const who=b.call.who
      this.subtitles.show(who,this.w.defs.get(who)!.name,b.call.line,'match',b.call.cause,t)
      speech.classList.toggle('visitor',b.slots.find(v=>v.id===who)?.team==='amber')
      set(speech.querySelector('strong')!,this.w.defs.get(who)!.name)
      set(speech.querySelector('span')!,b.call.line)
    }else this.subtitles.goal(s,goal,t)
    if(b){
      const g=this.w.society.games.get(b.id)!,d=this.w.actor.device
      const [left,right]=board.querySelectorAll('strong')
      set(left,String(b.score[0]));set(right,String(b.score[1]))
      set(board.querySelector('time')!,clock(Math.max(0,Math.ceil((b.end-t)/HZ))))
      set(board.querySelector('small')!,g.scrimmage.points+' 分制')
      const supply=this.get('supply'),tool=d&&d.kind==='blaster'?this.w.defs.get(d.id):undefined
      const count=tool&&remaining(tool,this.w.state)
      set(supply.firstElementChild!,tool?String(count):'')
      const pad=this.controls.usingPad
      set(supply.lastElementChild!,!tool?(pad?'←':'B')+'  取回':d?.feed?'装填中':count?'/ '+capacity(tool):(pad?'RB':'R')+'  装填')
      const tag=b.marker,hit=this.get('point')
      if(tag&&t-tag.at<62&&(tag.out||tag.target==='player')){
        if(tag.at!==this.mark){
          this.mark=tag.at
          set(hit,tag.out?'＋1':'被标记')
          hit.classList.toggle('opponent',!tag.out)
        }
        hit.hidden=false
        hit.style.opacity=Math.min(1,(62-t+tag.at)/22).toFixed(2)
      }else hit.hidden=true
    }
    end.toggleAttribute('hidden',!result||t-result.at>=HZ*(result.reason==='completed'?5:1.5)||!!(r||b||q))
    if(!end.hidden&&result){
      const label=result.winner==='draw'?'平局':result.winner==='jade'?'青队获胜':'橙队获胜'
      set(end.querySelector('strong')!,result.reason==='completed'?label:'已退出对局')
      set(end.querySelector('p')!,result.reason==='completed'?result.score.join('  ∶  ')+'　·　你命中 '+result.tags+' 次':'')
    }
  }
}

// SPDX-License-Identifier: MIT
import type {PadState} from '../app/gamepad'
import {esc,ico,timeLeft,touchFace} from '../ui/icons'
import {scoreLine} from '../ui/sportHud'
import {btn,fill,pictogram} from './labels'
import {radar} from './layout'
import type {MatchControls} from './input'
import type {RoomActor,RoomFrame,LiveMatch} from './types'
import {venues,court} from './venues'
import {attackLabel,liftLabel} from './shuttleLabels'

const buttons=[
  ['primary','J','A','挑球','传球','要球'],
  ['short','R','X','轻吊','长传','接应'],
  ['power','K','B','扣杀','射门','抢断'],
  ['through','I','Y','','直塞','前插']
]
const key=(value:string)=>'<kbd>'+value+'</kbd>'
const gameClock=(g:LiveMatch)=>g.sport==='badminton'?
  g.phase==='ready'?'5 分制':g.hits+' 拍':timeLeft(g.time)
const quitButton=(label:string)=>btn('quit',label+ico('leave'),'wl-quit')

function teamName(f:RoomFrame,g:LiveMatch,index:0|1){
  if(g.sport==='football')return index?'紫荆':'榕树'
  if(g.doubles)return index?'琥珀':'翡翠'
  return f.actors.find(a=>a.team===index)?.name??'同学'
}

/** Render HUD changes independently from simulation frames and keep the
 * mobile strike targets mounted throughout a rally, including possession changes. */
export class MatchHUD{
  private get=<T extends HTMLElement=HTMLElement>(id:string)=>this.root.querySelector<T>('#wl-'+id)!
  private showTipUntil=0
  private lastScore=''
  private actionKey=''
  private exiting=false
  private paused=false
  private spectating=false
  private finished=false
  private holding=false
  private waiting=false
  private actionId?:number
  private eventId=0
  private feedback=''
  private feedbackUntil=0
  constructor(private root:HTMLElement,private controls:MatchControls,private touch:boolean){}
  private setExit(open:boolean){
    if(open){this.controls.reset();this.controls.push()}
    this.exiting=open
    fill(this.get('exit'),open?
      '<div role="group" aria-label="离开这场比赛？"><strong>离开比赛？</strong>'+btn('resume','继续','wl-primary')+
       btn('quit-now','回到场边','wl-secondary')+'</div>':quitButton(this.spectating?'结束观战':'离场'))
    if(open){
      this.get('exit').querySelector('button')?.focus({preventScroll:true})
    }
  }
  confirm(){
    if(this.spectating||this.finished)return false
    this.setExit(!this.exiting);return true
  }
  resume(){this.setExit(false)}
  get inPrompt(){return this.exiting}
  get again(){return this.waiting}
  request(){this.waiting=true}
  help(){this.showTipUntil=performance.now()+7200}
  padMenu(p:PadState,action:(k:string)=>void){
    if(p.hit('menu')){action('quit');return}
    if(this.exiting){
      if(p.hit('b')){action('resume');return}
      if(p.directionHit){
        const el=this.get('exit').querySelector<HTMLButtonElement>('button:not(:focus)')
        el?.focus({preventScroll:true})
      }else if(p.hit('a')){
        action((document.activeElement as HTMLElement)?.dataset.wl==='quit-now'?'quit-now':'resume')
      }
      return
    }
    if(this.finished||this.spectating){
      if(p.hit('b'))action('quit')
      else if(p.hit('a')&&!this.spectating)action('again')
      return
    }
    if(p.hit('view'))this.help()
    // MatchControls samples the live actor guard, including disconnected peers.
    this.controls.controller(p)
  }
  show(on:boolean,watching:boolean,game?:LiveMatch){
    this.spectating=watching;this.paused=this.finished=this.waiting=this.holding=false
    this.root.classList.toggle('watching',watching)
    this.root.classList.toggle('playing',on)
    this.get('match').hidden=!on
    this.get('match').classList.remove('finished','using-pad','reconnecting')
    this.lastScore=this.actionKey=''
    this.actionId=undefined;this.feedbackUntil=this.eventId=0
    const gauge=this.get('timing')
    gauge.hidden=true
    gauge.removeAttribute('aria-valuenow')
    gauge.removeAttribute('aria-valuetext')
    this.controls.reset()
    this.setExit(false)
    if(!on||!game)return
    const bird=game.sport==='badminton'
    gauge.setAttribute('aria-label',bird?'挑球力度':'射门力度')
    this.get('match').dataset.sport=game.sport
    this.help()
    fill(this.get('shots'),buttons.slice(0,bird?3:4).map(([act])=>
      '<button type="button" data-stroke="'+act+'"></button>').join(''))
  }
  private bindings(bird:boolean,own:boolean,gamepad:boolean,attackName:string){
    const signature=String(bird)+own+gamepad+attackName
    if(this.actionKey===signature)return
    this.actionKey=signature
    const bar=[key(gamepad?'L':'WASD')+' 移动']
    for(const [act,k,p,shuttle,attack,defend] of buttons.slice(0,bird?3:4)){
      const lift=bird&&!own&&act==='primary'
      let name=bird?shuttle:own?attack:defend
      if(bird&&own)name=act==='primary'?'高发':'短发'
      else if(bird&&act==='power')name=attackName
      const button=this.get('shots').querySelector<HTMLButtonElement>('[data-stroke="'+act+'"]')!
      // Without the ball R and J both call for a pass. Keep one visible
      // action until the teammate actually has the ball.
      button.hidden=bird?own&&act==='power':act==='short'&&!own
      if(button.hidden)continue
      const icon=bird?(act==='primary'?'up':act==='short'?'send':'down'):
        act==='primary'?'send':act==='power'?(own?'ball':'grab'):'up'
      const label=lift?'挑球，轻点小挑，按住蓄力，松开挥拍':name
      if(button.getAttribute('aria-label')!==label){
        button.innerHTML=touchFace(icon,name)
        button.setAttribute('aria-label',label)
      }
      button.classList.toggle('primary',bird?act==='primary':act==='power')
      const alias=bird&&!gamepad?'<i> / '+(act==='primary'?'空格 / 左键':act==='short'?'中键':'右键')+'</i>':''
      bar.push(key(gamepad?p:!bird&&act==='short'?'O':k)+alias+' '+(lift?'轻点小挑 · 长按高远':name==='射门'?'蓄力射门':name))
    }
    if(!bird)bar.push(key(gamepad?'RT':'Shift')+' 冲刺')
    fill(this.get('help'),bar.map(s=>'<span>'+s+'</span>').join(''))
  }
  // The room can buffer an early press. Only a resolved action without
  // a matching contact event is a miss, never a slow network response.
  private stroke(f:RoomFrame,me:RoomActor,active:boolean){
    if(!active)this.feedbackUntil=0
    else if(me.actionId!==this.actionId&&me.actionId!==undefined&&me.action){
      const contact=f.events.find(e=>e.id>this.eventId&&e.kind==='swing'&&e.actor===me.id)
      this.feedback=contact?'击中 · '+contact.text:'挥空'
      this.feedbackUntil=f.tick+24
    }
    this.actionId=me.actionId
    this.eventId=f.events?.at(-1)?.id??this.eventId
    return f.tick<this.feedbackUntil?this.feedback:''
  }
  draw(f:RoomFrame,g:LiveMatch,me:RoomActor,retry:boolean,gamepad:boolean){
    const watching=this.spectating,id=me.id
    const bird=g.sport==='badminton',over=g.phase==='over'
    const host=g.owner===id,coming=me.team===0?g.velocity[0]>0:g.velocity[0]<0
    const lost=f.missing?.find(k=>g.players.includes(k))
    this.paused=retry||!!lost
    if(over&&this.exiting)this.setExit(false)
    if(this.finished&&!over){this.waiting=false;this.help()}
    this.finished=over
    const match=this.get('match')
    match.classList.toggle('finished',over)
    match.classList.toggle('reconnecting',this.paused)
    match.classList.toggle('using-pad',gamepad)
    const active=bird&&!watching&&!this.paused
    const live=active&&g.phase==='live'
    const service=active&&g.phase==='ready'&&host
    const canLift=live||active&&g.phase==='ready'&&!host
    const feedback=bird?this.stroke(f,me,canLift||active&&g.phase==='point'):''
    const height=live?g.ball[1]-court[1]:0
    const strike=live&&coming&&(g.receiver===id||!!g.doubles&&g.hits>1)&&height>.22&&height<3.5&&
      (height<=2.72||g.velocity[1]<0)&&(me.team===0?1:-1)*(g.ball[0]-me.p[0])<=.52&&
      Math.hypot(g.ball[0]-me.p[0],g.ball[2]-me.p[2])<2.6
    const attack=strike?attackLabel(height):'扣杀'
    const serveKeys=gamepad?'A 高发 · X 短发':this.touch?'点高发或短发':'J 高发 · R 短发'
    let hint=g.hint
    if(retry)hint='正在恢复连接 · 保留原座位'
    else if(lost)hint='等'+(f.actors.find(a=>a.id===lost)?.name??'同伴')+'重新连上'
    else if(watching)hint='观战 · '+g.hint
    else if(g.phase==='point')hint=feedback==='挥空'?feedback+' · '+g.hint:g.hint
    else if(strike&&g.doubles&&g.receiver&&g.receiver!==id&&!this.controls.power)hint='队友接 · 可补位'
    else if(strike)hint=this.controls.power?'松开挥拍':(gamepad?'A 挑 · X 吊 · B ':this.touch?'挥拍 · 可':'J 挑 · R 吊 · K ')+attack
    else if(feedback)hint=feedback
    else if(bird&&g.phase==='ready')hint=host?'你发球 · '+serveKeys:me.team===g.serve?'队友发球':g.receiver===id?'准备接发球':'对方发球'
    else if(live&&this.touch&&!gamepad&&g.hits<=2&&g.receiver===id)hint='你接 · 轻点小挑，长按高远'
    else if(g.doubles&&g.phase==='live'&&g.receiver===id)hint='你接 · '+hint
    const side=(index:0|1)=>'<span class="wl-side team'+index+'">'+esc(teamName(f,g,index))+
      (!watching&&me.team===index?'<i>我</i>':'')+'</span>'
    const own=host&&!watching
    this.holding=bird?canLift:own&&!over&&!this.paused
    if(bird)this.controls.birdPhase=canLift?'rally':service?'serve':'stopped'
    this.bindings(bird,bird?service:own,gamepad,attack)
    const score=this.get('score')
    const strip=scoreLine(teamName(f,g,0),teamName(f,g,1),g.score,gameClock(g),!bird&&g.time<=30)
    const current=watching?'':String(me.team)
    if(score.dataset.side!==current)score.dataset.side=current
    fill(score,'<div class="ws-line">'+strip+'</div>')
    const counts=g.score.join('-')
    if(this.lastScore&&this.lastScore!==counts){
      const source=matchMedia('(prefers-reduced-motion: reduce)').matches
      if(!source)score.animate([{transform:'scale(1.055)',filter:'brightness(1.7)'},{transform:'none',filter:'none'}],{duration:440,easing:'ease-out'})
    }
    this.lastScore=counts
    const cue=this.get('cue')
    fill(cue,over&&!this.paused?'':esc(hint))
    cue.classList.toggle('strike',strike)
    cue.classList.toggle('miss',feedback==='挥空'&&!strike)
    const pitch=this.get<HTMLCanvasElement>('pitch')
    pitch.hidden=bird||watching||over
    if(!pitch.hidden)radar(pitch,f,me)
    const win=g.score[0]===g.score[1]?'平局':me.team===(g.score[0]>g.score[1]?0:1)?'拿下这一局':'惜败'
    fill(this.get('result'),over?
      '<small>'+pictogram(g.sport)+venues[g.sport].title+'</small><h3>'+(watching?'终场':win)+'</h3>'+
      '<div class="wl-final">'+side(0)+'<b>'+g.score.join(' – ')+'</b>'+side(1)+'</div>'+
      '<div class="wl-row">'+(watching?'':this.paused?'<span>等待重新连接</span>':this.waiting?'<span>等待同伴确认</span>':btn('again','再来一局','wl-primary'))+
      btn('quit','回到场边','wl-secondary')+'</div>':'')
  }
  update(now:number){
    this.get('help').hidden=this.spectating||this.finished||this.exiting||this.paused||now>this.showTipUntil
    const gauge=this.get('timing'),power=this.controls.power
    gauge.hidden=!power||!this.holding||this.exiting
    if(!gauge.hidden){
      const bird=this.get('match').dataset.sport==='badminton'
      const value=String(bird?Math.floor(power*100):Math.round(power*100))
      if(gauge.getAttribute('aria-valuenow')!==value){
        gauge.style.setProperty('--shot',value+'%')
        gauge.setAttribute('aria-valuenow',value)
        if(bird)gauge.setAttribute('aria-valuetext',liftLabel(power)+' · 松开挥拍')
      }
    }
  }
}

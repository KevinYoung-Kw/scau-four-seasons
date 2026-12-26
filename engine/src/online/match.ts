// SPDX-License-Identifier: MIT
import type {PadState} from '../app/gamepad'
import {esc,ico,timeLeft,touchFace} from '../ui/icons'
import {scoreLine} from '../ui/sportHud'
import {btn,fill,pictogram} from './labels'
import {radar} from './layout'
import type {MatchControls} from './input'
import type {RoomActor,RoomFrame,LiveMatch} from './types'
import {venues,court} from './venues'

const buttons=[
  ['primary','J','A','高远','传球','要球'],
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
    this.controls.reset()
    this.setExit(false)
    if(!on||!game)return
    const bird=game.sport==='badminton'
    this.get('match').dataset.sport=game.sport
    this.help()
    fill(this.get('shots'),buttons.slice(0,bird?3:4).map(([act])=>
      '<button type="button" data-stroke="'+act+'"></button>').join(''))
  }
  private bindings(bird:boolean,own:boolean,gamepad:boolean){
    const signature=String(bird)+own+gamepad
    if(this.actionKey===signature)return
    this.actionKey=signature
    const bar=[key(gamepad?'L':'WASD')+' 移动']
    for(const [act,k,p,shuttle,attack,defend] of buttons.slice(0,bird?3:4)){
      const name=bird?shuttle:own?attack:defend
      const button=this.get('shots').querySelector<HTMLButtonElement>('[data-stroke="'+act+'"]')!
      // Without the ball R and J both call for a pass. Keep one visible
      // action until the teammate actually has the ball.
      button.hidden=act==='short'&&!own&&!bird
      if(button.hidden)continue
      const icon=bird?(act==='primary'?'up':act==='short'?'send':'down'):
        act==='primary'?'send':act==='power'?(own?'ball':'grab'):'up'
      button.innerHTML=touchFace(icon,name)
      button.setAttribute('aria-label',name)
      button.classList.toggle('primary',bird?act==='primary':act==='power')
      bar.push(key(gamepad?p:!bird&&act==='short'?'O':k)+' '+(name==='射门'?'蓄力射门':name))
    }
    if(!bird)bar.push(key(gamepad?'RT':'Shift')+' 冲刺')
    fill(this.get('help'),bar.map(s=>'<span>'+s+'</span>').join(''))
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
    const strike=bird&&!watching&&g.phase==='live'&&coming&&g.receiver===id&&g.ball[1]-court[1]<3.5&&Math.abs(g.ball[0]-me.p[0])<2.8
    const serveKeys=gamepad?'A 或 X':this.touch?'高远或轻吊':'J 或 R'
    let hint=g.hint
    if(retry)hint='正在恢复连接 · 保留原座位'
    else if(lost)hint='等'+(f.actors.find(a=>a.id===lost)?.name??'同伴')+'重新连上'
    else if(watching)hint='观战 · '+g.hint
    else if(bird&&g.phase==='ready')hint=host?(this.touch&&!gamepad?'点':'按 ')+serveKeys+' 发球':me.team===g.serve?'队友发球':g.receiver===id?'准备接发球':'对方发球'
    else if(strike)hint='挥拍'+(gamepad?'　A / X / B':this.touch?'':'　J / R / K')
    else if(g.doubles&&g.phase==='live'&&g.receiver===id)hint='你接 · '+hint
    const side=(index:0|1)=>'<span class="wl-side team'+index+'">'+esc(teamName(f,g,index))+
      (!watching&&me.team===index?'<i>我</i>':'')+'</span>'
    const own=host&&!watching
    this.holding=own&&!bird&&!over&&!this.paused
    this.bindings(bird,own,gamepad)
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
    cue.classList.toggle('strike',strike&&!this.paused)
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
    gauge.hidden=!power||!this.holding
    if(!gauge.hidden){
      gauge.style.setProperty('--shot',Math.round(power*100)+'%')
      gauge.setAttribute('aria-valuenow',String(Math.round(power*100)))
    }
  }
}

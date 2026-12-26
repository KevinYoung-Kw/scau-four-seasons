// SPDX-License-Identifier: MIT
import type {FootballKeys} from '../app/footballKeys'
import {Vector3} from 'three'
import {localPoint} from '../content/pitch'
import {clamp,plane} from '../kernel/math'
import {HZ} from '../kernel/protocol'
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import {labels} from '../systems/football/setPieces'
import {duration,matchOverlay,matchTime,type Match} from '../systems/football/state'
import {esc} from './icons'
import {askForGame,put,scoreLine,whistle,type SportHud} from './sportHud'

const time=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
const watch=(hour:number)=>{
  const t=Math.floor(hour*60+.000001)%1440
  return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
}
function action(id:string,label:string,key:string){
  return '<button data-action="football:'+id+'">'+label+'<kbd>'+key+'</kbd></button>'
}
const setText=(e:HTMLElement,text:string)=>{if(e.textContent!==text)e.textContent=text}

/** Event beats are timed in simulation ticks. An off-screen ball keeps
 * just one direction cue, even with the optional help overlay turned off. */
export class FootballHud{
  private veil:HTMLElement
  private target:HTMLElement
  private signal:HTMLElement
  private edge:HTMLElement
  private power:HTMLElement
  private projection=new Vector3()
  private track?:string
  private entered=-Infinity
  private outside=true
  private lastEnded=-Infinity
  private active=false
  private practiceGoal=-Infinity
  private practiceSince=-Infinity
  private practicing=false
  constructor(private hud:SportHud,private w:World,private v:View,private keys:FootballKeys){
    const el=hud.el
    el.insertAdjacentHTML('beforeend','<div class="ws-target" hidden></div><div class="ws-ball" hidden><i></i><b></b></div><div class="ws-power" hidden><i></i></div>')
    const find=(selector:string)=>el.querySelector<HTMLElement>(selector)!
    this.target=find('.ws-target')
    this.edge=find('.ws-ball');this.signal=find('.ws-ball b');this.power=find('.ws-power')
    this.veil=document.createElement('div');this.veil.className='ws-fade';this.veil.hidden=true
    el.parentElement!.parentElement!.appendChild(this.veil)
  }
  goal(){this.practiceGoal=this.w.state.tick}
  // Use the same interpolated ball and camera as the frame on screen.
  // During a pass the previous camera can put the cue over the ball.
  project(aim?:[number,number,number]){
    if(aim&&!this.hud.el.hidden){
      const clip=this.projection.fromArray(aim).project(this.v.camera)
      this.target.hidden=Math.abs(clip.x)>1||Math.abs(clip.y)>1||Math.abs(clip.z)>1
      if(!this.target.hidden){
        this.target.style.left=(50+50*clip.x)+'%'
        this.target.style.top=(50-50*clip.y)+'%'
      }
    }else if(!this.target.hidden)this.target.hidden=true
    if(!this.track)return
    const {camera,bindings}=this.v,mesh=bindings.get(this.track)?.mesh
    const point=this.w.position(this.track),d=plane(this.w.actor.p,point)
    const v=mesh?.visible?this.projection.copy(mesh.position):this.projection.fromArray(point)
    v.applyMatrix4(camera.matrixWorldInverse)
    const behind=v.z>=-.01
    if(!behind)v.applyMatrix4(camera.projectionMatrix)
    const off=behind||Math.abs(v.x)>.94||Math.abs(v.y)>.91
    if(d<(off?2.2:10)||!off&&d<16){this.edge.hidden=true;return}
    this.edge.hidden=false
    this.edge.classList.toggle('outside',off)
    const x=behind?clamp(v.x/Math.max(.5,d),-.8,.8):v.x,y=behind?-1:v.y
    const scale=off?Math.max(1,Math.abs(x)/.86,Math.abs(y)/.62):1
    this.edge.style.left=50+50*x/scale+'%'
    this.edge.style.top=50-50*y/scale+'%'
    this.edge.style.setProperty('--bearing',(off?Math.atan2(y,-x*camera.aspect)+Math.PI/2:0)+'rad')
    setText(this.signal,off?Math.round(d)+' m':'')
  }
  suspend(){
    this.track=undefined
    this.target.hidden=this.edge.hidden=this.power.hidden=this.veil.hidden=true
    this.outside=true
    this.practicing=false
  }
  frame(hidden:boolean,pad=false,carrier?:number){
    const s=this.w.state,m=s.football,t=s.tick
    const opacity=m?matchOverlay(m,t):0
    this.veil.toggleAttribute('hidden',opacity<=0)
    if(opacity>0){
      this.veil.style.opacity=String(opacity)
      if(m?.phase==='gather'&&duration(m,t)>.28&&duration(m,t)<2.42){
        const span=this.w.football.current!.field.pitch.gatherMinutes
        const p=clamp((duration(m,t)-.56)/1.49),u=p*p*(3-2*p)
        // Do not reconstruct the animated lettering on every tick.
        if(!this.veil.firstElementChild)put(this.veil,'<div class="ws-skip"><time></time><i></i><span>过了一段时间……</span></div>')
        setText(this.veil.querySelector('time')!,watch(m.arrivalHour+u*span/60))
        this.veil.style.setProperty('--skip',String(u))
      }else put(this.veil,'')
    }
    const soccer=this.w.football.context(),match=!!m&&m.phase!=='invite'
    const shown=!!soccer&&(!hidden||!!m&&m.phase==='gather')
    if(this.active&&!m)this.lastEnded=t
    this.active=!!m
    if(!soccer?.zone)this.outside=true
    else if(this.outside){this.outside=false;this.entered=t}
    const status={playing:match,drill:!!m?.drill,listening:!!m&&['invite','gather','huddle','lineup','leave','result'].includes(m.phase)}
    this.track=undefined
    if(!shown||!soccer)return this.hud.frame(false,status)
    const f=this.w.football.current?.field??this.w.football.nearby()?.field
    const [home,away]=soccer.teams.map(esc)
    const phase=m?.phase,live=!!m&&!!m.players.length&&!['gather','leave','result','huddle','lineup'].includes(m.phase)
    this.power.hidden=!this.v.footballWind
    if(!this.power.hidden)this.power.style.setProperty('--power',String(clamp(this.v.footballWind+.22)))
    this.edge.hidden=true
    if(!this.practicing&&soccer.training)this.practiceSince=t
    this.practicing=soccer.training
    const classic=this.keys.classic,switched=t-this.keys.changed<4.5*HZ
    const map=classic?'<kbd>方向键</kbd> 移动　<kbd>S</kbd> 传球 / 要球　<kbd>W</kbd> 直塞　<kbd>A</kbd> 高传　<kbd>D</kbd> 射门　<kbd>E</kbd> 冲刺':
      '<kbd>WASD</kbd> 移动　<kbd>J</kbd> 传球 / 要球　<kbd>I</kbd> 直塞　<kbd>O</kbd> 高传　<kbd>K</kbd> 射门'
    const toggle=this.keys.pending?'　<kbd>↑</kbd> 经典键位':'　<kbd>T</kbd> 换键位'
    let message='',hint='',score=''
    if(m&&f){
      const age=duration(m,t),spec=f.pitch
      if(phase==='result'){
        const [l,r]=m.score,title=l===r?'握手言和':(l>r?home:away)+'获胜'
        const stat=(nums:number[],label:string)=>'<div><b>'+nums[0]+'</b><small>'+label+'</small><b>'+nums[1]+'</b></div>'
        message='<div class="ws-results"><small>'+(m.end==='golden'?'金球决胜':'全场结束')+'</small><strong>'+title+'</strong>'+
          '<div class="ws-result-score">'+home+'<em>'+l+'  ∶  '+r+'</em>'+away+'</div>'+stat(m.shots,'射门')+
          stat(m.passes,'传球')+stat(m.saves,'扑救')+action('leave','回到球场',pad?'↓':'X')+'</div>'
      }else if(live){
        const seconds=matchTime(f,m)
        score=m.drill?'<span>'+labels[m.drill]+'<i>练习</i></span><strong>'+m.score[0]+'</strong><small>进球</small><strong>'+m.shots[0]+'</strong><small>射门</small>':
          scoreLine(soccer.teams[0],soccer.teams[1],m.score,(m.extra?'<i>金球</i>':'')+time(seconds),seconds<=20)
        const side=m.serve?away:home
        if(m.drill&&(phase==='goal'||phase==='out')){
          const result=phase==='goal'?'进了':m.last?.kind==='save'?'被扑出':'没打进'
          message=whistle(result)
        }else if(phase==='goal'){
          const own=m.scorer==='player'?m.serve===0:m.players.some(r=>r.id===m.scorer&&r.team===m.serve)
          const who=m.scorer==='player'?'你':m.scorer?this.w.targetName(m.scorer):''
          message=whistle(own?'乌龙球':who?who+'进球了':'进球了',soccer.teams[m.serve?0:1])
        }else if(phase==='out'){
          message=whistle(labels[m.restart],soccer.teams[m.serve?1:0])
        }else if(phase==='play'){
          if(!m.set)this.track=soccer.ball
          if(m.extra&&m.elapsed<HZ*2)message=whistle('金球决胜')
          if(m.set&&!m.set.run&&!this.v.footballWind){
            const take=m.server==='player',shot='<kbd>'+(classic?'D':'K')+'</kbd>',pass='<kbd>'+(classic?'S':'J')+'</kbd>'
            const aimed=m.drill||m.restart==='penalty'||m.restart==='free-kick'
            const instruction=pad?(aimed?'<kbd>左摇杆</kbd> 选角　按住 <kbd>B</kbd> 蓄力，松开射门'+(m.drill?'　<kbd>←</kbd> 重摆　<kbd>→</kbd> 换练习':''):
              '<kbd>A</kbd> 传球　左摇杆选队友'):aimed?(this.v.compact?'摇杆选角 · 按住蓄力，松开射门':
              shot+' 蓄力　<kbd>'+(classic?'← →':'A D')+'</kbd> 选角度　松开射门'+(m.drill?'　<kbd>'+(m.drill==='penalty'?'3':'2')+'</kbd> 换练习':'')):
              (this.v.compact?'按传球开出':pass+' 传球　方向选队友'+(m.restart==='kickoff'?toggle:''))
            hint=take?labels[m.restart]+'　'+instruction:side+' · '+labels[m.restart]
          }else if(m.drill||m.set)hint=''
          else if(m.called!==undefined&&t-m.called<55)hint='已要球'
          else if(pad)hint=(carrier===1?'<kbd>LT</kbd> 跟防　<kbd>B</kbd> 近身抢断':
            '<kbd>A</kbd> '+(carrier===0?'要球':'短传')+'　<kbd>Y</kbd> 直塞　<kbd>X</kbd> 高传　<kbd>B</kbd> 蓄力射门')+
            '　<kbd>RT</kbd> 冲刺　<kbd>LB</kbd> 看球　<kbd>↓</kbd> 离场'
          else if(!this.v.compact&&(switched||age<7&&m.elapsed<HZ*7))hint=map+toggle
          else if(!this.v.compact&&age<10&&m.elapsed<HZ*10)hint='<kbd>Q</kbd> 看球　按住 '+(classic?'D':'K')+' 蓄力，按左或右选角度，松开射门'
        }
      }
    }else if(t-this.practiceGoal<HZ*1.7)message=whistle('好球')
    else if(soccer.available||soccer.carrying){
      const desktop=pad||!this.v.compact
      if(pad&&soccer.training){
        hint='<kbd>B</kbd> 蓄力射门　<kbd>A</kbd> 短传　<kbd>RT</kbd> 冲刺　'+
          (soccer.zone?'<kbd>←</kbd> 回球　<kbd>→</kbd> 点球　':'')+
          (soccer.canAsk?'<kbd>RB</kbd> 约球　':'')+'<kbd>↓</kbd> 结束'
      }else if(soccer.canAsk&&desktop){
        hint=askForGame(soccer.host?this.w.targetName(soccer.host):'队长',pad?'Y':classic?'F':'E')
      }else if(!soccer.training&&desktop&&(soccer.carrying||soccer.distance<1.82)){
        hint='<kbd>'+(pad?'←':'1')+'</kbd> 踢足球'+(soccer.carrying?'':'　<kbd>'+(pad?'↓':'G')+'</kbd> 抱起')
        if(soccer.zone&&!soccer.carrying&&soccer.host&&t-this.entered<7*HZ)
          hint+='　找门边的'+esc(this.w.targetName(soccer.host))+'约球'
      }else if(soccer.training&&desktop&&(switched||t-this.practiceSince<9*HZ)){
        hint=switched?map+toggle:'<kbd>'+(classic?'方向键':this.keys.pending?'方向键 / WASD':'WASD')+'</kbd> 带球　<kbd>'+(classic?'D':'K')+'</kbd> 蓄力射门　'+
          (soccer.zone?'<kbd>B</kbd> 回球　<kbd>2</kbd> 点球　<kbd>3</kbd> 任意球　':'')+'<kbd>X</kbd> 结束'+toggle
      }
      if(soccer.distance>6&&soccer.distance<84&&(soccer.training||t-this.entered<8*HZ))this.track=soccer.ball
    }
    this.hud.frame(true,{...status,score,message,hint,exit:m?.drill?{action:'football:leave',label:'练习',key:pad?'↓':'X'}:undefined})
  }
  radar(canvas:HTMLCanvasElement,m:Match){
    const w=this.w,f=w.football.current!.field,{length,width}=f.pitch
    const W=360,H=214
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
    const p=canvas.getContext('2d')!
    const x=(z:number)=>clamp(W/2-z*(W-34)/length,9,W-9),y=(u:number)=>clamp(H/2+u*(H-26)/width,8,H-8)
    p.clearRect(0,0,W,H)
    p.fillStyle='#082d2cc2';p.fillRect(0,0,W,H)
    p.strokeStyle='#f7f6e37d';p.lineWidth=2.2
    p.strokeRect(17,13,W-34,H-26)
    p.beginPath();p.moveTo(W/2,13);p.lineTo(W/2,H-13);p.stroke()
    p.beginPath();p.arc(W/2,H/2,25,0,Math.PI*2);p.stroke()
    for(const i of [-1,1]){
      p.strokeRect(x(i*length/2),H/2-53,i*46,106)
      p.strokeRect(x(i*length/2),H/2-21,i*15,42)
    }
    p.lineWidth=2.4;p.strokeStyle='#041819bd'
    for(const r of m.players){
      p.fillStyle=r.team?'#ff8553':'#4ee4bd'
      p.beginPath();p.arc(x(r.p[2]),y(r.p[0]),6.5,0,Math.PI*2);p.fill();p.stroke()
    }
    const at=localPoint(f,w.actor.p),b=localPoint(f,w.position(f.pitch.ball))
    p.save();p.translate(x(at[2]),y(at[0]));p.rotate((f.yaw??0)-w.actor.yaw)
    p.fillStyle='#fff';p.beginPath();p.moveTo(14,0);p.lineTo(-10,-9);p.lineTo(-5,0);p.lineTo(-10,9);p.closePath();p.fill();p.stroke();p.restore()
    p.beginPath();p.fillStyle='#ffe88e';p.arc(x(b[2]),y(b[0]),5.5,0,Math.PI*2);p.fill();p.stroke()
  }
}

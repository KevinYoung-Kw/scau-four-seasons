import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import {clamp,look,plane,wave} from '../kernel/math'
import {walkStick} from '../systems/pace'
import {AutoDrive} from '../systems/autodrive'
import {PadReader,connectedPads,neutral,type PadState} from './gamepad'
import {drivingStick} from './drivingStick'
import {crouchDepth} from '../systems/stance'
import {screenDelta} from './display'
import {FootballKeys,footballActions,type BallAction} from './footballKeys'
import {MouseLook} from './mouseLook'
import {FlightLook} from './flightLook'
import {releaseInputs} from '../systems/actor'
import {rest, type Motion} from '../kernel/protocol'

const walkKey=(code:string)=>/^Key[WASD]$|^Arrow(Left|Right|Up|Down)$/.test(code)
type ShotSource='key'|'mouse'|'touch'|'pad'

export class Controls{
  keys=new Set<string>()
  active=true
  // The handset owns actions and the cursor. Only local travel and an
  // intentional turn may still reach the world while it is open.
  phoneWalk=false
  editing=false
  joystick={x:0,y:0}
  braking=false
  stroke=0
  sensitivity=1
  private readonly reader=new PadReader()
  private pad=neutral
  private padShot?:{key:'b'|'x'|'rt';item:World['actor']['held']}
  private padHold?:World['actor']['dribble']
  usingPad=false
  replying=()=>false
  onRoomPad?:(state:PadState)=>boolean
  onRoomPadEnd?:()=>void
  onRoomRide?:()=>boolean
  onPadMenu?:(state:PadState,dt:number)=>void
  onPadStart?:()=>void
  onPadEnd?:()=>void
  private get thumb(){
    return this.pad.moving&&!this.view.phoneLens?this.pad.left:this.joystick
  }
  private heldTime=0
  private shotSource?:ShotSource
  private shooting=false
  readonly footballKeys=new FootballKeys()
  private shotKey?:string
  private releasedAim?:{thumb:{x:number;y:number};until:number}
  /** Touch hardware can deliver the two releases in either order. Stop
   * locomotion immediately, preserving aim only for this charged shot. */
  releaseStick(){
    if(this.shooting&&this.shotSource==='touch')this.releasedAim={thumb:this.joystick,until:this.heldTime+.11}
    this.joystick={x:0,y:0}
  }
  private alignBall=0
  private passBuffer?:{until:number;op:BallAction;power?:number;field:string;heading?:number;corner?:number;pad:boolean}
  private last:Motion=rest()
  private safeStop=false
  readonly driver=new AutoDrive()
  destination=():string|null|undefined=>this.w.actor.destination
  toggleDrive(){
    if(this.driver.active){
      this.driver.cancel();this.safeStop=true;return '已结束自动驾驶'
    }
    const err=this.driver.start(this.w,this.destination())
    if(err)return err
    this.safeStop=false
    return '自动驾驶 · 转向或刹车即可接管'
  }
  onMovementKey?:(code:string)=>boolean
  motionSample(){
    const {x,y}=this.thumb,dx=this.dx,dy=this.dy
    this.dx=this.dy=0
    return {x,y,dx,dy,zoom:this.view.zoom,run:this.running||!this.strolling||this.pad.down('a')}
  }
  private drag:number|null=null
  private shot:number|null=null
  private lines=new Map<string,'left'|'right'>()
  private relay?:{start:number;hand:'left'|'right'}
  private sight=new Set<string>()
  lineAim?:import('../content/schema').Vec
  private lastX=0
  private lastY=0
  private dx=0
  private dy=0
  private running=false
  // This is an input preference, never a speed multiplier in the simulation.
  // Recorded movement, analogue sticks and vehicles keep their original units.
  private strolling=true
  private lookTime=0
  private flightLook=new FlightLook()
  readonly mouse:MouseLook
  get pointerLock(){return this.mouse.locked}
  onAction:(id:string)=>void=()=>{}
  onReply?:(code:string,repeat:boolean)=>boolean
  constructor(private w:World,private view:View){
    try{this.footballKeys=new FootballKeys(localStorage.getItem('wushan.controls.football'))}catch{}
    try{this.strolling=localStorage.getItem('wushan.controls.pace')!=='jog'}catch{}
    const canvas=view.renderer.domElement
    const otherInput=()=>this.padHints(false)
    window.addEventListener('pointerdown',otherInput,true)
    window.addEventListener('keydown',e=>{if(!e.repeat)otherInput()},true)
    window.addEventListener('pointermove',e=>{if(Math.abs(e.movementX)+Math.abs(e.movementY)>2)otherInput()})
    window.addEventListener('gamepaddisconnected',e=>{
      if(this.reader.disconnect(e.gamepad.index))this.losePad()
    })
    const pointer=(x:number,y:number,mobile=false)=>this.turnBy(x,y,mobile)
    this.mouse=new MouseLook(canvas,pointer,()=>this.releaseMouse())
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){this.driver.cancel();this.mouse.end();this.reset()}
    })
    canvas.addEventListener('pointerdown',e=>{
      if(!this.active)return
      if(view.phoneLens){
        if(this.drag===null){
          this.drag=e.pointerId;this.lastX=e.clientX;this.lastY=e.clientY
          canvas.setPointerCapture(e.pointerId)
        }
        return
      }
      if(e.pointerType==='mouse'){
        if(e.button===0||e.button===2&&w.state.appearance?.reel)this.mouse.enter()
        if(e.button===2&&!this.onPitch())this.lineDown('mouse')
        if(e.button===0&&!w.actor.held&&!this.onPitch()&&!this.footballReady())this.leftWrist()
      }
      if(e.pointerType==='mouse'&&e.button===0&&(w.actor.held||w.state.badminton||this.footballReady())){
        this.shot=e.pointerId;this.beginShot('mouse')
      }else if(this.drag===null){
        this.drag=e.pointerId;this.lastX=e.clientX;this.lastY=e.clientY
      }
      if(e.pointerType!=='mouse'||!this.mouse.engaged)canvas.setPointerCapture(e.pointerId)
    })
    // Only the first button of a mouse dispatches pointerdown, and
    // pointerup can wait for the last button of a chord.
    canvas.addEventListener('mousedown',e=>{
      if(view.phoneLens)return
      if(w.actor.device&&e.button===0&&e.buttons&2){this.beginShot();return}
      if(e.button===2&&!this.onPitch())this.lineDown('mouse')
      if(e.button===0&&e.buttons&2&&!w.actor.held&&!this.onPitch())this.leftWrist()
    })
    window.addEventListener('mouseup',e=>{
      if(e.button===0)this.lineUp('mouse-left')
      if(e.button===2)this.lineUp('mouse')
    })
    canvas.addEventListener('lostpointercapture',e=>{if(e.pointerType==='mouse'&&!(e.buttons&2))this.lineUp('mouse')})
    document.addEventListener('pointermove',e=>{
      if(!this.active)return
      if(this.mouse.follow(e))return
      if(e.pointerType==='mouse'&&(this.lines.has('key')||this.sight.has('key'))&&this.drag===null&&e.target===canvas){
        pointer(e.movementX,e.movementY);return
      }
      if(this.drag===e.pointerId||this.shot===e.pointerId){
        if(this.drag===e.pointerId)pointer(e.clientX-this.lastX,e.clientY-this.lastY,e.pointerType!=='mouse')
        else pointer(e.movementX,e.movementY)
        this.lastX=e.clientX;this.lastY=e.clientY
      }
    })
    const end=(e:PointerEvent)=>{
      if(e.pointerType==='mouse'){
        if(!(e.buttons&2)||e.type==='pointercancel')this.lineUp('mouse')
        if(!(e.buttons&1)||e.type==='pointercancel')this.lineUp('mouse-left')
      }
      if(e.pointerId===this.drag)this.drag=null
      if(e.pointerId===this.shot){this.shot=null;this.endShot(e.type==='pointercancel','mouse')}
    }
    document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end)
    canvas.addEventListener('contextmenu',e=>e.preventDefault())
    canvas.addEventListener('wheel',e=>{
      if(!this.active)return
      e.preventDefault()
      if(view.phoneLens){
        if(e.deltaY)this.onAction(e.deltaY<0?'photo-zoom:2':'photo-zoom:1')
        return
      }
      const d=w.actor.device
      if(d?.kind==='camera'){
        const prior=w.state.devices?.[d.id]?.zoom??1
        w.request({type:'zoom',value:clamp(prior-Math.sign(e.deltaY)*.25,1,4)})
      }else if(w.actor.held&&e.shiftKey)this.rotate(Math.sign(e.deltaY)*Math.PI/12)
      else view.zoom=clamp(view.zoom+e.deltaY*.004,1.7,8.4)
    },{passive:false})
    window.addEventListener('blur',()=>{this.driver.cancel();this.mouse.end();this.reset()})
    window.addEventListener('keydown',e=>{
      if(this.editing||e.defaultPrevented)return
      if(e.target instanceof HTMLElement&&e.code!=='Escape'&&
        (e.target.matches('input,textarea,select')||e.target.isContentEditable))return
      if(view.phoneLens&&!e.metaKey&&!e.altKey&&!e.ctrlKey&&!e.isComposing){
        e.preventDefault()
        if(e.repeat)return
        if(walkKey(e.code))this.keys.add(e.code)
        else if(['Space','Enter','NumpadEnter'].includes(e.code))this.onAction('shoot')
        else if(e.code==='KeyC')this.onAction('camera')
        else if(e.code==='Escape'||e.code==='KeyP')this.onAction(e.code==='KeyP'?'phone':'end-photo')
        else if(e.code==='Digit1'||e.code==='Digit2')this.onAction('photo-zoom:'+e.code.slice(-1))
        return
      }
      // Let the visible conversation own its shortcuts, including new
      // activities. A reply must not also move the camera or start a kick.
      if(this.active&&!e.metaKey&&!e.altKey&&!e.ctrlKey&&!e.isComposing&&
          this.onReply?.(e.code,e.repeat)){
        e.preventDefault()
        return
      }
      if(this.active&&!e.repeat&&(e.code==='ControlLeft'||e.code==='ControlRight')&&!e.metaKey&&!e.altKey){
        this.onAction('crouch');return
      }
      if(e.metaKey||e.altKey||e.ctrlKey||e.isComposing)return
      // Quitting a solo drill must work during the run-up, on the
      // result beat and while pointer lock still owns the mouse.
      if(this.active&&w.state.football?.drill&&(e.code==='KeyX'||e.code==='Escape')){
        if(!e.repeat)this.onAction('football:leave')
        e.preventDefault();return
      }
      if(e.code==='Escape'&&this.active&&this.mouse.engaged){
        this.mouse.toggle();e.preventDefault();return
      }
      if(e.code==='Tab'&&this.active){
        e.preventDefault()
        if(!e.repeat)this.onAction(e.shiftKey?'skin:previous':'skin:next')
        return
      }
      if(e.code==='Escape'||e.code==='KeyP'||e.code==='KeyM'||e.code==='KeyH'){
        if(!e.repeat)this.onAction(e.code==='Escape'?'escape':e.code==='KeyM'?'map':e.code==='KeyH'?'help':'phone')
        e.preventDefault();return
      }
      if(!this.active){
        if(this.phoneWalk&&walkKey(e.code)){
          e.preventDefault()
          if(!e.repeat)this.keys.add(e.code)
        }
        return
      }
      if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault()
      if(e.repeat)return
      const phase=w.state.football?.phase
      if(phase&&phase!=='play'&&phase!=='goal'&&phase!=='out'){
        if(phase==='result'&&['Enter','NumpadEnter','KeyX'].includes(e.code))this.onAction('football:leave')
        else if(e.code==='KeyX')this.onAction('cancel')
        e.preventDefault()
        return
      }
      if(/^Key[WASD]$/.test(e.code)&&!this.onPitch())this.mouse.movementKey()
      this.keys.add(e.code)
      if(this.onMovementKey?.(e.code)){e.preventDefault();return}
      this.footballKeys.begin(this.onPitch(),this.keys)
      if(e.code==='KeyT'&&w.actor.riding&&w.state.collection){
        this.onAction('toggleTow');e.preventDefault();return
      }
      if(this.onPitch()&&e.code==='KeyT'){this.switchFootballKeys();e.preventDefault();return}
      if(this.onPitch()&&(phase==='play'||!phase)){
        const action=this.footballKeys.press(e.code,w.state.tick)
        if(action){
          if(action==='shoot'){
            if(w.football.context()?.challenge)this.onAction('football:challenge')
            else if(!this.shooting){this.beginShot('key');if(this.shotSource==='key')this.shotKey=e.code}
          }else this.soccer(action)
          e.preventDefault();return
        }
        if(this.footballKeys.classic&&e.code==='KeyE')return
      }
      switch(e.code){
        case 'Digit2':case 'Numpad2':case 'Digit3':case 'Numpad3':
          if(w.state.training||w.state.football?.drill)this.onAction(e.code.endsWith('2')?'football:penalty':'football:free-kick')
          break
        case 'Digit1':case 'Numpad1':{
          const court=w.courtPartner
          if(court)this.onAction('badminton:'+court.id)
          else if(!w.state.badminton)this.soccer('practice')
          break
        }
        case 'KeyJ':case 'KeyK':
          if(w.state.badminton||w.actor.racket)this.swing(e.code==='KeyJ'?'clear':'smash')
          break
        case 'KeyE':this.interact();break
        case 'KeyF':this.alternate();break
        case 'KeyI':if(!this.onPitch())this.onAction('autodrive');break
        case 'KeyO':if(!this.onPitch())this.onAction('cinema');break
        case 'KeyC':this.onAction('camera');break
        case 'KeyN':this.onAction('crouch');break
        case 'KeyT':
          if(!w.actor.riding&&!w.actor.transition&&!w.actor.water?.swimming){
            this.strolling=!this.strolling
            const pace=this.strolling?'walk':'jog'
            try{localStorage.setItem('wushan.controls.pace',pace)}catch{}
            this.onAction('pace:'+pace)
          }
          break
        case 'KeyB':if(this.soccer('reset'))break;this.onAction(w.state.badminton||w.actor.racket?'smash':w.actor.riding?'bell':'serve');break
        case 'KeyR':if(this.soccer('through'))break;this.onAction(w.actor.device?'device-alt':w.state.badminton||w.actor.racket?'net-drop':'rotate');break
        case 'KeyY':if(w.actor.riding&&w.state.collection?.train.length)this.onAction('unhook');else if(w.actor.device)this.onAction('device-swap');break
        case 'KeyQ':
          if(this.soccer('find'))break
          if(w.actor.water?.swimming)break
          if(w.actor.held&&!w.actor.device)this.onAction('reverse')
          else this.lineDown('key')
          break
        case 'KeyG':this.onAction(w.actor.held?'drop':'lift');break
        case 'KeyV':this.onAction('sound');break
        case 'KeyL':this.onAction('lock');break
        case 'KeyX':this.onAction('cancel');break
        case 'KeyU':this.onAction('hud');break
        case 'KeyZ':this.onAction('minimap');e.preventDefault();break
        case 'F3':this.onAction('inspect');e.preventDefault();break
        case 'Space':
          if(w.actor.tether&&!w.actor.grounded)this.transfer()
          else if(!w.actor.riding&&!w.actor.water?.submerged)this.onAction('jump')
          break
        case 'NumpadEnter':case 'Enter':
          if(this.onPitch()&&w.football.context()?.canAsk)this.soccer('play')
          else if(w.state.social?.intro)this.onAction('use')
          else if(!this.shooting){this.beginShot('key');if(this.shotSource==='key')this.shotKey=e.code}
          e.preventDefault();break
      }
    })
    window.addEventListener('keyup',e=>{
      if(this.editing)return
      this.keys.delete(e.code)
      if(e.code==='KeyQ')this.lineUp('key')
      if(e.code===this.shotKey){this.endShot(false,'key');this.shotKey=undefined}
    })
  }
  private interact(){
    const w=this.w,floor=w.floorTransfer
    if(w.guestFleet?.seat&&this.onRoomRide?.())return
    if(floor){this.onAction('travel:'+floor.id);return}
    const court=w.courtPartner
    if(court)this.onAction('badminton:'+court.id)
    else if(!this.soccer('use'))this.onAction('use')
  }
  private alternate(){
    if(this.onRoomRide?.())return
    const w=this.w
    const cart=!w.actor.held&&!w.actor.riding&&!w.actor.transition&&!w.actor.seated?w.focus():undefined
    const seat=w.seatChoice()?.seat
    if(!seat&&!cart?.ride&&!w.panelFocus()&&this.soccer('play'))return
    this.onAction(w.society.dialogue?.other?'other':w.panelFocus()?'panel':
      cart?.ride?.cart?'cart-seat:'+cart.id:seat?.entry&&!w.actor.tether?'passenger:'+seat.slot:'use')
  }
  // A court alone never claims the controls. A shooting challenge stays
  // active between shots, unless the player picks up a different item.
  get padSport(){
    const w=this.w,a=w.actor,s=w.state
    if(a.riding||this.w.guestFleet?.seat||a.transition||a.loading||a.seated||a.water?.swimming||a.device)return
    if(this.onPitch())return 'football'
    if(s.badminton||a.racket)return 'badminton'
    const ball=a.held||(s.challenge&&w.challenge?.item)
    if(a.dribble||ball&&w.defs.get(ball)?.tags?.includes('basketball'))return 'basketball'
  }
  get ballCarrier(){
    const m=this.w.state.football
    return m?.owner&&!m.set?m.players.find(r=>r.id===m.owner)?.team:undefined
  }
  private chargePad(key:'b'|'x'|'rt'){
    if(this.shooting||this.view.holding)return
    this.beginShot('pad')
    if(this.shooting||this.view.holding)this.padShot={key,item:this.w.actor.held}
  }
  private releasePadHold(){
    const d=this.padHold
    if(d&&d===this.w.actor.dribble&&!this.w.actor.loading)this.w.request({type:'dribble',mode:'auto'})
    this.padHold=undefined
  }
  private footballPad(p:PadState){
    const s=this.w.state
    if(p.hit('down')){this.passBuffer=undefined;this.onAction('football:leave');return}
    if(s.training||s.football?.drill){
      if(p.hit('left')){this.soccer('reset');return}
      if(p.hit('right')){this.onAction(s.football?.drill==='penalty'?'football:free-kick':'football:penalty');return}
      if(p.hit('rb')&&s.training){this.soccer('play');return}
    }
    if(p.hit('lb'))this.soccer('find')
    const c=this.w.football.context()
    if(!c?.available||!c.play&&!c.training||this.shooting)return
    const actions=footballActions(c)
    if(actions==='watch')return
    if(this.ballCarrier===1){
      if(p.hit('b')&&c.challenge)this.onAction('football:challenge')
      return
    }
    if(p.hit('b')){if(this.footballReady())this.chargePad('b');return}
    if(actions!=='all')return
    if(p.hit('a')&&this.ballCarrier===0){this.onAction('football:call');return}
    const op=p.hit('a')?'pass':p.hit('x')?'loft':p.hit('y')?'through':undefined
    if(op)this.kick(op,undefined,true)
  }
  private basketballPad(p:PadState,previous:PadState){
    const a=this.w.actor,d=a.dribble
    if(p.hit('b')){if(!this.view.holding)this.onAction('cancel');return}
    if(p.hit('down')&&a.held){this.onAction('drop');return}
    if(p.hit('y')){this.onAction('use');return}
    if(!a.held){
      if(p.hit('a')||p.hit('left'))this.onAction('serve')
      return
    }
    if(p.hit('x'))this.chargePad('x')
    if(!d)return
    if(p.hit('lt')&&d.mode==='auto'){
      this.padHold=d
      this.w.request({type:'dribble',mode:'hold'})
    }
    if(!this.view.holding&&this.crossing(p)&&!this.crossing(previous)){
      const side=p.right.x<0?-1:1
      this.w.request({type:'dribble',mode:p.down('lt')?'hold':'auto',side})
    }
  }
  private crossing(p:PadState){return Math.abs(p.right.x)>.78&&Math.abs(p.right.y)<.45}
  private padHints(active:boolean){
    if(this.usingPad===active)return
    this.usingPad=active
    if(active)this.onPadStart?.()
    else {this.onRoomPadEnd?.();this.onPadEnd?.()}
  }
  // A second device may still be holding the same wrist, aiming or
  // charging a shot. Only release the actions this pad owns.
  private releasePad(){
    if(this.padShot)this.endShot(true,'pad')
    if(this.passBuffer?.pad)this.passBuffer=undefined
    this.releasePadHold()
    this.lineUp('pad-left');this.lineUp('pad')
    this.pad=neutral;this.view.lookBehind=false
  }
  private losePad(){
    if(this.w.actor.riding&&(this.usingPad||this.pad.used)){
      this.driver.cancel();this.safeStop=true
    }
    this.releasePad()
    this.padHints(false)
  }
  private photoPad(p:PadState){
    if(p.hit('b')||p.hit('up')||p.hit('y')){
      this.reader.reset()
      this.onAction(p.hit('b')?'end-photo':p.hit('up')?'phone':'photo-roll')
    }else if(p.hit('a')||p.hit('rt'))this.onAction('shoot')
    else if(p.hit('view')||p.hit('x'))this.onAction('camera')
    else if(p.hit('lb')||p.hit('rb'))this.onAction('photo-zoom:'+(p.hit('lb')?'1':'2'))
    // Use only the lens in photo mode, including when seated in a car.
    if(p.looking&&this.view.phoneLens)this.pad=p
  }
  // Poll outside the physics loop. Button edges are consumed once, while
  // movement, pedal pressure and look rates persist over fixed steps.
  pollPad(dt:number){
    if(document.hidden||!document.hasFocus()){
      this.reader.reset()
      if(this.pad.used||this.usingPad||this.passBuffer?.pad)this.losePad()
      return
    }
    const p=this.reader.read(connectedPads())
    if(this.reader.lost){this.losePad();return}
    const previous=this.pad
    if(!p.used&&!previous.used&&!this.usingPad&&!this.passBuffer?.pad)return
    const focus=document.activeElement as HTMLElement|null
    if(focus?.matches('input,textarea,select')||focus?.isContentEditable){
      if(previous.used)this.releasePad()
      if(!this.active&&!this.editing&&p.hit('b')){
        focus.blur();this.padHints(true)
      }
      if(p.used)this.reader.reset()
      return
    }
    if(p.engaged||p.directionHit)this.padHints(true)
    if(this.usingPad&&this.onRoomPad?.(p)){
      if(previous.used)this.releasePad()
      return
    }
    if(!this.active||this.editing){
      if(previous.used)this.releasePad()
      if(this.usingPad)this.onPadMenu?.(p,dt)
      return
    }
    if(this.replying()){
      if(previous.used||this.passBuffer?.pad)this.releasePad()
      if(p.hit('a')||p.hit('b')){
        this.reader.reset()
        if(!this.onReply?.(p.hit('a')?'Enter':'KeyX',false)&&p.hit('b'))this.onAction('cancel')
      }else if(p.directionHit)this.onReply?.(p.directionHit,false)
      return
    }
    if(!p.used&&!previous.used)return
    if(this.view.phoneLens){
      this.pad=neutral;this.view.lookBehind=false
      this.photoPad(p)
      return
    }
    this.pad=p
    const a=this.w.actor,s=this.w.state
    const sport=this.padSport,shot=this.padShot
    this.view.lookBehind=!sport&&p.down('rs')
    if(this.padHold&&(!p.down('lt')||sport!=='basketball'||this.padHold!==a.dribble))this.releasePadHold()
    if(shot){
      const changed=shot.item!==a.held||sport!==(shot.key==='b'?'football':shot.key==='x'?'basketball':undefined)
      const cancel=changed||p.hit('menu')||p.hit('up')||
        (shot.key==='b'?this.ballCarrier===1||p.hit('left')||p.hit('right')||p.hit('down'):
          p.hit('b')||p.hit('down')||p.hit('y'))
      if(shot.key==='b'&&previous.moving&&!p.moving)this.releasedAim={thumb:previous.left,until:this.heldTime+.11}
      if(cancel||!p.down(shot.key))this.endShot(cancel,'pad')
      if(cancel&&p.hit('b')&&shot.key!=='b')return
    }
    if(previous.down('lt')&&!p.down('lt'))this.lineUp('pad-left')
    if(previous.down('rt')&&!p.down('rt'))this.lineUp('pad')
    if(!p.used)return
    if(p.hit('menu')){this.onAction('map');return}
    if(p.hit('up')){this.onAction('phone');return}
    if(p.hit('view')){this.onAction('camera');return}
    if(sport==='football'){this.footballPad(p);return}
    if(sport==='basketball'){this.basketballPad(p,previous);return}
    if(sport==='badminton'){
      if(p.hit('down'))this.onAction(s.badminton?'cancel':'drop')
      else if(p.hit('right')&&!s.badminton&&this.w.courtPartner)this.interact()
      else if(p.hit('x'))this.swing('smash')
      else if(p.hit('b'))this.swing('drop')
      else if(p.hit('y')||p.hit('a'))this.swing('clear')
      else if(p.hit('rb'))this.onAction('jump')
      return
    }
    if(p.hit('b')){this.onAction('cancel');return}
    if(p.hit('y')){this.interact();return}
    if(a.riding){
      if(p.hit('ls'))this.onAction('bell')
      if(p.hit('right'))this.onAction('autodrive')
      if(p.hit('left'))this.onAction('cinema')
      return
    }
    if(a.transition||a.seated)return
    if(p.hit('right'))this.alternate()
    if(p.hit('down'))this.onAction(a.held?'drop':'lift')
    if(p.hit('left')&&!this.soccer('practice')&&this.w.challenge?.item)this.onAction('serve')
    if(p.hit('ls')&&!a.water?.swimming)this.onAction('crouch')
    if(p.hit('x')){
      if(a.tether&&!a.grounded)this.transfer()
      else if(!a.water?.swimming)this.onAction('jump')
    }
    if(p.hit('lb')&&a.held)this.onAction(a.device?'device-swap':'reverse')
    if(p.hit('rb')&&a.held)this.onAction(a.device?'device-alt':'rotate')
    if(p.hit('lt'))this.lineDown('pad-left','left')
    if(p.hit('rt')){
      if(a.held||a.device)this.chargePad('rt')
      else this.lineDown('pad')
    }
  }
  private leftWrist(){
    // Q is the one-button relay. Two physical mouse buttons (or thumbs)
    // address the wrists independently; no click-duration guessing.
    if(this.lines.has('key')&&!this.lines.has('mouse'))this.transfer()
    else this.lineDown('mouse-left','left')
  }
  lineDown(source:string,hand:'left'|'right'='right'){
    const a=this.w.actor,s=this.w.state
    if(this.active&&a.device){
      if(!this.sight.size)this.w.request({type:'aim',raised:true})
      this.sight.add(source)
      return
    }
    if(!this.active||!s.appearance?.reel||a.held||a.seated||a.riding||a.transition||a.righting||a.water?.swimming||s.badminton)return
    if(this.lines.has(source))return
    this.syncRelay()
    // During a one-button relay the control that initiated it owns the
    // receiving wrist. The opposite button can still add the free one.
    for(const [button,bound] of this.lines){
      const original=button.endsWith('-left')?'left':'right'
      if(original===hand){this.lines.set(source,bound);return}
    }
    if([...this.lines.values()].includes(hand))hand=hand==='left'?'right':'left'
    const aim=this.lineAim&&(a.flight||a.tether)?this.lineAim:undefined
    this.w.request({type:'tether',op:'cast',hand,...(aim?{aim}:{})})
    this.lines.set(source,hand)
  }
  private syncRelay(){
    const t=this.w.actor.tether,relay=this.relay
    if(!relay||t?.next)return
    if(t&&t.start>relay.start&&t.hand!==relay.hand)
      for(const [key,side] of this.lines)if(side===relay.hand)this.lines.set(key,t.hand??'right')
    if(!t||t.start!==relay.start||this.w.state.tick>t.start)this.relay=undefined
  }
  transfer(){
    if(!this.active)return
    const t=this.w.actor.tether
    if(t?.other){
      this.w.request({type:'tether',op:'release'})
      this.lines.clear()
    }else if(this.lines.size||t){
      if(t&&!t.next)this.relay={start:t.start,hand:t.hand??'right'}
      this.w.request({type:'tether',op:'transfer',...(this.lineAim?{aim:this.lineAim}:{})})
    }
  }
  lineUp(source:string){
    if(this.sight.delete(source)&&!this.sight.size&&this.w.actor.device)this.w.request({type:'aim',raised:false})
    if(this.w.actor.tether?.start!==this.relay?.start)this.syncRelay()
    const hand=this.lines.get(source)
    if(!hand)return
    this.lines.delete(source)
    if([...this.lines.values()].includes(hand))return
    const dual=this.w.actor.tether?.other
    this.w.request({type:'tether',op:'release',...(dual||this.lines.size?{hand}:{})})
  }
  // Handing the cursor back must not brake a moving vehicle or clear WASD.
  // A hidden page or a lost window focus still releases every input.
  private releaseMouse(){
    this.lineUp('mouse')
    this.lineUp('mouse-left')
    if(this.shot!==null)this.endShot(true,'mouse')
    this.shot=this.drag=null
    this.dx=this.dy=0
  }
  lock(){this.mouse.toggle()}
  reset(keepWalk=false){
    this.releasePadHold()
    this.reader.reset();this.pad=neutral;this.padShot=undefined;this.shotSource=undefined;this.view.lookBehind=false
    if(keepWalk){
      for(const code of this.keys)if(!walkKey(code))this.keys.delete(code)
    }else this.keys.clear()
    // Opening a menu before the first physics step must cancel a queued cast too.
    if(this.lines.size&&!this.w.actor.tether)this.w.request({type:'tether',op:'release'})
    this.lines.clear();this.sight.clear();this.relay=undefined
    this.lineAim=undefined
    this.flightLook.reset()
    this.braking=false;this.running=false;this.stroke=0
    this.drag=null;this.shot=null;this.dx=0;this.dy=0
    this.releasedAim=undefined
    if(!keepWalk)this.joystick={x:0,y:0}
    this.view.holding=false;this.heldTime=0
    this.shooting=false;this.view.footballWind=0;this.alignBall=0;this.passBuffer=undefined;this.shotKey=undefined
    for(const cmd of releaseInputs(this.w.state)){
      // A walk → phone → walk hand-off should not interrupt stride or
      // insert a synthetic stop into the command recording.
      if(keepWalk&&cmd.type==='move'&&!cmd.brake)continue
      this.w.request(cmd)
      if(cmd.type==='move'){
        this.last={...rest(),...cmd}
        this.safeStop=!!cmd.brake
      }
    }
  }
  rotate(radians:number){if(this.w.actor.held)this.w.request({type:'turn',radians})}
  swing(shot:'clear'|'drop'|'smash'){
    if(this.w.state.badminton?.entry)return
    const lateral=Number(this.keys.has('KeyD'))-Number(this.keys.has('KeyA'))+this.thumb.x
    const yaw=this.w.state.badminton?this.w.actor.yaw+Math.PI/2:0
    this.w.request({type:'swing',shot,aim:clamp(lateral-Math.sin(yaw)*3,-1,1)})
  }
  private onPitch(){
    const s=this.w.state
    return !!s.training||!!s.football&&s.football.phase!=='invite'
  }
  switchFootballKeys(){
    if(!this.onPitch())return
    const next=this.footballKeys.swap(this.w.state.tick)
    for(const code of this.keys)if(walkKey(code)||code==='KeyE')this.keys.delete(code)
    this.passBuffer=undefined;this.endShot(true)
    try{localStorage.setItem('wushan.controls.football',next)}catch{}
  }
  private footballReady(){
    const c=this.w.football.context()
    return c?.available&&(c.play&&footballActions(c)!=='watch'||c.training&&c.phase==='practice'&&c.distance<2.9)
  }
  private aimFor(op:BallAction){
    const thumb=op==='shoot'&&this.releasedAim&&this.releasedAim.until>=this.heldTime&&
      !this.thumb.x&&!this.thumb.y?this.releasedAim.thumb:this.thumb
    const keys=this.footballKeys.axes(this.keys)
    return op==='shoot'&&!this.shotKey&&!thumb.x&&!thumb.y&&!keys.x&&!keys.y?{}:
      this.footballKeys.aim(this.keys,thumb,this.w.actor.yaw,op)
  }
  private get shotPower(){return clamp(.26+this.heldTime*1.25)}
  practiceAim(){
    if(this.shooting&&this.w.state.football?.drill)return this.w.football.practiceAim(this.shotPower,this.aimFor('shoot'))
  }
  /** Buffer an early press for less than a stride. Seeing a pass
   * coming should be enough to play a first-time shot or a one-two. */
  private kick(op:BallAction,power?:number,pad=false){
    const c=this.w.football.context()
    if(!c?.available||!c.play&&!c.training)return
    const aim=this.aimFor(op)
    this.passBuffer=undefined
    if(c.kick)this.w.request({type:'football',op,power,...aim})
    else if(c.distance<6)this.passBuffer={until:this.w.state.tick+24,op,power,field:c.field,pad,...aim}
  }
  soccer(intent:string){
    const c=this.w.football.context()
    if(!c)return false
    if(intent==='practice'){
      if(c.phase!=='practice'||!c.training&&!c.carrying&&(!c.available||c.distance>1.82))return false
      this.onAction('football:practice');return true
    }
    if(intent==='play'||intent==='use'&&(c.phase==='invite'||c.canAsk)){
      if(!c.zone||c.phase==='practice'&&!c.canAsk)return false
      if(c.phase==='invite'||c.phase==='practice')this.onAction('football:'+(c.phase==='invite'?'start':'invite'))
      return true
    }
    if(intent==='find'){
      if(!c.available||!c.play&&!c.zone)return false
      this.alignBall=.58;return true
    }
    if(intent==='reset'){
      if(!c.zone||c.phase!=='practice'&&!c.drill)return false
      this.onAction('football:reset');return true
    }
    if(c.phase!=='practice'&&!c.play)return true
    if(!c.available||!c.play&&(!c.training||!c.kick))return false
    if(intent==='through'||intent==='use'||intent==='loft'||intent==='pass'){
      if(footballActions(c)!=='all')return true
      if(c.challenge)this.onAction('football:challenge')
      else if(c.play&&!c.kick&&c.distance>2.5)this.onAction('football:call')
      else this.kick(intent==='use'?'pass':intent)
      return true
    }
    return false
  }
  beginShot(source:ShotSource='touch'){
    if(this.shooting||this.view.holding)return
    if(this.active&&this.w.actor.device){this.w.request({type:'activate'});return}
    if(this.active&&(this.w.state.badminton||this.w.actor.racket)){this.swing('clear');return}
    if(this.active&&!this.shooting&&this.footballReady()){
      this.shotSource=source;this.releasedAim=undefined;this.heldTime=0;this.shooting=true;return
    }
    if(!this.active||!this.w.actor.held||this.view.holding)return
    this.shotSource=source;this.view.holding=true;this.heldTime=0
  }
  endShot(cancel=false,source?:ShotSource){
    if(source&&source!==this.shotSource)return
    const pad=this.shotSource==='pad'
    this.shotSource=undefined
    this.padShot=undefined
    if(this.shooting){
      if(!cancel)this.kick('shoot',this.shotPower,pad)
      this.releasedAim=undefined;this.shooting=false;this.view.footballWind=0;this.shotKey=undefined
    }
    if(this.view.holding&&this.w.actor.held){
      if(cancel)this.w.request({type:'charge',value:0})
      else this.w.request({type:'throw',charge:this.w.actor.charge,assist:this.view.assist})
    }
    this.view.holding=false;this.heldTime=0;this.shotKey=undefined
  }
  private turnBy(dx:number,dy:number,touch:boolean){
    const d=screenDelta(dx,dy)
    this.dx+=d.x*(touch?.0063:.00345)*this.sensitivity
    this.dy+=d.y*(touch?.0038:.0026)*this.sensitivity
    this.lookTime=1.25
  }
  phoneLook(dx:number,dy:number,touch:boolean){
    if(this.phoneWalk)this.turnBy(dx,dy,touch)
  }
  tick(dt:number){
    if(!this.active&&!this.phoneWalk)return
    const a=this.w.actor
    if(this.relay&&this.w.actor.tether?.start!==this.relay.start)this.syncRelay()
    this.lookTime-=dt
    const down=(s:string)=>this.keys.has(s)?1:0
    const field=this.active&&this.onPitch()
    this.footballKeys.begin(field,this.keys)
    const {x:lateral,y:ahead,run}=this.footballKeys.axes(this.keys)
    const pad=this.view.phoneLens?neutral:this.pad,sport=pad.used?this.padSport:undefined
    const contain=sport==='football'&&pad.down('lt')
    if(this.pad.looking&&!pad.down('rs')&&!(sport==='basketball'&&a.dribble&&!this.view.holding&&this.crossing(pad))){
      const {x,y}=this.pad.right
      const rate=dt*this.sensitivity*(.35+.65*Math.hypot(x,y))
      this.dx+=x*3.15*rate;this.dy+=y*2.05*rate
      this.lookTime=1.25
    }
    const force=!!(run||down('ShiftLeft')||down('ShiftRight')||this.running||pad.down(sport?'rt':'a'))
    // Leave the outer sprint band for the sprint button. Touch retains its full range.
    const thumb=pad.moving&&!force&&!a.riding&&!a.water?.swimming&&!a.tether&&!a.flight
      ?{x:pad.left.x*.80,y:pad.left.y*.80}:this.thumb
    const analogue=!force&&!lateral&&!ahead&&!a.riding&&!a.transition&&!a.water?.swimming&&!a.tether&&!a.flight
    const quiet=(v:number)=>Math.abs(v)<.095?0:v
    const sx=analogue?thumb.x:quiet(thumb.x),sy=analogue?thumb.y:quiet(thumb.y)
    let x=clamp(lateral+sx,-1,1)
    let y=clamp(ahead-sy,-1,1)
    if(a.riding){
      const drive=drivingStick(this.joystick.x,-this.joystick.y)
      x=clamp(lateral+drive.right+pad.left.x,-1,1)
      y=clamp(ahead+drive.forward+pad.rt-pad.lt,-1,1)
    }
    const reach=a.riding?Math.hypot(this.joystick.x,this.joystick.y):Math.hypot(sx,sy)
    let sprint=force||reach>.89
    if(this.safeStop&&(x||y||!a.riding&&a.transition?.kind!=='mount'||a.riding&&Math.abs(this.w.state.vehicles[a.riding].speed)<.02))this.safeStop=false
    const manualBrake=this.braking||!!(a.riding&&(down('Space')||pad.down('rb')))
    let brake=this.safeStop||manualBrake
    if(this.driver.active){
      const auto=this.driver.sample(this.w,this.destination(),!!(x||y||manualBrake))
      if(auto){
        x=auto.right;y=auto.forward;brake=auto.brake;sprint=false
        this.safeStop=!this.driver.active&&brake
      }
    }
    if(!this.phoneWalk&&!a.riding&&!a.water?.swimming&&!a.transition&&!a.tether&&!a.flight&&!reach&&this.strolling&&!this.w.state.football?.players.length&&!this.w.state.training&&!sprint){
      const half=.5/Math.max(1,Math.hypot(x,y))
      x*=half;y*=half
    }
    if(this.phoneWalk){
      // Half-stick is the default on-foot walking pace. Even a full
      // deflection, a held Shift or a prior jog preference cannot sprint.
      if(analogue&&reach){
        const rate=walkStick(x,y,crouchDepth(a))
        x=rate.x;y=rate.y
      }
      const length=Math.hypot(x,y)
      const speed=(lateral||ahead) ? .5 : .5*clamp((reach-.085)/.915)
      const scale=length?speed/length:0
      x*=scale;y*=scale;sprint=false
    }else if(analogue&&reach){
      const rate=walkStick(x,y,crouchDepth(a))
      x=rate.x;y=rate.y;sprint=rate.sprint
    }else if(!a.riding&&reach>0&&reach<.89){x=clamp(x*1.24,-1,1);y=clamp(y*1.24,-1,1)}
    if(contain){
      sprint=false
      const scale=Math.min(1,(pad.down('rt')?.88:.48)/(Math.hypot(x,y)||1))
      x*=scale;y*=scale
      if(this.ballCarrier===1)this.alignBall=dt
    }
    const phase=this.w.state.football?.phase
    if(this.w.state.football?.set||phase==='gather'||phase==='ready'||phase==='huddle'||phase==='lineup'||phase==='leave')x=y=0
    const vertical=a.water?.swimming?clamp(this.stroke+down('Space')-down('KeyQ')+Number(pad.down('x'))-Number(pad.down('ls')),-1,1):0
    const travel=!this.view.first&&!a.held&&!a.riding&&!a.transition&&!a.seated&&!a.water?.swimming
    const orient=contain||this.w.state.badminton?'view':travel&&(x||y||this.last.orient==='travel'&&a.facing?.course)?'travel':undefined
    const changed=this.last.orient!==orient||this.last.forward!==y||this.last.right!==x||this.last.sprint!==sprint||
      this.last.brake!==brake||(this.last.vertical??0)!==vertical
    const resume=(y||x||brake||vertical)&&!a.transition&&(a.motion.forward!==y||a.motion.right!==x||
      a.motion.brake!==brake||(a.motion.vertical??0)!==vertical)
    if(changed||resume){
      this.last={forward:y,right:x,sprint,brake,...(vertical?{vertical}:{}),...(orient?{orient}:{})}
      this.w.request({type:'move',...this.last})
    }
    const flying=!a.grounded&&(a.flight||a.tether)
    // A keyboard player can bank the camera without a mouse. A deliberate
    // look or a thumb drag takes priority over the linked turn.
    const turn=this.footballKeys.classic?0:down('ArrowRight')-down('ArrowLeft')
    const bank=flying&&!turn&&this.lookTime<=0&&this.drag===null?x:0
    const dx=dt*(turn*(flying?2.87:2.2)+bank*1.72)
    const dy=this.footballKeys.classic?0:(down('ArrowDown')-down('ArrowUp'))*dt*1.38
    let yaw=a.yaw-this.dx-dx
    if(this.alignBall>0){
      if(dx||dy||this.dx||this.dy)this.alignBall=0
      const c=this.w.football.context()
      if(c&&this.alignBall>0){
        const ball=this.w.position(c.ball),d=plane(a.p,ball),turn=wave(look(a.p,ball)-a.yaw)
        if(d>.55)yaw+=turn*(1-Math.exp(-dt*11))
        const pitch=d<2?-.27:clamp(Math.atan2(ball[1]-a.p[1]-1.7,d),-.28,.13)
        this.dy+=(a.pitch-pitch)*(1-Math.exp(-dt*10))
      }
      this.alignBall=Math.max(0,this.alignBall-dt)
    }
    const rideId=a.riding??this.w.guestFleet?.seat?.id
    if(rideId&&!a.transition&&this.lookTime<0&&this.drag===null&&!dx&&!this.dx&&!this.dy){
      const v=this.w.state.vehicles[rideId]
      if(Math.abs(v.speed)>.5)yaw+=Math.atan2(Math.sin(v.yaw-yaw),Math.cos(v.yaw-yaw))*(1-Math.exp(-dt*4.4))
    }
    const follow=this.phoneWalk?0:this.flightLook.pitchDelta(dt,a.pitch,a.v[1],!!a.tether,!!a.flight,a.grounded,
      !!(this.dx||this.dy||dy||turn||this.lines.size||this.drag!==null),
      !this.view.first&&!this.view.reducedMotion&&!this.view.orbit&&!rideId&&!a.seated&&!a.transition&&!a.water?.swimming)
    if(yaw!==a.yaw||this.dy||dy||follow){
      this.w.request({type:'look',yaw,pitch:a.pitch-this.dy-dy+follow})
      this.dx=0;this.dy=0
    }
    if(this.passBuffer){
      const c=this.w.football.context(),b=this.passBuffer
      if(!c||!c.available||c.field!==b.field||this.w.state.tick>b.until||!c.play&&c.phase!=='practice')this.passBuffer=undefined
      else if(c.kick){
        this.passBuffer=undefined
        const {op,power,heading,corner}=b
        this.w.request({type:'football',op,power,heading,corner})
      }
    }
    if(this.shooting){
      this.heldTime+=dt
      if(!this.footballReady())this.endShot(true)
      else this.view.footballWind=clamp(this.heldTime*1.25+.04)
    }
    if(!a.held)this.view.holding=false
    if(this.view.holding){
      this.heldTime+=dt
      const raw=(this.heldTime/1.13)%2,value=raw>1?2-raw:raw
      this.w.request({type:'charge',value})
    }
  }
}

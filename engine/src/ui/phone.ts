import {albumTab,developPrint,footprintPage,type AlbumTab} from './footprints'
import type {StampNotice} from './stampNotice'
import type {StampMoments} from './stampMoments'
import type {Milestones} from '../systems/milestones'
import {homeCourt} from '../systems/badmintonVenue'
import {screenPoint,screenBox,orientationLabel} from '../app/display'
import {measureText} from './attempt'
import {Gear} from './gear'
import {appTile as tile,loadMarks,projectPage,mark} from './appMarks'
import type {RouteTracker} from './navigation'
import {taskPage,taskShortcut,updateDistances} from './tasks'
import {Gallery} from './gallery'
import {ShuttlePage,shuttleId} from './shuttle'
import {homeWallpaper,paintPapers,wallpapers as wallPage} from './homeWallpaper'
import type {GameMarket} from '../app/market'
import {marketPage,marketAction,shortcuts,appRows} from './market'
import {paintHandset} from './handsetDisplay'
import {HandsetTouch} from '../view/handsetTouch'
import {Garage} from './garage'
import {FleetList} from './fleetList'
import {row,pill,tag} from './controls'
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import type {AudioBus} from '../app/sound'
import {manifest,mapId} from '../app/assets'
import {btn,ico,clock,distance,esc,type Icon} from './icons'
import {dist} from '../kernel/math'
import type {Save} from '../kernel/protocol'
import {Studio,studioPage} from './studio'
import {screenLift,stepHandset} from './handset'
import {weatherIcon,skyPage,weatherName} from './weather'

export type Page='market'|'footprints'|'github'|'shuttle'|'wallpapers'|'album'|'powers'|'library'|'missions'|'gear'|'weather'|'addon'|'home'|'garage'|'seats'|'rides'|'activities'|'settings'|'help'|'saves'|'worlds'|'closet'|'models'
const pages:Record<Page,string>={market:'应用市场',footprints:'五山足迹',shuttle:'紫荆小巴',wallpapers:'壁纸',album:'相册',powers:'能力装备',library:'应用',github:'GitHub',missions:'任务',gear:'超市',weather:'季节与天气',addon:'我的应用',home:'五山',garage:'紫荆出行',seats:'选择座位',rides:'全部车辆',activities:'场地活动',settings:'偏好设置',help:'操作指南',saves:'我的进度',worlds:'选择世界',closet:'衣柜',models:'人物模型'}
const cap=(v:string)=>'<h3>'+esc(v)+'</h3>'
export type LocalSave={at:number;place:string;save:Save}
export class Phone{
  stamps?:Milestones
  stampNotice?:StampNotice
  moments?:StampMoments
  private stampIndex?:number
  private stampScroll=0
  get stampOpen(){return this.stampIndex!==undefined}
  private filter:AlbumTab='all'
  private stampRevision=-1
  school=false
  autoDriving=()=>false
  padActive=()=>false
  page:Page|null=null
  recovery?:{input:Save;vehicle:string;withDriver:boolean;failed?:boolean}
  application=''
  readonly gallery:Gallery
  readonly studio:Studio
  private kit?:Gear
  private fleet:Garage
  private station:ShuttlePage
  private shuttleSeats=false
  private directory:FleetList
  private fromList=false
  automatic=true
  guided=false
  minimap=true
  slot:string
  private readonly reduced=matchMedia('(prefers-reduced-motion: reduce)')
  onMotion?:()=>void
  onSwipeHome?:()=>void
  onSwipeBack?:()=>void
  private previous:HTMLElement|null=null
  private panel:HTMLElement
  private origin?:string
  private readonly taps=new HandsetTouch()
  private repaint?:number
  private pendingDisplay=false
  private inFlight?:HandsetTouch['current']
  private waitingGlass?:HTMLCanvasElement
  get displayPending(){return this.pendingDisplay}
  private retainGlass(){
    const f=this.taps.current
    if(!this.pendingDisplay||!f||f.phase>=.47||this.inFlight===f)return
    // A second press is about to replace the first page in the DOM.
    // Retain one small, already reachable page for the finger in flight.
    if(!this.waitingGlass){
      const c=this.waitingGlass=document.createElement('canvas')
      c.width=224;c.height=480
    }
    paintHandset(this.waitingGlass,this.panel)
    this.inFlight=f
  }
  private syncDisplay(){
    window.clearTimeout(this.repaint)
    // A button can navigate immediately. Keep the old page in the
    // hand until the finger reaches it. Beyond the active touch only
    // the newest queued page survives a fast sequence.
    this.pendingDisplay=this.taps.beforeContact
    if(this.page&&!this.pendingDisplay)this.view.player.display.paint(canvas=>paintHandset(canvas,this.panel))
  }
  get open(){return !!this.page}
  constructor(readonly w:World,readonly view:View,readonly sound:AudioBus,readonly root:HTMLElement,private tracker:RouteTracker){
    this.gallery=new Gallery(view.album)
    this.studio=new Studio(view)
    this.fleet=new Garage(w,view)
    this.station=new ShuttlePage(w)
    this.directory=new FleetList(w,view)
    this.slot='wushan.save.'+mapId
    this.panel=root.querySelector('#handset')!
    loadMarks(this.panel,()=>this.syncDisplay())
    // offsetLeft is local to the untransformed phone overlay. A hand
    // animation or a virtual landscape rotation must not swing the camera.
    const measureDock=new ResizeObserver(()=>{
      if(this.panel.offsetWidth)this.view.handsetEdge=this.panel.offsetLeft
    })
    measureDock.observe(root);measureDock.observe(this.panel)
    // While dragging a 3D preview, let the large panel respond at once.
    // Refresh the phone in the hand once the drag or list update settles.
    const settle=()=>{
      if(!this.page)return
      window.clearTimeout(this.repaint)
      this.repaint=window.setTimeout(()=>this.syncDisplay(),110)
    }
    const point=(event:MouseEvent)=>{
      const a=this.w.actor
      if(!this.open||this.reduced.matches||this.view.handset<1||a.held||a.riding||a.transition||a.tether||a.water?.swimming||
        this.w.state.badminton||this.w.state.appearance?.model==='custom'&&!this.view.wardrobe.cast?.find(this.w.state.appearance.asset)||!a.grounded&&!a.seated||
        !(event.target instanceof Element))return
      const b=event.target.closest<HTMLElement>('button:not([disabled]),a[href],input[type="search"],canvas[tabindex="0"]')
      if(!b||b.dataset.action==='dismiss')return
      const r=screenBox(this.panel)
      if(r.width<=0||r.height<=0)return
      const at=event.type==='click'?screenBox(b):null
      const {x,y}=at?{x:at.left+at.width*.5,y:at.top+at.height*.5}:screenPoint(event)
      if(b.classList.contains('app-tile'))this.origin=((x-r.left)/r.width*100)+'% '+((y-r.top)/r.height*100)+'%'
      this.retainGlass()
      this.taps.point((x-r.left)/r.width,(y-r.top)/r.height)
      this.onMotion?.()
    }
    this.panel.addEventListener('pointerdown',e=>{if((e.isPrimary||e.pointerType==='touch')&&e.button===0)point(e)},true)
    this.panel.addEventListener('click',e=>{if(!e.detail)point(e)},true)
    // The bottom strip is a real home gesture. A tap remains useful with
    // keyboard/switch access; a swipe always goes all the way home.
    let nav:{x:number;y:number;pointer:number}|undefined
    this.panel.addEventListener('pointerdown',e=>{
      if(nav||(!e.isPrimary&&e.pointerType!=='touch')||e.button!==0||!(e.target instanceof Element)||!e.target.closest('.phone-foot'))return
      nav={...screenPoint(e),pointer:e.pointerId}
      ;(e.target.closest('.phone-foot') as HTMLElement).setPointerCapture(e.pointerId)
    })
    this.panel.addEventListener('pointercancel',e=>{if(nav?.pointer===e.pointerId)nav=undefined})
    this.panel.addEventListener('pointerup',e=>{
      if(!nav||e.pointerId!==nav.pointer)return
      const start=nav,end=screenPoint(e)
      nav=undefined
      if(!this.open||start.y-end.y<26||Math.abs(start.x-end.x)>start.y-end.y)return
      if(this.onSwipeHome)this.onSwipeHome()
      else if(this.page==='home')this.close()
      else this.show('home')
    })
    // The leading 13 px are an edge gesture. A diagonal list scroll or
    // a drag on the model/carousel must stay with the corresponding app.
    let edge:{x:number;y:number;pointer:number}|undefined
    this.panel.addEventListener('pointerdown',e=>{
      if(e.button||this.page==='home'||edge||!(e.target instanceof Element)||
        e.target.closest('canvas,button,a,input,.swatches,.phone-foot'))return
      const pos=screenPoint(e)
      if(pos.x-screenBox(this.panel).left>13)return
      edge={...pos,pointer:e.pointerId}
      this.panel.setPointerCapture(e.pointerId)
    })
    this.panel.addEventListener('pointercancel',e=>{if(edge?.pointer===e.pointerId)edge=undefined})
    this.panel.addEventListener('pointerup',e=>{
      if(!edge||e.pointerId!==edge.pointer)return
      const start=edge,end=screenPoint(e)
      edge=undefined
      if(this.open&&end.x-start.x>42&&Math.abs(end.y-start.y)*1.6<end.x-start.x)
        this.onSwipeBack?.()
    })
    this.panel.addEventListener('previewpaint',settle)
    this.panel.addEventListener('fleetpaint',settle)
    root.addEventListener('keydown',e=>{
      if(e.code!=='Tab'||!this.open)return
      const options=[...this.panel.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),canvas[tabindex="0"]')]
      if(!options.length)return
      const at=options.indexOf(document.activeElement as HTMLButtonElement)
      if(at<0||at===0&&e.shiftKey||!e.shiftKey&&at===options.length-1){
        e.preventDefault();options[e.shiftKey?options.length-1:0].focus()
      }
    })
  }
  saved():LocalSave|null{
    try{return JSON.parse(localStorage.getItem(this.slot)||'null')}catch{return null}
  }
  private stack:Page[]=[]
  get backPage(){return this.stack.at(-1)??'home'}
  show(page:Page,choice?:string){
    if(page==='footprints'){
      this.stampIndex=undefined;this.stampScroll=0
      this.stamps?.refresh()
      this.filter=albumTab(choice??'all')
    }
    if(page!=='saves')this.recovery=undefined
    const last=this.page,starting=!last
    if(page==='market'&&last!==page&&this.store){
      if(choice==='local'){
        this.store.tab='installed'
        this.store.confirm=this.store.error=this.store.statusText=''
      }else this.store.visit()
    }
    if(page==='home'||starting)this.stack=[]
    else if(page!==last&&last!=='home'&&last&&!(page==='shuttle'&&this.shuttleSeats)&&!['garage','rides','seats'].includes(page)){
      if(page===this.stack.at(-1))this.stack.pop()
      else this.stack=[...this.stack.filter(p=>p!==page),last].slice(-5)
    }
    if(starting){
      this.previous=document.activeElement as HTMLElement
      this.root.hidden=false;this.root.classList.remove('stowing')
      document.body.classList.add('modal')
    }
    if(page==='addon'&&choice){this.application=choice;choice=undefined}
    this.gallery.dispose();this.kit?.dispose();this.fleet.dispose();this.directory.dispose()
    if(page==='shuttle'){
      this.fleet.open(shuttleId,false)
      if(last!=='seats'||!this.shuttleSeats)this.station.open()
    }
    this.shuttleSeats=page==='seats'&&last==='shuttle'
    if(page==='seats'&&choice)this.fleet.open(choice,!this.shuttleSeats)
    if(page==='garage'){
      if(last==='shuttle'&&this.backPage==='garage')this.stack.pop()
      this.fromList=(this.page==='rides'&&!!choice)||((this.page==='garage'||this.page==='seats')&&this.fromList)
      this.fleet.open(choice??(this.page==='rides'?this.fleet.current:undefined))
    }
    if(page!=='garage'&&(page!=='rides'||this.page!=='garage'))this.directory.reset()
    this.page=page;this.view.phone=true
    const w=this.w
    const header='<div class="device-line" aria-hidden="true"><time>'+clock(w.state.hour)+'</time><i></i>'+
      '<span><svg viewBox="0 0 54 16"><path d="M1 13v-2h2v2zM5 13V9h2v4zM9 13V6h2v7zM13 13V3h2v10z" fill="currentColor" stroke="none"/>'+
      '<path d="M19 6q6-5 12 0m-10 3q4-4 8 0m-6 2q2-2 4 0" stroke-width="1.9" /><circle cx="25" cy="13" r=".9"/>'+
      '<rect x="34" y="4" width="17" height="9" rx="2"/><path d="M53 7v3"/><rect x="36" y="6" width="12" height="5" rx=".75" fill="currentColor"/></svg></span></div>'+
      '<div class="phone-head">'+(page==='home'?'':(page==='rides'||page==='seats'?btn('phone-back','less',this.shuttleSeats?'返回紫荆小巴':'返回紫荆出行'):page==='garage'&&this.fromList?
        btn('phone-back','less','返回车辆列表'):page==='footprints'?btn('phone-back','less','返回'):btn(this.backPage==='home'?'home':'phone-back','less',this.backPage==='home'?'返回手机主页':'返回'+pages[this.backPage]))+'<b>'+pages[page]+'</b>')+
      '</div>'
    this.sampled=w.state.tick-12;this.lastWeather=''
    if(page==='home'||page==='missions')this.tracker.missions(true)
    const html=this[page]()
    this.panel.innerHTML='<i class="side-keys" aria-hidden="true"></i><div class="handset-glass">'+header+
      '<div class="phone-body">'+html+'</div><button aria-label="'+(page==='home'?'收起手机':'返回')+'" data-action="phone-back" class="phone-foot"><i></i></button></div>'+
      '<button type="button" class="phone-sleep" data-action="dismiss" aria-label="侧键收起手机" aria-keyshortcuts="P Escape"></button>'
    this.panel.dataset.page=page
    const pageBody=this.panel.querySelector<HTMLElement>('.phone-body')!
    if(last&&page!==last&&!this.reduced.matches){
      const returning=page==='home'
      const from=this.origin
      const start=returning?'translateY(-3px) scale(1.025)':from?'scale(.82)':'translateX(12px)'
      const node=returning?this.panel.querySelector('.springboard')??pageBody:pageBody
      pageBody.style.transformOrigin=from??'50% 50%'
      node.animate([{opacity:.35,transform:start},{opacity:1,transform:'none'}],
        {duration:returning?185:240,easing:'cubic-bezier(.19,.77,.22,1)'})
    }
    this.origin=undefined
    if(page==='home'){
      const wall=document.createElement('canvas')
      wall.className='device-wall';wall.width=684;wall.height=1390
      wall.setAttribute('aria-hidden','true')
      this.panel.querySelector('.handset-glass')!.prepend(wall)
      homeWallpaper(wall,()=>{if(this.page==='home'&&this.panel.contains(wall))this.syncDisplay()})
    }
    if(page==='missions'){
      this.lastPage=html
      updateDistances(this.panel,this.tracker)
    }
    if(page==='footprints'||page==='home')developPrint(this.panel,()=>this.syncDisplay())
    if(page==='gear')this.kit?.mount(this.panel)
    if(page==='garage'||page==='shuttle')this.fleet.mount(this.panel,()=>this.sound.click())
    if(page==='album')this.gallery.mount(this.panel)
    if(page==='wallpapers')paintPapers(this.panel)
    if(page==='rides')this.directory.mount(this.panel,this.fleet.current)
    if(page==='models'||page==='closet'||page==='powers')this.studio.mount(this.panel,page)
    else if(this.studio.mode)this.studio.dispose()
    this.syncDisplay()
    if(starting){this.syncLift();this.onMotion?.()}
    if(!this.root.inert)this.panel.focus({preventScroll:true})
  }
  close(){
    if(!this.page)return
    window.clearTimeout(this.repaint)
    this.taps.cancel()
    this.inFlight=undefined
    if(this.pendingDisplay)this.syncDisplay()
    this.studio.dispose();this.gallery.dispose();this.kit?.dispose();this.fleet.dispose();this.directory.dispose();this.directory.reset()
    this.recovery=undefined
    this.page=null;this.view.phone=false
    this.root.classList.add('stowing')
    document.body.classList.remove('modal')
    if(this.previous?.isConnected)this.previous.focus({preventScroll:true})
    this.syncLift();this.onMotion?.()
  }
  get moving(){return this.view.handset!==(this.open?1:0)}
  get animating(){return this.moving||!!this.taps.current}
  advance(dt:number){
    if(this.page)this.live()
    if(this.taps.current){
      this.taps.advance(dt,this.reduced.matches)
      this.view.handsetTap=this.taps.current
      if(this.inFlight&&(this.inFlight!==this.taps.current||this.inFlight.phase>=.47)){
        const page=this.waitingGlass
        if(page&&this.inFlight===this.taps.current&&this.taps.beforeContact)
          this.view.player.display.paint(c=>c.getContext('2d')!.drawImage(page,0,0,c.width,c.height))
        this.inFlight=undefined
      }
      if(this.pendingDisplay&&!this.taps.beforeContact)this.syncDisplay()
    }
    if(!this.moving)return
    this.view.handset=stepHandset(this.view.handset,dt,this.open,this.reduced.matches)
    this.sound.handset(this.view.handset)
    this.syncLift()
  }
  private syncLift(){
    const t=screenLift(this.view.handset),root=this.root
    if(!this.open&&t===0){
      if(!root.hidden){root.hidden=true;this.panel.replaceChildren()}
      return
    }
    const disabled=!this.open||t<.55
    if(root.inert!==disabled){
      root.inert=disabled
      if(!disabled)this.panel.focus({preventScroll:true})
    }
    root.style.setProperty('--lift',t.toFixed(4))
    root.classList.toggle('steady',this.reduced.matches)
    root.classList.toggle('lifting',this.moving)
  }
  addon(){
    const app=this.w.apps.list(this.w.state).find(a=>a.id===this.application)
    if(!app)return '<p>当前位置没有可用的操作。</p>'
    return cap(app.title)+'<p>'+esc(app.description)+'</p>'+app.entries.map(e=>
      row('invoke:'+e.id,e.icon,e.title,e.description)).join('')
  }
  private shortcut(){
    const w=this.w,a=w.actor
    const pack=w.state.parcel
    if(pack)return row('gear','unbox',w.state.tick>=pack.arrival?'包裹已送达':'超市配送中',
      w.parcelPrompt()?'打开包裹':'距你 '+Math.round(dist(a.p,pack.p))+' 米')
    const entry=w.def.id==='campus'&&w.defs.get('arena.garage.entry')
    if(entry&&dist(entry.p,a.p)<3.5&&!a.held&&!a.riding&&!a.seated&&!a.transition&&!a.righting&&
       !this.tracker.mission&&!a.destination&&!w.challenge&&!w.state.football&&!w.state.badminton){
      const car=w.defs.get('fleet.so7')
      if(car&&car.ride?.summon){
        if(typeof w.boarding(car.id)!=='string')return row('ride:'+car.id,'car','驾驶'+car.name,'沿坡道进入地下车库')
        if(!w.state.vehicles[car.id].odometer)return row('summon:'+car.id,'car','召车到地库入口',car.name+' · 体育馆北门')
      }
    }
    if(a.returnPoint&&!a.held&&!a.riding&&!a.seated&&!a.transition&&!w.state.football&&!w.actions.some(e=>e.zone)&&!this.tracker.mission)
      return row('back','revert','回到上次位置','快速返回')
    const focus=this.tracker.mission??this.tracker.missions()[0]
    if(focus&&!a.righting&&!a.transition&&!a.seated&&!a.riding&&!w.state.badminton&&!w.challenge)
      return taskShortcut(w,focus)
    const quick=w.actions.find(e=>e.zone)??(w.rides.length?null:w.actions[0])
    const pending=a.destination?w.targetName(a.destination):null
    let next=''
    if(a.righting)next=row('cancel','close','松手',w.defs.get(a.righting.id)!.name)
    else if(a.transition)next=row('cancel','close','取消动作','回到开始动作的位置')
    else if(a.seated)next=row('stand','up',w.defs.get(a.seated.host)?.ride?'下车':'从座位起身',w.defs.get(a.seated.host)!.name)
    else if(a.riding){
      const vehicle=w.defs.get(a.riding)!,cart=vehicle.ride?.cart
      next=row('use',cart?'cart':'bike',w.state.vehicles[a.riding].cartSeat?'下车':cart?'松开推车':'下车',vehicle.name+' · '+(Math.abs(w.state.vehicles[a.riding].speed)*3.6).toFixed(0)+' km/h')
    }
    else if(w.state.badminton)next=row('dismiss','game','继续羽毛球单打',w.state.badminton.score.join('  ∶  '))
    else if(w.challenge){
      const c=w.challenge
      next=c.item&&!a.held?row('serve','ball','再来一球',c.title):row('dismiss',c.icon,'继续'+c.title,w.objective?.label??c.description)
    }else if(quick)next=row('start:'+quick.id,quick.icon,quick.title,quick.description)
    else if(pending)next=row('unmark','nav','结束导航','正在前往'+pending)
    else {
      const local=w.focus()
      const action=w.def.actions.find(x=>x.zone)
      const place=action?.zone?w.defs.get(action.zone):null
      const anchor=place?w.anchors.filter(e=>e.anchor!.travel).sort((e,f)=>dist(e.p,place.p)-dist(f.p,place.p))[0]:null
      const seat=w.seatChoice()?.seat
      next=seat?.entry?row('seats:'+seat.host,'bench','选择座位',w.defs.get(seat.host)!.name):w.chooseSeat(local,seat)?row('take-seat','hand','坐下休息','坐下后也能环顾四周'):local?row('use',local.ride?.cart?'cart':local.ride?.cabin?'car':local.ride?'bike':'hand',(local.ride?.cart?'推车 · ':local.ride?.cabin?'驾驶':local.ride?w.state.vehicles[local.id].fall?'扶起':'骑上':'拿起')+local.name,'就在身边'):
        anchor&&dist(anchor.p,a.p)<160?row('travel:'+anchor.id,'go','前往'+anchor.name,'快速到达'):row('activities','flag','附近活动','查看可参与的玩法')
    }
    const football=w.football.context()
    if(football?.zone&&football.available)return w.state.football?
      row('dismiss','ball','回到球场',w.state.football.score.join(' ∶ ')):
      football.host&&!football.canAsk?row('mark:'+football.host,'ball','找'+w.targetName(football.host)+'约球','队员在球门旁 · 导航'):
      row('football:invite','ball','约场球','五人制 · 你和四位同学组队')
    const court=w.courtPartner
    if(court&&!a.riding&&!a.seated&&!a.held&&!a.transition&&!w.state.badminton&&!w.challenge)
      next='<div class="local-games">'+next+row('badminton:'+court.id,'game','约羽毛球','练习 · 友谊 · 挑战')+'</div>'
    return next
  }
  private lastShortcut=''
  private lastPage=''
  private lastWeather=''
  private sampled=-1
  private pushed=-1
  private place(row:Element,text:string){
    if(row.textContent!==text)row.textContent=text
  }
  /** The game clock, weather, position and jobs advance while this is open.
   * Update the live parts in place, leaving pointer capture, scroll and
   * focus alone. Refresh the tiny 3D texture at most twice per second. */
  private live(){
    const page=this.page,w=this.w,s=w.state,t=s.tick
    if(!page||this.root.inert||t>=this.sampled&&t-this.sampled<12)return
    this.sampled=t
    const panel=this.panel,time=clock(s.hour)
    const status=panel.querySelector('.device-line time')!
    let changed=status.textContent!==time
    this.place(status,time)
    if(page==='gear'&&this.kit?.live())changed=true
    if(page==='shuttle'&&this.station.live(panel))changed=true
    if(page==='home'){
      this.place(panel.querySelector('.phone-clock time')!,time)
      const place=panel.querySelector('.home-locale')!.lastChild!
      if(place.textContent!==w.place){place.textContent=w.place;changed=true}
      const sky=weatherIcon(s.weather,s.hour),mode=s.hour<6||s.hour>=18.8?'night':s.weather.mode
      if(this.lastWeather!==sky+mode+s.weather.mode){
        this.lastWeather=sky+mode+s.weather.mode
        panel.querySelector('.phone-clock')!.className='phone-clock '+mode
        panel.querySelector('.home-weather')!.innerHTML=ico(sky)+esc(weatherName(s.weather))
        changed=true
      }
      const pending=this.tracker.missions().length
      const icon=panel.querySelector<HTMLElement>('.launcher-grid [data-action=missions]')!
      icon.classList.toggle('pending',!!pending)
      if(icon.dataset.count!==String(pending)){
        icon.dataset.count=String(pending)
        icon.setAttribute('aria-label',pending?'任务，'+pending+' 项进行中':'任务')
      }
      const widget=panel.querySelector<HTMLElement>('.suggest')!
      if(!widget.matches(':active,:focus-within')){
        const next=this.shortcut()
        if(next!==this.lastShortcut){
          const room=widget.querySelector<HTMLButtonElement>('.phone-companions')
          widget.innerHTML=next
          if(room)widget.append(room)
          this.lastShortcut=next;changed=true
        }
      }
    }else if(page==='footprints'&&this.stamps&&this.stampRevision!==this.stamps.revision){
      if(!this.taps.current)this.albumAction('refresh')
    }else if(page==='missions'){
      const body=panel.querySelector<HTMLElement>('.phone-body')!
      if(!body.matches(':active')){
        const html=this.missions()
        if(html!==this.lastPage){
          const at=body.scrollTop
          const action=body.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.action:null
          body.innerHTML=html;this.lastPage=html;changed=true
          if(action){
            const prev=[...body.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.dataset.action===action)
            ;(prev??panel).focus({preventScroll:true})
          }
          body.scrollTop=at
        }
      }
      updateDistances(panel,this.tracker)
    }
    if(changed&&!this.taps.current&&(this.pushed>t||t-this.pushed>=30)){this.pushed=t;this.syncDisplay()}
  }
  missions(){return taskPage(this.tracker)}
  private store?:GameMarket
  private packageFile?:HTMLInputElement
  connectMarket(store:GameMarket){
    this.store=store
    const file=this.packageFile=document.createElement('input')
    file.id='market-file';file.type='file';file.hidden=true;file.accept='.wspack'
    file.setAttribute('aria-label','选择玩法包')
    this.root.append(file)
    file.onchange=()=>{
      const item=file.files?.[0]
      file.value=''
      if(item&&this.page==='market')void store.file(item)
    }
    store.onChange=kind=>{
      const page=this.page
      if(page!=='market'&&(kind!=='list'||(page!=='home'&&page!=='library')))return
      const body=this.panel.querySelector<HTMLElement>(page==='home'?'.launch-extras':'.phone-body')
      if(!body)return
      if(kind==='progress'){
        const progress=body.querySelector('progress'),caption=body.querySelector('.store-progress b')
        if(progress&&caption&&store.job){
          progress.value=store.job.percent
          caption.textContent=progress.value+'%'
        }
        return
      }
      const top=body.scrollTop,active=document.activeElement
      const key=active instanceof HTMLElement&&body.contains(active)&&active.dataset.action
      body.innerHTML=page==='home'?shortcuts(store,!!this.stamps):this[page]()
      body.scrollTop=top
      if(key)Array.from(body.querySelectorAll('button')).find(b=>b.dataset.action===key)?.focus({preventScroll:true})
      this.syncDisplay()
    }
    store.local()
  }
  market(){return marketPage(this.store)}
  marketAction(command:string,id:string){
    if(this.store&&this.packageFile)marketAction(this.store,command,id,this.packageFile)
  }
  home(){
    const w=this.w,sky=w.state.weather,night=w.state.hour<6||w.state.hour>=18.8
    const next=this.lastShortcut=this.shortcut()
    const garage=w.rides.length?tile('garage','bike','紫荆出行'):tile('worlds','compass','世界','garage')
    const bus=w.defs.get('fleet.zijing')?.ride
    return '<div class="springboard">'+
      '<button class="phone-clock '+(night?'night':sky.mode)+'" data-action="weather">'+
      '<span class="home-locale">'+ico('pin')+esc(w.place)+'</span><time>'+clock(w.state.hour)+'</time>'+
      '<span class="home-weather">'+ico(weatherIcon(sky,w.state.hour))+esc(weatherName(sky))+'</span></button>'+
      (w.def.id==='campus'?'<div class="suggest with-companions">'+next+
        '<button class="phone-companions" data-action="room">'+ico('radio')+'同行</button></div>':'<div class="suggest">'+next+'</div>')+
      '<div class="launcher-grid'+(this.store?' with-market':'')+'">'+garage+
      (w.tools.length?tile('gear','box','超市'):tile('weather',weatherIcon(sky,w.state.hour),'天气'))+
      tile('closet','shirt','衣柜')+tile('missions','flag','任务')+
      tile('activities','game','活动')+(this.stamps?tile('footprints','medal','五山足迹'):tile('album','camera','相册'))+
      tile('saves','saves','进度')+tile('github','github','GitHub')+
      (this.store?'<div class="launch-extras">'+shortcuts(this.store,!!this.stamps)+'</div>':'')+'</div>'+
      '<div class="launch-dock">'+(bus?tile('shuttle','bus','呼叫小八'):tile('help','keys','操作指南'))+
      (w.def.id==='campus'?tile('backpack','box','背包'):'')+
      tile('photo','camera','相机')+tile('library','list','应用','help')+tile('settings','settings','设置')+'</div></div>'
  }
  library(){
    const w=this.w,extra=w.apps.list(w.state)
    return '<div class="app-directory">'+appRows(this.store)+
      (w.def.id==='campus'?row('room','radio','五山同行','公共大厅、好友邀请和联机约球'):'')+
      (w.def.id==='campus'?row('backpack','box','背包','随身物品、储物柜和校园物资点'):'')+
      extra.map(app=>row('addon:'+app.id,app.icon,app.title,app.description)).join('')+
      (this.stamps?row('footprints','medal','五山足迹',this.stamps.earned.length+' / '+this.stamps.list.length+' 枚校园成就'):'')+
      row('powers','ride','能力装备','腕部飞索与面罩')+
      row('album','picture','相册','查看照片和设置壁纸')+
      row('github','github','GitHub','查看开源项目')+
      row('wallpapers','phone','壁纸')+
      row('help','keys','操作指南')+
      (w.actor.returnPoint?row('back','revert','回到上次位置'):'')+
      row('worlds','compass','选择世界')+'</div>'
  }
  wallpapers(){return wallPage()}
  footprints(){
    if(!this.stamps)return ''
    this.stampRevision=this.stamps.revision
    return footprintPage(this.stamps,this.filter,this.stampIndex,this.stampNotice,id=>this.w.targetName(id),this.moments?.enabled)
  }
  albumAction(action:string,id?:string){
    if(!this.stamps||this.page!=='footprints')return
    const body=this.panel.querySelector<HTMLElement>('.phone-body')!
    const focused=body.contains(document.activeElement)
    let key=focused?(document.activeElement as HTMLElement).dataset.action:undefined
    let top=body.scrollTop
    if(action==='stamp-open'){
      const index=Number(id)
      if(!Number.isInteger(index)||!this.stamps.list[index])return
      this.stampIndex=index;this.stampScroll=top
      top=0;key='stamp-return'
    }else if(action==='stamp-return'){
      key='stamp-open:'+this.stampIndex
      this.stampIndex=undefined;top=this.stampScroll
    }else if(action==='stamp-tab'){
      this.filter=albumTab(id??'all')
      key='stamp-tab:'+this.filter
      // Keep the tab rail under a thumb when changing a scrolled section.
      top=Math.min(top,body.querySelector('header')?.offsetHeight??0)
    }else if(action==='stamp-erase'){
      if(this.stampIndex!==undefined)void this.moments?.erase(body,this.stamps,this.stampIndex,()=>this.albumAction('refresh'))
      return
    }else if(action==='stamp-frames'){
      this.moments?.toggle();key='stamp-frames'
    }else if(action==='stamp-alerts'){
      this.stampNotice?.cycle();key='stamp-alerts'
    }
    body.innerHTML=this.footprints()
    body.scrollTop=top
    if(key){
      const button=Array.from(body.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.dataset.action===key)
      ;(button??body.querySelector<HTMLButtonElement>('[aria-pressed=true]'))?.focus({preventScroll:true})
    }
    developPrint(this.panel,()=>this.syncDisplay())
    if(this.stampIndex!==undefined)void this.moments?.mount(body,this.stamps,this.stampIndex,()=>this.syncDisplay())
    this.syncDisplay()
  }
  github(){return projectPage()}
  album(){return this.gallery.html()}
  shuttle(){return this.station.html()}
  stop(index:number){if(this.station.live(this.panel,index))this.syncDisplay()}
  powers(){return studioPage(false,'powers')}
  weather(){return skyPage(this.w.state.weather,this.w.state.hour,this.w.place,this.w.def.sky?.cycle)}
  gear(){return (this.kit??=new Gear(this.w,this.view)).html()}
  vehicle(id:string){
    if(this.page!=='garage'){this.show('garage',id);return}
    this.fleet.choose(id)
    this.syncDisplay()
  }
  garage(){
    const ride=this.w.actor.riding
    const drive=ride&&!this.w.defs.get(ride)?.ride?.cart
    return (drive?this.drivingTools():'')+this.fleet.html()
  }
  private drivingTools(){
    const dest=this.tracker.destination
    return '<div class="drive-tools">'+row('autodrive','nav',this.autoDriving()?'结束自动驾驶':'自动驾驶',
      dest?this.w.targetName(dest):'先在地图上设置导航',this.view.compact?'':tag('I'))+
      row('cinema','film','电影模式',this.view.reducedMotion?'平稳跟拍':'行进中自动切换机位',this.view.compact?'':tag('O'))+'</div>'
  }
  seats(){return this.fleet.seats()}
  rides(){return this.directory.html()}
  garageBack(){
    if(this.page==='seats'&&this.shuttleSeats)this.show('shuttle')
    else if(this.page==='seats')this.show('garage',this.fleet.current)
    else if(this.page==='rides')this.show('garage')
    else if(this.page==='garage'&&this.fromList)this.show('rides')
    else return false
    return true
  }
  private taskRoute(id:string){
    const task=this.tracker.missions().find(r=>r.id===id)
    if(!task?.target)return ''
    const on=id===this.w.state.mission
    return row(on?'missions':'track:'+id,on?'flag':'nav',on?task.goal:'导航到'+this.w.targetName(task.target),'',tag(on?'跟踪中':'跟踪任务'))
  }
  activities(){
    const w=this.w
    const errands=w.society.errands,stories=w.society.stories
    const priority=(id:string)=>{
      const route=stories.describe(id)
      if(route)return route.stage==='done'?-1:route.stage==='new'?2:4
      const task=errands.describe(id)
      return task?.stage==='done'?-1:task?.focus?4:task?3:errands.offers.has(id)?1:0
    }
    const list=w.def.actions.filter(a=>!a.story?.topic).sort((x,y)=>priority(y.id)-priority(x.id)||
      Number(w.actions.includes(y))-Number(w.actions.includes(x)))
    const current=w.football.nearby()?.field,contact=w.football.context()
    const football=w.state.football?row('football:leave','stop','结束约球',w.state.football.score.join(' ∶ ')):
      w.football.fields.map(({field:f,host})=>current===f&&host&&!contact?.canAsk?
        row('mark:'+host.id,'ball',f.name,'在球门旁找'+host.name+'约球',tag('导航')):
        row(current===f?'football:invite':'travel:'+f.pitch.entry,'ball',f.name,
        '自由练习 · 五人制约球',tag(current===f?'约球':'去场边'))).join('')
    const court=w.singlesHost??homeCourt(w.courts,w.actor.p)
    return football+(w.state.badminton?row('cancel','stop','结束羽毛球单打',w.state.badminton.score.join(' ∶ ')):'')+
      (court&&!w.state.badminton?(w.singlesHost&&!w.courtPartner?
        row('travel:'+court.id,'game','羽毛球 · 找阿澄','四楼 4 号场 · 场边长凳',tag('去场边')):
        row('badminton:'+court.id,'game','羽毛球 · 约球','练习 / 友谊 / 挑战',tag('交谈'))):'')+
      (w.challenge?row('cancel','stop','结束'+w.challenge.title):'')+
      list.map(a=>{
        const story=stories.describe(a.id)
        if(story)return row('start:'+a.id,a.icon,a.title,story.label,tag(
          story.stage==='new'?'去见面':story.stage==='done'?'回访':story.stage==='walking'?'回到身边':'继续'))+
          (story.stage==='talk'||story.stage==='walking'?this.taskRoute(a.id):'')
        const task=errands.describe(a.id)
        if(a.errand){
          const status=task?.stage==='done'?'回访':!task?'去见面':task.stop?'前往':'定位'
          const card=row('start:'+a.id,a.icon,a.title,task?.label??a.description,tag(status))
          if(!task||task.stage==='done')return card
          return card+(task.stop?this.taskRoute(a.id):'')+
            (task.focus&&!w.challenge&&!w.state.badminton&&!w.state.social?.coaching&&!w.actor.device?.raised?
              row('cancel','stop','放下这件事','物品留在原处'):'')
        }
        const ok=w.actions.includes(a),z=w.defs.get(a.zone??'')
        const place=z?w.anchors.filter(e=>e.anchor!.travel).sort((e,f)=>dist(e.p,z.p)-dist(f.p,z.p))[0]:null
        const target=ok?'start:'+a.id:place?'select:'+place.id:'mark:'+z!.id
        const metric=a.result,personal=metric&&w.state.flags[metric.key]
        const detail=metric&&typeof personal==='number'&&(personal!==0||metric.unit!=='count')?
          metric.label+' '+measureText(metric,personal):''
        return row(target,a.icon,a.title,a.description,tag(ok?a.at?'直达开局':'开始':'前往'),detail)
      }).join('')+(list.length||w.courts.length?'':'<p>暂无活动。你可以自由探索。</p>')+cap('附近可用物件')+
      w.grabs.slice().sort((x,y)=>dist(w.actor.p,w.position(x.id))-dist(w.actor.p,w.position(y.id))).map(e=>
        row('mark:'+e.id,e.body?.shape==='ball'?'ball':'cube',e.name,'',tag(distance(dist(w.actor.p,w.position(e.id)))))).join('')
  }
  help(){
    const touch=this.view.compact
    const tips=touch?[['轻触画面','唤回操作按钮'],['左手摇杆','推到边缘冲刺'],['六一足球','球旁点踢球，单练可选点球和任意球。找球门旁的阿潘约赛，开场点传球。按住射门时用摇杆选角度'],['右侧滑动','环顾四周'],['交互','靠近车辆、座椅或物件'],['长按投出','绿区松手'],['抱稳 / 运球','运球时点换手可变向'],['车筐','拿球或餐袋靠近筐口，轻触放入或取回'],['推车','左右转向，推到边缘快跑。空筐可坐进车，向前蹬地，向后脚刹'],['转向','搬运时旋转 90°'],['下车','行驶中也可离车'],['左索 / 右索','长按对应手，可两手同时牵引。松开单手换点，或点接索']]:
    [['W A S D','步行或驾驶'],['T','步行 / 小跑，记住选择'],['Ctrl / N','蹲下或起身'],['移动鼠标','点击画面或开始走动后环顾四周'],['Shift / 空格','冲刺 / 跳跃或刹车'],['水中 Q / 空格','按住下潜 / 上浮，松开自然浮起'],['E / F','坐下起身、拿放物件、上下车'],['车筐','拿球或餐袋靠近筐口按 E 放入'],['购物车','E 推车或松手，Shift 推跑。空筐按 F 坐入，W 蹬地，A / D 拖脚转向，S 脚刹，停稳后再按 S 倒蹬'],['G','搬长凳、放下物件、从车筐取球'],['X','取消当前动作'],['长按左键 / 回车','蓄力，松开投出'],['持球 R / Q','运球或抱稳 / 换手'],['搬运 Q / R','旋转手中物件'],['双腕飞索','按住左键、右键分别牵引，松开对应手'],['连续接索','按住 Q，转向后按空格或左键接索'],['空中转向','A / D 转向，W 收索，S 放索。双索时按空格一起松开'],['B','回球或按车铃'],['六一足球','球旁按 1 单练，再按 2 练点球、3 练任意球。门边找阿潘约赛，开球按短传。T 切换键位'],['经典键位','方向键跑位，E 冲刺，S 短传或要球，W 直塞，A 高传，D 射门或抢断'],['校园键位','WASD 跑位，Shift 冲刺，J 短传或要球，I 直塞，O 高传，K 射门或抢断。也能用 E、R 和左键'],['射门','按住蓄力，左右选角，松开出脚。Q 看球，B 练球时回球，X 离场'],['羽毛球','场边按 1 开局。J 或回车高远，R 轻吊，K 或 B 扣杀。A / D 选边，X 离场'],['C / 滚轮','切换视角 / 拉近拉远'],['P / M','手机 / 地图'],['Tab / Shift + Tab','切换本地角色，未导入时切换服装'],['I / O','沿导航自动驾驶 / 电影跟拍。转向、油门或刹车接管，O 退出跟拍'],['Z','显示或隐藏小地图'],['Esc / L','释放鼠标，点击画面重新进入'],['U / F3','隐藏界面 / 碰撞调试']]
    const pad=[['左 / 右摇杆','移动 / 环顾，按左摇杆蹲下'],['A / X','按住跑 / 跳跃，水中 X 上浮、按左摇杆下潜'],
      ['Y / B','交互、上下车 / 取消'],['→ / ↓','其他互动 / 搬起或放下'],['RT / LT','油门 / 减速，停稳后倒车'],
      ['RB / 左摇杆按下','手刹 / 鸣笛'],['驾驶 → / ←','自动驾驶 / 电影跟拍'],['视图 / 菜单','切换视角 / 地图，按住右摇杆回看'],
      ['↑','打开手机，方向键选项，A 确认，B 返回'],['列表与网格','右摇杆滚动，方向键上下按列移动。选项滚出画面后，按 A 先找回焦点'],
      ['地图','右摇杆平移，A 标记中心，LB / RB 缩放，X 地点'],
      ['手机相机','A 或 RT 拍摄，X 切镜头，LB / RB 变焦，Y 相册，B 退出'],
      ['LT / RT','瞄准 / 使用或蓄力投出，空手佩戴飞索时分别控制双腕'],
      ['足球','← 单练。A 短传或要球，B 蓄力射门或近身抢断，X 高传，Y 直塞，LB 看球，LT 慢带或跟防'],
      ['足球练习','← 回球，→ 点球或切换练习，单练时靠近队长按 RB 约球'],
      ['篮球','按住 X 蓄力，绿区松手。LT 抱稳，右摇杆横拨换手，挑战中 A 回球、B 结束'],
      ['羽毛球','左摇杆选方向，A 发球，Y 高远，B 吊球，X 扣杀，RB 跳跃'],
      ['球类运动','RT 冲刺，↓ 离场或放下器材'],['圆廊对抗赛','LT 瞄准，RT 发射，RB 装填，← 取回器材，B 退出']]
    const guide=(title:string,rows:string[][])=>cap(title)+'<div class="tips">'+rows.map(([a,b])=>'<div><b>'+a+'</b><span>'+b+'</span></div>').join('')+'</div>'
    if(this.w.def.id==='campus')tips.unshift([touch?'手机 · 背包':'B / 手机 · 背包','步行漫游时打开背包，查看物资点和扩展包'])
    const controller=guide('手柄 · Xbox 键位',pad),local=guide(touch?'触屏':'键盘和鼠标',tips)
    return (this.padActive()?controller+local:local+controller)+'<p>走进场馆即可拿球。打开手机能从罚球线开始，也能选择限时挑战。按住投球，指示线到达绿色区间时松手。</p>'
  }
  saves(){
    if(this.recovery){
      const {vehicle,withDriver,failed}=this.recovery
      const bay=this.w.defs.get(vehicle)!
      const from=withDriver?this.recovery.input.state.actor.p:this.recovery.input.objects[vehicle].p
      const target=this.w.locality.at(bay.p).name
      const plan=withDriver?bay.ride?.cart?'你会随车回到推把后方。':'你会随车移动，在车内继续。':'只挪动车辆，你留在存档位置。'
      return cap('存档里的车位被挡住了')+
        '<p>'+esc(bay.name)+' · '+(failed?'泊位也被挡住了。当前游戏和原存档均已保留。':plan+'里程和装备保留，不会覆盖原存档。')+'</p>'+
        (failed?'':row('recover-vehicle',bay.ride?.cart?'cart':'car',withDriver?'随车回泊位继续':'车辆归位后继续',
          target+' · 约 '+distance(dist(from,bay.p))))+
        row('cancel-recovery','back','取消恢复','返回我的进度')
    }
    const s=this.saved(),ok=!!s&&this.w.compatibility(s.save)!=='incompatible'
    const date=s?new Date(s.at).toLocaleString('zh-CN',{hour12:false}):''
    return cap('本机存档')+row('save','save',s?'保存并更新进度':'保存进度',this.w.place)+
      (s?row(ok?'restore':'outdated','load',s.place,ok?date:'地图版本已变化，保留旧档'):'')+
      cap('文件')+row('export','json','导出当前世界状态',this.w.def.id==='campus'?'含日常背包和储物柜，扩展进度单独保留':'含可交互物件、车辆、活动和计时')+
      row('import','load','导入状态文件','接受同一地图上物理与玩法兼容的存档')+
      row('record','history','下载本次操作记录')+cap('统计')+
      '<div class="tips"><div>进球 <b>'+Object.values(this.w.state.points).reduce((n,m)=>n+m,0)+'</b></div><div>世界版本 <b>'+esc(this.w.def.version.slice(0,10))+'</b></div></div>'
  }
  closet(){return studioPage(this.studio.hasAtelier)}
  models(){return studioPage()}
  worlds(){
    return Object.entries(manifest.maps).map(([id,map])=>row('world:'+id,'compass',map.title,id===mapId?'当前世界':'保存当前进度后进入')).join('')
  }
  settings(){
    const view=this.view
    return '<div class="system-options"><button data-action="wallpapers">'+mark('wallpapers')+'壁纸'+ico('more')+'</button>'+
      '<button data-action="powers">'+mark('powers')+'能力装备'+ico('more')+'</button></div><section class="time">'+cap('日照')+'<div>'+[[8,'sun','晨光'],[12,'day','午后'],[17.4,'evening','傍晚'],[20,'moon','夜间']].map(([t,i,label])=>tile('time:'+t,i as Icon,String(label))).join('')+'</div></section>'+
      (view.compact?row('orientation','turnScreen','屏幕方向','',tag(orientationLabel())):'')+
      (this.school?row('admission','camera','我的学生证','',tag('捏脸与拍照')):'')+
      row('models','person','人物模型',view.wardrobe.inspect().warning,tag(this.studio.name(this.w.state.appearance)))+
      row('closet','shirt','更换服装','',tag(this.studio.style(this.w.state.appearance)))+
      row('camera','switch','镜头','',tag(view.first?'第一人称':'第三人称'))+
      row('cinema','film','电影模式',view.compact?'轻触右下角退出':'O 开启或退出')+
      row('sound','sound','音效','',tag(this.sound.enabled?'开启':'关闭'))+
      row('assist','target','投篮瞄准辅助','',tag(view.assist?'开启':'关闭'))+
      row('quality','monitor','画质','',tag(this.automatic?'自动':view.scale>.96?'清晰':'流畅'))+
      row('minimap','locate','小地图',view.compact?'':'Z',tag(this.minimap?'显示':'隐藏'))+
      row('interface','eye','界面提示','',tag(this.guided?'完整':'沉浸'))+
      row('help','keys','操作指南')+row('worlds','compass','选择世界')+
      row('recover','undo','回到安全位置')+row('inspect','axes','查看碰撞和性能')
  }
}

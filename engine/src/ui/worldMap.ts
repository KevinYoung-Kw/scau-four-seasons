// SPDX-License-Identifier: MIT
import {screenPoint,screenBox} from '../app/display'
import {personalFleet} from './vehicles'
import {fleetLimits,vehicleDirectory} from '../systems/vehicleDirectory'
import type {World} from '../kernel/world'
import type {Atlas} from './map'
import {routeHint,routeLevel,floorName} from './navigation'
import type {Entity,Vec} from '../content/schema'
import {matchesPlace,namedPlot,placeEvidence,placeMatcher} from '../content/places'
import {dist} from '../kernel/math'
import {btn,ico,clock,distance,esc,type Icon} from './icons'
import {row,tag,pill} from './controls'

/** World-scale map overlay. All routes, picking and the minimap use the same
 * Atlas. The device and its presentation clock have no role in map input. */
export class WorldMap{
  private chosen='player'
  private mapCanvas?:HTMLCanvasElement
  private previous:HTMLElement|null=null
  private resize:ResizeObserver
  get open(){return !this.panel.hidden}
  constructor(readonly w:World,readonly atlas:Atlas,private panel:HTMLElement){
    this.resize=new ResizeObserver(()=>this.paintMap())
    panel.addEventListener('keydown',e=>{
      const input=e.target instanceof HTMLInputElement
      if(e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return
      if(e.key==='Escape'&&this.searching){
        e.preventDefault();e.stopPropagation();this.setList(false);return
      }
      if(!input&&e.key==='/'){
        e.preventDefault();this.setList(true,true);return
      }
      if(!input&&!this.searching&&this.open){
        if(e.key==='Backspace'){e.preventDefault();this.clearChoice();return}
        const onButton=e.target instanceof HTMLButtonElement&&!e.target.classList.contains('map-surface')
        if(!onButton&&e.key==='Enter'&&!e.repeat&&this.chosen!=='player'&&!this.aiming){
          const command=panel.querySelector<HTMLButtonElement>('.map-actions .solid,.map-actions button[data-action=unmark],.map-actions button[data-action=untrack]')
          if(command){e.preventDefault();command.click();return}
        }
        if(!onButton&&e.key==='Enter'&&e.target===panel){
          e.preventDefault();if(!e.repeat)this.mapCenter();return
        }
        const d=e.shiftKey?13:43
        const keys:Record<string,[number,number]>={
          ArrowUp:[0,d],ArrowDown:[0,-d],ArrowLeft:[d,0],ArrowRight:[-d,0],w:[0,d],s:[0,-d],a:[d,0],d:[-d,0]}
        const tool:Record<string,string>={'+':'in','=':'in','-':'out',Home:'locate','0':'fit',' ':'locate'}
        const key=e.key.length===1?e.key.toLowerCase():e.key
        if(keys[key]){
          e.preventDefault();this.pan(...keys[key]);return
        }
        if(tool[key]&&(!onButton||key!==' ')){
          e.preventDefault();this.mapTool(tool[key]);return
        }
      }
      if(e.key!=='Tab'||!this.open)return
      const options=[...panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled')].filter(b=>b.getClientRects().length)
      const i=options.indexOf(document.activeElement as HTMLElement)
      if(options.length&&(i<0||i===0&&e.shiftKey||!e.shiftKey&&i===options.length-1)){
        e.preventDefault();options[e.shiftKey?options.length-1:0].focus()
      }
    })
  }
  show(id?:string){
    const {panel,w}=this
    if(!this.open)this.previous=document.activeElement as HTMLElement
    this.atlas.missions(true)
    const target=id??this.atlas.destination??'player'
    this.chosen=w.defs.has(target)||w.seats.resolve(target)||target==='navigation.pin'&&w.state.pin?target:'player'
    this.draft=undefined
    this.aim(false)
    this.atlas.viewport.reset(this.chosen==='player'?this.atlas.paper?'vicinity':'player':'route')
    if(this.open){
      this.setList(false)
      this.renderChoice()
    }else{
      panel.hidden=false
      panel.innerHTML=this.map()
      this.mapCanvas=panel.querySelector<HTMLCanvasElement>('.map-full')!
      this.resize.observe(this.mapCanvas)
      this.bindMap()
      this.renderChoice()
    }
    this.paintMap()
    panel.focus({preventScroll:true})
  }
  get searching(){return this.panel.classList.contains('searching')}
  aiming=false
  aim(yes:boolean){
    this.aiming=yes
    this.panel.classList.toggle('aiming',yes)
  }
  pan(x:number,y:number){
    this.atlas.viewport.move(x,y)
    this.aim(true);this.paintMap();this.panel.focus({preventScroll:true})
  }
  mapCenter(){
    const c=this.mapCanvas
    if(c)this.selectPoint(c.clientWidth/2,c.clientHeight/2,true)
  }
  private renderChoice(){
    const player=this.chosen==='player'
    this.panel.classList.toggle('has-choice',!player)
    this.panel.querySelector<HTMLElement>('.map-choice')!.innerHTML=this.mapChoice()
  }
  private setList(open:boolean,focus=false){
    this.panel.classList.toggle('searching',open)
    this.panel.querySelector('.directory')?.setAttribute('aria-expanded',String(open))
    const sheet=this.panel.querySelector<HTMLElement>('.place-column')!
    sheet.hidden=!open
    if(open){
      this.refreshList()
      if(focus){
        const input=sheet.querySelector<HTMLInputElement>('input')!
        input.focus({preventScroll:true});input.select()
      }else sheet.focus({preventScroll:true})
    }else this.panel.focus({preventScroll:true})
  }
  toggleList(focus=!matchMedia('(pointer:coarse)').matches){this.setList(!this.searching,!this.searching&&focus)}
  get playerSelected(){return this.chosen==='player'}
  private clearChoice(){
    if(this.chosen==='player')return
    this.chosen='player';this.draft=undefined
    this.aim(false);this.renderChoice();this.paintMap()
    this.panel.focus({preventScroll:true})
  }
  close(){
    if(!this.open)return
    this.resize.disconnect()
    this.panel.classList.remove('searching')
    this.panel.hidden=true
    this.mapCanvas=undefined;this.fleetQuery=undefined
    if(this.filter==='rides'){this.search='';this.filter=''}
    this.panel.replaceChildren()
    if(this.previous?.isConnected)this.previous.focus({preventScroll:true})
  }
  paintMap(){
    const c=this.mapCanvas
    if(!c)return
    const rect=(key:string)=>screenBox(this.panel.querySelector<HTMLElement>(key)!)
    const tools=rect('.map-tools'),card=rect('.map-choice'),head=rect('.map-header')
    const w=c.clientWidth,h=c.clientHeight
    const safe=[Math.max(6,w*.018),Math.min(head.bottom+9,h*.26),tools.left-6,Math.max(card.top-6,h*.52)]
    this.panel.querySelector<HTMLElement>('.map-tip')!.hidden=true
    this.atlas.draw(c,'full',this.chosen,this.draft,safe)
  }
  private search=''
  private fleetQuery?:ReturnType<typeof vehicleDirectory>
  private draft?:Vec
  private filter=''
  private districts(){
    return this.atlas.paper?.roads.meta.districts??[]
  }
  private placeNote(e:Entity,match?:ReturnType<typeof placeMatcher>){
    const note=placeEvidence(this.w.def,e,match)
    if(!note)return
    const code=note.match?.code
    switch(note.scope){
      case 'model-corridor':return code+' · 模型首层走廊'
      case 'group-only':return e.plot?.aliases?.some(a=>a.kind==='corridor')?'共用轮廓 · 分栋见首层走廊':'仅定位组团 · 分栋待核'
      case 'component':return code?'附属建筑 · '+code:'模型局部 · 楼外'
      case 'landmark':return code?'轮廓台账 · '+code:'底图标注 · 用途待核'
      case 'point':return '底图点位 · 栋号待核'
      case 'assigned':if(note.match&&e.name!==note.match.name)return note.match.name+' · 楼外'
    }
  }
  private places(){
    const w=this.w,id=this.chosen,query=this.search.trim().toLowerCase()
    if(this.filter==='rides'){
      // Map and handset share discovery only. Selecting a result here
      // previews its route without opening a phone or calling the vehicle.
      const find=this.fleetQuery??=vehicleDirectory(w)
      const text=query.slice(0,fleetLimits.text)
      let page=find({text,limit:fleetLimits.items})
      const items=page.items
      // Large add-on worlds may have more than one API page.
      while(page.next!==undefined){
        page=find({text,offset:page.next,limit:fleetLimits.items})
        items.push(...page.items)
      }
      if(!items.length)return '<div class="no-location">没有匹配的车辆</div>'
      return items.map(v=>row('select:'+v.id,v.kind,v.name,v.address.name,
        v.id===id?ico('check'):tag(distance(v.distance)))).join('')
    }
    const labels=new Map(this.districts().map(([k,v])=>[k,v]))
    const vehicles=query&&/稻香园|教[二2]|高顶|轿跑|掀背|三厢|靛蓝|浅灰|石墨|银白|sedan|wagon|fastback|hatch|suv|小[蓝黄]|单车|自行车|电动车|电瓶车|电车|三轮|蓝篷|trike|车牌|校巴|校车|粤汉|牌坊|班车|巴士|客车|公交|轿车|汽车|大巴|四轮|coach|car|bus|cycle|moped|^#?(?:\d{3}|[a-z]\d{1,5})(?:号车?)?$|fleet\.|[a-z]+-\d{3}-/i.test(query)?w.rides:personalFleet(w)
    const candidates=[...vehicles,...w.anchors.filter(e=>e.anchor?.travel),...this.atlas.landmarks]
    const group=(e:typeof candidates[number])=>e.ride?w.locality.at(w.position(e.id)).area??'':e.plot?.area??e.tags?.find(k=>k.startsWith('district.'))?.slice(9)??'south'
    const match=query?placeMatcher(query):undefined
    const matches=candidates.filter(e=>{
      if(match)return matchesPlace(w.def,e,match)||match(labels.get(group(e)))
      if(this.filter==='buildings')return namedPlot(e)
      if(this.filter==='around')return dist(w.position(e.id),w.actor.p)<160
      if(this.filter)return group(e)===this.filter
      return !e.plot
    })
    const sorted=matches.map(e=>({e,d:dist(w.position(e.id),w.actor.p)}))
      .sort((a,b)=>Number(!!a.e.plot)-Number(!!b.e.plot)||a.d-b.d)
    const pin=w.state.pin,marked=pin&&(!query&&!this.filter||query&&('地图标记 '+w.locality.at(pin).name).includes(query))?
      row('select:navigation.pin','pin','地图标记',w.locality.at(pin).name,tag(distance(dist(pin,w.actor.p)))):''
    if(!marked&&!sorted.length)return '<div class="no-location">没找到匹配的地点。试试楼名、片区或编号。</div>'
    return marked+sorted.map(({e,d})=>{
      const area=labels.get(group(e)),ref=e.plot?.inventory.join(' / '),note=this.placeNote(e,match)
      const context=!this.atlas.paper?'':e.ride?w.locality.at(w.position(e.id)).name+' · 实时位置':
        [area,note??(ref?ref+' · 楼外':e.tags?.includes('interior')?'楼内':'可直达')].filter(Boolean).join(' · ')
      return row('select:'+e.id,e.ride?.cart?'cart':e.ride?.cabin?(e.tags?.includes('coach')?'bus':'car'):e.ride?'bike':e.plot?'places':'pin',e.name,context,
        id===e.id?ico('check'):tag(distance(d)))
    }).join('')
  }
  pinPoint(){
    const p=this.draft
    if(this.open&&p&&this.w.containsPin(p)&&this.atlas.plan(this.chosen,p).reachable)return [...p] as Vec
  }
  mapTool(id:string){
    const g=this.atlas.viewport
    if(id==='clear'){this.clearChoice();return}
    if(id==='all')g.reset('area')
    if(id==='arrival'||id==='parking')g.reset(id)
    if(id==='locate')g.reset('player')
    if(id==='fit')g.reset(this.chosen==='player'?'player':'route')
    if(id==='in'||id==='out')g.move(0,0,id==='in'?1.6:1/1.6)
    this.paintMap()
  }
  chooseDistrict(id:string){
    this.filter=id==='all'?'':id;this.search=''
    const text=this.panel.querySelector<HTMLInputElement>('#place-search')
    if(text)text.value=''
    this.refreshList()
  }
  private refreshList(){
    const el=this.panel.querySelector<HTMLElement>('#place-list')
    if(!el)return
    const input=this.panel.querySelector<HTMLInputElement>('#place-search')
    if(input){
      input.placeholder=this.filter==='rides'?'车号、车型或地点':'搜地点、楼名或编号'
      if(this.filter==='rides')input.maxLength=fleetLimits.text
      else input.removeAttribute('maxlength')
    }
    el.innerHTML=this.places()
    for(const button of this.panel.querySelectorAll('.district-strip button')){
      button.setAttribute('aria-pressed',String((!this.search||this.filter==='rides')&&button.getAttribute('data-action')==='district:'+(this.filter||'all')))
    }
  }
  private selectPoint(x:number,y:number,exact=false){
    const map=this.atlas.viewport,id=!exact&&map.pick(x,y)
    map.freeze()
    if(id&&id===this.chosen){this.clearChoice();return}
    this.chosen=id||'navigation.pin'
    this.draft=id?undefined:this.atlas.point(...map.at(x,y))
    this.setList(false)
    this.aim(false)
    this.renderChoice()
    const card=screenBox(this.panel.querySelector<HTMLElement>('.map-choice')!)
    if(x<card.right+22&&y>card.top-26)map.move(0,card.top-y-39)
    this.paintMap()
  }
  private bindMap(){
    const c=this.mapCanvas
    if(!c||!this.open)return
    const map=this.atlas.viewport
    const input=this.panel.querySelector<HTMLInputElement>('#place-search')!
    c.addEventListener('contextmenu',e=>{e.preventDefault();if(this.searching)this.setList(false);else this.clearChoice()})
    input.addEventListener('input',()=>{this.search=input.value;this.refreshList()})
    input.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.isComposing)return
      e.preventDefault()
      this.panel.querySelector<HTMLButtonElement>('#place-list button')?.click()
    })
    const tip=this.panel.querySelector<HTMLElement>('.map-tip')!
    const hide=()=>{tip.hidden=true;c.classList.remove('hot')}
    const hover=(e:PointerEvent)=>{
      if(e.pointerType!=='mouse'||this.searching)return
      const [x,y]=position(e),id=map.pick(x,y)
      if(!id||id===this.chosen||!this.w.defs.has(id)){hide();return}
      c.classList.add('hot')
      tip.textContent=this.w.targetName(id)+'   ·   '+distance(dist(this.w.actor.p,this.w.position(id)))
      tip.hidden=false
      const l=Math.max(10,Math.min(c.clientWidth-tip.offsetWidth-10,x-tip.offsetWidth/2))
      tip.style.transform='translate('+l+'px,'+(y>120?y-64:y+26)+'px)'
    }
    c.addEventListener('pointerleave',hide)
    const contacts=new Map<number,[number,number]>()
    let moved=0
    const position=(e:PointerEvent):[number,number]=>{
      const r=screenBox(c),{x,y}=screenPoint(e)
      return [(x-r.left)*c.clientWidth/r.width,(y-r.top)*c.clientHeight/r.height]
    }
    const gesture=()=>{
      const [a,b]=[...contacts.values()]
      return b?{x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,d:Math.hypot(a[0]-b[0],a[1]-b[1])}:{x:a[0],y:a[1],d:0}
    }
    let queued=false
    const redraw=()=>{
      if(queued)return
      queued=true
      requestAnimationFrame(()=>{queued=false;if(this.mapCanvas===c)this.paintMap()})
    }
    c.addEventListener('pointerdown',e=>{
      if(e.button!==0||contacts.size>=2)return
      hide()
      if(this.searching){this.setList(false);return}
      this.aim(false)
      moved=contacts.size?12:0
      contacts.set(e.pointerId,position(e));c.setPointerCapture(e.pointerId)
    })
    c.addEventListener('pointermove',e=>{
      if(!contacts.has(e.pointerId)){hover(e);return}
      const prev=gesture()
      contacts.set(e.pointerId,position(e))
      const next=gesture(),dx=next.x-prev.x,dy=next.y-prev.y
      moved+=Math.hypot(dx,dy)
      if(moved<5)return
      map.move(dx,dy,prev.d>1&&next.d>1?next.d/prev.d:1,next.x,next.y)
      redraw()
    })
    c.addEventListener('pointerup',e=>{
      if(contacts.has(e.pointerId)&&contacts.size===1&&moved<5)this.selectPoint(...position(e),e.shiftKey)
      contacts.delete(e.pointerId)
    })
    const cancel=(e:PointerEvent)=>contacts.delete(e.pointerId)
    c.addEventListener('lostpointercapture',cancel);c.addEventListener('pointercancel',cancel)
    c.addEventListener('wheel',e=>{
      e.preventDefault()
      const r=screenBox(c),{x,y}=screenPoint(e)
      hide()
      const amount=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?r.height:1)
      map.move(0,0,Math.exp(-amount*.00165),x-r.left,y-r.top)
      redraw()
    },{passive:false})
    const surface=c.parentElement!
    surface.addEventListener('click',e=>{
      if(e.detail===0)this.mapCenter()
    })
  }
  private mapChoice(){
    const w=this.w,id=this.chosen,e=w.defs.get(id),pin=id==='navigation.pin'
    if(id==='player')return '<div class="position"><small>'+ico('nav')+'我的位置</small><b>'+esc(w.place)+'</b></div>'
    const path=this.atlas.plan(id,this.draft)
    const valid=!pin||w.containsPin(path.requested)
    const hint=valid?routeHint(w,path):'超出地图范围'
    const title=pin?'地图标记':w.targetName(id)
    const ride=w.actor.riding?w.defs.get(w.actor.riding)?.ride:undefined
    const leg=(path.mode==='ride'?ride?.cart?w.state.vehicles[w.actor.riding!].cartSeat?'滑行':'推行':ride?.cabin?'驾车':'骑行':'步行')+' '+distance(path.distance)
    const alt=path.alternative&&w.defs.get(path.alternative)
    const can=valid&&path.reachable
    const active=!this.draft&&this.atlas.destination===id
    const tracking=active&&this.atlas.mission
    const go=this.draft?'pin':'mark:'+id
    const guide=tracking?pill('untrack','close','停止跟踪'):active?pill('unmark','close','结束导航'):can?
      pill(go,'nav',path.approach?'导航至附近':'导航',true):alt?pill('select:'+alt.id,'pin','查看替代点'):''
    const travel=e?.anchor?.travel&&w.space.route({id},'travel')
    const direct=travel&&travel.allowed?pill('travel:'+id,'go','直接到达',!guide):''
    const info:string[]=tracking?[tracking.goal]:[],details:string[]=[]
    const note=e&&this.placeNote(e,this.search?placeMatcher(this.search):undefined)
    if(note)info.push(note)
    const detail=(tool:string,text:string,title:string)=>'<button class="map-detail" data-action="paper:'+tool+'"><span>'+esc(text)+'</span><strong>'+title+ico('focus')+'</strong></button>'
    if(pin&&!path.approach&&can)info.push(w.locality.at(path.requested).name)
    if(can&&path.approach&&path.arrival){
      const gap=dist(path.requested,path.arrival)
      details.push(detail('arrival',(e?.plot?'至楼外':hint??'可到附近')+' · 终点距'+(pin?'标记':'目标')+' '+distance(gap),'看终点'))
    }
    if(path.parking){
      const metres=w.space.progress(path).parking
      const warning=path.advisory?.code==='route.clearance'?'窄道前可选停靠':'坡道前可选停靠'
      details.push(detail('parking',warning+(metres===null?'':' · '+distance(metres)),'看停车点'))
    }
    if(travel&&!travel.allowed&&travel.blocked!=='dismount-first')info.push(routeHint(w,travel)??'暂不能直达')
    const level=routeLevel(w,path)
    if(level&&(!floorName(title)||level.includes('→')))info.unshift(level)
    const floors=e&&floorName(title)?w.anchors.filter(a=>a.id!==id&&a.anchor?.travel&&floorName(a.name)&&
      Math.hypot(a.p[0]-e.p[0],a.p[2]-e.p[2])<1.5&&Math.abs(a.p[1]-e.p[1])>2):[]
    const changes=floors.map(a=>btn('select:'+a.id,'places','切换至'+a.name,esc(floorName(a.name)),'map-level')).join('')
    const entry=e?.plot?.entries.map(k=>w.defs.get(k)).find(k=>k?.anchor?.travel&&!k.tags?.includes('interior'))
    const related=entry?btn('select:'+entry.id,'pin','查看关联地点 '+entry.name,entry.tags?.includes('entry')?'查看入口':'看关联地点','light'):''
    const actions=(guide||direct||changes||related)?'<div class="map-actions">'+guide+direct+changes+related+'</div>':''
    return btn('paper:clear','close','收起地点','', 'clear-place')+'<div class="map-title"><b>'+(tracking?'<span class="map-task">'+ico('flag')+'任务</span>':'')+esc(title)+'</b><small>'+esc(can?leg:hint)+'</small></div>'+
      (info.length?'<small class="route-detail">'+info.map(esc).join('　')+'</small>':'')+details.join('')+actions
  }
  map(){
    const w=this.w
    const tools='<div class="map-tools" role="group" aria-label="地图视角">'+
      btn('paper:locate','locate','回到我的位置')+
      btn('paper:fit','route','路线全览')+
      btn('paper:all','expand',this.atlas.paper?'全校':'全图')+
      '<button data-action="paper:out" aria-label="缩小" title="缩小">−</button>'+
      '<button data-action="paper:in" aria-label="放大" title="放大">+</button></div>'
    const filters=[['all','常用'],['around','附近'],...w.rides.length?[['rides','车辆']]:[],...this.atlas.landmarks.length?[['buildings','建筑']]:[],...this.districts().map(([id,name])=>[id,name])]
    const search='<label class="place-search">'+ico('search')+'<input id="place-search" type="search" autocomplete="off" enterkeyhint="search" aria-controls="place-list" aria-label="搜索地点" placeholder="搜地点、楼名或编号" value="'+esc(this.search)+'"></label>'+
      '<div class="district-strip" role="group" aria-label="筛选地点">'+filters.map(([key,label])=>'<button type="button" data-action="district:'+esc(key)+'" aria-pressed="'+
      (!this.search&&(this.filter||'all')===key)+'">'+esc(label)+'</button>').join('')+'</div>'
    const back=w.actor.returnPoint?row('back','revert','回到上次位置'):''
    const target=this.atlas.destination,task=this.atlas.mission
    const stop=target&&target!==this.chosen?(task?
      row('select:'+target,'flag',task.title,task.goal):row('unmark','close','结束当前导航',w.targetName(target))):''
    const region=this.atlas.paper?w.def.title.split('·').at(-1)!.trim():w.def.title
    const header='<header class="map-header"><div class="map-word"><h1>地图</h1><span>'+esc(region)+'</span><time>'+clock(w.state.hour)+'</time></div>'+
      '<button class="directory" data-action="directory" aria-expanded="false" aria-controls="map-drawer" aria-label="查找地点">'+ico('search')+'<span>地点</span><kbd>/</kbd></button>'+
      btn('dismiss','close','关闭地图','<kbd>Esc</kbd>')+'</header>'
    return header+'<div class="map-column"><div class="map-sheet">'+
      '<button type="button" class="map-surface" aria-label="路线地图。点击空白处标记，拖动或双指缩放。键盘用方向键移动，回车标记中心，加减号缩放，Home 键定位。">'+
      '<canvas class="map-full"></canvas><i class="map-aim"></i></button><span class="map-tip" hidden></span>'+tools+'</div>'+
      '<div class="map-choice" role="status" aria-live="polite" aria-atomic="true"></div>'+
      '</div><section id="map-drawer" class="place-column" aria-label="地点" tabindex="-1" hidden>'+search+
      '<div id="place-list" aria-label="地点列表"></div>'+stop+back+'</section>'
  }
}

// SPDX-License-Identifier: MIT
import {World} from '../kernel/world'
import type {Controls} from './input'
import type {HUD} from '../ui/hud'
import type {View} from '../view/scene'
import type {Save,Recording} from '../kernel/protocol'
import {validateSave} from '../kernel/restore'
import type {Vec} from '../content/schema'
import type {CampusUI,ExtraHost} from './extraApi'
import * as inventory from '../systems/inventory'
import * as art from '../ui/bagArt'
import * as gfx from './extraGraphics'
import {dayAction,earnKeepsake,restock,withinReach,newDay,readDay,everydayKey,type Stash} from '../systems/campusBag'
import {drawChest} from '../view/itemChest'
import {createAvatar} from '../view/avatar'
import {esc} from '../ui/icons'
import {placement} from '../systems/acoustics'
import {dist,plane} from '../kernel/math'
import {mountExtra} from './extraInstall'
import {GameMarket} from './market'
import './backpack.css'

const {button,icon,close,grid,metrics,detail,gauge}=art
const {campusItems,bagLimit,lockerLimit}=inventory
// Reusable items open the existing campus tools and keep their usual
// controls, records and permissions. Only consumables spend a unit.
const tools=new Map([
  ['notebook',{action:'missions',label:'翻看任务',icon:'tasks',hint:'查阅当前任务和进度，选一件想做的事。'}],
  ['map',{action:'map',label:'展开地图',icon:'map',hint:'查看校园地图和楼层，选择路线或标记目的地。'}],
  ['watch',{action:'weather',label:'查看时间和天气',icon:'watch',hint:'查看校园时间、季节与天气变化。'}],
  ['stopwatch',{action:'activities',label:'挑选活动',icon:'timer',hint:'查找可以参加的校园活动和计时挑战。'}],
  ['film',{action:'album',label:'查看相册',icon:'camera',hint:'查看已经拍下的校园照片。'}],
  ['camera',{action:'camera-kit',label:'取出相机',icon:'camera',hint:'调用校园里的晴川 35。右键取景，左键拍照，R 变焦，G 放下。照片会存入手机相册。'}],
])

export function attachBackpack(w:World,v:View,c:Controls,hud:HUD,body:ArrayBuffer):CampusUI{
  const layer=document.createElement('div'),panel=document.createElement('section'),overlay=document.createElement('div')
  const hint=document.createElement('button'),toast=document.createElement('div')
  layer.id='campus-bag'
  hint.className='bag-near';hint.hidden=true;hint.type='button'
  panel.className='bag-panel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','随身背包')
  toast.className='bag-toast';toast.setAttribute('role','status');toast.hidden=true
  layer.append(hint,overlay,panel,toast)
  document.getElementById('game')!.append(layer)
  let timer=0
  function notice(message:string){
    clearTimeout(timer)
    toast.textContent=message;toast.hidden=false
    timer=window.setTimeout(()=>toast.hidden=true,2550)
  }
  let day=newDay(),locked=false,snapshot:string|null=null
  try{snapshot=localStorage.getItem(everydayKey);day=readDay(snapshot)}catch{locked=true}
  const chests=day.stashes.map(s=>drawChest(s.p,s.kind,s.yaw))
  chests.forEach(ch=>v.scene.add(ch.root))
  const nearby=()=>day.stashes.find(s=>withinReach(w,s))
  // On the pitch B can still return a loose ball before training starts.
  const ballReset=()=>!!w.football.context()?.zone
  const roaming=()=>c.active&&!hud.editing&&!v.transit?.active&&!v.phoneLens&&!v.cinema&&!c.replying()&&
    !w.challenge&&!w.state.football&&!w.state.training&&!w.state.badminton&&!w.actor.racket&&!w.actor.riding&&
    !w.actor.transition&&!hud.phone.open&&!hud.worldMap.open
  // Do not steal the normal Use key from vehicles, people and held objects.
  const quickStash=()=>roaming()&&!w.actor.held&&!w.parcelPrompt()&&!w.floorTransfer&&nearby()&&
    !w.focus()&&!w.seatChoice()&&!w.panelFocus()&&
    !w.society.touch()&&!w.society.errands.target()&&!w.society.errands.greeting()&&!w.society.objective()
  let current:Stash|undefined,selected='',tab='bag',shown=false,launching=false
  let installed:Awaited<ReturnType<typeof mountExtra>>|undefined
  let previous:Save|undefined,base:Save|undefined,priorRecording:Recording|undefined,oldCamera:{first:boolean;zoom:number;cinema:boolean}|undefined
  const market=new GameMarket(w.def.version,!window.__packed&&/^https?:$/.test(location.protocol))
  hud.phone.connectMarket(market)
  function syncDay(){
    if(locked)return
    try{
      const text=localStorage.getItem(everydayKey)
      if(text===snapshot)return
      day=readDay(text);snapshot=text
      if(current)current=nearby()
      if(shown&&!previous)render()
      return true
    }catch{locked=true;notice('本机背包记录异常，已暂停写入')}
  }
  function save(){
    // A stale tab must not replace the other tab's pickups on its next
    // walking tick, even when the storage event is still pending.
    if(syncDay()){notice('背包已在其他窗口更新，请重新操作');return}
    if(locked)return
    try{
      const text=JSON.stringify(day)
      localStorage.setItem(everydayKey,text)
      snapshot=text
    }catch{locked=true;notice('本地空间不足，随身物品仅在本次有效')}
  }
  window.addEventListener('storage',event=>{
    if(event.key===everydayKey||event.key===null)syncDay()
  })
  function modal(visible:boolean,resume=true){
    if(shown!==visible){
      shown=visible
      hud.modalMode(visible)
      panel.hidden=!visible
      if(!visible&&resume){v.renderer.domElement.focus({preventScroll:true});c.mouse.resume()}
    }
    layer.classList.toggle('bag-open',shown)
    if(visible)hint.hidden=true
    toast.hidden=true
  }
  let lastFoot:Vec=[...w.actor.p]
  function exit(){
    if(!previous)return
    const mounted=installed
    installed=undefined
    w.activityAllows=undefined
    if(priorRecording){
      c.reset()
      w.load(previous)
      // World.load creates a fresh replay base. The trip has its own
      // timeline, so resume the original campus log at the saved tick.
      delete w.recording.base;delete w.recording.truncated
      Object.assign(w.recording,priorRecording)
      priorRecording=undefined
    }
    if(oldCamera){v.first=oldCamera.first;v.zoom=oldCamera.zoom;v.cinema=oldCamera.cinema}
    previous=undefined;oldCamera=undefined;overlay.replaceChildren()
    lastFoot=[...w.actor.p]
    document.body.classList.remove('campus-extra')
    try{mounted?.unmount()}finally{
      panel.replaceChildren()
      modal(false)
    }
    hud.notice('已回到校园','walk')
  }
  function resetForActivity(){
    if(!previous)throw Error('未进入活动')
    if(!base){
      const fresh=new World(w.def)
      try{fresh.step();base=fresh.save()}finally{fresh.dispose()}
    }
    if(!priorRecording){
      validateSave(w,previous)
      priorRecording={...w.recording}
    }
    w.activityAllows=undefined
    w.load(base)
    const style=previous.state.appearance
    if(style)w.run({type:'appearance',...style,reel:false})
    if(previous.state.playerPortrait)w.run({type:'portrait',id:'player',appearance:previous.state.playerPortrait,replace:true})
    v.first=false;v.cinema=false;v.zoom=5.3
  }
  const host:ExtraHost={world:w,view:v,sound:hud.sound,placement,overlay,panel,gfx,inventory,art,avatar:()=>createAvatar(body),
    chest:drawChest,esc,modal,exit,notice,resetForActivity}
  function station(){
    if(tab==='locker')return day.locker
    if(tab==='near'&&current)return current.items
    return day.bag
  }
  function render(){
    if(!shown||previous)return
    const currentTab=(code:string,title:string,symbol:string)=>button('tab:'+code,title,symbol,tab===code?'chosen':'')
    const title=tab==='bag'?'随身背包':tab==='locker'?'储物柜':tab==='near'?current?.name:'校园物资点'
    const items=station()
    if(!items[selected])selected=Object.keys(items)[0]??''
    const t=campusItems.get(selected)
    let content:string
    if(tab==='sites'){
      const sites=day.stashes.map((s,i)=>({s,i,d:dist(s.p,w.actor.p)})).sort((a,b)=>a.d-b.d)
      content='<section class="bag-sites"><p>点击地点查看路线或直接到达，地库可标记位置。靠近后按 B 打开「附近」。每天零点补充食物和饮品。</p>'+
        sites.map(({s,i,d})=>{
          const n=inventory.measure(s.items,campusItems).count
          return '<button data-bag="mark:'+i+'">'+icon('pin')+'<span><b>'+esc(s.name)+'</b><small>'+
            (n?esc(Object.keys(s.items).map(k=>campusItems.get(k)!.name).join(' · ')):'空位，可寄存物品')+
            '</small></span><strong>'+Math.ceil(d)+' m</strong>'+icon('go')+'</button>'
        }).join('')+'</section>'
    }else{
      const limit=tab==='bag'?bagLimit:lockerLimit
      const other=tab==='bag'?'store':tab==='near'?'pick':'get'
      const verb=tab==='bag'?'存入储物柜':'装入背包'
      const tool=tools.get(selected),consumable=t&&['drink','food','aid'].includes(t.kind)
      const info=tool?.hint??(consumable?'使用后恢复 '+t.power+' 点活力。':'可以随身携带，也可以存入个人储物柜。')
      const use=tool?button('tool:'+selected,tool.label,tool.icon,'main'):
        consumable?button('use:'+selected,'使用','heart','main',day.energy>=100):''
      const card=t?detail(t)+'<p>'+esc(info)+'</p>'+
        '<div class="bag-choices">'+(tab==='bag'?use:'')+
        button(other+':'+selected,verb,tab==='bag'?'locker':'bag',tab==='bag'?'':'main')+
        (tab==='bag'&&current?button('put:'+selected,'放回身边的物资袋','box'):'')+'</div>':detail()
      content='<section class="bag-bins">'+metrics(items,campusItems,limit)+grid(items,campusItems,selected,tab==='bag'?12:Math.max(8,inventory.measure(items,campusItems).slots))+
        (tab==='near'?button('gather','全部拾取','open','main',!t):tab==='locker'?'<small>首次完成校园活动可获得纪念物，已领取 '+day.rewards.length+' 份。</small>':'')+'</section><section class="bag-side">'+card+
        '<div class="bag-energy">'+icon('heart')+' 活力 <b>'+day.energy+' / 100</b>'+gauge(day.energy,100)+'</div></section>'
    }
    panel.innerHTML='<div class="bag-window"><header><div><small>WUSHAN　 /　校园生活</small><h2>'+esc(title)+'</h2></div>'+close('close')+'</header>'+
      '<nav>'+currentTab('bag','背包','bag')+currentTab('locker','储物柜','locker')+(current?currentTab('near','附近','box'):'')+currentTab('sites','物资点','map')+button('tab:extras','应用市场','download')+'</nav>'+
      '<div class="bag-content">'+content+'</div><footer>'+icon(locked?'warn':'check')+(locked?'本地记录不可用，当前进度仅本次有效':'保存在本机 · 漫游和扩展各自存放')+'<span>ESC　返回</span></footer></div>'
  }
  function open(page='bag'){
    syncDay()
    current=nearby()
    tab=page==='near'&&!current?'bag':page
    selected=''
    modal(true);render()
  }
  market.onLaunch=async(item,bytes)=>{
    const canOpen=()=>!previous&&!shown&&!hud.editing&&!v.transit?.active&&hud.phone.page==='market'
    if(hud.roomInUse?.())throw Error('请先退出五山同行房间，再开始单机玩法')
    if(launching||!canOpen())throw Error('请在校园漫游时打开应用市场')
    launching=true
    try{
      const pending=await mountExtra(bytes,host,item)
      if(!canOpen()||hud.roomInUse?.()){
        pending.unmount()
        throw Error('已取消启动，请回到校园后重试')
      }
      try{
        previous=w.save()
        installed=pending
        oldCamera={first:v.first,zoom:v.zoom,cinema:v.cinema}
        hud.closeForActivity()
        modal(true)
        document.body.classList.add('campus-extra')
        if(!installed.session.handle('open'))throw Error('无法进入玩法')
      }catch(e){
        if(previous)exit()
        else pending.unmount()
        c.onAction('market')
        throw e
      }
    }finally{launching=false}
  }
  hint.onclick=()=>open('near')
  panel.addEventListener('click',e=>{
    if(previous||launching)return
    const op=(e.target as Element).closest<HTMLElement>('[data-bag]')?.dataset.bag
    if(!op)return
    const [name,id]=op.split(':')
    if(name==='close'){modal(false);return}
    if(name==='tool'){
      const item=tools.get(id)
      if(tab!=='bag'||!item||!day.bag[id])return
      if(item.action==='camera-kit'){
        const camera=w.tools.find(e=>e.grip?.tool==='camera')
        if(!camera){notice('当前地图没有相机');return}
        if(w.actor.held===camera.id){modal(false);return}
        if(w.actor.held||w.actor.seated||w.actor.riding||w.state.parcel){notice('请先收件、放下手中物品并站稳');return}
        modal(false)
        w.request({type:'equip',id:camera.id})
      }else{
        modal(false,false)
        c.onAction(item.action)
      }
      return
    }
    if(name==='mark'){
      const site=day.stashes[Number(id)]
      if(site?.anchor&&w.defs.has(site.anchor)){
        modal(false,false)
        hud.enterMap(site.anchor)
      }else if(site&&w.containsPin(site.p)){
        modal(false);w.request({type:'pin',p:[...site.p]});notice('已标记 · '+site.name)
      }
      return
    }
    if(name==='tab'&&id==='extras'){
      modal(false,false)
      c.onAction('market')
      return
    }
    if(name==='tab'){tab=id;selected=''}
    else if(name==='select')selected=id
    else{
      if(current&&!withinReach(w,current)){open();return}
      notice(dayAction(day,name,id,current));save()
    }
    render()
  })

  window.addEventListener('keydown',e=>{
    if(e.metaKey||e.altKey||e.ctrlKey||e.isComposing||hud.editing)return
    const key=e.code
    if(previous){
      if(!installed?.session.key(e)&&!shown)return
      if((key==='Enter'||key==='Space'||key==='Tab')&&shown&&e.target instanceof HTMLButtonElement&&panel.contains(e.target))return
    }else if(shown){
      if(['Enter','Space','Tab'].includes(key))return
      if(!launching&&!e.repeat&&(key==='Escape'||key==='KeyB'||key==='KeyP'))modal(false)
    }else{
      if(key==='KeyB'){
        if(!roaming()||ballReset())return
      }else if(key!=='KeyE'||!quickStash())return
      if(!e.repeat)open(key==='KeyB'?'bag':'near')
    }
    e.preventDefault();e.stopImmediatePropagation()
  },true)
  const api:CampusUI={
    market,
    get blocked(){return shown},get inActivity(){return !!previous},panel,
    snapshot(){return structuredClone(day)},
    prepareRestore(data){
      // Validate before the kernel touches the current world. A legacy
      // save without backpack data leaves today's belongings intact.
      if(data===null)throw Error('invalid-backpack')
      const restored=data===undefined?undefined:readDay(JSON.stringify(data))
      return ()=>{
        lastFoot=[...w.actor.p]
        if(!restored)return
        current=undefined;day=restored;save()
      }
    },
    route(action){
      if(previous)return !!installed?.session.handle(action)
      if(shown){
        if(action==='escape'&&!launching)modal(false)
        return true
      }
      if(action==='open-bag'){open();return true}
      if(action==='use'&&c.active&&quickStash()){
        open('near');return true
      }
      return false
    },
    beforeStep(){if(previous)installed?.session.beforeStep()},
    afterStep(events){
      if(previous){installed?.session.afterStep(events);return}
      if(events.length){
        const earned=earnKeepsake(day,events),refill=restock(day,events)
        if(earned.length||refill)save()
        if(earned.length)notice('已存入储物柜 · '+earned.join('、'))
        else if(refill)notice('新的一天 · 校园食品和饮品已补充')
      }
      if(w.state.tick%15!==0)return
      const a=w.actor,d=plane(a.p,lastFoot);lastFoot=[...a.p]
      if(!a.riding&&!a.seated&&a.grounded&&d>0&&d<1.8){
        day.distance+=d
        if(day.distance>=40){day.distance-=40;day.energy=Math.max(0,day.energy-1);save()}
      }
    },
    status(){return {visible:shown,section:previous?'extension':tab,installed:installed?.item.title??market.ready[0]?.title??null,
      everyday:structuredClone(day),session:previous?installed?.session.status():null}}
  }
  v.onCampusFrame=dt=>{
    const near=!previous&&!shown&&roaming()?nearby():undefined
    hint.hidden=!near
    if(near){
      const key=quickStash()?'E':ballReset()?'手机 · 背包':'B · 附近'
      if(hint.dataset.stash!==near.name+key){
        hint.dataset.stash=near.name+key
        hint.innerHTML=icon('open')+esc(near.name)+' <kbd>'+key+'</kbd>'
      }
    }
    chests.forEach(({root,lid},i)=>{
      const stash=day.stashes[i]
      root.visible=!previous&&dist(w.actor.p,stash.p)<60
      if(root.visible)lid.rotation.x+=((current===stash&&shown||!Object.keys(stash.items).length?-1.23:0)-lid.rotation.x)*Math.min(dt*10,1)
    })
    if(previous)installed?.session.draw(dt)
  }
  if(location.hash==='#backpack')queueMicrotask(()=>open())
  return api
}

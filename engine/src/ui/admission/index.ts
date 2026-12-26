// SPDX-License-Identifier: MIT
import {cleanNick,nicknameIssue,suggestions} from '../../content/studentName'
import {firstPrint,nickname,printNumber,shufflePrint,facesFor,tryFace,type ContactPrint} from '../../app/admissionLook'
import {genderOf} from '../../content/portraitPresets'
import {portraitRanges,type Portrait} from '../../content/portrait'
import type {Cage} from '../../view/atelier/cage'
import {ico,esc} from '../icons'
import {studio,type Framing} from '../atelier/stage'
import {controlNames,controlTabs,identity,renderPane,styleChange,track} from './controls'
import {download,rollIcon,signature,souvenir} from './print'
import {parts,syncTuning,validSlot} from './tuning'
import {recipes,type Axis} from '../atelier/catalogue'
import './book.css'

interface Options{
  body:ArrayBuffer
  cage:Cage
  enter:boolean
  cover?:string
  profile?:Portrait
  alias?:string
  folio?:string
  cancel:()=>void
  shutter:()=>void
  error:(reason:string)=>void
  apply:(alias:string,model:Portrait,station:string,folio:string,print:ImageData)=>boolean
}

const plate=(selector:string)=>typeof document==='undefined'?'':document.querySelector<HTMLImageElement>(
  '#boot '+selector+' img')?.dataset.plate??''
const campus=plate('.ws-alley .ws-back')
const petals=plate('.ws-bough')
const zooms={face:'近照',bust:'半身',whole:'全身'}
const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
const locationList=(cover?:string)=>[
  ['',cover??'泰山体育馆','先在校园里随便逛逛','compass'],
  ['supper','西园饭堂','小宁在等人帮忙送饭。','pin'],
  ['stairs','泰山 7 栋','楼下有人在等跑友。','walk'],
  ['dorm','启林南 37 栋','去找林澈，试一局软弹赛。','flag']
] as const

const title=()=>'<div class="ad-school"></div>'+
  '<div class="ad-title"><b>学生证</b><span>游历纪念</span></div>'
function page(o:Options,alias:string){
  const stops=locationList(o.cover)
  return '<div class="ad-light"></div><div class="ad-shell">'+
    '<header><h1 id="ad-heading">'+ico('shutter')+'五山照相馆<span>我的形象</span></h1>'+
      '<button type="button" data-id="skip">'+(o.enter?'直接进校':'取消修改')+ico(o.enter?'next':'close')+'</button></header>'+
    '<div class="ad-book"><div class="ad-binding"></div>'+
    '<div class="ad-front" aria-hidden="true"><div class="ad-foil"></div>'+
      '<div><strong>学生证</strong><small>游 历 五 山　·　游 戏 纪 念</small></div></div>'+
    '<section class="ad-lens" aria-label="角色预览">'+
      '<canvas class="ad-portrait" aria-label="拖动转身，滚轮缩放" tabindex="0"></canvas>'+
      '<div class="ad-marks" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'+
      '<div class="ad-zoom" role="group" aria-label="取景">'+
      '<button data-id="turn-left" aria-label="向左转">'+ico('less')+'</button>'+
      Object.entries(zooms).map(([id,name])=>'<button type="button" data-id="zoom-'+id+'">'+name+'</button>').join('')+
      '<button data-id="turn-right" aria-label="向右转">'+ico('more')+'</button></div>'+
      '<button class="ad-centre" data-id="front" aria-label="看向镜头">'+ico('axes')+'<span>正面</span></button>'+
    '</section><div class="ad-paper">'+
      '<div class="ad-head">'+title()+'</div>'+
      '<div class="ad-ident">'+identity(alias)+'</div>'+
      '<nav aria-label="调整形象" class="ad-tabs"></nav><div class="ad-pane"></div>'+
      '<div class="ad-footer">'+
      '<button data-id="shuffle">'+rollIcon+'整套随机</button>'+
      '<button data-id="undo" aria-label="撤销上一步" disabled>'+ico('undo')+'</button>'+
      '<button class="ad-primary" data-id="shoot" disabled>'+ico('camera')+'拍证件照</button></div>'+
    '</div><div class="ad-check" hidden>'+
      '<div class="ad-display"><canvas class="ad-print"></canvas></div>'+
      '<section class="ad-destinations"><div class="ad-greeting"></div>'+
      (o.enter?'<h2>第一站，去哪儿？</h2><div class="ad-stops" role="group" aria-label="第一站">'+
        stops.map(([key,name,story,icon],i)=>'<button type="button" data-id="station-'+key+'" aria-pressed="'+(i===0)+'">'+
          ico(icon)+'<span>'+esc(name)+'<small>'+esc(story)+'</small></span>'+ico('check')+'</button>').join('')+'</div>':
        '<h2>这张怎么样？</h2><p>收好学生证，换上这身造型。<br>再来拍照，还是从手机的设置里进。</p>')+
        '<div class="ad-footer"><button type="button" data-id="retake">'+ico('left')+'重拍</button>'+
          '<button type="button" data-id="save" aria-label="保存学生证图片">'+ico('download')+'<span>保存图片</span></button>'+
          '<button type="button" class="ad-primary" data-id="confirm">'+(o.enter?'进入校园':'换上造型')+ico('next')+'</button>'+
        '</div></section></div><div class="ad-flash"></div>'+
    '</div><div role="status" aria-live="polite" class="ad-note"></div></div>'
}
export function openBook(o:Options){
  const root=document.createElement('div')
  root.className='admission'
  root.toggleAttribute('data-entry',o.enter)
  root.setAttribute('role','dialog');root.setAttribute('aria-modal','true')
  root.setAttribute('aria-labelledby','ad-heading')
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!
  const control=(action:string)=>find<HTMLButtonElement>('[data-id="'+action+'"]')
  const initial=firstPrint(o.profile?genderOf(o.profile):'female',o.profile)
  let seed=Math.floor(Math.random()*1000000),draft=initial,part=0,mode=0,yaw=0,framing:Framing='face',start=''
  let timer=0,folio=o.folio
  let pending=false,closed=false,ready=false,drag:number|undefined,lastX=0,lastY=0
  let acceptedPrint:ImageData|undefined
  const pageOf=(p:ContactPrint)=>Math.max(0,Math.floor(facesFor(genderOf(p.model)).findIndex(f=>f.id===p.preset)/3))
  let group=pageOf(initial)
  const changes:ContactPrint[]=[]
  root.innerHTML=page(o,o.alias??suggestions([])[0])
  root.tabIndex=-1
  const canvas=find<HTMLCanvasElement>('.ad-portrait'),area=find('.ad-pane'),notice=find('.ad-note')
  const alias=find<HTMLInputElement>('#ad-nick'),print=find<HTMLCanvasElement>('.ad-print')
  const review=find('.ad-check')
  const shutter=control('shoot'),back=control('undo')
  const paper=find('.ad-paper'),lens=find('.ad-lens')
  if(campus)find('.ad-light').style.backgroundImage='url("'+campus+'")'
  if(petals)root.style.setProperty('--ad-leaves','url("'+petals+'")')
  const brand=signature()
  if(brand){
    const mark=new Image()
    mark.src=brand.src;mark.alt='华南农业大学'
    find('.ad-school').append(mark)
    find('.ad-foil').style.maskImage='url("'+brand.src+'")'
  }else{
    find('.ad-school').textContent='华南农业大学'
    find('.ad-foil').textContent='华南农业大学'
  }
  document.querySelector('.admission.ad-leaving')?.remove()
  document.body.append(root)
  root.focus({preventScroll:true})
  let stage:ReturnType<typeof studio>
  try{
    stage=studio(canvas,o.body,o.cage,degrees=>{
      yaw=degrees
      if(!ready){ready=true;shutter.disabled=false;root.classList.add('ad-ready')}
    },o.error)
  }catch(e){root.remove();throw e}
  const note=(msg='')=>{notice.textContent=msg}
  function frame(f:Framing){
    framing=f
    stage.set({framing,spin:false})
    if(f==='whole')stage.scale(.98)
    else if(f==='bust')stage.scale(.92)
    else stage.scale(1.08)
    for(const key of Object.keys(zooms))control('zoom-'+key).setAttribute('aria-pressed',String(key===framing))
  }
  function remember(){
    changes.push(draft)
    if(changes.length>40)changes.shift()
    back.disabled=false
  }
  function refresh(keep=false){
    const offset=keep?area.querySelector('.ad-scroll')?.scrollTop:0
    note()
    find('.ad-gender').innerHTML=controlNames(genderOf(draft.model))
    find('.ad-tabs').innerHTML=controlTabs(mode)
    renderPane(area,draft,mode,part,group)
    if(offset)area.querySelector('.ad-scroll')?.scrollTo(0,offset)
    stage.fit(draft.model)
    stage.stamps([...area.querySelectorAll<HTMLCanvasElement>('canvas[data-sample]')].map(tile=>({
      model:tryFace(draft.model,tile.dataset.sample!).model,canvas:tile,kind:'look'
    })))
    back.disabled=!changes.length
  }
  function set(value:ContactPrint){
    remember();draft=value;group=pageOf(value);refresh()
  }
  function edit(){
    review.hidden=true;paper.inert=lens.inert=false
    root.classList.remove('ad-developed')
    stage.compose(false)
    stage.set({motion:reduce()?'pose':'idle'})
    shutter.focus({preventScroll:true});note()
  }
  function take(){
    if(!ready||pending||closed)return
    const photo=document.createElement('canvas')
    photo.width=640;photo.height=800
    const issue=nicknameIssue(cleanNick(alias.value))
    if(issue){note(issue);alias.focus();return}
    const title=alias.value=nickname(alias.value)
    pending=shutter.disabled=true
    stage.compose(true)
    root.classList.add('ad-focus')
    paper.inert=lens.inert=true
    timer=window.setTimeout(()=>{
      if(closed)return
      if(!stage.photograph(photo,develop))develop(false)
    },reduce()?0:265)
    function develop(ok:boolean){
      if(closed)return
      pending=false;shutter.disabled=false
      paper.inert=lens.inert=ok
      root.classList.remove('ad-focus')
      if(!ok){edit();note('这张没拍到，再拍一张。');return}
      o.shutter()
      folio??=printNumber(draft.model)
      acceptedPrint=souvenir(print,photo,folio,title)
      review.hidden=false
      root.classList.add('ad-developed')
      find('.ad-greeting').textContent=title+'，你好。'
      control('confirm').focus({preventScroll:true})
      note()
    }
  }
  function perform(action:string){
    if(closed)return
    if(action==='skip'){o.cancel();return}
    if(pending)return
    const [key,id]=action.split('-')
    if(!review.hidden){
      if(key==='station'){
        start=id
        for(const b of root.querySelectorAll<HTMLButtonElement>('.ad-stops button'))
          b.setAttribute('aria-pressed',String(b.dataset.id===action))
      }
      if(key==='retake')edit()
      if(key==='save')download(print,folio!)
      if(key==='confirm'&&!o.apply(nickname(alias.value),draft.model,start,folio!,acceptedPrint!))note('没有保存成功，请重新拍照。')
      return
    }
    switch(key){
      case 'alias':{
        alias.value=suggestions([alias.value])[0];note();break
      }
      case 'male':case 'female':
        if(key!==genderOf(draft.model))set(firstPrint(key))
        break
      case 'mode':mode=+id;refresh();frame(mode===3?'whole':'face');break
      case 'part':part=+id;refresh();frame(parts[part][0]==='身形'?'bust':'face');break
      case 'natural':
        if(validSlot(id)&&draft.model[id]!=='auto'){
          remember();draft={...draft,model:{...draft.model,[id]:'auto'}};refresh(true)
        }
        break
      case 'shuffle':set(shufflePrint(draft,++seed));break
      case 'undo':if(changes.length){draft=changes.pop()!;group=pageOf(draft);refresh(true)}break
      case 'next':case 'prev':case 'group':{
        const count=Math.ceil(facesFor(genderOf(draft.model)).length/3)
        group=key==='group'?+id:(group+(key==='next'?1:count-1))%count
        refresh();break
      }
      case 'face':
        if(draft.preset!==id){
          remember();draft=tryFace(draft.model,id);stage.fit(draft.model)
          for(const b of area.querySelectorAll<HTMLButtonElement>('.ad-faces button'))
            b.setAttribute('aria-pressed',String(b.dataset.id===action))
        }
        break
      case 'cut':case 'dye':case 'kit':{
        const model=styleChange(draft.model,key,id)
        if(!model)break
        remember();draft={...draft,model};stage.fit(model)
        for(const b of area.querySelectorAll<HTMLButtonElement>('[data-id^="'+key+'-"]'))
          b.setAttribute('aria-pressed',String(b.dataset.id===action))
        break
      }
      case 'zoom':frame(id as Framing);break
      case 'turn':stage.face(yaw+(id==='left'?-38:38));break
      case 'front':stage.face(0);frame(framing);break
      case 'shoot':take();break
    }
  }
  root.addEventListener('click',e=>{
    const b=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-id]')
    if(!b||b.disabled)return
    const action=b.dataset.id!
    perform(action)
    if(!closed&&e.detail===0&&!b.isConnected)control(action)?.focus({preventScroll:true})
  })
  let sliding:HTMLInputElement|undefined
  area.addEventListener('input',e=>{
    const input=e.target
    if(!(input instanceof HTMLInputElement)||!review.hidden||pending)return
    const {ink,axis}=input.dataset
    if(sliding!==input){remember();sliding=input}
    if(validSlot(ink)&&/^#[0-9a-f]{6}$/i.test(input.value)){
      draft={...draft,model:{...draft.model,[ink]:input.value}}
    }else if(axis&&Object.hasOwn(portraitRanges,axis)){
      track(input)
      draft={model:{...draft.model,[axis]:input.valueAsNumber},preset:part<4?undefined:draft.preset}
    }else return
    syncTuning(area,draft.model)
    stage.fit(draft.model)
  })
  area.addEventListener('change',e=>{
    sliding=undefined
    const menu=e.target
    if(!(menu instanceof HTMLSelectElement)||!review.hidden||pending)return
    const choice=recipes[menu.dataset.feature!]?.[Number(menu.value)]
    if(!choice)return
    remember()
    draft={model:{...draft.model,...choice[1]}}
    for(const line of area.querySelectorAll<HTMLInputElement>('input[data-axis]')){
      line.value=String(draft.model[line.dataset.axis as Axis])
      track(line)
    }
    syncTuning(area,draft.model)
    stage.fit(draft.model)
  })
  canvas.addEventListener('pointerdown',e=>{
    if(drag!==undefined||e.button!==0)return
    drag=e.pointerId;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture(drag)
  })
  canvas.addEventListener('pointermove',e=>{
    if(drag!==e.pointerId)return
    stage.orbit((e.clientX-lastX)/canvas.clientWidth,(e.clientY-lastY)/canvas.clientHeight)
    lastX=e.clientX;lastY=e.clientY
  })
  canvas.addEventListener('lostpointercapture',()=>{drag=undefined})
  canvas.addEventListener('wheel',e=>{e.preventDefault();stage.scale(Math.exp(Math.sign(e.deltaY)*.09))},{passive:false})
  root.addEventListener('keydown',e=>{
    if(e.isComposing||e.defaultPrevented)return
    if(e.key==='Escape'){
      e.preventDefault()
      if(!review.hidden)edit()
      else if(document.activeElement===alias)alias.blur()
      else perform('skip')
    }else if(e.target===canvas&&['ArrowLeft','ArrowRight','Home'].includes(e.key)){
      e.preventDefault();perform(e.key==='Home'?'front':e.key==='ArrowLeft'?'turn-left':'turn-right')
    }else if(e.key==='Enter'&&e.target===alias){
      e.preventDefault();alias.blur()
    }else if(e.key==='Tab'){
      const eligible=[...root.querySelectorAll<HTMLElement>('input,select,button:not(:disabled),[tabindex="0"]')]
        .filter(el=>el.offsetWidth>0&&!el.closest('[inert]'))
      const cur=eligible.indexOf(document.activeElement as HTMLElement),n=eligible.length
      if(n&&(cur<0||e.shiftKey&&cur===0||!e.shiftKey&&cur===n-1)){
        e.preventDefault();eligible[e.shiftKey?n-1:0].focus()
      }
    }
  })
  try{frame('face');refresh()}catch(e){stage.dispose();root.remove();throw e}
  return {dispose(issued=false){
    closed=true;clearTimeout(timer);stage.dispose()
    if(!issued||review.hidden||reduce()){root.remove();return}
    // Release input and WebGL immediately. Only the paper stays on top
    // of the first live frames. A new visit may interrupt this transition.
    root.inert=true;root.classList.add('ad-leaving')
    root.addEventListener('animationend',e=>{if(e.target===root)root.remove()})
    window.setTimeout(()=>root.remove(),560)
  }}
}

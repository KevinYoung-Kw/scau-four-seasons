'use strict'
const $=s=>document.querySelector(s)
const {zones,menu,photos,game,web}=JSON.parse($('#data').textContent)
$('#data').remove()
$('#home').hidden=!web
const play=game+(web&&new URLSearchParams(location.search).get('quality')==='clear'?'?quality=clear':'')
const field=$('#find'),list=$('#places'),choices=$('#choices'),go=$('#play'),tabs=$('#tabs')
const button=(parent,text,fn)=>{
  const b=document.createElement('button')
  b.textContent=text
  b.onclick=fn
  parent.append(b)
  return b
}
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s·.\-]/g,'').replace(/楼顶|屋顶/g,'屋面').replace(/游泳池|泳池/g,'游泳场')
const text=(parent,tag,value)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e}
const visible=(item)=>{if(!item)return
  const child=item.getBoundingClientRect(),box=list.getBoundingClientRect()
  if(child.top<box.top)list.scrollTop+=child.top-box.top-5
  else if(child.bottom>box.bottom)list.scrollTop+=child.bottom-box.bottom+5
}
// An alias belongs to a specific arrival, not just the surrounding site.
const aliases=new Map(menu.flatMap(s=>s.points.map(p=>[p.id,[p.label,...(p.aliases||[])].map(norm)])))
let area='',active,point,hits=menu,needle=''
const tabsById=new Map()
for(const [id,label] of [['','全部'],...Object.entries(zones)]){
  tabsById.set(id,button(tabs,label,()=>{area=id;field.value='';filter(null,true)}))
}
// Only request thumbnails near the visible directory, and one large view.
const thumbs=web&&'IntersectionObserver' in window?new IntersectionObserver(entries=>{
  for(const {isIntersecting,target}of entries)if(isIntersecting&&target.isConnected){
    thumbs.unobserve(target)
    target.src=photos[target.dataset.id][1]
  }
},{root:list,rootMargin:'90px 0px'}):null
let loading
async function picture(id){
  const old=$('#photo'),retry=$('#retry')
  if(loading?.dataset.id===id)return
  loading?.removeAttribute('src')
  loading=null
  retry.hidden=true
  if(old.dataset.id===id){old.removeAttribute('aria-busy');return}
  old.setAttribute('aria-busy','true')
  const next=loading=new Image()
  next.id='photo'
  next.dataset.id=id
  next.alt=active.name+' · '+point.label+'游戏画面'
  next.fetchPriority='high'
  for(const url of photos[id]){
    next.src=url
    try{await next.decode()}catch{if(loading!==next)return;continue}
    if(loading!==next)return
    old.replaceWith(next)
    loading=null
    return
  }
  loading=null
  old.removeAttribute('src')
  delete old.dataset.id
  old.removeAttribute('aria-busy')
  retry.hidden=false
}
$('#retry').onclick=()=>picture(point.id)
function preview(id,push=true){
  point=active.points.find(p=>p.id===id)
  picture(id)
  go.setAttribute('href',play+'#'+id)
  go.setAttribute('aria-label','从'+active.name+' · '+point.label+'出发')
  for(const b of choices.children)b.setAttribute('aria-pressed',b.dataset.id===id)
  const hash='#'+id
  const method=push&&web&&location.hash!==hash?'pushState':'replaceState'
  try{history[method]({area,query:field.value},'',hash)}catch{if(location.hash!==hash)location.replace(hash)}
}
function choose(site,id,push=true){
  const changed=active!==site
  active=site
  const two=n=>String(n).padStart(2,'0')
  $('output').textContent=two(hits.indexOf(site)+1)+' / '+two(hits.length)
  $('#controls').style.display=hits.length>1?'flex':'none'
  for(const [index,el] of [...list.children].entries())el.setAttribute('aria-current',hits[index]===site)
  visible(list.children[hits.indexOf(site)])
  if(changed){
    $('#region span').textContent=zones[site.area]
    $('#title').textContent=site.name
    $('#note').textContent=site.description
    choices.replaceChildren()
    for(const p of site.points)button(choices,p.label,()=>preview(p.id)).dataset.id=p.id
  }
  const hit=needle&&!norm(site.name).includes(needle)&&site.points.find(p=>norm(site.name+p.label).includes(needle))?.id
  preview(id||hit||(changed?site.main:point.id),push)
}
function filter(anchor,push=false){
  needle=norm(field.value)
  for(const [id,b]of tabsById)b.setAttribute('aria-pressed',area===id)
  hits=menu.filter(s=>(!area||area===s.area)&&(!needle||
    norm(zones[s.area]+s.name+s.alias).includes(needle)||s.points.some(p=>
      norm(s.name+p.label).includes(needle)||aliases.get(p.id).some(a=>a.includes(needle)))))
  thumbs?.disconnect()
  list.replaceChildren()
  $('#total').textContent=hits.length+' 处地点'
  $('#points').textContent=hits.reduce((n,s)=>n+s.points.length,0)+' 个出发点'
  $('#panel').hidden=!hits.length
  if(!hits.length){
    const empty=text(list,'div','没有找到匹配的地点')
    empty.id='empty'
    button(empty,'查看全部',()=>{area='';field.value='';filter()})
    $('#controls').style.display='none'
    return
  }
  for(const site of hits){
    const b=button(list,'',()=>choose(site))
    b.className='place'
    const img=new Image()
    img.alt=''
    img.dataset.id=site.main
    img.decoding='async'
    img.onload=()=>img.classList.add('loaded')
    // A failed thumbnail must not leave a broken-image icon over the list.
    img.onerror=()=>{
      if(img.isConnected&&img.getAttribute('src')===photos[site.main][1])img.src=photos[site.main][0]
    }
    if(thumbs)thumbs.observe(img)
    else img.src=photos[site.main][1]
    b.append(img)
    const info=text(b,'span','')
    text(info,'strong',site.name)
    text(info,'small',zones[site.area]+'　·　'+site.points.length+' 个出发点')
  }
  const initial=hits.find(s=>s.points.some(p=>p.id===anchor))
  if(initial)return choose(initial,anchor,push)
  // Preserve manual choices and shared links. Only take a shortcut for a
  // unique destination; a shared shop name must not pick an arbitrary door.
  if(needle){
    const named=hits.find(s=>norm(s.name)===needle)
    const targets=(named?[named]:hits).flatMap(s=>
      s.points.filter(p=>aliases.get(p.id).includes(needle)).map(p=>({site:s,id:p.id})))
    if(targets.length===1)return choose(targets[0].site,targets[0].id,push)
    const exact=named||hits.find(s=>s.alias.split(/\s+/).some(a=>norm(a)===needle))
    if(exact)return choose(exact,exact.main,push)
  }
  choose(hits.includes(active)?active:hits[0],undefined,push)
}
function step(n){
  if(hits.length<2)return
  choose(hits[(hits.indexOf(active)+n+hits.length)%hits.length])
}
$('#next').onclick=()=>step(1)
$('#prev').onclick=()=>step(-1)
field.oninput=()=>filter()
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.metaKey||e.altKey||e.ctrlKey)return
  if(e.target===field){
    if(e.key==='Enter'&&hits.length){e.preventDefault();field.blur();go.focus({preventScroll:true})}
    if(e.key==='Escape'){field.value='';field.blur();filter()}
    return
  }
  if(e.key==='/'){e.preventDefault();field.focus();return}
  if(!hits.length)return
  if(['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();step(e.key==='ArrowUp'?-1:1)
    if(e.target.closest('#places'))list.querySelector('[aria-current=true]')?.focus({preventScroll:true})
  }else if(['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault()
    const delta=e.key==='ArrowLeft'?-1:1,pts=active.points
    preview(pts[(pts.indexOf(point)+delta+pts.length)%pts.length].id)
    if(e.target.closest('#choices'))choices.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
  }else if(e.key==='Enter'&&e.target===document.body){e.preventDefault();go.click()}
})
function restore(){
  const state=history.state
  area=tabsById.has(state?.area)?state.area:''
  field.value=state?.query||''
  filter(location.hash.slice(1))
}
addEventListener('popstate',restore)
addEventListener('hashchange',()=>{if(location.hash!=='#'+point?.id)restore()})
restore()

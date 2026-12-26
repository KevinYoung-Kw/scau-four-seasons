// SPDX-License-Identifier: MIT
import {esc,ico} from '../ui/icons'
import {canJoin,chooseRooms,isTopic,playing,queryRooms,topicNames,topics,type Filter} from './directory'
import {btn,fill,pictogram} from './labels'
import {endpoint,type CampusLink} from './link'
import type {Listing,Topic} from './types'

const labels={all:'全部',...topicNames}
const filters=(['all',...topics] as const).map(f=>btn('filter-'+f,labels[f])).join('')
function row(r:Listing){
  const kind=playing(r)?r.activity as Topic:r.topic
  const note=r.locked?'暂停加入':!canJoin(r)?'满员':playing(r)?'可观战':r.activity==='offer'?'正在约球':'等朋友'
  const reserved=r.seats-r.online
  return '<button type="button" class="wl-post" data-wl="go-'+esc(r.id)+'"'+(canJoin(r)?'':' disabled')+'>'+
    (kind==='walk'?ico('compass'):pictogram(kind))+
    '<span><strong>'+esc(r.title)+'</strong><small>'+topicNames[kind]+' · '+note+'</small></span>'+
    '<span>'+r.online+' / '+(r.capacity??6)+(reserved?'<small>留位 '+reserved+'</small>':'')+'</span>'+
    (r.locked?ico('lock'):!canJoin(r)?ico('friends'):ico('more'))+'</button>'
}

/** Browsing never reserves a seat. Only query this service while the board
 * is actually open and cancel pending work as soon as the player leaves. */
export class Hall{
  private shown=false
  private filter:Filter='all'
  private items:Listing[]=[]
  private request?:AbortController
  private refreshAt=0
  private error=''
  private lastAddress=''
  private get=(id:string)=>this.shell.querySelector<HTMLElement>('#wl-'+id)!
  private action=(key:string)=>this.shell.querySelector<HTMLButtonElement>('[data-wl="'+key+'"]')!
  constructor(private shell:HTMLElement,private address:()=>string,private link:CampusLink,private note:(s:string)=>void){
    this.get('filters').innerHTML=filters
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)this.stop()
      else if(this.shown)this.query()
    })
  }
  show(visible:boolean){
    if(this.shown===visible)return
    this.shown=visible;this.stop()
    if(visible){
      if(this.address()!==this.lastAddress)this.items=[]
      this.query()
    }
  }
  private stop(){
    this.request?.abort()
    this.request=undefined
    this.refreshAt=0
  }
  private query(){
    if(!this.shown||this.request||document.hidden||!['failed','offline'].includes(this.link.state))return
    this.error=''
    let url
    try{url=endpoint(this.address())}catch{
      this.error='先在房间服务里设置地址。'
      this.draw();return
    }
    const c=this.request=new AbortController()
    this.lastAddress=this.address()
    this.draw()
    queryRooms(url,this.link.world,c.signal,this.link.mods).then(items=>{
      if(c.signal.aborted)return
      this.items=items
      this.refreshAt=performance.now()+7200
    },e=>{
      if(c.signal.aborted)return
      this.items=[];this.error=e.message
    }).finally(()=>{
      if(c.signal.aborted)return
      this.request=undefined;this.draw()
    })
  }
  private draw(){
    for(const f of ['all',...topics])this.action('filter-'+f).setAttribute('aria-pressed',String(this.filter===f))
    const list=chooseRooms(this.items,this.filter),available=list.filter(canJoin),target=available.find(r=>!playing(r))
    const waiting=!!this.request&&!this.items.length
    this.action('refresh').setAttribute('aria-busy',String(!!this.request))
    this.get('total').textContent=this.error?'大厅暂不可用':waiting?'寻找房间…':available.length+' 间可加入 · 共 '+list.length+' 间'
    const hint=this.error||(waiting?'正在查询空位…':'暂时没有'+(this.filter==='all'?'':labels[this.filter])+'公开房')
    const board=this.get('halls')
    fill(board,list.length?list.map(row).join(''):'<div class="wl-empty">'+ico(this.error?'offline':'radio')+'<span>'+esc(hint)+'</span></div>')
    const title=this.filter==='all'?'创建公开房':'创建'+labels[this.filter]+'房'
    fill(this.get('making'),this.error?btn('settings','检查房间服务','wl-secondary'):
      (target?btn('quick','快速加入','wl-primary'):'')+btn('create-public',title,target?'wl-secondary':'wl-primary'))
  }
  private dial(opening:{listing:string}|{make:Topic}){
    this.stop()
    try{this.link.connect(this.address(),undefined,opening)}
    catch{this.note('请检查房间服务地址。')}
  }
  handle(key:string){
    if(!this.shown)return false
    if(key==='refresh'){this.query();return true}
    if(key.startsWith('filter-')){
      const filter=key.slice(7)
      if(filter==='all'||isTopic(filter))this.filter=filter
      this.get('halls').scrollTop=0
      this.draw();return true
    }
    if(key==='create-public'||key==='quick'||key.startsWith('go-')){
      if(key==='create-public')this.dial({make:this.filter==='all'?'walk':this.filter})
      else{
        const rooms=chooseRooms(this.items,this.filter)
        const row=rooms.find(r=>canJoin(r)&&(key==='quick'?!playing(r):r.id===key.slice(3)))
        if(row&&this.lastAddress===this.address())this.dial({listing:row.id})
        else this.query()
      }
      return true
    }
    return false
  }
  update(now:number){
    if(this.refreshAt&&now>=this.refreshAt&&!this.request){this.refreshAt=0;this.query()}
  }
}

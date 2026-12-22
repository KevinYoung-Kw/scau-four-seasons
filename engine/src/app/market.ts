// SPDX-License-Identifier: MIT
import {approvedExtras} from './knownExtras'
import {compatible,compareVersions,sizeLimit,type AppInfo,type Registry} from './marketSpec'
import {directory,download,identifyExtra,legacyKey,loadCover,type Progress} from './extraInstall'
import {library,type Library} from './marketStorage'

type Job={id:string;phase:'download'|'check'|'write'|'remove'|'open';percent:number;control:AbortController}
const message=(e:unknown,fallback:string)=>e instanceof Error&&!(e instanceof DOMException)&&
  !(e instanceof TypeError)&&!(e instanceof SyntaxError)&&/[\u4e00-\u9fff]/.test(e.message)?e.message:fallback
const eventKey='wushan.market.changed'
const signalChange=()=>{
  try{localStorage.setItem(eventKey,Date.now()+'.'+Math.random())}catch{/* the next visit rechecks the index */}
}
export interface MarketServices{
  db:Library;registry:Registry
  catalog:(signal:AbortSignal)=>Promise<AppInfo[]>
  cover:(item:AppInfo,signal:AbortSignal)=>Promise<string>
  payload:(item:AppInfo,world:string,signal:AbortSignal,progress:Progress)=>Promise<ArrayBuffer>
}
const services:MarketServices={db:library,registry:approvedExtras,catalog:directory,cover:loadCover,payload:download}

export class GameMarket {
  installed:AppInfo[]=[]
  offers:AppInfo[]=[]
  covers=new Map<string,string>()
  tab:'discover'|'installed'='discover'
  loading=false
  indexReady=false
  hiddenLegacy=false
  confirm=''
  error=''
  networkError=''
  storageError=''
  statusText=''
  job?:Job
  private revision=0
  private fetching?:AbortController
  private started=false
  private sourceReady=false
  private lastRefresh=0
  private bad=new Set<string>()
  onChange:(kind:'list'|'state'|'progress')=>void=()=>{}
  onLaunch:(item:AppInfo,bytes:ArrayBuffer)=>Promise<void>=async()=>{throw Error('当前场景无法运行玩法')}
  constructor(readonly world:string,readonly online:boolean,private api=services){}
  get ready(){return this.installed.filter(item=>this.allowed(item)&&!this.bad.has(item.hash))}
  get busy(){return !!this.job}
  get installedBytes(){return this.installed.reduce((s,x)=>s+x.bytes,0)}
  allowed(item:AppInfo){return compatible(item,this.world,this.api.registry)}
  broken(item:AppInfo){return this.bad.has(item.hash)}
  // No catalog or package request is made while entering the campus or
  // opening the handset home screen. Only small installed records are read.
  local(){
    if(this.started)return
    this.started=true
    addEventListener('storage',e=>{
      if(e.key===eventKey||e.key===legacyKey||e.key===null)void this.sync()
    })
    void this.sync()
  }
  async sync(){
    const revision=++this.revision
    try{
      const list=await this.api.db.list()
      if(this.revision!==revision)return
      this.installed=list
      this.storageError=''
    }catch{
      if(this.revision!==revision)return
      this.storageError='本机存储不可用，请允许网站保存数据后重试'
    }
    try{this.hiddenLegacy=legacyKey in localStorage}catch{this.hiddenLegacy=false}
    this.indexReady=true
    this.onChange('list')
  }
  visit(){
    this.local()
    this.confirm='';this.error='';this.statusText=''
    if(this.indexReady)void this.sync()
    if(this.online&&(!this.sourceReady||Date.now()-this.lastRefresh>60000))void this.refresh()
    if(!this.online)this.tab='installed'
    else if(!this.installed.length)this.tab='discover'
  }
  async refresh(){
    if(this.fetching||!this.online)return
    this.statusText='';this.error='';this.confirm=''
    const controller=this.fetching=new AbortController()
    const timer=setTimeout(()=>controller.abort(),15000)
    this.loading=true;this.networkError=''
    this.onChange('state')
    try{
      const apps=await this.api.catalog(controller.signal)
      this.offers=apps;this.lastRefresh=Date.now();this.sourceReady=true
      this.loading=false
      this.onChange('state')
      for(const item of apps){
        if(!item.cover||!this.allowed(item)||this.covers.has(item.cover)||controller.signal.aborted)continue
        const image=await this.api.cover(item,controller.signal).catch(()=>'')
        if(image){this.covers.set(item.cover,image);this.onChange('state')}
      }
    }catch(e){
      this.networkError=message(e,'暂时连不上应用市场，已安装的玩法仍可打开')
      if(this.installed.length&&!this.offers.length)this.tab='installed'
    }finally{
      clearTimeout(timer);this.fetching=undefined;this.loading=false;this.onChange('state')
    }
  }
  private async run(id:string,phase:Job['phase'],task:(job:Job)=>Promise<void>){
    if(this.job)return
    this.error='';this.statusText='';this.confirm=''
    const job:Job={id,phase,percent:0,control:new AbortController()}
    this.job=job;this.onChange('state')
    try{await task(job)}
    catch(e){
      const userCancel=job.control.signal.aborted&&job.control.signal.reason==='cancel'
      if(userCancel)this.statusText='已取消下载'
      else this.error=job.control.signal.aborted?'下载超时，请重试':
        e instanceof DOMException&&e.name==='QuotaExceededError'?'本机空间不足，请释放空间后重试':
        message(e,job.phase==='download'?'下载中断，请检查网络后重试':'操作未完成，请检查本机存储后重试')
      await this.sync()
    }finally{this.job=undefined;this.onChange('state')}
  }
  cancel(){
    if(this.job?.phase==='download')this.job.control.abort('cancel')
  }
  async get(id:string){
    const offer=this.offers.find(o=>o.id===id)
    if(!offer||!this.online||!this.allowed(offer)||!this.indexReady||this.storageError)return
    const old=this.installed.find(r=>r.id===id)
    if(old&&this.allowed(old)&&(compareVersions(old.version,offer.version)>0||
      old.hash===offer.hash&&!this.broken(old)))return
    return this.run(id,'download',async job=>{
      const timer=setTimeout(()=>job.control.abort('timeout'),120000)
      let data:ArrayBuffer
      try{
        data=await this.api.payload(offer,this.world,job.control.signal,loaded=>{
          const percent=Math.min(100,Math.floor(loaded*100/offer.bytes))
          if(percent===job.percent)return
          job.percent=percent;this.onChange('progress')
        })
        job.control.signal.throwIfAborted()
      }finally{clearTimeout(timer)}
      await this.install(job,data,offer)
    })
  }
  file(file:File){
    return this.run('','check',async job=>{
      if(!/\.wspack$/i.test(file.name)||!file.size||file.size>sizeLimit)throw Error('请选择有效的 .wspack 文件')
      await this.install(job,await file.arrayBuffer())
      this.tab='installed'
    })
  }
  private async install(job:Job,data:ArrayBuffer,offer?:AppInfo){
    job.phase='check';this.onChange('state')
    const {item}=await identifyExtra(data,this.world,this.api.registry,offer)
    const old=this.installed.find(r=>r.id===item.id)
    if(old&&this.allowed(old)&&compareVersions(old.version,item.version)>0)throw Error('已安装更新版本')
    job.id=item.id;job.phase='write';this.onChange('state')
    await this.api.db.change({...item,...(offer?.cover&&{cover:offer.cover})},old?.hash,data)
    this.bad.delete(item.hash)
    signalChange()
    await this.sync()
    this.statusText=item.name+(old?' 已更新':' 已安装')
  }
  remove(id:string){
    const old=this.installed.find(i=>i.id===id)
    if(!old||this.busy)return
    if(this.confirm!==id){this.confirm=id;this.onChange('state');return}
    return this.run(id,'remove',async()=>{
      await this.api.db.change(old,old.hash)
      this.bad.delete(old.hash)
      signalChange();await this.sync()
      this.statusText='已卸载'+old.name+'，本机进度已保留'
    })
  }
  clearOld(){
    if(!this.hiddenLegacy||this.busy)return
    if(this.confirm!=='legacy'){this.confirm='legacy';this.onChange('state');return}
    return this.run('legacy','remove',async()=>{
      localStorage.removeItem(legacyKey)
      await this.sync()
      this.statusText='旧版安装文件已清理，个人进度已保留'
    })
  }
  launch(id:string){
    const app=this.ready.find(r=>r.id===id)
    if(!app)return
    return this.run(id,'open',async()=>{
      let bytes:ArrayBuffer
      try{bytes=await this.api.db.read(app)}
      catch(e){this.bad.add(app.hash);throw e}
      try{await this.onLaunch(app,bytes)}
      catch(e){
        if(e instanceof Error&&/校验失败|不完整|不匹配/.test(e.message))this.bad.add(app.hash)
        throw e
      }
    })
  }
  describe(){
    const app=({id,name,version,bytes}:AppInfo)=>({id,name,version,bytes})
    return {tab:this.tab,online:this.online,ready:this.indexReady,loading:this.loading,apps:this.offers.map(app),
      installed:this.installed.map(app),job:this.job?{id:this.job.id,phase:this.job.phase,percent:this.job.percent}:null,
      message:this.error||this.storageError||this.statusText||this.networkError}
  }
}

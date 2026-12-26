// SPDX-License-Identifier: MIT
import type {Listing, Lobby, Topic} from './types'
import {helloFields,type Rules} from './packs'

export const topicNames:Record<Topic,string>={walk:'漫游',badminton:'羽毛球',football:'足球',parcel:'送餐'}
export const topics=Object.keys(topicNames) as Topic[]
export type Filter=Topic|'all'
export const isTopic=(x:unknown):x is Topic=>typeof x==='string'&&Object.hasOwn(topicNames,x)
const title=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<42&&!/[\u0000-\u001f\u007f]/.test(v)
const capacity=(n:unknown)=>n===undefined||typeof n==='number'&&Number.isInteger(n)&&n>=2&&n<=6
export function isLobby(v:any):v is Lobby{
  return v&&capacity(v.capacity)&&title(v.title)&&isTopic(v.topic)&&typeof v.open==='boolean'&&typeof v.locked==='boolean'&&
    typeof v.owner==='string'&&/^p[0-9a-z]{1,16}$/.test(v.owner)
}
export function parseListings(raw:unknown):Listing[]|undefined{
  if(!Array.isArray(raw)||raw.length>256)return
  const seen=new Set<string>()
  const list:Listing[]=[]
  for(const row of raw){
    if(!row||typeof row.id!=='string'||!/^[a-zA-Z0-9_-]{16}$/.test(row.id)||seen.has(row.id)||!title(row.title)||
       !isTopic(row.topic)||typeof row.locked!=='boolean'||!['idle','offer','badminton','football'].includes(row.activity)||
       !Number.isInteger(row.seats)||!Number.isInteger(row.online)||row.online<1||row.online>row.seats||!capacity(row.capacity)||row.seats>(row.capacity??6))return
    const {id,title:name,topic,seats,online,activity,locked}=row
    list.push({id,title:name,topic,seats,online,activity,locked,...(row.capacity&&{capacity:row.capacity})})
    seen.add(row.id)
  }
  return list
}
export function canJoin(r:Listing){return r.seats<(r.capacity??6)&&!r.locked}
export function playing(r:Listing){return r.activity==='badminton'||r.activity==='football'}
export function chooseRooms(list:Listing[],filter:Filter){
  const visible=list.filter(r=>filter==='all'||(playing(r)?r.activity:r.topic)===filter)
  // Keep listings with vacancies and open invitations first. Never shuffle
  // equal-rank buttons under a finger when the counts change mid-refresh.
  const rank=(r:Listing)=>!canJoin(r)?3:r.activity==='offer'?0:playing(r)?2:1
  return visible.sort((l,r)=>rank(l)-rank(r))
}

/** Discovery does not create a seat and cannot become a game connection. */
export function queryRooms(url:string,world:string,signal:AbortSignal,mods:Rules=[]){
  return new Promise<Listing[]>((resolve,reject)=>{
    const unavailable='没连上大厅，请核对房间服务地址。'
    if(signal.aborted){reject(Error(unavailable));return}
    const ws=new WebSocket(url)
    let done=false
    function finish(rows?:Listing[],message=unavailable){
      if(done)return
      done=true
      window.clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      ws.close()
      if(rows)resolve(rows)
      else reject(Error(message))
    }
    const stop=()=>finish()
    const timer=window.setTimeout(stop,5200)
    signal.addEventListener('abort',stop,{once:true})
    ws.onopen=()=>{if(!done)ws.send(JSON.stringify({type:'list',...helloFields(world,mods)}))}
    ws.onmessage=e=>{
      if(done)return
      if(typeof e.data!=='string'||e.data.length>65536){stop();return}
      try{
        const m=JSON.parse(e.data)
        if(m?.type==='list'){
          finish(parseListings(m.rooms),'大厅数据不兼容，请更新游戏包。')
        }else finish(undefined,m?.code==='quota'?'今日联机流量已用完，可用局域网继续。':m?.code==='rate'?'刷新太快，请稍后再试。':'服务暂不支持公共大厅。')
      }catch{stop()}
    }
    ws.onerror=ws.onclose=stop
  })
}

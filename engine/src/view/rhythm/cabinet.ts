// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Entity} from '../../content/schema'
import {attractIndex,chart,keys,type Song,type Mode} from '../../systems/rhythm/songs'
import {cabinetScale} from '../../systems/rhythm/dimensions'
import {seconds,total,type Deck} from '../../systems/rhythm/session'
import {paper} from './ink'
import {jackets,marquee,songBanner,type Covers} from './decals'
import {axis,chassis,display,padGeometry,pitch,unit} from './chassis'
import {face} from './face'

type Film={ink:CanvasRenderingContext2D;tex:T.Texture;revision:string;full:boolean;pads:T.Mesh[];last:number}
export type CabinetPrefs={speed:number;status:string}
export class CabinetArt{
  readonly root=new T.Group()
  readonly screens:T.Mesh[]=[]
  private films:Film[]=[]
  private frame:ReturnType<typeof chassis>
  constructor(public e:Entity,private compact:boolean,private covers:Covers=jackets()){
    const root=this.root
    root.name=e.id
    root.scale.setScalar(cabinetScale(e))
    root.position.fromArray(e.p);root.rotation.y=e.yaw??0
    this.frame=chassis(root,covers)
    const plastic=new T.MeshMatcapMaterial({color:'#ffbf2b',matcap:this.frame.finish})
    plastic.name='Key edges'
    const cap=keys.map((_,k)=>padGeometry(k))
    const glass=new T.CircleGeometry(.364,128)
    const {position:p,uv}=glass.attributes
    for(let j=0;j<p.count;j++)uv.setXY(j,p.getX(j)+.5,p.getY(j)+.5)
    for(const i of [0,1]){
      const side=i?'R':'L',ink=paper(640),mat=display(ink.canvas,'Glass.'+side)
      const screen=new T.Mesh(glass,mat)
      screen.name='Ripple.'+side+'.Screen'
      screen.position.fromArray(axis(i))
      screen.rotation.x=pitch;screen.scale.setScalar(unit)
      root.add(screen)
      const pads=cap.map(({geometry,x,y},k)=>{
        const key=new T.Mesh(geometry,[mat,plastic])
        key.name='Ripple.'+side+'.Pad.'+(k+1)
        key.userData={lane:k,key:keys[k],axis:'-Z'}
        key.position.set(x,y,.03)
        screen.add(key)
        return key
      })
      this.films.push({ink,tex:mat.map!,revision:'',full:false,pads,last:0})
      this.screens.push(screen)
    }
  }
  finish(covers:Covers){
    this.covers=covers
    this.frame.sign.image=marquee(covers)
    this.frame.sign.needsUpdate=true
    this.frame.headers.forEach(f=>f.revision='')
    this.films.forEach(f=>f.revision='')
  }
  draw(tick:number,session?:Deck,record?:(id:Song,mode:Mode)=>number,pad=false,
    prefs:CabinetPrefs={speed:1,status:'ready'}){
    this.films.forEach((f,i)=>{
      const selected=session?.id===this.e.id&&session.side===i?session:undefined
      const list=this.e.rhythm!.songs
      const song=selected?selected.songs[selected.index]:list[attractIndex(i,list.length)]
      const full=!!selected,dim=!!session&&!selected,r=selected?.round
      const header=this.frame.headers[i],mode=selected?.mode??0
      const best=record?.(song,mode)??0,track=chart(song,mode)
      const paused=r?.paused,finished=r?.finished
      const hstamp=[song,r?Math.floor((finished??paused??tick)/12):'',dim].join('/')
      if(header.revision!==hstamp){
        header.revision=hstamp
        songBanner(header.ctx,this.covers[song],song,r?total(r):undefined,r?seconds(r,tick)/track.duration:0)
        header.tex.needsUpdate=true
      }
      const stamp=selected?[song,mode,r&&!finished&&!paused?tick:finished??paused??Math.floor(tick/3),pad,
        best,!!paused,!!finished,prefs.speed,prefs.status].join(':'):song+(dim?':dim':':idle:'+Math.floor(tick/14))
      if(f.revision===stamp)return
      if(f.full!==full){
        f.full=full;f.tex.dispose()
        f.ink=paper(full?(this.compact?1024:1344):640)
        f.tex.image=f.ink.canvas
        // Full-frame surfaces already match the viewport. Do not rebuild
        // a mip pyramid and related GPU memory on every beat.
        f.tex.generateMipmaps=!full
        f.tex.minFilter=full?T.LinearFilter:T.LinearMipmapLinearFilter
      }
      const diff=Math.max(1,tick-f.last)
      f.last=tick;f.revision=stamp
      f.pads.forEach((p,k)=>{
        const down=r&&!paused&&!finished&&(r.pressed[k]||r.recent.some(h=>h.lane===k&&tick-h.tick<5&&h.grade!=='miss'))
        const at=down?.019:.03
        p.position.z=r&&!paused&&!finished?at+(p.position.z-at)*Math.exp(-diff*(down?.76:.38)):at
      })
      face(f.ink,this.covers[song],track,i,tick,selected,best,pad,prefs)
      if(dim){
        f.ink.fillStyle='#071537aa'
        f.ink.fillRect(-500,-500,1000,1000)
      }
      f.tex.needsUpdate=true
    })
  }
  dispose(){
    const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>()
    this.root.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      geometries.add(o.geometry)
      for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m)
    })
    geometries.forEach(g=>g.dispose())
    materials.forEach(m=>{
      if('map' in m&&m.map instanceof T.Texture)textures.add(m.map)
      if(m instanceof T.MeshMatcapMaterial&&m.matcap)textures.add(m.matcap)
      m.dispose()
    })
    textures.forEach(t=>t.dispose())
    this.root.removeFromParent()
  }
}

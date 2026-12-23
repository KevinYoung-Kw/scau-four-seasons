// SPDX-License-Identifier: MIT
import {sheets} from './sheets'
// Stable cabinet program slots. The recording and sheet editions are
// independent from the world and its old save identifiers.
export const songs=['lagoon','soda','orbit'] as const
export type Song=typeof songs[number]
export type Mode=0|1
export const keys=['J','K','L',';','A','S','D','F']
export const attractIndex=(side:number,count:number)=>(1-side)%count
export const codes=['KeyJ','KeyK','KeyL','Semicolon','KeyA','KeyS','KeyD','KeyF']
export const angle=(lane:number)=>(lane+.5)*Math.PI/4-Math.PI/2
export type Note={at:number;lane:number;length:number;pair?:boolean;next?:number;from?:number}
export type SongData={
  id:Song;title:string;genre:string;level:string;bpm:number;mode:Mode;preview:number
  beat:number;duration:number;notes:Note[];lanes:number[];color:string;accent:string
}
const info={
  lagoon:['Stargazer','VOCAL TECHNO',148,'#45edff','#ffdd63',49,17,'3','9'],
  soda:['Toothache Volt','ELECTRO PUNK',192,'#ff5594','#fff554',58,8,'5','10'],
  orbit:['Aces','DRUM & BASS',174,'#ff9452','#7afff6',56,16,'6','11']
} as const

function score(id:Song,mode:Mode):SongData{
  const [title,genre,bpm,color,accent,count,preview,easy,hard]=info[id]
  const beat=60/bpm,notes:Note[]=[],last=Array(8).fill(-1) as number[]
  const words=sheets[id][mode].trim().split(/\s+/)
  if(words.length!==count+(id==='lagoon'?1:0))throw Error(id+' bar count '+words.length)
  for(const [bar,word] of words.entries()){
    let step=0,line=-1
    const invalid=()=>Error(id+' '+mode+' bar '+(bar+1)+' / '+word)
    for(const c of word){
      if(c==='('){if(line!==-1)throw invalid();line=notes.length;continue}
      if(c===')'){
        if(line<0||notes.length-line<3)throw invalid()
        line=-1;continue
      }
      const at=(4+bar*4+step++*.5)*beat
      if(c==='.'&&line<0)continue
      const pair='+*^='.indexOf(c)
      const length=/[A-H]/.test(c)?beat:/[a-h]/.test(c)?beat*2:0
      const lane=length?c.toUpperCase().charCodeAt(0)-65:Number(c)
      if(line>=0&&(pair>=0||length))throw invalid()
      for(const k of pair<0?[lane]:[7-pair,pair]){
        if(!Number.isInteger(k)||k<0||k>7||at-last[k]<.124||(!mode&&k>1&&k<6))throw invalid()
        last[k]=at+length
        const n:Note={at,lane:k,length}
        if(pair>=0)n.pair=true
        if(line>=0&&line<notes.length){
          const prev=notes[notes.length-1]
          if(![1,7].includes(Math.abs(prev.lane-k)))throw invalid()
          prev.next=k;n.from=prev.lane
        }
        notes.push(n)
      }
    }
    if(step!==8||line>=0)throw invalid()
  }
  const lanes=[...new Set(notes.map(n=>n.lane))].sort((a,b)=>a-b)
  return {id,title,genre,mode,level:mode?hard:easy,bpm,color,accent,beat,notes,lanes,
    preview:(4+4*preview)*beat,duration:(4+4*count+7)*beat}
}
const list=(mode:Mode)=>Object.fromEntries(songs.map(k=>[k,score(k,mode)])) as Record<Song,SongData>
export const tunes=list(0),masters=list(1)
export const chart=(song:Song,mode:Mode)=>(mode?masters:tunes)[song]

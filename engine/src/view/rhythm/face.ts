// SPDX-License-Identifier: MIT
import {angle,keys,type SongData} from '../../systems/rhythm/songs'
import {rank,seconds,total,type Round,type Deck} from '../../systems/rhythm/session'
import {clamp} from '../../kernel/math'
import {HZ} from '../../kernel/protocol'
import type {CabinetPrefs} from './cabinet'
import {arc,contour,dot,halo,ink,plate,ramp,sparkle,tau,type Ink} from './ink'

const shift=(k:number,r:number)=>[r*Math.cos(angle(k)),r*Math.sin(angle(k))] as const
const padLabels=['Y','B','A','X','↓','←','↑','→']
const mint='#45f7ff',coral='#ff549b',gold='#ffdf3b',navy='#101232'
const tone=(lane:number)=>lane<4?coral:mint
function control(c:Ink,x:number,y:number,w:number,caption:string){
  plate(c,x,y+7,w+6,81,40,'#281945')
  plate(c,x,y,w+6,81,40,'#fff')
  plate(c,x,y,w,75,38,ramp(c,x,y-40,x,y+40,'#fffb78','#ffce00','#ff9513'))
  plate(c,x,y-18,w-32,22,11,'#fff9c25c')
  ink(c,x+15,y+2,caption,34,navy,900)
  const a=x-w*.5+33
  c.beginPath();c.moveTo(a-8,y-13);c.lineTo(a+11,y);c.lineTo(a-8,y+13);c.fill()
}
function arrow(c:Ink,x:number){
  c.save();c.translate(x,8)
  dot(c,0,0,45,'#100f31da')
  arc(c,0,0,44,0,tau,3,'white')
  if(x<0)c.scale(-1,1)
  c.lineCap='round';c.lineJoin='round';contour(c,[-6,-17,11,0,-6,17],8,'white')
  c.restore()
}
function title(c:Ink,s:SongData,y:number,width:number){
  c.save()
  c.translate(0,y);c.transform(1,-.055,-.09,1,0,0)
  c.font='900 italic 89px "Avenir Next",Arial,sans-serif'
  c.textBaseline='middle';c.textAlign='center';c.lineJoin='round'
  c.strokeStyle='#141331';c.lineWidth=16;c.strokeText(s.title,0,4,width)
  c.strokeStyle='#141331';c.lineWidth=11;c.strokeText(s.title,0,0,width)
  c.fillStyle=s.color;c.fillText(s.title,0,5,width)
  c.fillStyle='#fff';c.fillText(s.title,0,-1,width)
  c.restore()
}
function card(c:Ink,art:HTMLCanvasElement,s:SongData,selected:boolean,side:number,index:number,n:number,best:number,t:number,prefs:CabinetPrefs){
  const zoom=1.018+.017*Math.sin(t*1.5)
  c.drawImage(art,-365*zoom,-365*zoom+6,730*zoom,730*zoom)
  c.fillStyle=ramp(c,0,-178,0,334,'#12113a00','#1011348d','#100f34ef','#080b27')
  c.fillRect(-365,-180,730,550)
  for(let i=0;i<2;i++)arc(c,0,0,347-i*6,.41+.18*i,2.73-i*.18,i?2:4,i?'#ffffff88':s.color)
  plate(c,0,-291,218,43,22,'#0d1033ed')
  if(selected){
    ink(c,0,-290,'选曲    0'+(index+1)+'  /  0'+n,25,'white')
    if(n>1){arrow(c,-292);arrow(c,292)}
    title(c,s,-23,456)
    ink(c,0,48,'BarkTunes    /    '+s.bpm+' BPM',27,'#ffffff')
    plate(c,0,122,383,72,20,s.mode?'#ff508c':'#0bc5d6')
    plate(c,0,122,373,62,17,s.mode?'#551547':'#09344a')
    ink(c,0,122,(s.mode?'八键  进阶':'四键  标准')+'    Lv. '+s.level,31,'#fff')
    for(const sign of [-1,1]){
      const x=158*sign
      contour(c,[x-6*sign,113,x+4*sign,122,x-6*sign,131],5,s.mode?'#ffc9ee':'#a2fffd')
    }
    const status=prefs.status
    const caption=status==='loading'?'载入歌曲':status==='failed'?'重试载入':'开始演奏'
    control(c,0,224,252+6*Math.sin(t*4),caption)
    if(best>0)ink(c,0,304,'最佳 '+best.toLocaleString('en-US'),24,'#fff889')
    else ink(c,0,301,s.notes.length+' 音符   /   '+Math.round(s.duration)+' 秒',21,'#ebfaff')
  }else{
    ink(c,0,-290,'0'+(side+1)+'    ★    FREE PLAY',22,'white')
    title(c,s,89,564)
    ink(c,0,171,'BarkTunes   /   '+s.bpm+' BPM',29,'#fff')
    for(let i=-12;i<=12;i++)plate(c,i*14,238,9,8+37*Math.sin(t*3.3+i*.45)**2,4,i%4?s.color:'#fff')
    ink(c,0,294,'R I P P L E !',21,'#ffedab')
  }
}
function result(c:Ink,art:HTMLCanvasElement,r:Round,s:SongData,best:number){
  c.drawImage(art,-380,-380,760,760)
  dot(c,0,0,382,'#0a0a27c9')
  ink(c,0,-282,s.title+'   /   Lv. '+s.level,25,'#ffffff')
  halo(c,0,-153,162,s.color,.43)
  ink(c,0,-163,rank(r),186,'#fff26a',900,'center','italic')
  const line=r.misses===0?r.perfect===s.notes.length?'全精准！':'全连达成！':'最高连击   '+r.peak
  ink(c,0,-45,line,32,s.color)
  ink(c,0,33,total(r).toLocaleString('en-US'),82,'white',900)
  ink(c,0,104,'精准 '+r.perfect+'    命中 '+r.hits+'    漏击 '+r.misses,26,'#edf7ff')
  if(total(r)>0)ink(c,0,152,'个人最佳   '+Math.max(best,total(r)).toLocaleString('en-US'),24,'#fff590')
  control(c,0,233,239,'再来一次')
  arrow(c,-292);arrow(c,292)
}

function keycap(c:Ink,l:number,s:SongData,d:Deck|undefined,tick:number,pad:boolean){
  const a=angle(l),r=d?.round,playing=r&&!r.paused&&!r.finished
  const h=playing&&r.recent.find(v=>v.lane===l&&tick-v.tick<14)
  const active=playing&&r.pressed[l]
  const elapsed=r?seconds(r,tick):0
  const hint=playing?s.notes.find((n,i)=>n.lane===l&&!r.judged[i]&&n.at>elapsed-.15&&n.at<elapsed+.38):undefined
  const returning=r?.paused&&s.notes.some((n,i)=>n.lane===l&&r.judged[i]==='hold')
  const color=h&&h.grade==='miss'?'#ff394f':hint?.pair?gold:returning?'#fff':tone(l)
  const lit=!!(active||h||returning||hint),selected=s.lanes.includes(l)
  c.save();c.rotate(a)
  // These are physical keys, inset into the acrylic sectors. A soft
  // highlight, injection lip and separate dark surround read at arm's length.
  const outside=d?lit?color:selected?'#ffe47b':'#77899a':'#ffa60a'
  const inside=d?lit?'#fff':selected?'#ffffdc':'#c5ccd0':'#ffe836'
  plate(c,431,0,124,184,18,ramp(c,372,0,491,0,outside,inside,inside,outside))
  plate(c,431,0,99,154,16,ramp(c,377,0,481,0,outside,inside,outside))
  contour(c,[395,62,395,-57,405,-67,447,-67],3,'#ffffff9c')
  for(const sign of [-1,1])for(let j=0;j<3;j++)
    plate(c,424+j*8,58*sign,3,13,1.5,d?'#0e1d402a':'#ffffff8f')
  c.restore()
  const [x,y]=shift(l,431)
  if(d){
    if(lit)halo(c,x,y,80,color,.43)
    if(lit||selected)dot(c,x,y,34,lit?'#151537':'#eff6fa')
    if(selected||lit)ink(c,x,y+1,pad?padLabels[l]:keys[l],46,lit?'white':'#121636',900)
    else plate(c,x,y,24,5,3,'#8494aa')
  }else{
    const v=.5+.5*Math.sin(tick*.049-l*.82)
    halo(c,x,y,56,'#fff490',v*.62)
  }
}
function beatFace(c:Ink,art:HTMLCanvasElement,s:SongData,r:Round,tick:number,speed:number){
  const t=seconds(r,tick),beat=t/s.beat-4,phase=beat-Math.floor(beat)
  const pulse=(1-phase)**3
  const zoom=1.03+.02*Math.sin(t*1.31)+.012*pulse
  c.drawImage(art,-365*zoom,-365*zoom,730*zoom,730*zoom)
  dot(c,0,0,380,'#0c102ed6')
  for(let i=0;i<3;i++)arc(c,0,0,92+(i+phase)*82,0,tau,2,'#9edef535')
  for(let i=0;i<8;i++){
    const a=angle(i),color=tone(i),on=s.lanes.includes(i)
    arc(c,0,0,217,a-.386,a+.386,236,on?color+'12':'#05082156')
    arc(c,0,0,332,a-.387,a+.387,on?6:2,on?color:'#9baac377')
    const [x,y]=shift(i,332)
    if(on){
      dot(c,x,y,21,'#0b1237')
      arc(c,x,y,20,0,tau,4,'#fff')
      arc(c,x,y,26+pulse*5,0,tau,2.8,color)
      dot(c,x,y,5,color)
      if(r.pressed[i])halo(c,x,y,77,'#fff',.8)
    }
  }
  const recent=r.recent.at(-1),age=recent?(tick-recent.tick)/HZ:8
  // Centre display is compact. Leave most of the glass free for reading.
  const held=r.judged.includes('hold')
  dot(c,0,0,94,'#080a2be8')
  arc(c,0,0,94,0,tau,3,'#777590')
  arc(c,0,0,94,-Math.PI/2,-Math.PI/2+tau*clamp(t/s.duration),5,s.color)
  if(beat<0){
    ink(c,0,-47,'预备',22,'white')
    ink(c,0,8,String(Math.ceil(-beat)),76+pulse*6,s.color)
    ink(c,0,60,s.mode?'八键':'四键',20,'white')
  }else{
    ink(c,0,-53,String(total(r)).padStart(6,'0'),22,'#edfdff')
    ink(c,0,-4,String(r.combo),66+clamp(1-age*9)*8,'#fff',900,'center','italic')
    ink(c,0,35,'C O M B O',14,s.color,850)
    if(held)ink(c,0,62,'按 住',21,gold)
    else if(recent&&age<.44){
      const mark=recent.grade
      ink(c,0,62,mark==='perfect'?'精准':mark==='good'?'漂亮':mark==='miss'?'漏击':recent.error<0?'偏早':'偏晚',20,
        mark==='perfect'?gold:mark==='miss'?'#ff829d':'#eee8fd')
    }
  }
  // A linked trail is authored as individual, scored checkpoints. Keep
  // the path visible while the first pad has already been struck.
  const look=(s.mode?.865:1.04)/speed
  const radius=(time:number)=>104+228*clamp(1-(time-t)/look)
  for(let i=0;i<s.notes.length;i++){
    const n=s.notes[i],left=n.at-t,flag=r.judged[i]
    if(left>look)break
    if(n.next===undefined||left<-.5*s.beat-.07)continue
    const to=angle(n.next),a=angle(n.lane),sign=(n.next-n.lane+8)%8===1?1:-1
    const k=clamp(-left/(.5*s.beat))
    const base=a+sign*k*tau/8
    c.save()
    c.globalAlpha=clamp((look-left)*5)*clamp(1-k*1.07)
    c.beginPath();c.arc(0,0,303,base,to,sign<0)
    c.strokeStyle='#072352';c.lineWidth=27;c.stroke()
    c.strokeStyle='#00ffbd';c.lineWidth=18;c.stroke()
    for(let j=1;j<=4;j++){
      const q=a+sign*(j/5)*tau/8
      c.save();c.rotate(q)
      contour(c,[292,-sign*4,303,sign*6,314,-sign*4],5,'#06464e');c.restore()
    }
    if(flag&&flag!=='miss'){
      halo(c,303*Math.cos(base),303*Math.sin(base),44,'#fff')
    }
    c.restore()
  }
  for(let i=s.notes.length-1;i>=0;i--){
    const n=s.notes[i],flag=r.judged[i],delta=n.at-t
    if(delta>look||flag&&flag!=='hold')continue
    const u=clamp(1-delta/look),a=angle(n.lane),rad=radius(n.at)
    const trail=n.from!==undefined||n.next!==undefined
    const color=n.pair?gold:trail?'#00ffb6':tone(n.lane)
    c.save();c.globalAlpha=clamp(u*6)
    c.rotate(a);c.lineCap='round';c.lineJoin='round'
    if(n.length){
      const tail=radius(n.at+n.length)
      for(const [width,paint] of [[52,navy],[44,'white'],[37,color],[23,'#16153b']] as const)
        contour(c,[tail,0,rad,0],width,paint)
      for(let j=tail+12;j<rad-15;j+=20)contour(c,[j-5,-6,j+3,0,j-5,6],3,color)
    }else if(rad>136){
      const behind=Math.max(105,rad-81)
      contour(c,[behind,0,rad,0],16,ramp(c,behind,0,rad,0,color+'00',color+'be'))
    }
    const scale=.52+.48*u
    c.translate(rad,0);c.scale(scale,scale)
    halo(c,0,0,56,color,.49)
    const rho=24+4*u
    dot(c,0,0,rho+4,navy)
    arc(c,0,0,rho,0,tau,8,'white')
    arc(c,0,0,rho-2,0,tau,8,color)
    if(trail)contour(c,[-5,-11,7,0,-5,11],6,'#fff')
    else if(n.pair)sparkle(c,0,0,16,gold)
    else if(n.length)plate(c,0,0,19,17,5,'#fff')
    else dot(c,0,0,7,color)
    c.restore()
  }
  for(const h of r.recent){
    const f=(tick-h.tick)/29
    if(f<0||f>1)continue
    const [x,y]=shift(h.lane,326),miss=h.grade==='miss'
    const color=miss?'#ff497e':h.grade==='perfect'?'#ffec59':tone(h.lane)
    c.save();c.globalAlpha=(1-f)**1.6
    arc(c,x,y,18+74*f,0,tau,8-6*f,color)
    if(!miss){
      halo(c,x,y,89,color,.78)
      for(let j=0;j<9;j++){
        const offset=(j%3?116:164)*f
        sparkle(c,x+Math.sin(j*2.5)*offset,y+Math.cos(j*2.5)*offset,9+2*(j%3),j%2?'#fff':color)
      }
    }
    const [tx,ty]=shift(h.lane,253-33*f)
    const word=miss?'MISS':h.grade==='perfect'?'PERFECT':h.error<0?'FAST':'LATE'
    plate(c,tx,ty,word.length*14+19,31,13,'#0b1038df')
    ink(c,tx,ty,word,21,color,900,'center','italic')
    c.restore()
  }
}
export function face(c:Ink,art:HTMLCanvasElement,s:SongData,side:number,tick:number,d?:Deck,best=0,pad=false,
  prefs:CabinetPrefs={speed:1,status:'ready'}){
  const t=tick/HZ,r=d?.round,px=c.canvas.width/1000
  c.setTransform(px,0,0,px,500*px,500*px)
  c.fillStyle='#101b30';c.fillRect(-500,-500,1000,1000)
  c.save()
  c.beginPath();c.arc(0,0,368,0,tau);c.clip()
  if(!d||!r)card(c,art,s,!!d,side,d?.index??0,d?.songs.length??1,best,t,prefs)
  else if(r.finished)result(c,art,r,s,best)
  else{
    beatFace(c,art,s,r,r.paused??tick,prefs.speed)
    if(r.paused){
      dot(c,0,0,378,'#050c2fce')
      ink(c,0,-90,'暂停',62,'#fff')
      ink(c,0,-18,r.judged.includes('hold')?'继续后长按亮键':s.title,28,s.color)
      control(c,0,93,231,'继续演奏')
    }
  }
  c.restore()
  arc(c,0,0,364,0,tau,5,'#080925')
  arc(c,0,0,359,0,tau,2,s.color)
  for(let l=0;l<8;l++)keycap(c,l,s,d,tick,pad)
}

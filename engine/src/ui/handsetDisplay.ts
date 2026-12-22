// SPDX-License-Identifier: MIT
import {drawMark} from './appMarks'
import {drawWallpaper} from '../view/deviceArt'

// This is the small glass in the actor's hand. Project only known, public
// UI fields. No document cloning, file names, input contents, screenshot,
// second WebGL context or new readback from the GPU.
type Painter=CanvasRenderingContext2D
const ink='#142c42',muted='#566b7a',paper='#fff'
const tiles:Record<string,[string,string]>={
  footprints:['#187864','#07302c'],gear:['#ffda77','#ed6c20'],garage:['#53d6ff','#0066db'],activities:['#ffb64c','#ef4b30'],photo:['#fcfcfc','#a6b9c4'],
  weather:['#5adcfb','#294fbf'],saves:['#36d49f','#008574'],closet:['#fd999e','#cc3f78'],
  missions:['#8799ed','#34409f'],help:['#9988ff','#4948b9'],settings:['#ebedf5','#95a5b7']
}
function icon(p:Painter,source:Element,x:number,y:number,size:number,tint:string){
  p.save();p.translate(x-size*.5,y-size*.5);p.scale(size/24,size/24)
  p.lineWidth=2;p.lineCap='round';p.lineJoin='round';p.strokeStyle=tint
  for(const node of (source.querySelector('i[hidden]')??source).querySelectorAll('svg>*')){
    const n=(key:string)=>Number(node.getAttribute(key))
    const a=new Path2D()
    switch(node.tagName){
      case 'path':p.stroke(new Path2D(node.getAttribute('d')??''));continue
      case 'circle':a.arc(n('cx'),n('cy'),n('r'),0,2*Math.PI);break
      case 'rect':a.roundRect(n('x'),n('y'),n('width'),n('height'),n('rx'));break
      case 'line':a.moveTo(n('x1'),n('y1'));a.lineTo(n('x2'),n('y2'));break
      default:continue
    }
    p.stroke(a)
  }
  p.restore()
}

/** Fixed handset coordinates in portrait, even when the accessible
 * controls have reflowed to landscape. No client box or style reads. */
export function paintHandset(canvas:HTMLCanvasElement,panel:HTMLElement){
  const p=canvas.getContext('2d')!
  const q=(selector:string)=>panel.querySelector<HTMLElement>(selector)
  const read=(selector:string)=>q(selector)?.textContent?.trim()??''
  const page=panel.dataset.page,home=page==='home'
  const box=(x:number,y:number,w:number,h:number,r:number,style:string|CanvasGradient)=>{
    p.fillStyle=style;p.beginPath();p.roundRect(x,y,w,h,r);p.fill()
  }
  const label=(text:string,x:number,y:number,px:number,tint=ink,align:CanvasTextAlign='center',max=194)=>{
    p.font='600 '+px+'px system-ui,sans-serif';p.fillStyle=tint;p.textAlign=align
    p.fillText(text,x,y,max)
  }
  const gradient=(start:number,end:number,a:string,b:string)=>{
    const g=p.createLinearGradient(0,start,0,end);g.addColorStop(0,a);g.addColorStop(1,b);return g
  }
  const picture=(image:HTMLCanvasElement,x:number,y:number,w:number,h:number)=>{
    if(!image.width||!image.height)return
    const k=Math.min(w/image.width,h/image.height)
    p.drawImage(image,x+(w-k*image.width)/2,y+(h-k*image.height)/2,k*image.width,k*image.height)
  }
  // Badge art comes only from the embedded catalogue or HUD icons. Never
  // project arbitrary images from the app, or allocate another texture.
  const medal=(entry:Element,x:number,y:number,size:number)=>{
    const img=entry.querySelector<HTMLImageElement>('img.stamp-art')
    if(!img?.complete||!img.naturalWidth||!(img.src.startsWith('data:image/svg+xml;')||img.src.startsWith('data:image/webp;base64,')))return false
    p.drawImage(img,x-size/2,y-size/2,size,size)
    return true
  }
  const time=read('.device-line time')
  p.save()
  p.setTransform(canvas.width/224,0,0,canvas.height/480,0,0)
  box(0,0,224,480,0,'#f4f7f9')
  if(home){
    const scene=panel.querySelector<HTMLCanvasElement>('.device-wall')
    if(scene)p.drawImage(scene,0,0,224,480)
    else drawWallpaper(canvas)
    p.shadowColor='#021c2d66';p.shadowBlur=5;p.shadowOffsetY=1
    label(read('.home-locale'),112,74,11,paper)
    label(time,112,118,41,paper)
    label(read('.home-weather'),112,142,11,paper)
    p.shadowColor='transparent'
    const suggestion=read('.suggest b')
    if(suggestion){
      box(13,200,198,50,14,'#173446be')
      const first=q('.suggest .row')
      if(first)icon(p,first,33,225,16,paper)
      const room=q('.phone-companions')
      label(suggestion,51,222,12,paper,'left',room?108:140)
      label(read('.suggest small'),51,237,9,'#e4efef','left',room?108:140)
      if(room){
        box(164,202,45,46,12,'#287c70')
        icon(p,room,186,217,16,paper)
        label('同行',186,239,10,paper)
      }
    }
    box(8,383,208,64,21,'#e4fffb33')
    let i=0,j=0
    const count=panel.querySelectorAll('.launch-dock .app-tile').length
    const columns=q('.launcher-grid.with-market')?5:4
    for(const b of panel.querySelectorAll<HTMLElement>('.springboard .app-tile')){
      const dock=!!b.closest('.launch-dock'),x=dock?10+204*(j++ + .5)/count:10+204*(i%columns+.5)/columns,y=dock?415:278+60*Math.floor(i++/columns)
      const printed=b.dataset.image==='footprints'&&medal(b,x,y,35)
      if(!printed&&!drawMark(p,b.dataset.image!,x,y,35)){
        const colors=tiles[b.dataset.action!]??['#46cdbb','#007957']
        box(x-17,y-17,34,34,9,gradient(y-17,y+17,...colors))
        if(!medal(b,x,y,31))icon(p,b,x,y,20,colors[0]==='#fcfcfc'||colors[0]==='#ebedf5'?ink:paper)
      }
      if(!dock)label(b.textContent??'',x,y+31,9.5,paper,'center',columns===5?38:46)
    }
  }else{
    const preview=panel.querySelector<HTMLCanvasElement>('.bike-preview,.model-stage')
    const climate=q('.weather-now')
    if(page==='footprints'){
      box(0,60,224,393,0,'#f5f6f3')
      const story=q('.stamp-detail')
      if(story){
        const memory=q('.stamp-memory') as HTMLImageElement|null
        const scene=memory??q('.stamp-landscape') as HTMLImageElement|null
        box(0,65,224,155,0,'#143835')
        if(scene?.complete&&scene.naturalWidth){
          p.save();p.clip()
          const h=memory?112:155,w=h*scene.naturalWidth/scene.naturalHeight
          p.drawImage(scene,(224-w)/2,65,w,h)
          if(!memory){p.fillStyle='#08222777';p.fillRect(0,65,224,155)}
          else{p.fillStyle='#f5f6f3';p.fillRect(0,177,224,43)}
          p.restore()
        }
        if(memory)medal(story,187,171,53)
        else medal(story,112,144,91)
        label(read('.stamp-story small'),112,248,10,muted)
        label(read('.stamp-story h2'),112,275,17)
        const hint=Array.from(read('.stamp-story p'))
        for(let i=0;i<3&&i*16<hint.length;i++)
          label(hint.slice(i*16,i*16+16).join(''),112,301+16*i,11,muted)
        label(read('.stamp-earned,.stamp-state,.stamp-meter'),112,356,9,'#26594d')
        if(q('.stamp-route')){
          box(16,373,192,34,12,'#0a604b')
          label(read('.stamp-route'),112,395,11,paper)
        }
        label(read('.stamp-return'),112,428,11,'#26594d')
      }else{
        box(0,64,224,84,0,gradient(64,148,'#25605b','#0a312f'))
        const scene=panel.querySelector<HTMLImageElement>('.stamp-landscape')
        if(scene?.complete&&scene.naturalWidth&&scene.src.startsWith('data:image/')){
          p.save();p.clip()
          const h=224*scene.naturalHeight/scene.naturalWidth
          p.drawImage(scene,0,106-h/2,224,h)
          const shade=p.createLinearGradient(54,0,214,0)
          shade.addColorStop(0,'#0b241e00');shade.addColorStop(1,'#0b241ef7')
          p.fillStyle=shade;p.fillRect(0,64,224,84);p.restore()
        }
        label(read('.stamp-total small'),194,97,10,paper,'right')
        label(read('.stamp-total>div'),194,126,20,'#fffff4','right')
        let x=45
        for(const tab of panel.querySelectorAll('.footprints nav button')){
          const on=tab.getAttribute('aria-pressed')==='true'
          label(tab.textContent??'',x,168,11,on?'#07634d':muted)
          if(on)box(x-11,175,22,2,1,'#07634d')
          x+=67
        }
        if(q('.stamp-grid')){
          let y=195
          for(const group of panel.querySelectorAll('.stamp-grid ul')){
            if(y>377)break
            const heading=group.previousElementSibling
            label(heading?.firstChild?.textContent??'',13,y,11,ink,'left',154)
            label(heading?.querySelector('small')?.textContent??'',206,y,10,muted,'right')
            let i=0
            for(const item of group.children){
              if(i&&i%3===0)y+=74
              if(y>377)break
              const left=44+(i++%3)*68
              p.save();if(item.classList.contains('waiting'))p.globalAlpha=.65
              medal(item,left,y+32,48);p.restore()
              label(item.querySelector('strong')?.textContent??'',left,y+67,9,ink,'center',61)
            }
            y+=93
          }
        }else{
          let y=189
          for(const item of panel.querySelectorAll('.footprints li')){
            if(y>400)break
            medal(item,33,y+22,40)
            label(item.querySelector('strong')?.textContent??'',61,y+19,11,ink,'left',149)
            label(item.querySelector('time,.stamp-clue')?.textContent??'',61,y+35,9,muted,'left',149)
            y+=52
          }
          label(read('.stamp-empty strong'),112,250,12,muted)
        }
      }
    }else if(page==='market'){
      box(12,77,200,30,12,'#dfebe8')
      label(read('.market-app nav [aria-pressed=true]'),112,96,12,'#116057')
      drawMark(p,'market',112,155,48)
      label(read('.store-flash')||read('.store-empty b')||read('.store-caption span'),112,201,11,muted)
      let y=222
      for(const card of panel.querySelectorAll('.store-card')){
        box(14,y,196,61,12,paper)
        drawMark(p,'playable',38,y+30,32)
        label(card.querySelector('strong')?.textContent??'',64,y+25,12,ink,'left',81)
        label(card.querySelector('small')?.textContent??'',64,y+43,9,muted,'left',125)
        label(card.querySelector('button,.store-progress')?.textContent??'',199,y+25,11,'#126a57','right',54)
        if((y+=66)>383)break
      }
    }else if(page==='github'||page==='shuttle'||page==='album'||page==='wallpapers'){
      drawMark(p,page,112,113,54)
      label(read('.phone-head b'),112,166,14)
      let y=216
      for(const b of panel.querySelectorAll('.phone-body a b,.phone-body button span,.bus-stop')){
        if(y>411||!b.textContent?.trim())continue
        box(14,y-20,196,37,12,paper)
        label(b.textContent.trim(),25,y+3,11,ink,'left',160)
        y+=41
      }
    }else if(page==='gear'){
      for(const [i,b] of [...panel.querySelectorAll('.gear-item')].entries()){
        const y=68+i*88
        box(10,y,204,81,13,b.classList.contains('blaster')?'#fce2c9':b.classList.contains('camera')?'#dceceb':'#e7efde')
        const c=b.querySelector('canvas')
        if(c)picture(c,15,y+7,81,67)
        label(b.querySelector('strong')?.textContent??'',105,y+22,13,ink,'left',101)
        label(b.querySelector('small')?.textContent??'',105,y+40,9,muted,'left',101)
        box(105,y+48,53,21,11,'#235552')
        label(b.querySelector('em')?.textContent??'',131,y+62,10,paper)
      }
    }else if(page==='missions'){
      const mission=q('article')
      if(mission){
        box(10,62,204,131,19,'#173f42')
        label(read('article header span'),26,89,11,'#e9ca82','left',134)
        label(read('article h2'),26,121,21,paper,'left',175)
        label(read('article .current'),26,156,13,paper,'left',175)
        label(read('article .task-target span'),25,230,12,ink,'left',178)
        if(q('article .task-button')){
          box(16,248,192,38,11,'#235552')
          label(read('article .task-button'),112,271,12,paper)
        }
      }else label(read('h2'),112,167,14,ink)
    }else if(preview&&page==='garage'){

      const sun=q('.mobility.sunflower'),bus=q('.mobility.coach')
      const accent=sun?'#ad5200':bus?'#187464':'#0960ae'
      const tint=sun?'#fff0cb':bus?'#def1ec':'#e1f0fe'
      box(0,0,224,480,0,gradient(30,235,paper,tint))
      const groups=panel.querySelectorAll('.ride-groups button')
      for(const [i,b] of [...groups].entries()){
        const active=b.getAttribute('aria-selected')==='true'
        const step=groups.length>3?177/groups.length:59
        if(active)box(10+step*i,61,step-6,24,12,ink)
        label(b.textContent??'',7+step*(i+.5),77,10,active?paper:ink)
      }
      picture(preview,13,92,198,146)
      const list=q('.bike-picker')
      if(list)icon(p,list,201,73,15,ink)
      const tabs=[...panel.querySelectorAll('.bike-tabs button')]
      for(const [i,b] of tabs.entries()){
        const step=Math.min(47,208/tabs.length),x=112+step*(i-(tabs.length-1)/2)
        if(b.getAttribute('aria-selected')==='true')box(x-step*.46,245,step*.92,22,11,paper)
        label(b.textContent??'',x,260,10,ink,'center',step-5)
      }
      box(8,278,208,177,18,paper)
      label(read('.bike-where small'),19,299,9,'#167960','left')
      label(read('.bike-where b'),19,322,17,ink,'left',184)
      label(read('.bike-location span'),19,347,10,muted,'left',103)
      label(read('.bike-location em'),204,347,10,muted,'right',80)
      for(const [i,b] of [...panel.querySelectorAll('.bike-mileage strong')].entries()){
        const measure=b.textContent??''
        const unit=b.nextSibling?.nodeType===Node.TEXT_NODE?b.nextSibling.textContent?.trim():''
        label(measure+(unit?' '+unit:''),19+i*98,379,14,ink,'left',87)
        label(b.nextElementSibling?.textContent??'',19+i*98,395,9,muted,'left',92)
      }
      const actions=[...panel.querySelectorAll('.bike-ops button')]
      for(const [i,b] of actions.entries()){
        const width=190/actions.length,x=17+i*width
        const main=b.classList.contains('solid')
        box(x+2,408,width-4,34,11,main?accent:tint)
        label(b.textContent??'',x+width*.5,430,11,main?paper:accent)
      }
    }else if(preview){
      box(0,50,224,270,0,gradient(50,320,'#f2f6f5','#c8d8d6'))
      picture(preview,4,58,216,256)
      const swatches=panel.querySelectorAll<HTMLElement>('.swatches button')
      for(const [i,b] of [...swatches].entries()){
        const x=48+i*64,active=b.getAttribute('aria-pressed')==='true'
        box(x-28,326,56,56,9,active?'#dbece8':paper)
        const color=b.querySelector<HTMLElement>('i')?.style.backgroundColor
        if(color)box(x-10,332,20,20,10,color)
        label(b.textContent??'',x,371,10,active?'#116b60':ink,'center',51)
      }
      if(!swatches.length)label(read('.built [aria-pressed=true] b')||read('.choice span'),112,357,14)
      label(read('.equipment span'),22,398,10,ink,'left')
      const equipped=q('.equipment button')?.getAttribute('aria-checked')==='true'
      box(175,387,26,13,7,equipped?'#137866':'#b0c2c0')
      box(equipped?190:177,389,9,9,4.5,paper)
      const button=q('.wear')
      if(button){box(15,408,194,36,11,'#116b60');label(button.textContent??'',112,431,12,paper)}
    }else if(climate){
      const wet=climate.matches('.rain,.night,.overcast')
      box(11,65,202,140,16,gradient(65,205,wet?'#1a3446':'#388cb5',wet?'#567588':'#76bcce'))
      icon(p,climate,169,117,46,paper)
      label(time,26,122,31,paper,'left',116)
      label(read('.weather-now b'),26,148,14,paper,'left')
      label(read('.weather-now p'),26,184,10,paper,'left')
      for(const [i,b] of [...panel.querySelectorAll('.sky-choices [aria-pressed=true]')].slice(0,4).entries()){
        box(11,220+53*i,202,44,10,paper)
        label(b.textContent??'',33,247+53*i,13,'#147566','left')
      }
    }else{
      const fleet=page==='rides'
      const start=fleet?109:66
      if(fleet){
        box(11,60,202,28,10,'#dfe8ed')
        label(read('.fleet-filter [aria-pressed=true]'),20,79,10,muted,'left')
        label(read('.fleet-summary'),202,79,10,muted,'right',122)
      }
      const rows=(q('.phone-body')??panel).querySelectorAll(fleet?'.fleet-result':'.row,button:not([hidden])')
      for(const [i,b] of [...rows].slice(0,fleet?7:8).entries()){
        const y=start+i*49
        box(9,y,206,46,8,paper)
        const image=b.querySelector('canvas')
        if(image)picture(image,14,y+4,38,38)
        else icon(p,b,31,y+22,18,'#227569')
        const name=b.querySelector('b')?.textContent??b.getAttribute('aria-label')??b.textContent??''
        const note=b.querySelector('small')?.textContent
        label(name,56,y+(note?21:28),12,ink,'left',144)
        if(note)label(note,56,y+36,9,muted,'left',144)
      }
      if(!rows.length)label(read('.fleet-empty')||read('.phone-body h3'),112,166,13,muted)
    }
    label(read('.phone-head b'),112,47,13)
    label('‹',19,48,21,ink)
  }
  const tint=home?paper:ink
  if(!home)label(time,32,18,9.5,tint)
  box(89,5,46,16,8,'#080d10')
  for(let i=0;i<4;i++)box(175+i*3,16-i*1.7,2,2+i*1.7,.7,tint)
  box(191,11,15,7,2,tint);box(207,13,1,3,.5,tint)
  box(81,467,62,3.5,2,tint)
  p.restore()
}

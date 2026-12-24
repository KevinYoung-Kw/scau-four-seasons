const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const icons={
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.7 9a2.3 2.3 0 1 1 3.6 2L12 12v1m0 3h.01"/>',
  line:'<path d="m3 16 5-6 4 4 7-8m-16 14h18M6 20v-2m5 2v-2m5 2v-2"/><circle cx="20" cy="5" r="1.5"/>',
  home:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="3.5"/>',
  layers:'<path d="m3 8 9-5 9 5-9 5zm0 4 9 5 9-5M3 16l9 5 9-5"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.9"/><path d="m16 16 5 5"/>',
  add:'<path d="M12 5v14M5 12h14"/>',sub:'<path d="M5 12h14"/>',
  arrow:'<path d="m9 6 6 6-6 6"/>',back:'<path d="m10 6-6 6 6 6M4 12h16"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',
  export:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'
}
function icon(i){return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${icons[i]}</svg>`}
all('[data-icon]').forEach(n=>n.outerHTML=icon(n.dataset.icon))
function esc(v){return String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))}
const format=(v,n=2)=>Number(v).toFixed(n),plus=(v,n=2)=>(v>0?'+':'')+format(v,n),clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const num=n=>n.toLocaleString('zh-CN')
const cv=$('#map'),ctx=cv.getContext('2d',{alpha:false}),panel=$('#info')
const state={mode:'relief',pick:{type:'overview'},layers:{},cx:0,cy:120,scale:1,home:1,measuring:false,profile:null,hover:null,hot:null,focus:null}
const FONT='-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif'
let W=0,H=0,dpr=1,doc,cols,rows,west,north,step,bed,prior,historyH,diff,zone,lock,base,cache,shapes,boundary,places,sourceDots,flags,park,oldLines,roads,roadMap,searchIndex
let requested=false,noticeTimer=0
const sf=(x,y)=>[(x-state.cx)*state.scale+W/2,(state.cy-y)*state.scale+H/2]
const ws=(x,y)=>[(x-W/2)/state.scale+state.cx,state.cy-(y-H/2)/state.scale]
const visible=(x,y,p=0)=>x>-p&&x<W+p&&y>-p&&y<H+p
function message(text,duration=2600){
  clearTimeout(noticeTimer)
  const box=$('#notice')
  box.textContent=text
  box.hidden=!text
  if(duration&&text)noticeTimer=setTimeout(()=>box.hidden=true,duration)
}
async function unzip(str){
  const s=atob(str),a=new Uint8Array(s.length)
  for(let i=0;i<a.length;i++)a[i]=s.charCodeAt(i)
  const stream=new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
function decode(raw){
  const n=cols*rows
  if(raw.length!==10*n)throw Error('地形数据长度不符')
  const delta=k=>{
    const z=new Int16Array(n),p=2*k*n
    for(let i=0;i<n;i++)z[i]=(i%cols?z[i-1]:0)+(raw[p+i]|raw[p+n+i]<<8)
    return z
  }
  bed=delta(0);prior=delta(1);historyH=delta(2);diff=delta(3);zone=raw.subarray(8*n,9*n);lock=raw.subarray(9*n)
}
function at(x,y){
  const a=(x-west)/step,b=(north-y)/step,c=Math.floor(a),r=Math.floor(b),u=a-c,v=b-r
  if(c<0||r<0||c+1>=cols||r+1>=rows)return null
  const k=Math.round(b)*cols+Math.round(a),start=r*cols+c,owner=doc.overview.zoneOrder[zone[k]-1]
  const s=start+cols
  const tri=u+v<=1?[[start,1-u-v],[start+1,u],[s,v]]:[[s+1,u+v-1],[start+1,1-v],[s,1-u]]
  const val=z=>tri.reduce((m,[i,t])=>m+z[i]*t,0)
  let lev=tri.every(([i,t])=>t<=1e-8||historyH[i]!==-32768)?val(historyH)*.01:null
  const z=val(bed)*.001,ref=val(prior)*.001,d=val(diff)*.001
  return {x,y,z,ref,zone:owner,flags:lock[k],trial:z+d,delta:d,lev,tile:ticket(x,y)}
}
function ticket(x,y){
  const key=n=>(n<0?'-':'+')+Math.abs(n).toString().padStart(2,'0')
  return 'X'+key(Math.floor(x/128))+'Y'+key(Math.floor(y/128))
}
function path(lines,closed=false){
  const result=new Path2D()
  for(const row of lines){
    if(!row.length)continue
    result.moveTo(...row[0])
    for(let i=1;i<row.length;i++)result.lineTo(...row[i])
    if(closed)result.closePath()
  }
  return result
}
function mix(a,b,f){return a.map((v,i)=>v+(b[i]-v)*f)}
const colors=[[77,146,126],[137,182,141],[192,212,156],[220,218,167],[229,205,148],[200,156,103],[172,121,83]]
function shade(z){
  const q=clamp((z+16)*.15,0,5.9999),n=q|0
  return mix(colors[n],colors[n+1],q-n)
}
function terrain(mode){
  const canvas=document.createElement('canvas')
  canvas.width=cols;canvas.height=rows
  const ctx=canvas.getContext('2d'),img=ctx.createImageData(cols,rows),a=img.data
  const ramp=Array.from({length:481},(_,i)=>shade(i*.1-20))
  for(let i=cols+1;i<cols*(rows-1)-1;i++){
    if(!zone[i]&&!(zone[i-1]||zone[i+1]||zone[i-cols]||zone[i+cols]))continue
    const z=(prior[i]+diff[i])*.001
    const x=(prior[i+1]+diff[i+1]-prior[i-1]-diff[i-1])*.00025
    const y=(prior[i+cols]+diff[i+cols]-prior[i-cols]-diff[i-cols])*.00025
    const k=clamp((1+1.26*x+1.09*y)/Math.sqrt(1+1.76*(x*x+y*y)),.51,1.22)
    let rgb=ramp[clamp(Math.round((z+20)*10),0,480)],light=k
    if(mode==='survey'){
      rgb=historyH[i]!==-32768?[133,195,154]:[218,222,210];light=.45+k*.55
    }
    if(mode==='diff'){
      rgb=mix([228,230,220],diff[i]>0?[194,87,35]:[26,111,161],Math.sqrt(Math.min(1,Math.abs(diff[i])/3000)))
      light=.68+.32*k
    }
    for(let c=0;c<3;c++)a[i*4+c]=rgb[c]*light
    a[i*4+3]=255
  }
  ctx.putImageData(img,0,0)
  return canvas
}
function guards(){
  const canvas=document.createElement('canvas')
  canvas.width=cols;canvas.height=rows
  const b=canvas.getContext('2d'),img=b.createImageData(cols,rows)
  for(let i=0;i<lock.length;i++)if(zone[i]&&lock[i]){
    const t=4*i
    img.data[t]=65;img.data[t+1]=45;img.data[t+2]=107;img.data[t+3]=102
  }
  b.putImageData(img,0,0)
  return canvas
}
function prepare(){
  boundary=path(doc.periphery,true)
  shapes=Object.fromEntries(Object.entries(doc.shapes).map(([k,v])=>[k,path(v,true)]))
  places=doc.buildings.map(o=>({...o,geom:path(o.paths,true)}))
  sourceDots=doc.labels.filter(s=>s[4]==='spot'&&s[5])
  oldLines=doc.lines.map(q=>({...q,geom:path([q.pts])}))
  flags=[]
  roads=doc.roads.map(q=>{
    let prev=null
    for(const a of q.profile){
      if(doc.physical?a[6]&&a[6]!=='单点可站立':(!a[4]||a[4].includes('roof')||a[5]||(prev&&q.kind!=='steps'&&Math.abs(a[3]-prev[3])>.32)))
        flags.push({id:q.id,point:a})
      prev=a
    }
    return {...q,geom:path([q.pts])}
  })
  roadMap=new Map(roads.map(r=>[r.id,r]))
  base={water:doc.water.map(g=>path(g,true)),sports:doc.sports.map(g=>path(g,true)),
    contours:[path(doc.contours.filter(q=>q[0]%10).map(q=>q[1])),path(doc.contours.filter(q=>!(q[0]%10)).map(q=>q[1]))],
    old:doc.plan&&path(doc.plan.strokes),grid:Object.values(doc.tiles).map(t=>({...t}))}
  cache={relief:terrain('relief')}
}
function posRect(box){const [x,y]=sf(box[0],box[3]);return [x,y,(box[2]-box[0])*state.scale,(box[3]-box[1])*state.scale]}
function line(g,c,width,dash=[]){
  ctx.strokeStyle=c;ctx.lineWidth=width/state.scale;ctx.setLineDash(dash.map(n=>n/state.scale));ctx.stroke(g);ctx.setLineDash([])
}
function fill(g,c){ctx.fillStyle=c;ctx.fill(g,'evenodd')}
function dot(x,y,r,c,ed='#fffef9',size=1.5){
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=c;ctx.fill()
  if(size){ctx.lineWidth=size;ctx.strokeStyle=ed;ctx.stroke()}
}
function label(s,x,y,size,c,weight=550,halo='#ffffffdd',w=3){
  ctx.font=weight+' '+size+'px '+FONT
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round'
  if(w){ctx.lineWidth=w;ctx.strokeStyle=halo;ctx.strokeText(s,x,y)}
  ctx.fillStyle=c;ctx.fillText(s,x,y)
}
function draw(){
  requested=false
  if(!doc||!W||!base)return
  const {mode,pick,layers:L,scale:f}=state
  const small=W<540,fac=f/state.home
  ctx.setTransform(dpr,0,0,dpr,0,0)
  ctx.fillStyle='#eff1ea';ctx.fillRect(0,0,W,H)
  // Discrete reference graticule outside the actual surveyed campus.
  const g=128*(f<.4?2:1)
  ctx.beginPath()
  for(let x=Math.floor(ws(0,0)[0]/g)*g;x<ws(W,0)[0];x+=g){const [u]=sf(x,0);ctx.moveTo(u,0);ctx.lineTo(u,H)}
  for(let y=Math.floor(ws(0,H)[1]/g)*g;y<ws(0,0)[1];y+=g){const v=sf(0,y)[1];ctx.moveTo(0,v);ctx.lineTo(W,v)}
  ctx.strokeStyle='#dce2d9';ctx.lineWidth=.7;ctx.stroke()
  ctx.save()
  ctx.translate(W/2,H/2);ctx.scale(f,-f);ctx.translate(-state.cx,-state.cy)
  ctx.lineJoin='round';ctx.lineCap='round'
  // Water and roads just outside the site are context, never assigned to a team.
  for(const a of base.water)fill(a,'#c2e1e3')
  if(L.buildings)for(const b of places)if(!b.inside)fill(b.geom,'#dce1d9')
  ctx.save()
  ctx.shadowColor='#456b5536';ctx.shadowBlur=14*dpr;ctx.shadowOffsetY=5
  fill(boundary,'#dde4d4')
  ctx.restore()
  ctx.save()
  ctx.clip(boundary,'evenodd')
  if(!cache[mode])cache[mode]=terrain(mode)
  ctx.save()
  ctx.translate(west-step/2,north+step/2);ctx.scale(step,-step);ctx.imageSmoothingEnabled=true
  ctx.drawImage(cache[mode],0,0);ctx.restore()
  if(L.contours&&mode==='relief'){
    line(base.contours[0],'#4d592f40',clamp(.5*f,.44,1.2))
    line(base.contours[1],'#47573273',clamp(.7*f,.75,1.8))
  }
  for(const g of base.sports){fill(g,mode==='relief'?'#a1c490a6':'#d4d8cf6f');line(g,'#f3f5dfb0',1)}
  for(const g of base.water){fill(g,'#80c3cf');line(g,'#f6faeecc',1);line(g,'#39839999',.5)}
  ctx.restore()
  if(L.roads){
    for(const r of roads){
      if(['path','footway','steps'].includes(r.kind)&&f<.24)continue
      line(r.geom,'#6b715b72',Math.max(f*r.width+.93,1.6))
    }
    for(const r of roads){
      if(['path','footway','steps'].includes(r.kind)&&f<.24)continue
      line(r.geom,['path','footway','steps'].includes(r.kind)?'#fbf4dc':'#fffdf6',Math.max(f*r.width,.96))
    }
  }
  if(L.buildings)for(const b of places)if(b.inside){
    ctx.save();ctx.translate(f<.55?1.6:1.15,f<.55?-2.7:-1.6)
    fill(b.geom,'#283c3440');ctx.restore()
    fill(b.geom,mode==='relief'?'#fffdf1':'#f9faf5e0')
    line(b.geom,'#6e795e98',clamp(.45+f*.06,.46,1))
  }
  if(L.guards){
    ctx.save();ctx.clip(boundary,'evenodd')
    ctx.translate(west-step/2,north+step/2);ctx.scale(step,-step)
    ctx.imageSmoothingEnabled=false
    if(!cache.guards)cache.guards=guards()
    ctx.drawImage(cache.guards,0,0);ctx.restore()
  }
  line(boundary,'#5a7b5d',1.25)
  if(L.grid){
    ctx.lineWidth=.9/f;ctx.strokeStyle='#21463888'
    for(const {xy} of base.grid)ctx.strokeRect(xy[0],xy[1],128,128)
  }
  if(L.districts)for(const g of Object.values(shapes))line(g,'#315e54af',small?.8:1.05,[4,3])
  const active=state.hot||(['district'].includes(pick.type)?pick.id:null)
  if(active&&shapes[active]){fill(shapes[active],'#00755610');line(shapes[active],'#fffefa',4.4);line(shapes[active],'#00614e',2.35)}
  if(L.stations)for(const a of oldLines)line(a.geom,'#8e4c0a',clamp(f*1.7,1.5,3))
  if(L.plan&&base.old)line(base.old,'#8e435f',2.4)
  if(L.candidates||pick.type==='candidate')for(const a of doc.candidates){
    if(!L.candidates&&pick.id!==a.id)continue
    const g=path([a.pts])
    line(g,'#fffbf1',4);line(g,'#8b3c78',2.5,[6,4])
  }
  if(pick.type==='road'){
    const p=roadMap.get(pick.id)
    line(p.geom,'#fffffd',Math.max(f*p.width*.55,5.3)+3)
    line(p.geom,'#006559',Math.max(f*p.width*.55,5.3))
  }
  if(pick.type==='building'){
    const b=places.find(q=>q.id===pick.id)
    if(b){fill(b.geom,'#d77734b0');line(b.geom,'#9a470c',2)}
  }
  if(pick.type==='tile'||pick.type==='site'){
    const box=pick.type==='tile'?doc.tiles[pick.id].xy:doc.sites.find(q=>q.id===pick.id).xzBox
    ctx.fillStyle='#0d695733';ctx.fillRect(box[0],box[1],box[2]-box[0],box[3]-box[1])
    ctx.lineWidth=2.5/f;ctx.strokeStyle='#006153';ctx.strokeRect(box[0],box[1],box[2]-box[0],box[3]-box[1])
  }
  ctx.restore()
  drawLabels(pick,L,small,fac)
  ruler()
  ctx.resetTransform()
}
function redraw(){if(!requested){requested=true;requestAnimationFrame(draw)}}

const centers={chashan:[-169,-730],taishan:[879,-475],qilin_north:[1239,538],qilin_south:[957,230],
  yanshan:[-119,546],huashan:[-1030,307],songshan:[-17,106],south:[-339,-432],history:[-815,-30],center:[-516,91]}
function drawLabels(pick,L,small,fac){
  const f=state.scale
  if(L.grid&&128*f>85)for(const t of base.grid){
    const [u,v]=sf(t.xy[0],t.xy[3])
    if(visible(u,v,180))label(t.id,u+33,v+12,10,'#244c46',500,'#f3f7eff0',2.6)
  }
  if(L.stations){
    for(const [x,y,h] of sourceDots){
      const [u,v]=sf(x,y)
      if(!visible(u,v,44))continue
      dot(u,v,clamp(1.4*f,1.65,4.5),'#105945','#f7fff4',.75)
      if(f>2.4)label(h,u,v-11,11,'#06412f')
    }
    for(const a of oldLines)if(f>1.2){
      const [x,y]=sf(...a.pts[a.pts.length>>1])
      if(visible(x,y))label(a.h,x,y,11,'#663e09')
    }
  }
  if(L.trees)for(const a of doc.trees){
    const [x,y]=sf(a[1],a[2])
    if(visible(x,y,6))dot(x,y,pick.type==='tree'&&pick.id===a[0]?7:clamp(f*1.2,1.7,4),'#155c45','#f6ffdb',.8)
  }
  if(L.models)for(const a of doc.sites){
    const [x,y]=sf(a.x,a.y)
    if(visible(x,y,50)){
      dot(x,y,5,a.review?'#a45122':'#1c434f')
      if(f>2)label(a.collection.split(' / ').at(-1).slice(0,11),x,y-14,11,'#173433')
    }
  }
  if(L.issues||pick.type==='road')for(const q of flags){
    if(!L.issues&&pick.id!==q.id)continue
    const [x,y]=sf(q.point[1],q.point[2])
    if(visible(x,y))dot(x,y,clamp(f*2,2.3,5),q.point[6]==='核对净空'?'#b86317':'#992f4b','#fffef8',.9)
  }
  if(L.districts&&fac<5&&!L.plan){
    const drawn=[]
    for(const [k,area] of Object.entries(doc.districts)){
      let [x,y]=sf(...(centers[k]||area.center))
      if(!visible(x,y)||drawn.some(q=>Math.abs(x-q[0])<42&&Math.abs(y-q[1])<16))continue
      drawn.push([x,y])
      label(area.name,x,y,small?11.5:fac<1.6?15:16,'#153f38',650,'#fffff6ed',small?3:4)
    }
  }
  if(L.candidates||pick.type==='candidate')for(const item of doc.candidates){
    if(!L.candidates&&pick.id!==item.id)continue
    const [x,y]=sf(...item.pts[0])
    if(visible(x,y,60)&&(item.id!=='parcel.stairs'||f>3))label(item.name,x+54,y-18,12,'#703057')
  }
  if(L.plan&&doc.plan)for(const a of doc.plan.markers){
    const [x,y]=sf(...a.xy)
    dot(x,y,small?10:13,'#883a55');label(a.id,x,y,small?11:13,'#fff',650,'',0)
  }
  if(L.buildings&&f>1.18){
    const boxes=[]
    for(const b of places)if(b.title&&b.title!=='待核建筑'&&b.inside){
      const [x,y]=sf(...b.xy)
      if(!visible(x,y,20)||y<40||boxes.some(q=>Math.abs(q[0]-x)<92&&Math.abs(q[1]-y)<29))continue
      boxes.push([x,y]);label(b.title.slice(0,13),x,y,11,'#384b46',500,'#fffdf1ec')
    }
  }
  let mark=null
  if(pick.type==='road'){const a=roadMap.get(pick.id).pts;mark=[a[0],a.at(-1)]}
  if(pick.type==='section'||state.measuring&&state.anchor){
    mark=pick.type==='section'&&!state.measuring?[pick.a,pick.b]:[state.anchor,state.hover||state.anchor]
    const p=sf(...mark[0]),q=sf(...mark[1])
    ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.lineWidth=4.5;ctx.strokeStyle='#fff';ctx.stroke()
    ctx.lineWidth=2;ctx.strokeStyle='#134c42';ctx.stroke()
  }
  if(mark)mark.forEach((a,i)=>{
    if(!a)return
    const [x,y]=sf(...a)
    dot(x,y,9.5,'#113d37','#fff',2);label(i?'B':'A',x,y+.4,10,'#fff',650,'',0)
  })
  if(pick.type==='point'||pick.type==='station'){
    const p=sf(...pick.xy);dot(...p,8,'#c35a1c','#fff',2.5);dot(...p,2,'#fff','#fff',0)
  }
  if(state.focus){dot(...sf(...state.focus),5.5,'#c35a1c','#fff',2)}
}
function ruler(){
  let a=1
  for(const k of [1,2,5,10,20,25,50,100,200,250,500,1000])if(k*state.scale<(W<520?69:96))a=k
  $('#scale').style.width=state.scale*a+'px';$('#ruler span').textContent=a+' 米'
}
function theme(v){
  state.mode=v
  all('[data-mode]').forEach(i=>i.setAttribute('aria-selected',String(i.dataset.mode===v)))
  setLayer('stations',v==='survey')
  const key=$('#key')
  if(v==='survey'){
    key.innerHTML='<strong><em></em>配对点高　<span style="color:#965c1b">━</span> 标高线</strong>绿色可插值 · 灰色缺测'
  }else{
    const values=v==='relief'?['场地相对高程 · 米',colors.map(q=>'rgb('+q+')').join(','),['−16','4','24']]:
       ['土面调整量 · 米','#1a6fa1,#e4e6dc,#c25723',['−3','0','+3']]
    key.innerHTML=`<strong>${values[0]}</strong><i class="ramp" style="background:linear-gradient(to right,${values[1]})"></i><div class="marks">${values[2].map(q=>'<span>'+q+'</span>').join('')}</div>`
  }
  if(state.pick.type==='overview')overview()
  redraw()
}
function setLayer(k,v){
  const box=$('[data-layer="'+k+'"]')
  box.checked=v;state.layers[k]=v;redraw()
}
function confine(){
  state.scale=clamp(state.scale,state.home,28)
  const gx=Math.max(0,1690-W*.25/state.scale),gy=Math.max(0,1120-H*.21/state.scale)
  state.cx=clamp(state.cx,-gx,gx);state.cy=clamp(state.cy,120-gy,120+gy)
}
function fit(bounds=null){
  if(!bounds){
    state.cx=25;state.cy=120;state.scale=state.home
  }else{
    const [a,b,c,d]=bounds
    state.scale=Math.min((W-96)/Math.max(60,c-a),(H-154)/Math.max(60,d-b),15)
    state.cx=(a+c)*.5;state.cy=(b+d)*.5;confine()
  }
  redraw()
}
function zoom(x,y,factor){
  const [a,b]=ws(x,y)
  state.scale=clamp(state.scale*factor,state.home,28)
  state.cx=a-(x-W/2)/state.scale;state.cy=b+(y-H/2)/state.scale
  confine();redraw()
}
function resize(){
  const box=cv.getBoundingClientRect(),prev=state.home
  W=box.width;H=box.height;dpr=Math.min(2.5,window.devicePixelRatio||1)
  cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr)
  state.home=Math.min((W-(W<520?34:72))/3074,(H-(H<400?95:146))/1919)
  if(state.scale===prev||state.pick.type==='overview'&&W<100)fit()
  else{confine();redraw()}
  if(state.profile)chart()
}
function showCoords(x,y){
  const p=at(x,y)
  $('#coords').textContent=`X ${format(x,1)}   Y ${format(y,1)}`+(p?.zone?`   Z ${format(p.trial)} m　${p.tile}`:'　校外')
}
function selectMap(x,y,preferGround=false){
  const q=ws(x,y),a=at(...q)
  if(!a?.zone){message('请选择校区范围内的位置');return}
  if(state.measuring){
    if(!state.anchor){state.anchor=q;message('起点 A 已定，选择终点 B',0);redraw();return}
    if(Math.hypot(q[0]-state.anchor[0],q[1]-state.anchor[1])<2){message('两点间距至少 2 米');return}
    select({type:'section',a:state.anchor,b:q},false);return
  }
  if(!preferGround){
    if(state.layers.candidates){
      const target=doc.candidates.map(item=>{
        let best=Infinity
        for(let i=1;i<item.pts.length;i++){
          const [u,v]=item.pts[i-1],[m,n]=item.pts[i],dx=m-u,dy=n-v
          const t=clamp(((q[0]-u)*dx+(q[1]-v)*dy)/(dx*dx+dy*dy||1),0,1)
          best=Math.min(best,Math.hypot(u+dx*t-q[0],v+dy*t-q[1])*state.scale)
        }
        return {id:item.id,d:best}
      }).sort((a,b)=>a.d-b.d)[0]
      if(target?.d<6){select({type:'candidate',id:target.id});return}
    }
    if(state.layers.issues)for(const q of flags)if(Math.hypot(q.point[1]-a.x,q.point[2]-a.y)*state.scale<7){
      select({type:'road',id:q.id},true);return
    }
    if(state.layers.stations)for(const s of sourceDots)if(Math.hypot(s[0]-q[0],s[1]-q[1])*state.scale<6){
      select({type:'station',xy:s.slice(0,2),station:s},false);return
    }
    if(state.layers.trees){
      let dist=7,best=null
      for(const a of doc.trees){
        const d=Math.hypot(a[1]-q[0],a[2]-q[1])*state.scale
        if(d<dist){dist=d;best=a}
      }
      if(best){select({type:'tree',id:best[0],xy:best.slice(1,3),tree:best},false);return}
    }
    if(state.layers.models)for(const s of doc.sites)if(Math.hypot(s.x-q[0],s.y-q[1])*state.scale<7){
      select({type:'site',id:s.id},false);return
    }
    if(state.layers.grid&&doc.tiles[a.tile]){select({type:'tile',id:a.tile},false);return}
    if(state.layers.buildings)for(const b of places)if(b.inside&&ctx.isPointInPath(b.geom,...q,'evenodd')){
      select({type:'building',id:b.id},false);return
    }
    if(state.layers.roads){
      let near,dist=Infinity
      for(const r of roads)for(let j=1;j<r.pts.length;j++){
        const u=r.pts[j-1],v=r.pts[j],dx=v[0]-u[0],dy=v[1]-u[1],l=dx*dx+dy*dy
        if(!l)continue
        const t=clamp(((q[0]-u[0])*dx+(q[1]-u[1])*dy)/l,0,1)
        const d=Math.hypot(u[0]+t*dx-q[0],u[1]+t*dy-q[1])
        if(d<r.width/2+Math.min(4,4/state.scale)&&d<dist){dist=d;near=r.id}
      }
      if(near){select({type:'road',id:near},false);return}
    }
    if(state.scale<.52&&!state.layers.stations){select({type:'district',id:a.zone});return}
  }
  select({type:'point',xy:q},false)
}

function link(type,id,name,small=''){
  return `<button class="go" data-type="${esc(type)}" data-id="${esc(id)}"><span>${esc(name)}</span><small>${esc(small)}</small>${icon('arrow')}</button>`
}
const nameOf=k=>doc.districts[k]?.name||'校外'
const subhead=(a,b='')=>`<div class="headrow"><h1>${esc(a)}</h1><span class="soft">${esc(b)}</span></div>`
const metrics=items=>'<div class="metrics">'+items.map(([a,b,c=''])=>`<div><b>${esc(a)}<i>${esc(c)}</i></b><span>${esc(b)}</span></div>`).join('')+'</div>'
const stats=items=>'<div class="stats">'+items.map(([a,b])=>`<div><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')+'</div>'
const warning=(a,b=false)=>'<div class="solid'+(b?' warn':'')+'">'+esc(a)+'</div>'
const goBack=(label='全校分区',type='overview',id='')=>`<button class="back" data-type="${esc(type)}" data-id="${esc(id)}">${icon('back')} ${esc(label)}</button>`
const actions=()=>`<div class="ctas"><button id="save">${icon('export')}导出选区 JSON</button><button id="share">${icon('copy')}复制</button></div>`
function heading(mode){
  if(mode==='diff')return '变化按原地形计算。蓝色下调，棕色上调，灰色保留原高度。'
  if(mode==='survey')return '旧图点高和有标注的线段支撑局部插值。灰色区域保留缺测。'
  return '选择片区查看路网、地形覆盖和可复用模型。'
}
const guideNames={'1492101772.0':'体育馆地库口','1492124755.0':'临水步道','854103391.0':'林风亭南侧'}
const checkCount=r=>doc.physical?r.issues.length:Object.keys(r.review).length
function overview(){
  const r=doc.overview
  const changed=state.mode==='diff'
  const counts=changed?
    [[num(r.edited),'调整格点'],[format(r.edited*100/r.n,2),'调整占比','%'],[num(doc.trees.length||r.installed.treeAnchorReview),'待核树根']]:
    [[Object.keys(doc.tiles).length,'地形块'],[roads.length,'道路段'],[format(r.sampled*100/r.n,1),'旧图覆盖','%']]
  const order=['huashan','yanshan','songshan','center','history','south','chashan','taishan','qilin_south','qilin_north']
  panel.innerHTML=subhead('全校分区','10 个片区')+'<p class="lead">'+heading(state.mode)+'</p>'+metrics(counts)+
    '<div class="cols"><span>片区</span><span>'+(changed?'试算改动':'旧图插值覆盖')+'</span><span>占比</span><span></span></div>'+
    '<div class="list">'+order.map(k=>{
      const z=r.zones.find(a=>a.zone===k),v=changed?z.changed:z.support
      return `<button class="district ${v?'':'no'}" data-type="district" data-id="${k}"><span class="nm">${z.name}</span><span class="meter"><i style="width:${v}%"></i></span><span class="percent">${v?format(v,1)+'%':changed?'0%':'缺测'}</span>${icon('arrow')}</button>`
    }).join('')+'</div><div class="links"><h2>道路剖面</h2>'+
    link('road','188244779.0','紫荆桥','桥面与下方地形')+link('road','1062376768.0','华山路','装配后改线')+
    link('road','854103391.0','林风亭南侧','山脊与原场地')+'</div>'+
    '<details class="links"><summary>复查点与独立试装</summary>'+
    link('road','1492101772.0','体育馆地库口','楼梯及坡道')+link('road','1492124755.0','临水步道','核对岸线')+
    doc.candidates.map(s=>link('candidate',s.id,s.name,'试装')).join('')+'</details>'+
    '<p class="note">试算采用 2 米格网。历史标高仅供参考，建筑门槛和道路标高需按现状核实。</p>'
}
function showZone(id){
  const obj=doc.districts[id],q=doc.overview.zones.find(a=>a.zone===id)
  const r=roads.filter(a=>a.owner===id||a.shared.includes(id))
  const changed=r.filter(a=>a.adjusted)
  const focus=[...new Set([...changed,...r.filter(checkCount),...r.filter(a=>a.name)])].slice(0,5)
  const sites=doc.sites.filter(a=>a.owner===id)
  const line=q.support?
   `共 ${q.spots} 个旧图点高、${q.lines} 段相交标高线。试算改动 ${format(q.changed,2)}% 的格点。${q.spots===0?'此区只得到曲线支持，缺少独立点高。':''}`:
   '这份旧图在此区未找到可用高程。保留原地形，优先补测坡顶、坡脚、路口与门槛。'
  panel.innerHTML=goBack()+subhead(obj.name,format(q.ha)+' 公顷')+
    '<p>分区工作台 / '+obj.name+'.blend</p>'+
    metrics([[obj.tiles.length,'相交区块'],[obj.roads.length,'主责路段'],[format(q.support,1),'旧图覆盖','%']])+
    stats([['旧图可插值点',num(q.sampled)+' / '+num(q.nodes)],['保留高度的保护点',num(q.locked)],['最大调整幅度',format(q.absMax)+' m'],
      ['在册主体与轮廓',q.buildings+' / '+q.footprints],['跨区道路',r.filter(a=>a.shared.length).length+' 段']])+
    warning(line,q.support<5)+actions()+
    '<div class="links"><h2>原生模型 · '+sites.length+'</h2>'+
    (sites.map(a=>link('site',a.id,shortSite(a),a.review?'复查层':'参考层')).join('')||'<p>本批暂无独立原生模型。底本保留地形与路网。</p>')+
    '</div><div class="links"><h2>道路抽查</h2>'+focus.map(r=>link('road',r.id,guideNames[r.id]||r.name||r.id,r.adjusted?'改线':checkCount(r)?'待复查':format(r.length,0)+' m')).join('')+
    '</div><div class="links"><h2>地形块</h2>'+obj.tiles.map(k=>link('tile',k,k,doc.tiles[k].owners.map(nameOf).join(' · '))).join('')+'</div>'
}
function shortSite(a){
  const name=a.collection.replace(/^R\d+\s*\/\s*/,'').replace(/^现场\s*\/\s*/,'')
  return (name.startsWith('TS')?name.split(' · ').slice(1).join(' · '):name).split(' · ')[0]||name
}
function showTile(key){
  const t=doc.tiles[key]
  const show=t.owners.map(nameOf).join(' · ')
  panel.innerHTML=goBack()+subhead(key,'128 × 128 m')+'<p>'+show+'</p>'+
    metrics([[t.nodes,'区内格点'],[t.evidence,'有旧图依据'],[t.changes,'调整点']])+
    stats([['西南角',t.xy.slice(0,2).join(', ')],['东北角',t.xy.slice(2).join(', ')],['楼栋轮廓',t.footprints.length],
      ['道路及边线',t.roadIDs.length],['共享边',Object.keys(t.adjacent).length]])+
    warning('编辑时沿用原坐标。道路横跨区块时保留整段来源，交界处共用边界点与法线。')+actions()+
    '<div class="links"><h2>所属片区</h2>'+t.owners.map(k=>link('district',k,nameOf(k))).join('')+
    '</div><div class="links"><h2>相邻区块</h2>'+Object.entries(t.adjacent).map(([a,k])=>link('tile',k,k,({N:'北',S:'南',E:'东',W:'西'})[a])).join('')+
    '</div><div class="links"><h2>相交道路</h2>'+t.roadIDs.map(k=>link('road',k,roadMap.get(k).name||k,nameOf(roadMap.get(k).owner))).join('')+'</div>'
}
const lockDesc=k=>[[1,'路面与桥隧'],[2,'建筑与场地'],[4,'水体'],[8,'运动场与广场'],[16,'原地坪接口'],[32,'校外'],[64,'游戏支撑或岸线']].filter(([v])=>k&v).map(a=>a[1]).join('、')
function pointData(p){
  return stats([['东 X / 北 Y',format(p.x)+', '+format(p.y)],['原土面 Z',format(p.z,3)+' m'],['试算土面 Z',format(p.trial,3)+' m'],
    ['试算改变量',plus(p.delta,3)+' m'],['旧图插值 H',p.lev===null?'缺测':format(p.lev)+' m'],['最近格点保护项',lockDesc(p.flags)||'无']])
}
function atLinks(p){
  return '<div class="links">'+(p.zone?link('district',p.zone,nameOf(p.zone),'片区'):'')+
    (doc.tiles[p.tile]?link('tile',p.tile,p.tile,'地形块'):'')+'</div>'
}
function showLand(o){
  const site=o.type==='site'?doc.sites.find(s=>s.id===o.id):null
  const building=o.type==='building'?places.find(q=>q.id===o.id):null
  const p=at(...(site?[site.x,site.y]:building?.xy||o.xy))
  let intro='地形点',hint='校内位置',more=''
  if(o.type==='tree'){
    const s=o.tree
    intro='树根复查';hint='快照序号 '+s[0]
    more=warning('按树根现有水平位置比较。土面与树池可能分层，暂不自动平移。')+
      stats([['原根部 Z',format(s[3],3)+' m'],['原格网增量',plus(s[4],4)+' m'],['游戏格网增量',plus(s[5],4)+' m']])
  }else if(site){
    intro=shortSite(site);hint=''
    more='<p class="code">'+esc(site.id)+'</p>'+
      warning(site.review?'该原件放在 D 复查层，暂不能据此设置门槛或自动落位。':'保留原件的空间位置。可见路面、锚点和门槛分开核对。',site.review)+
      stats([['来源文件',site.packet],['坐标依据',site.pivot],['核对对象',num(site.count)],
        ...(site.z!==null?[['锚点 Z',format(site.z,3)+' m'],['与场地面之差',plus(site.delta,3)+' m']]:
           [['主体外框平面差',format(site.maxXY,3)+' m'],['主体外框高差',format(site.maxZ,3)+' m']])])+
      (site.extra?.length?'<h2>另有装配构件</h2><p>'+esc(site.extra.join('、'))+'</p>':'')
  }
  if(building){
    intro=building.title||'待核建筑';hint=''
    more='<p>'+esc(building.clue||building.kind||'参考轮廓')+'</p><div class="code">'+esc(building.id)+'</div>'+
      warning('坐标来自轮廓内部参考点。需要查入口时，请在入口处按住 Shift 点选地形。')
  }
  if(o.station){
    intro='历史点高';hint=o.station[3]
    more=warning('标注 H '+format(o.station[2])+' 米 · '+o.station[6]+'。原图基准未核实。')
  }
  if(!more)more=warning('此处取土面高度。跨层位置请点选道路查看独立桥面与地坪。')
  panel.innerHTML=goBack()+subhead(intro,hint)+more+pointData(p)+actions()+atLinks(p)
}

function showProfile(o){
  const r=o.type==='road'?roadMap.get(o.id):null
  let values=[],title,note='',summary='',length=0
  if(r){
    title=guideNames[o.id]||r.name||'道路剖面'
    const partner=[r.owner,...r.shared].map(nameOf).join('、')
    length=r.length
    values=r.profile.map(([d,x,y,h,k,w,test])=>{
      const p=at(x,y),valid=k&&!k.includes('roof')&&!w
      return {d,x,y,old:p?.zone?p.z:null,trial:p?.zone?p.trial:null,extra:valid?h:null,face:k,test}
    })
    const groups=(r.issues||[]).reduce((v,a)=>{v[a.test]=(v[a.test]||0)+1;return v},{})
    const flags=Object.entries(doc.physical?groups:r.review).map(([k,v])=>k+' '+v+' 点').join('、')
    note=flags?warning('复查线索 · '+flags+'。橙点核净空，红点核对上下层。缺口处不推断支撑。',true):
      warning(r.name==='紫荆桥'?'紫荆桥保留了独立桥面。旧图未能确认桥形，不能用下方土面覆盖现有桥。':
        r.adjusted?'沿用游戏装配后的线位，重建时须核对基础路网的旧位置。':'路面来自游戏支撑层采样，下面的高差可能是桥下空间。')
    summary=stats([['道路键',r.id],['主责及相邻片区',partner],['主责依据',r.service],['路宽',format(r.width,1)+' m'],
      ['初筛最大相邻高差',format(r.maxStep,3)+' m'],['装配线位',r.adjusted?'有改线':'沿用底线']])
  }else{
    title='地形剖面'
    const [x,y]=o.a,dx=o.b[0]-x,dy=o.b[1]-y
    length=Math.hypot(dx,dy)
    const n=Math.ceil(length)
    for(let i=0;i<=n;i++){
      const a=x+dx*i/n,b=y+dy*i/n,p=at(a,b)
      values.push({d:length*i/n,x:a,y:b,old:p?.zone?p.z:null,trial:p?.zone?p.trial:null,
        extra:p?.zone&&p.lev!==null?p.lev-30:null})
    }
    summary=stats([['起点 A',o.a.map(v=>format(v,1)).join(', ')],['终点 B',o.b.map(v=>format(v,1)).join(', ')],
      ['最大土面调整',format(Math.max(...values.map(p=>Math.abs((p.trial??0)-(p.old??0)))),3)+' m']])
    note=warning('橙线按旧图 H − 30 试算。缺测和校外不连线。纵轴单独缩放，用于判断高差。')
  }
  state.profile={values,r,length}
  panel.innerHTML=goBack()+subhead(title,format(length,1)+' m')+
    '<p>'+(r?'沿道路中心线 · 游戏接触与土面':'A 至 B · 相对高程')+'</p>'+
    '<div class="chart"><div class="hint"><i class="prior"></i>原土面<i></i>试算土面<i class="observation"></i>'+(r?'支撑面':'旧图推算')+
    '</div><canvas aria-label="从 A 至 B 的纵断面，纵轴为相对高程米" id="section"></canvas><div id="tip"></div></div>'+
    note+summary+actions()+(r?'<div class="links">'+[r.owner,...r.shared].map(id=>link('district',id,nameOf(id),id===r.owner?'主责':'相邻')).join('')+'</div>':'')
  chart()
  const can=$('#section')
  can.onpointermove=e=>scrub(e.clientX-can.getBoundingClientRect().left)
  can.onpointerdown=can.onpointermove
  can.onpointerleave=()=>{if(matchMedia('(pointer:fine)').matches){chart();state.focus=null;redraw()}}
  function scrub(pos){
    const d=clamp((pos-32)/(can.clientWidth-45),0,1)*length
    const q=values.reduce((a,b)=>Math.abs(b.d-d)<Math.abs(a.d-d)?b:a,values[0])
    if(q){state.focus=[q.x,q.y];chart(q);redraw()}
  }
}
function chart(sample=null){
  const c=$('#section')
  if(!c||!state.profile)return
  const {values,length}=state.profile,x=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight
  if(!w||!h)return
  c.width=w*dpr;c.height=h*dpr;x.scale(dpr,dpr)
  const valid=values.flatMap(a=>[a.old,a.trial,a.extra]).filter(Number.isFinite)
  if(!valid.length)return
  let min=Math.floor(Math.min(...valid)),max=Math.ceil(Math.max(...valid))
  if(max-min<2){min--;max++}
  const x1=d=>32+(w-46)*clamp(d/Math.max(length,.1),0,1),y1=z=>15+(h-42)*(max-z)/(max-min)
  x.lineWidth=1;x.font='10px '+FONT;x.fillStyle='#657b72';x.textAlign='right';x.textBaseline='middle'
  for(let i=0;i<=4;i++){
    const v=min+(max-min)*i/4,y=y1(v)
    x.strokeStyle='#dfe5de';x.beginPath();x.moveTo(32,y);x.lineTo(w-12,y);x.stroke()
    x.fillText(format(v,(max-min)%4===0?0:1),26,y)
  }
  x.textAlign='left';x.fillText('A',31,h-10);x.textAlign='right';x.fillText('B',w-11,h-10)
  x.textAlign='center';x.fillText('距离  '+format(length,1)+' m',w/2,h-10)
  for(const [k,color,l] of [['old','#879087',3.4],['trial','#08735e',1.65],['extra','#c06225',2]]){
    x.lineWidth=l;x.strokeStyle=color;x.lineCap='round';x.lineJoin='round';x.beginPath()
    let started=false
    for(const q of values){
      if(!Number.isFinite(q[k])){started=false;continue}
      if(started)x.lineTo(x1(q.d),y1(q[k]));else x.moveTo(x1(q.d),y1(q[k]))
      started=true
    }
    x.stroke()
  }
  if(sample){
    const u=x1(sample.d)
    x.strokeStyle='#1a302e';x.lineWidth=1;x.beginPath();x.moveTo(u,9);x.lineTo(u,h-25);x.stroke()
    $('#tip').textContent=format(sample.d,1)+' m  ·  土 '+(sample.trial===null?'—':format(sample.trial))+
      '  ·  '+(state.profile.r?'支撑 ':'旧图 ')+(sample.extra===null?'—':format(sample.extra))+' m'
  }else $('#tip').textContent='沿曲线移动，查看对应的地图位置'
}
function record(){
  const o=state.pick,data={schema:'wushan.terrain.context.v1',world:doc.overview.live.world,checkedWorld:doc.comparison?.world,grid:doc.overview.stored,
    frame:'Blender X east, Y north, Z up, metres. Historical H - 30 is provisional.',state:'local-study',selection:o}
  switch(o.type){
    case 'district':data.district=doc.districts[o.id];data.claim=doc.overview.zones.find(q=>q.zone===o.id);break
    case 'tile':data.tile=doc.tiles[o.id];break
    case 'building':{const {geom,...detail}=places.find(z=>z.id===o.id);data.building=detail;data.sample=at(...detail.xy);break}
    case 'candidate':data.candidate=doc.candidates.find(k=>k.id===o.id);break
    case 'tree':{
      const [index,x,y,rootZ,blenderDiff,gameDiff]=o.tree
      data.tree={index,x,y,rootZ,blenderDiff,gameDiff};data.sample=at(x,y);break
    }
    case 'site':data.site=doc.sites.find(k=>k.id===o.id);break
    case 'road':{const {geom,profile,...r}=roadMap.get(o.id);data.road=r;data.samples=state.profile.values;break}
    case 'section':data.samples=state.profile.values;break
    default:data.sample=at(...o.xy)
  }
  return JSON.stringify(data,null,2)
}
function jsonAction(copy){
  const data=record()
  if(copy){
    function fallback(){
      const t=document.createElement('textarea');t.setAttribute('readonly','');t.value=data;t.className='json';t.rows=8
      panel.appendChild(t);t.select()
      if(document.execCommand('copy')){message('选区 JSON 已复制');t.remove()}
      else message('已选中选区数据，可按系统复制键')
    }
    if(navigator.clipboard?.writeText)navigator.clipboard.writeText(data).then(()=>message('选区 JSON 已复制'),fallback)
    else fallback()
  }else{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
    link.download='wushan-'+String(state.pick.id||state.pick.type).replace(/[^a-zA-Z0-9.+-]/g,'_')+'.json'
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
  }
}

function setMeasure(on){
  state.measuring=on;state.anchor=null;state.hover=null
  cv.classList.toggle('line',on);$('#measure').classList.toggle('on',on)
  $('#measure').setAttribute('aria-pressed',String(on))
  $('#measure span').textContent=on?'取消剖面':'量取剖面'
  message(on?'在校区内选择剖面起点 A':'',0);redraw()
}
function select(o,frame=true){
  closePanels()
  setMeasure(false);state.pick=o;state.profile=null;state.focus=null;state.hot=null
  let box=null
  switch(o.type){
    case 'overview':overview();break
    case 'candidate':{
      const q=doc.candidates.find(a=>a.id===o.id),xs=q.pts.map(a=>a[0]),ys=q.pts.map(a=>a[1])
      const bridge=q.id==='bridge-detail'
      box=[Math.min(...xs)-24,Math.min(...ys)-24,Math.max(...xs)+24,Math.max(...ys)+24]
      panel.innerHTML=goBack()+subhead(q.name)+warning('候选线位 · 尚未替换正式地形。',true)+
        '<p>'+(bridge?'紫线是桥中线，查看精模时请单独打开紫荆桥候选文件。底本保留原桥及其通行层。':'紫线来自华山下院独立试装。原数据给出平面路径，未给出可作为正式地面的高程。')+'</p>'+
        stats([['来源',q.source],['线位采样',q.pts.length+' 点']])+actions()+
        '<div class="links">'+(bridge?link('road','188244779.0','现行紫荆桥','查桥面'):
        link('district','huashan','华山','查分区'))+'</div>'
      break
    }
    case 'district':showZone(o.id);box=doc.districts[o.id].box;break
    case 'tile':showTile(o.id);box=doc.tiles[o.id].xy;break
    case 'road':case 'section':{
      showProfile(o)
      const pts=o.type==='road'?roadMap.get(o.id).pts:[o.a,o.b]
      const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1])
      box=[Math.min(...xs)-17,Math.min(...ys)-17,Math.max(...xs)+17,Math.max(...ys)+17]
      break
    }
    default:{
      showLand(o)
      if(o.type==='site'){
        const [x,y,a,b]=doc.sites.find(q=>q.id===o.id).xzBox
        box=[x-40,y-40,a+40,b+40]
      }else{
        const [x,y]=o.xy||places.find(q=>q.id===o.id).xy
        box=[x-92,y-92,x+92,y+92]
      }
    }
  }
  if(frame)fit(box)
  panel.parentElement.scrollTop=0
  showCoords(state.cx,state.cy)
  redraw()
}
let results=[],choice=0
const search=$('#search'),hits=$('#results')
const normalized=s=>s.toLowerCase().normalize('NFKC').replace(/\s+/g,'').replace(/(\d+)号楼/g,'$1栋')
function index(){
  searchIndex=[]
  const add=(text,hint,o,other='')=>searchIndex.push({text,hint,o,match:normalized(text+' '+hint+' '+other)})
  for(const [id,v] of Object.entries(doc.districts))add(v.name,'片区',{type:'district',id},id)
  for(const s of doc.candidates)add(s.name,'独立试装',{type:'candidate',id:s.id},s.id+(s.id==='parcel.stairs'?' 华山下院':''))
  for(const s of doc.sites)add(shortSite(s),nameOf(s.owner)+' · 原生模型',{type:'site',id:s.id},s.collection+' '+s.id)
  for(const r of roads)add(guideNames[r.id]||r.name||r.id,nameOf(r.owner)+' · '+r.id,{type:'road',id:r.id},r.kind+' '+r.name+(r.id==='1492124755.0'?' 岸线 水边':'')+(r.id==='1492101772.0'?' 地库 地下车库 坡道口 楼梯口':''))
  for(const b of places)if(b.inside)add(b.title||b.clue||b.id,b.code||b.id,{type:'building',id:b.id},b.id+' '+b.clue)
  for(const [k,n,z,b] of doc.entries){
    const loc=b&&places.find(q=>q.id===b&&q.inside)
    add(n,loc?k:'定位到'+nameOf(z),loc?{type:'building',id:b}:{type:'district',id:z},k)
  }
  for(const [k,q] of Object.entries(doc.tiles))add(k,q.owners.map(nameOf).join(' · '),{type:'tile',id:k})
  for(const s of sourceDots)add('点高 '+s[3],format(s[2])+' m',{type:'station',station:s,xy:s.slice(0,2)})
}
function lookup(){
  const text=search.value.trim().toLowerCase()
  choice=0
  const xy=text.match(/^(-?\d+\.?\d*)\s*[,，\s]\s*(-?\d+\.?\d*)$/)
  if(xy){
    const q=[+xy[1],+xy[2]],v=at(...q)
    results=v?.zone?[{text:q.join(', '),hint:nameOf(v.zone),o:{type:'point',xy:q}}]:[]
  }else if(text){
    const compact=normalized(text)
    results=searchIndex.filter(q=>q.match.includes(compact)).sort((a,b)=>rank(a)-rank(b)).slice(0,25)
    function rank(q){return q.o.id===text||q.text===text?-2:normalized(q.text).startsWith(compact)?-1:0}
  }else{
    results=searchIndex.filter(a=>['188244779.0','south-linfeng','qilin-south-37','1062376768.0','huashan','qilin_north'].includes(a.o.id))
  }
  hits.innerHTML=results.map(({text,hint},i)=>`<button class="${i?'':'active'}" data-key="${i}"><b>${esc(text)}</b><small>${esc(hint)}</small></button>`).join('')||
    '<p>未匹配到校内位置，坐标示例 99, -450</p>'
  hits.hidden=false
}
function togglePane(on){$('#layers').hidden=!on;$('#layerToggle').setAttribute('aria-expanded',String(on))}
function closePanels(){hits.hidden=true;togglePane(false);search.blur()}
function choose(i){if(!results[i])return;select(results[i].o);search.value=''}
function events(){
  all('[data-mode]').forEach(el=>el.onclick=()=>{closePanels();theme(el.dataset.mode)})
  all('[data-layer]').forEach(el=>{
    state.layers[el.dataset.layer]=el.checked
    el.onchange=()=>{setLayer(el.dataset.layer,el.checked)
      if(el.checked&&el.dataset.layer==='guards')message('紫灰格点保留原标高，点查可见保护原因',3200)
      if(el.checked&&el.dataset.layer==='trees')message('深绿点为待复查树根，点击比较两套格网',3200)
      if(el.checked&&el.dataset.layer==='plan')message('总平图手绘线 · 仅供对照，非责任边界',3800)
      if(el.checked&&el.dataset.layer==='issues')message('橙色核对净空，红色核对支撑层',3200)
      if(el.checked&&el.dataset.layer==='candidates')message('紫色虚线仅标示独立试装位置',3200)
    }
  })
  panel.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.id==='share'||b.id==='save')jsonAction(b.id==='share')
    if(b.dataset.type)select({type:b.dataset.type,id:b.dataset.id})
  })
  panel.onpointerover=e=>{let k=e.target.closest('.district')?.dataset.id
    if(state.hot!==k){state.hot=k;redraw()}}
  panel.onpointerleave=()=>{state.hot=null;redraw()}
  search.oninput=lookup;search.onfocus=lookup
  $('#escape').onclick=()=>search.focus()
  hits.onclick=e=>choose(e.target.closest('button')?.dataset.key)
  $('#home').onclick=$('#brand').onclick=()=>select({type:'overview'})
  $('#layerToggle').onclick=()=>{hits.hidden=true;togglePane($('#layers').hidden)}
  $('#measure').onclick=()=>{closePanels();setMeasure(!state.measuring)}
  $('#add').onclick=()=>zoom(W/2,H/2,1.55)
  $('#sub').onclick=()=>zoom(W/2,H/2,1/1.55)
  $('#help').onclick=()=>{closePanels();$('#about').showModal()}
  $('#close').onclick=()=>$('#about').close()
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#finder'))hits.hidden=true
    if(!e.target.closest('#tools'))togglePane(false)
  })
  document.addEventListener('keydown',e=>{
    if($('#about').open||e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return
    if(e.key==='Escape'){closePanels();setMeasure(false);return}
    if(document.activeElement===search){
      if(e.key==='Enter'){choose(choice);e.preventDefault()}
      else if(['ArrowDown','ArrowUp'].includes(e.key)&&results.length){
        e.preventDefault();choice=(choice+(e.key==='ArrowDown'?1:-1)+results.length)%results.length
        ;[...hits.children].forEach((o,i)=>o.classList.toggle('active',i===choice))
        hits.children[choice].scrollIntoView({block:'nearest'})
      }
      return
    }
    if(e.key==='/'){e.preventDefault();search.focus()}
    if(e.key==='+'||e.key==='=')zoom(W/2,H/2,1.5)
    if(e.key==='-')zoom(W/2,H/2,.667)
    if(document.activeElement!==cv)return
    if(e.key==='Enter'){selectMap(W/2,H/2,e.shiftKey);return}
    if(e.key.startsWith('Arrow')){
      const f=42/state.scale
      state.cx+=e.key==='ArrowLeft'?-f:e.key==='ArrowRight'?f:0
      state.cy+=e.key==='ArrowDown'?-f:e.key==='ArrowUp'?f:0
      e.preventDefault();confine();showCoords(state.cx,state.cy);redraw()
    }
  })
  const pointers=new Map()
  let moved=false,pinching=false,start
  const local=e=>{const box=cv.getBoundingClientRect();return [e.clientX-box.left,e.clientY-box.top]}
  function pinch(){
    const [p,q]=pointers.values();return [(p[0]+q[0])/2,(p[1]+q[1])/2,Math.max(.1,Math.hypot(p[0]-q[0],p[1]-q[1]))]
  }
  cv.onpointerdown=e=>{
    if(e.button!==0)return
    search.blur();cv.setPointerCapture(e.pointerId)
    const p=local(e);pointers.set(e.pointerId,p)
    if(pointers.size===1){moved=pinching=false;start=p}
    else{moved=pinching=true}
    cv.classList.add('grabbing')
  }
  cv.onpointermove=e=>{
    const [x,y]=local(e),xy=ws(x,y)
    if(!pointers.has(e.pointerId)){
      state.hover=xy;showCoords(...xy)
      if(state.anchor)redraw()
      return
    }
    const p=pointers.get(e.pointerId),prev=pointers.size===2?pinch():null
    pointers.set(e.pointerId,[x,y])
    if(prev){
      const after=pinch()
      zoom(prev[0],prev[1],after[2]/prev[2])
      state.cx-=(after[0]-prev[0])/state.scale;state.cy+=(after[1]-prev[1])/state.scale
    }else if(pointers.size===1){
      if(!moved&&Math.hypot(x-start[0],y-start[1])<4)return
      state.cx-=(x-p[0])/state.scale;state.cy+=(y-p[1])/state.scale
    }
    moved=true;confine();redraw()
  }
  cv.onpointercancel=cv.onpointerup=e=>{
    const p=local(e)
    if(pointers.delete(e.pointerId)&&!pointers.size){
      cv.classList.remove('grabbing')
      if(!pinching&&!moved&&e.type==='pointerup')selectMap(...p,e.shiftKey)
      state.hover=null
    }
  }
  cv.addEventListener('wheel',e=>{e.preventDefault();zoom(...local(e),Math.exp(-clamp(e.deltaY,-160,160)*.0045))},{passive:false})
  cv.ondblclick=e=>zoom(...local(e),1.7)
}
async function boot(){
  const [a,b]=await Promise.all([unzip(payload.domain),unzip(payload.values)])
  doc=JSON.parse(new TextDecoder().decode(a))
  ;[west,north,step]=doc.limits;[rows,cols]=doc.overview.shape
  decode(b);prepare();index();events()
  $('#treeBox').hidden=!doc.trees.length
  $('#sketch').hidden=!doc.plan
  $('#candidateBox').hidden=!doc.candidates.length
  $('#residual').textContent=format(doc.controls.holdout_median_p95_max[0])
  theme('relief');resize();fit()
  new ResizeObserver(resize).observe(cv)
  $('#loading').hidden=true
}
boot().catch(e=>{$('#loading').textContent='读取失败，请用新版 Safari、Chrome 或 Edge 打开完整文件。'+String(e);console.error(e)})

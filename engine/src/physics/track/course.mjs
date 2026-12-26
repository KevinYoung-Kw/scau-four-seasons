// SPDX-License-Identifier: MIT
import {faceDisplay} from './face-view.mjs'
import * as T from 'three'
import {walls, strips, bump} from './vehicle.mjs'

let seed=76119
function random() {
  seed = Math.imul(1664525,seed)+1013904223 >>> 0
  return seed/4294967296
}
export function canvasMap(w,h,paint) {
  const can=document.createElement('canvas')
  can.width=w
  can.height=h
  paint(can.getContext('2d'),w,h)
  const map=new T.CanvasTexture(can)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  return map
}

function skyMap() {
  const sky=canvasMap(2048,1024,(ctx,w,h)=>{
    const ramp=ctx.createLinearGradient(0,0,0,h)
    for(const [p,c] of [[0,'#32649a'],[.28,'#6b9fd1'],[.43,'#aecfe6'],[.496,'#fff1db'],
      [.51,'#839194'],[.54,'#373f40'],[1,'#313339']]) ramp.addColorStop(p,c)
    ctx.fillStyle=ramp
    ctx.fillRect(0,0,w,h)
    for(let i=0;i<65;i++){
      const cx=random()*w, y=220+random()*270
      for(let j=0;j<64;j++){
        ctx.fillStyle='rgba(255,250,245,.036)'
        ctx.beginPath()
        ctx.ellipse(cx+(random()-.5)*190,y+random()*20,12+random()*55,random()*15,0,0,Math.PI*2)
        ctx.fill()
      }
    }
    for(let i=0;i<3;i++){
      ctx.beginPath()
      ctx.moveTo(0,h/2+30)
      for(let x=0;x<=w;x+=2)
        ctx.lineTo(x,478+i*11+Math.sin(x*.023+i)*10+Math.cos(x*.062)*3+random()*3)
      ctx.lineTo(w,h/2+30)
      ctx.fillStyle=['#94acb6','#768f96','#496363'][i]
      ctx.fill()
    }
    for(let i=0;i<150;i++){
      ctx.fillStyle=random()<.15?'#475b54':'#253e38'
      ctx.fillRect(random()*w,504+random()*18,random()*58,14+random()*32)
    }
  })
  sky.mapping=T.EquirectangularReflectionMapping
  return sky
}
function asphalt() {
  const tex=canvasMap(1024,1024,(ctx,w,h)=>{
    const im=ctx.createImageData(w,h)
    for(let i=0;i<im.data.length;i+=4){
      const shade=78+random()*34+random()*16+(random()<.1?random()*50:0)
      im.data.set([shade,shade+2,shade+5,255],i)
    }
    ctx.putImageData(im,0,0)
    for(let j=0;j<1300;j++){
      const x=random()*w, y=random()*h
      ctx.fillStyle='rgba(33,30,35,.038)'
      ctx.fillRect(x,y,.5+random()*4,random()*180)
    }
    for(let i=0;i<120;i++){
      const x=random()*w, y=random()*h, radius=12+random()*86
      const s=ctx.createRadialGradient(x,y,0,x,y,radius)
      s.addColorStop(0,'rgba(22,20,19,.07)')
      s.addColorStop(1,'rgba(30,26,24,0)')
      ctx.fillStyle=s
      ctx.fillRect(x-radius,y-radius,2*radius,2*radius)
    }
  })
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.repeat.set(9,28)
  return tex
}
const mat=(color,opts)=>new T.MeshStandardMaterial({color,...opts})
export function course(scene,arena,hall) {
  const sky=skyMap()
  scene.background=scene.environment=sky
  scene.backgroundIntensity=1.22
  scene.environmentIntensity=.91
  scene.fog=new T.FogExp2(0xc6d5d9,.0064)
  const sun=new T.DirectionalLight(0xffedce,3.25)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-11,right:11,bottom:-11,top:11,near:2,far:80})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias=-.00028
  sun.shadow.normalBias=.011
  sun.shadow.radius=2
  const fill=new T.HemisphereLight(0xe1efff,0xffead7,.66)
  scene.add(sun,sun.target,fill)
  function mesh(geo,material,x,y,s) {
    const o=new T.Mesh(geo,material)
    o.position.set(x,y,-s)
    o.receiveShadow=true
    scene.add(o)
    return o
  }
  const plane=(w,l,m,x,s,h=.003)=>{
    const o=mesh(new T.PlaneGeometry(w,l),m,x,h,s)
    o.rotation.x=-Math.PI/2
    return o
  }
  const asphaltMap=asphalt()
  const paving=mat(0x928f8a,{map:asphaltMap,roughness:.9})
  plane(72,224,paving,0,74,0)
  const white=mat(0xf3eee2), amber=mat(0xffaf24), moss=mat(0x127966), red=mat(0xc33522)
  const steel=mat(0x445156,{metalness:.56,roughness:.42}), chalk=mat(0xe0e2dc)
  plane(520,520,mat(0x68805a),0,74,-.12)
  const boxes=new Map()
  function box(m,x,y,s,w,h,l) {
    if (!boxes.has(m)) boxes.set(m,[])
    boxes.get(m).push([x,y,-s,w,h,l])
  }
  for(const side of [-1,1]) {
    plane(3,224,moss,side*34.5,74)
    plane(.17,224,white,side*32.32,74)
    plane(.09,224,amber,side*31.96,74)
    for(let j=0;j<112;j++) box(j%2?red:white,side*32.73,.004,-37+2*j,.58,.014,2)
  }
  for (const x of [-23,-12,-3.15,3.15,12,30]) {
    for(let z=-35;z<182;z+=5) box(white,x,.002,z,.092,.003,2.2)
  }
  const stripes=canvasMap(1024,128,(ctx,w,h)=>{
    ctx.fillStyle='#0a403d'
    ctx.fillRect(0,0,w,h)
    ctx.fillStyle='#fbf7e9'
    ctx.font='italic 900 85px Arial'
    ctx.fillText('SCAU',45,95)
    ctx.fillStyle='#8fd6b8'
    ctx.font='bold 53px Arial'
    ctx.fillText('MOTORSPORT',350,88)
    ctx.fillStyle='#fdc54a'
    for(let i=0;i<3;i++) {
      ctx.beginPath()
      const x=860+i*42
      ctx.moveTo(x,103);ctx.lineTo(x+40,24);ctx.lineTo(x+68,24);ctx.lineTo(x+28,103)
      ctx.fill()
    }
  })
  // Keep separate batches for each brake lane. Only repeated, fixed
  // paint goes here. Tyre traces produced by the cars stay dynamic.
  const helper=new T.Object3D()
  function panelsAt(geo,material,items){
    const group=new T.InstancedMesh(geo,material,items.length)
    items.forEach(([x,y,s,pitch,yaw,w=1,h=1],i)=>{
      helper.position.set(x,y,-s)
      helper.rotation.set(pitch,yaw,0)
      helper.scale.set(w,h,1)
      helper.updateMatrix()
      group.setMatrixAt(i,helper.matrix)
    })
    group.receiveShadow=true
    scene.add(group)
  }
  const banners=mat(0xffffff,{map:stripes}),signs=[]
  for(const wall of walls.slice(0,4)){
    const {x,s,nx,ns,half}=wall
    const along=nx!==0
    for(let u=-half+2;u<half;u+=4){
      const X=x+ns*u, S=s-nx*u
      box(chalk,X-nx*.23,.52,S-ns*.23,along?.46:3.992,1.04,along?3.992:.46)
      box(steel,X-nx*.13,1.95,S-ns*.13,.062,2.25,.062)
      if((u+half)%16===2){
        signs.push([X+ns*2+nx*.01,.54,S-nx*2+ns*.01,0,Math.atan2(nx,-ns)])
      }
    }
    for(const y of [1.26,1.65,2.08,2.45,2.88,3.07])
      box(steel,x-nx*.13,y,s-ns*.13,along?.026:half*2,.022,along?half*2:.026)
  }
  panelsAt(new T.PlaneGeometry(7.92,.97),banners,signs)
  const hazard=canvasMap(1792,160,(ctx,w,h)=>{
    ctx.fillStyle='#f4f1e6'
    ctx.fillRect(0,0,w,h)
    for(let x=0;x<w;x+=160) {
      ctx.fillStyle=x%320?'#2d3536':'#f9b820'
      ctx.fillRect(x,0,160,30)
    }
    ctx.fillStyle='#172c30'
    ctx.font='900 68px Arial'
    ctx.textAlign='center'
    ctx.fillText('SCAU    /    IMPACT TEST    •    03',w/2,115)
    for(let i=0;i<14;i++){
      ctx.fillStyle=i%2?'#e34322':'#282829'
      ctx.fillRect(i*128,140,128,20)
    }
  })
  const panels=[amber,amber,chalk,chalk,mat(0xffffff,{map:hazard}),chalk,steel].map(m=>m.clone())
  for(const m of panels)m.transparent=true
  const wallHeight=walls[4].top
  const barrier=mesh(new T.BoxGeometry(14,wallHeight,1),panels.slice(0,6),22,wallHeight*.5,94.5)
  barrier.castShadow=true
  const shield=faceDisplay(scene)
  const bars=[]
  for(let i=0;i<3;i++)bars.push(mesh(new T.BoxGeometry(.006,.417,1),
    i===1?panels[0]:panels[6],14.996,.208+i*.417,94.5))
  const bounds=new T.Box3(new T.Vector3(15,0,-95),new T.Vector3(29,wallHeight,-94))
  const ray=new T.Ray(),focus=new T.Vector3(),intersection=new T.Vector3()
  let opacity=1
  for(const b of strips){
    const geo=new T.PlaneGeometry(b.w,b.length,24,36)
    geo.rotateX(-Math.PI/2)
    const pos=geo.attributes.position
    const colors=[]
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i), z=pos.getZ(i)
      pos.setY(i,bump(b,b.x+x,b.s-z)+.002)
      const paint=Math.abs(x/b.w)<.34?0xfab52d:0x353939
      colors.push(...new T.Color(paint).toArray())
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.computeVertexNormals()
    mesh(geo,mat(0xffffff,{vertexColors:true,roughness:.79}),b.x,0,b.s)
  }
  // Mark distances and lay rubber in the brake lane. The long skid marks
  // on this test surface are fixed; actual slip is shown in telemetry.
  const rubber=mat(0x191d20,{transparent:true,opacity:.19,depthWrite:false})
  for(const x of [-17.5,22]){
    const lane=[]
    for(const side of [-1,1])for(let i=0;i<12;i++){
      const w=.06+random()*.09,h=18+random()*27
      lane.push([x+side*(.68+.27*random()),.002,(x>0?72:46)+random()*6,-Math.PI/2,0,w,h])
    }
    panelsAt(new T.PlaneGeometry(1,1),rubber,lane)
  }
  for(let i=0;i<16;i++){
    const s=i*10
    box(i%5?white:amber,-13.5,.003,s,i%5?1.5:2.7,.004,.12)
    const label=canvasMap(256,128,ctx=>{
      ctx.fillStyle='#efede0'
      ctx.font='bold 106px Arial'
      ctx.textAlign='center'
      ctx.fillText(String(s).padStart(3,'0'),128,105)
    })
    plane(1.5,1.62,mat(0xffffff,{map:label,transparent:true}),-13.65,s-1,.009)
  }
  for(const x of [0,-17.5,22]) {
    for(let j=0;j<12;j++)for(let k=0;k<2;k++)
      box((j+k)%2?white:steel,x-2.75+.5*j,.004,5+k*.5,.5,.006,.5)
  }
  // The university meshes are from the currently installed preview.
  for(const part of ['plaza','arrival','court','bowl','stands']) arena.getObjectByName(part)?.removeFromParent()
  for(const child of [...arena.children]) if(child.name.startsWith('instance')) child.removeFromParent()
  arena.rotation.y=-Math.PI/2
  arena.position.set(516-49,-.08,-147-45)
  hall.position.set(10,6.4,57)
  hall.rotation.y=Math.PI
  scene.add(arena,hall)
  for (const side of [-1,1]) {
    for(let i=0;i<10;i++){
      const x=side*39, s=-34+24*i
      box(steel,x,6,s,.17,12,.17)
      box(steel,x,12,s,.22,1.26,3.2)
      for (let j=-3;j<=3;j++) box(white,x-side*.155,12,s+j*.444,.12,1.07,.386)
    }
  }
  const trees=[]
  for(let side of [-1,1])for(let i=0;i<56;i++){
    const x=side*(41+random()*11), s=-52+i*4.72
    if(side===-1 && s>-11&&s<100)continue
    trees.push([x,s])
  }
  for(let i=0;i<26;i++)trees.push([-65+i*5,195+random()*6])
  for(let i=0;i<20;i++)if(i<9||i>14) trees.push([-50+i*5,-46-random()*7])
  // Layered alpha-tested branch cards. Each clump casts its own silhouette
  // against the sky, including the fine outer leaves and forked limbs.
  const leaf=canvasMap(768,768,ctx=>{
    ctx.translate(384,768)
    ctx.scale(.651,.651)
    ctx.translate(-384,-768)
    const tips=[]
    function branch(x,y,a,l,n){
      const ex=x+Math.sin(a)*l, ey=y-Math.cos(a)*l
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(ex,ey)
      ctx.strokeStyle='#413d31'
      ctx.lineWidth=Math.max(1,n*n*.39)
      ctx.stroke()
      if(n<=2) tips.push([ex,ey])
      if(n>0) for(let i=0;i<3;i++)
        branch(ex,ey,a+(i-1)*.58+random()*.43-.215,l*(.56+random()*.22),n-1)
    }
    branch(384,783,0,304,5)
    for (const [x,y] of tips.sort((a,b)=>b[1]-a[1])) {
      const green=20+random()*17
      for(let j=0;j<124;j++) {
        const a=random()*6.283, r=Math.sqrt(random())*54
        const light=green-9*Math.sin(a)+random()*11
        ctx.fillStyle='hsl('+(78+random()*27)+',31%,'+light+'%)'
        ctx.beginPath()
        ctx.ellipse(x+r*Math.cos(a),y+r*Math.sin(a)*.78,5+random()*8,3+random()*5,a,0,6.29)
        ctx.fill()
      }
    }
  })
  const leaves=new T.InstancedMesh(new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:leaf,alphaTest:.47,side:T.DoubleSide}),trees.length*3)
  let index=0
  for(const [x,s] of trees){
    const h=8+random()*9
    for(let i=0;i<3;i++){
      helper.position.set(x,h*.5-.17,-s)
      helper.rotation.set(0,i*Math.PI/3+random()*.24,0)
      helper.scale.set(h*(.86+random()*.42),h,1)
      helper.updateMatrix()
      leaves.setMatrixAt(index,helper.matrix)
      leaves.setColorAt(index++,new T.Color().setScalar(.45+random()*.46))
    }
  }
  scene.add(leaves)
  for(const [m,items] of boxes){
    const group=new T.InstancedMesh(new T.BoxGeometry(),m,items.length)
    helper.rotation.set(0,0,0)
    items.forEach(([x,y,z,w,h,l],i)=>{
      helper.position.set(x,y,z)
      helper.scale.set(w,h,l)
      helper.updateMatrix()
      group.setMatrixAt(i,helper.matrix)
    })
    group.receiveShadow=true
    scene.add(group)
  }
  return (car,eye)=>{
    const {x,s,wet,fixture}=car
    const height=car.rider?2.25:wallHeight
    barrier.visible=!fixture
    barrier.scale.y=height/wallHeight
    barrier.position.y=.5*height
    for(const bar of bars)bar.visible=!fixture
    const cx=fixture?.x??22,span=fixture?.5:7
    bounds.min.set(cx-span,0,fixture?-95.54:-95)
    bounds.max.set(cx+span,fixture?1.3:height,-94)
    // Keep the near face from masking the vehicle in an orbit shot.
    let blocked=false
    if(s>82&&s<107&&x>4&&x<40) {
      ray.origin.copy(eye)
      // Sample material still connected to the passenger cell. The
      // undeformed nose can lie *behind* the face after a deep crush.
      const nose=car.rails[4],tail=car.structure.zones[2].rails[4]
      for(const station of [0,nose.s-nose.bend-.52,tail.s+tail.bend+.52]){
        const [x1,s1]=car.point(0,station)
        focus.set(x1,.52,-s1)
        if(bounds.containsPoint(focus))continue
        ray.direction.subVectors(focus,eye).normalize()
        if(ray.intersectBox(bounds,intersection)&&
          eye.distanceTo(intersection)+.08<eye.distanceTo(focus))blocked=true
      }
    }
    opacity=blocked?.15:1
    shield(fixture,blocked&&eye.z<-94.1?.15:1)
    for(const m of panels){m.opacity=opacity;m.depthWrite=opacity===1}
    sun.position.set(x+16,23,12-s)
    sun.target.position.set(x,0,-s)
    paving.roughness=wet?.24:.9
    paving.color.set(wet?0x515862:0x928f8a)
    paving.metalness=wet?.25:0
    sun.intensity=wet?1.65:3.25
    scene.backgroundIntensity=wet?.86:1.22
  }
}

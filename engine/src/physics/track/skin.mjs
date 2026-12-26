// SPDX-License-Identifier: MIT
import {attachedPose} from './release.mjs'
import {pinStress} from './mounts.mjs'
import {hubIndex} from './fleet.mjs'
import {sample,applyArch} from './panels.mjs'
import {contactAt,tyreDepth} from './contact.mjs'
import {buckle,foldGuide,railLid,frontDetail,carbonDetail} from './fold.mjs'
const {min,max,abs,floor,sign,sin}=Math
const sat=x=>min(1,max(0,x))

// Blend a fused deck into the fender returns. The GLB can share one
// primitive across the roof, hood and underbody, so sample the measured
// top surface before assigning any vertex to the sheet.
export function deckMask(d,rest){
  const weights=new Float32Array(rest.length/3)
  const smooth=x=>{const t=sat(x);return t*t*(3-2*t)}
  for(let i=0;i<weights.length;i++){
    const x=rest[i*3],y=rest[i*3+1],s=-rest[i*3+2]
    const a=x/d.width,front=d.front-d.sweep*a*a
    if(abs(a)>1.06||s<d.back-.04||s>front+.07)continue
    const row=sat((s-d.back)/(front-d.back))*10,col=sat(.5+.5*a)*14
    const j=min(9,floor(row)),k=min(13,floor(col)),offset=j*15+k
    const t=row-j,u=col-k,z=d.heights
    const h=((1-u)*z[offset]+u*z[offset+1])*(1-t)+
      ((1-u)*z[offset+15]+u*z[offset+16])*t
    weights[i]=smooth((1.06-abs(a))/.24)*smooth((.103-abs(y-h))/.075)*
      smooth((s-d.back+.04)/.155)*smooth((front+.07-s)/.142)
  }
  return weights
}

// Shared displacement field. Sample the structural model once per occupied
// lattice point. Barycentric coordinates in its tetrahedra reproduce affine
// motion exactly. Sheet creases and final surface contacts stay per vertex.
const scale=18
const sx=1,sy=1024,sz=sy*1024
const far=sx+sy+sz
export class SkinField{
  constructor(){
    this.ids=new Map()
    this.nodes=[]
  }
  register(key){
    let index=this.ids.get(key)
    if(index!==undefined)return index
    index=this.nodes.length*4
    this.ids.set(key,index)
    this.nodes.push({
      x:((key%sy)-512)/scale,
      y:((floor(key/sy)%sy)-512)/scale,
      z:(floor(key/sz)-512)/scale
    })
    return index
  }
  bind(rest){
    const count=rest.length/3
    const ids=new Uint32Array(count*4),weights=new Float32Array(count*4)
    for(let i=0;i<count;i++){
      const x=rest[3*i]*scale+512,y=rest[3*i+1]*scale+512,z=rest[3*i+2]*scale+512
      const l=floor(x),m=floor(y),n=floor(z),k=l+m*sy+n*sz
      let u=x-l,v=y-m,w=z-n,a=sx,b=sy
      if(u<v){const t=u;u=v;v=t;a=sy;b=sx}
      if(v<w){const t=v;v=w;w=t;b=sz}
      if(u<v){const t=u;u=v;v=t;const d=a;a=b;b=d}
      ids[4*i]=this.register(k)
      ids[4*i+1]=this.register(k+a)
      ids[4*i+2]=this.register(k+a+b)
      ids[4*i+3]=this.register(k+far)
      weights[4*i]=1-u;weights[4*i+1]=u-v;weights[4*i+2]=v-w;weights[4*i+3]=w
    }
    return {ids,weights}
  }
  seal(){
    this.ids.clear()
    this.binding=null
    this.empty=false
    const size=4*this.nodes.length
    this.values=new Float32Array(size)
    this.base=new Float32Array(size)
    this.near=new Uint8Array(size)
  }
  // The skin, frame stations and shell ribs have fixed material
  // coordinates. Bind once for a given vehicle and apply the live
  // displacements in the same order as Frame.at and Shell.apply.
  bindFrame(frame,model){
    const slots=this.nodes.length,weights=new Float64Array(16*slots)
    const anchors=new Uint8Array(2*slots),temp={}
    let k=0,j=0
    for(const {x,y,z} of this.nodes){
      const f=frame.bind(x,y,-z,temp)
      anchors[j++]=f.start
      for(let n=0;n<8;n++)weights[k++]=(n&4?f.u:1-f.u)*(n&2?f.t:1-f.t)*(n&1?f.r:1-f.r)
      const h=frame.shell.bind(x,y,-z,temp)
      anchors[j++]=4*h.i
      for(let n=0;n<8;n++)weights[k++]=(n&4?h.q:1-h.q)*(n&2?h.t:1-h.t)*(n&1?h.right:h.left)
    }
    // Both cars of the same type can visit this material worker on
    // every packet. Vehicle mass changes the response but not the
    // material coordinates. Never cache the other car's live nodes.
    this.binding={weights,anchors,model}
  }
  update(car,fit,flex,active,fittings){
    const {zones,frame,panels,fascia}=car.structure
    this.fascia=fascia
    this.cooler=car.structure.cooler
    this.lid=car.structure.lid
    this.guide=null
    if(this.sheet&&active[0]&&fascia){
      const wind=car.joints.find(j=>j.spec.key==='windscreen')
      const pane=wind&&attachedPose(car,wind)
      if(pane)pane.center=wind.spec.center
      this.guide=foldGuide(fascia.lid??railLid(zones[0],fascia),fit.plane,fittings,fit.tyres,pane)
    }
    this.p=car.p
    this.column=car.fall?.column
    this.rear=zones[2]
    const {base,values,near}=this
    const shape={},flank={},offset={},hit={}
    const plane=fit.plane
    const empty=!flex&&!panels.peak&&!active.some(Boolean)&&!fascia
    if(empty&&!this.empty){
      base.fill(0)
      values.fill(0)
    }
    this.empty=empty
    if(flex&&(!this.binding||this.binding.model!==car.model))this.bindFrame(frame,car.model)
    const {weights,anchors}=this.binding??{}
    const race=!!car.wing,van=car.p.asset==='hsparcel42'
    const proximity=(id,px,py,pz)=>{
      const hub=fit.tyres[hubIndex(car.p,px,pz)]
      const margin=.125
      near[id]=+(plane.y+px*plane.i+py*plane.j+pz*plane.k<margin||
        (plane.faces.length||plane.solids)&&contactAt(plane,px,py,pz,margin,hit)>0||
        tyreDepth(hub,px,py,pz,margin,hit)>0)
    }
    let id=0
    for(const {x,y,z} of this.nodes){
      // A rolling, unloaded vehicle still has moving hub pickups and
      // road clearance. Only the stationary material field is zero.
      if(empty){
        proximity(id,x,y,z)
        id+=4
        continue
      }
      const a=z<0?0:2,b=x>0?1:3
      if(flex){
        const start=anchors[id>>1],rib=anchors[(id>>1)+1]
        let dx=0,dy=0,ds=0,j=id*4
        for(let k=0;k<8;k++){
          const n=frame.nodes[start+(k&3)+(k&4?frame.levels*2:0)],w=weights[j++]
          dx+=n.dx*w;dy+=n.dy*w;ds+=n.ds*w
        }
        for(let k=0;k<8;k++){
          const n=frame.shell.nodes[rib+k],w=weights[j++]
          dx+=n.ux*w;dy+=n.uy*w;ds+=n.us*w
        }
        offset.dx=dx;offset.dy=dy;offset.ds=ds
      }else offset.dx=offset.dy=offset.ds=0
      if(panels.peak){
        panels.adjust(a,x,y,z,offset)
        panels.adjust(b,x,y,z,offset)
      }
      // The parcel truck's lower rails load the cab sill first.
      // Carry less of their out-of-plane fold into the roof fairing.
      const lower=van?.24+.76*sat((1.94-y)/.97):car.p.generic?sat((car.p.height+.17-y)/(.31*car.p.height)):sat((1.43-y)/.64)
      if(active[a])sample(zones[a],x,abs(z),y,shape)
      else shape.q=shape.fold=shape.strain=shape.cross=shape.lift=0
      if(active[b])sample(zones[b],-z,abs(x),y,flank)
      else flank.q=flank.fold=flank.strain=flank.cross=flank.lift=0
      const side=sat((zones[b].span+.28-abs(z+zones[b].center))/.28)*lower
      const bend=(race?.43:.89)*lower*shape.fold
      base[id]=offset.dx-sign(x)*flank.q*side+shape.cross*lower
      base[id+1]=offset.dy+shape.lift*lower+flank.lift*side
      base[id+2]=-offset.ds-flank.cross*side
      values[id]=base[id]+sign(x)*.27*bend*sat(abs(x))
      values[id+1]=base[id+1]+bend+.27*flank.fold*side
      values[id+2]=base[id+2]-sign(z)*shape.q*lower
      values[id+3]=max(shape.strain*lower,flank.strain*side)
      if(active[0]&&z< -1.2){
        if(race)carbonDetail(zones[0],x,y,z,values,id)
        else if(fascia)frontDetail(fascia,x,y,z,values,id)
      }
      const bar=car.structure.member
      if(bar&&!fascia&&active[0]&&z<0){
        const location=sat(.5+.5*x/car.p.width)*8
        const j=min(7,floor(location)),n=bar.nodes[j],m=bar.nodes[j+1]
        const weight=sat((-.85*z-.51*car.p.nose)/(.25*car.p.nose))*lower
        values[id]+=weight*(n.dx+(m.dx-n.dx)*(location-j))
      }
      if(fascia&&z<-.75&&abs(x)>.69&&y<1.01)applyArch(fit.tyres[+(x>0)],x,y,z,values,id)
      proximity(id,x+values[id],y+values[id+1],z+values[id+2])
      id+=4
    }
  }
  apply(part,fit,front,active){
    const {m,pos,rest,lid,marks,tint,bind}=part
    const {ids,weights}=bind
    const {base,values,near}=this,p=pos.array
    const tabs=m.userData.tabs
    const sheet={},backing=m.userData.backing,liner=m.userData.liner,core=m.userData.core
    const unloaded=this.empty&&!tabs&&!part.steering&&!this.column?.angle&&!core&&!m.userData.cooling&&!tint
    if(unloaded){
      p.set(rest)
      if(marks)marks.array.fill(0)
    }
    for(let i=0,k=0,j=0;i<pos.count;i++,k+=4,j+=3){
      const a=ids[k],b=ids[k+1],c=ids[k+2],d=ids[k+3]
      if(unloaded&&!part.mount?.[i]&&!near[a]&&!near[b]&&!near[c]&&!near[d])continue
      const u=weights[k],v=weights[k+1],w=weights[k+2],r=weights[k+3]
      const x=rest[j],y=rest[j+1],z=rest[j+2]
      if(this.guide&&(lid?.[i]||backing==='bonnet')){
        this.guide(x,z,sheet)
        p[j]=x+sheet.x;p[j+1]=y+sheet.fold+(backing?sheet.give:0);p[j+2]=z+sheet.q
        if(marks)marks.array[i]=sheet.scar
        continue
      }
      const cover=active&&(backing||liner||lid?.[i])
      const l=cover||core?base:values
      let px=x+u*l[a]+v*l[b]+w*l[c]+r*l[d]
      let py=y+u*l[a+1]+v*l[b+1]+w*l[c+1]+r*l[d+1]
      let pz=z+u*l[a+2]+v*l[b+2]+w*l[c+2]+r*l[d+2]
      if(m.userData.cooling&&this.cooler){
        this.cooler.sample(x,y,-z,sheet)
        px+=sheet.dx;py+=sheet.dy;pz-=sheet.ds
      }else if(core){
        const zone=core===-1?front:this.rear
        sample(zone,x,abs(z),y,sheet)
        // The metal carrier is set back and takes the load after the
        // plastic face releases. Its returns fold less than the outer skin.
        py+=.24*sheet.fold
        pz-=core*sheet.q
      }else if(cover){
        if(backing){
          sample(front,x,abs(z),y,sheet)
          py+=.22*sheet.fold;pz+=sheet.q
        }else{
          buckle(front,x,z,sheet,this.fascia)
          px+=sheet.x;py+=sheet.fold;pz+=sheet.q
          if(marks)marks.array[i]=sheet.scar
        }
      }else if(marks||tint){
        const strain=u*l[a+3]+v*l[b+3]+w*l[c+3]+r*l[d+3]
        if(marks)marks.array[i]=sat((strain-.14)*1.29)
        if(tint){
          let fade=1
          if(strain>.24){
            const grain=abs(sin(x*64+y*87-z*133)*sin(x*117+z*52))
            fade-=sat((strain-.24)*2.7)*(.98-.22*grain)
          }
          tint.array[j]=tint.array[j+1]=tint.array[j+2]=fade
        }
      }
      const blend=active&&this.lid&&part.deck?.[i]
      if(blend){
        this.lid.sample(x,-z,sheet)
        px+=blend*(sheet.dx+u*base[a]+v*base[b]+w*base[c]+r*base[d]+x-px)
        py+=blend*(sheet.dy+u*base[a+1]+v*base[b+1]+w*base[c+1]+r*base[d+1]+y-py)
        pz+=blend*(-sheet.ds+u*base[a+2]+v*base[b+2]+w*base[c+2]+r*base[d+2]+z-pz)
        if(marks)marks.array[i]+=(sheet.heat-marks.array[i])*blend
      }
      if(tabs?.loose){
        const {center,size}=tabs.spec
        const y0=sat(.5+(y-center[1])/max(.04,size[1]))
        const hot=sat((pinStress(tabs,x,y,z)-.56)*1.04)
        const loose=hot*(1-.32*y0)
        px+=loose*tabs.dx
        py+=loose*(tabs.dy+tabs.rock*(x-center[0]))
        pz+=Math.sign(z)*loose*(.034+.085*(1-y0))
      }
      if(part.steering){
        const axis=part.steering
        const dx=px-axis.x,dz=pz-axis.z
        px=axis.x+axis.c*dx-axis.t*dz
        pz=axis.z+axis.t*dx+axis.c*dz
      }
      const post=this.column
      if(post?.angle&&y>post.y&&z<post.z+.235){
        post.place(sheet,py,pz)
        const gain=part.steering?1:sat((y-post.y)*7)*sat((post.z+.235-z)*12)
        py+=(sheet.y-py)*gain;pz+=(sheet.z-pz)*gain
      }
      // A fork or an upright joins the hub. Bind those vertices to the
      // pickup, while the mudguard and overhang must clear the rubber.
      const mount=part.mount?.[i]
      if(mount&&!fit.tyres[mount-1].w.free){
        const tyre=fit.tyres[mount-1]
        const gain=part.follow[i]
        const dx=x-tyre.w.restX,dz=z-tyre.restZ
        const a=tyre.w.steer
        px+=(tyre.x+Math.cos(a)*dx-Math.sin(a)*dz-px)*gain
        py+=(tyre.y+y-tyre.radius-py)*gain
        pz+=(tyre.z+Math.cos(a)*dz+Math.sin(a)*dx-pz)*gain
      }
      if(core||cover||blend||mount||tabs||part.steering||near[a]||near[b]||near[c]||near[d]){
        const hub=mount?-1:hubIndex(this.p,px,pz)
        if(hub>=0&&(this.fascia||this.p.generic)&&fit.arch(hub,px,py,pz,x,y,z)){
          const s=1/Math.sqrt((fit.x-px)**2+(fit.y-py)**2+(fit.z-pz)**2+1e-15)
          const n=part.crease.contacts
          n[j]=(fit.x-px)*s;n[j+1]=(fit.y-py)*s;n[j+2]=(fit.z-pz)*s
          px=fit.x;py=fit.y;pz=fit.z
        }
        if(fit.fit(px,py,pz,hub,.006,true)){px=fit.x;py=fit.y;pz=fit.z}
      }
      p[j]=px;p[j+1]=py;p[j+2]=pz
    }
    if(marks)marks.needsUpdate=true
    if(tint)tint.needsUpdate=true
    pos.needsUpdate=true
  }
}

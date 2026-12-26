// SPDX-License-Identifier: MIT
import * as T from 'three'
import {coverDepth} from './fold.mjs'

const {abs,min,max,sqrt}=Math
const sat=v=>min(1,max(0,v))

// The source bake shares one paint primitive across the entire body.
// Refine the bonnet alone, preserving shared edges, the latch badge and
// its black perimeter trim. The bulkhead below stays on the body rails.
export function bonnetPanel(name,{min:a,max:b}){
  if(!['su7-carpaint','su7-plasticblack','su7-plasticGlossy','su7-silver'].includes(name))return false
  const sheet=a.y>.69&&a.z<-2.25&&b.z<-.96&&b.z> -1.1&&b.x>.8&&a.x<-.8
  const badge=(name==='su7-silver'||name==='su7-plasticGlossy')&&a.z< -2.24&&b.z< -2.17&&
    a.y>.73&&b.y<.78&&a.x>-.05&&b.x<.05
  return sheet||badge
}

export function bonnet(mesh,components) {
  const name=mesh.material.name,g=mesh.geometry
  if(!['su7-carpaint','su7-plasticblack','su7-plasticGlossy','su7-silver'].includes(name))return
  const box=components(g),ids=g.index.array,body=[]
  let lid=[]
  for(let j=0;j<ids.length;j+=3){
    const out=bonnetPanel(name,box(ids[j]))?lid:body
    out.push(ids[j],ids[j+1],ids[j+2])
  }
  if(!lid.length)return
  const arrays={}
  for(const [key,attr] of Object.entries(g.attributes)){
    const data=[]
    for(let i=0;i<attr.count;i++){
      for(let k=0;k<attr.itemSize;k++)data.push(attr.getComponent(i,k))
    }
    arrays[key]=data
  }
  let count=g.attributes.position.count
  for(let round=0;round<(name==='su7-silver'?0:2);round++){
    const cache=new Map(),next=[]
    function between(a,b){
      const key=min(a,b)*1e6+max(a,b)
      if(cache.has(key))return cache.get(key)
      const id=count++
      for(const [key,data] of Object.entries(arrays)){
        const n=g.attributes[key].itemSize
        for(let k=0;k<n;k++)data.push((data[n*a+k]+data[n*b+k])*.5)
      }
      cache.set(key,id)
      return id
    }
    for(let j=0;j<lid.length;j+=3){
      const a=lid[j],b=lid[j+1],c=lid[j+2]
      const u=between(a,b),v=between(b,c),w=between(c,a)
      next.push(a,u,w,u,b,v,w,v,c,u,v,w)
    }
    lid=next
  }
  for(const [key,data] of Object.entries(arrays))
    g.setAttribute(key,new T.Float32BufferAttribute(data,g.attributes[key].itemSize))
  g.setIndex(body.concat(lid))
  const mask=new Uint8Array(count)
  for(const id of lid)mask[id]=1
  if(name==='su7-carpaint'){
    // Recessed dark inner skin closes the gap when the hem lifts.
    const backing=new T.BufferGeometry(),rest=arrays.position
    const map=new Map(),positions=[]
    backing.setIndex(lid.map(i=>{
      if(!map.has(i)){
        map.set(i,map.size)
        const x=rest[i*3],y=rest[i*3+1],z=rest[i*3+2]
        positions.push(x,y-coverDepth(-z),z)
      }
      return map.get(i)
    }))
    backing.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    backing.computeVertexNormals()
    const inner=new T.Mesh(backing,new T.MeshStandardMaterial({
      color:0x191e24,metalness:.58,roughness:.56,side:T.DoubleSide
    }))
    inner.userData.backing='bonnet'
    inner.name='radiator cover'
    inner.receiveShadow=true
    mesh.add(inner)
    const sheeting=new T.BufferGeometry()
    sheeting.setIndex(backing.index.clone())
    const under=positions.slice()
    for(let i=0;i<under.length;i+=3){
      const x=under[i],s=-under[i+2]
      under[i+1]+=coverDepth(s)-.029-.012*(.5+.5*Math.sin(27*x+2*s))
    }
    sheeting.setAttribute('position',new T.Float32BufferAttribute(under,3))
    sheeting.computeVertexNormals()
    const liner=new T.Mesh(sheeting,new T.MeshStandardMaterial({
      color:0x253237,metalness:.76,roughness:.34,side:T.DoubleSide
    }))
    liner.name='bonnet liner'
    // The liner and painted leaf are bonded. Preserve their material
    // correspondence across folds, including UV seams at the hem.
    liner.userData.liner=true
    liner.userData.bond=Uint32Array.from(map.keys())
    liner.receiveShadow=true
    mesh.add(liner)
  }
  return mask
}

export {buckle,frontDetail,carbonDetail} from './fold.mjs'

// Bonded inner skin and the load path beneath the bonnet. These are real
// indexed surfaces, so hinges, radiators and rails deform with their own
// local groups. No pre-damaged model is swapped into the scene.
export function underBonnet(body){
  const materials=[
    new T.MeshStandardMaterial({color:0x18222b,metalness:.71,roughness:.40}),
    new T.MeshStandardMaterial({color:0x505b60,metalness:.79,roughness:.27}),
    new T.MeshStandardMaterial({color:0x090d11,metalness:.14,roughness:.62}),
    new T.MeshStandardMaterial({color:0xcc5218,metalness:.28,roughness:.48})
  ]
  const list=materials.map(()=>({points:[],ids:[]}))
  function append(geo,material,x,y,z,tilt=0){
    geo.rotateX(tilt)
    geo.translate(x,y,z)
    const {points,ids}=list[material],count=points.length/3
    const p=geo.attributes.position.array
    for(const n of p)points.push(n)
    for(const id of geo.index.array)ids.push(id+count)
    geo.dispose()
  }
  function box(material,x,y,s,w,h,d,pitch=0){
    append(new T.BoxGeometry(w,h,d,Math.ceil(w/.055),Math.ceil(h/.054),Math.ceil(d/.044)),material,x,y,-s,pitch)
  }
  // The cooling stack is a separate two-layer deformable assembly.
  // The shroud, top struts and service harness remain on the carrier.
  box(2,0,.582,1.945,1.16,.241,.088)
  box(0,0,.696,1.977,1.201,.041,.085)
  for(const side of [-1,1]){
    box(0,.46*side,.719,1.709,.103,.066,.58,.116)
    box(2,.352*side,.725,1.57,.346,.116,.397,.1)
    box(1,.437*side,.751,1.885,.125,.024,.145)
    for(let k=0;k<7;k++){
      const s=1.32+k*.088
      append(new T.CylinderGeometry(.018,.021,.012,10),1,side*.475,.79-(s-1.32)*.114,-s)
    }
    const route=new T.CatmullRomCurve3([
      new T.Vector3(.21*side,.794,-1.36),new T.Vector3(.235*side,.785,-1.56),
      new T.Vector3(.35*side,.764,-1.74),new T.Vector3(.39*side,.745,-1.9),
      new T.Vector3(.393*side,.706,-2.026)
    ])
    append(new T.TubeGeometry(route,24,.011,7,false),side>0?3:2,0,0,0)
  }
  for(let j=0;j<list.length;j++){
    const g=new T.BufferGeometry(),data=list[j]
    g.setAttribute('position',new T.Float32BufferAttribute(data.points,3))
    g.setIndex(data.ids);g.computeVertexNormals()
    const part=new T.Mesh(g,materials[j])
    part.name='front support '+j
    part.userData.backing=true
    part.castShadow=part.receiveShadow=true
    body.add(part)
  }
}

// Paint loss is sampled in material space so marks follow the damaged
// skin through rebound, review and steering. Keep carbon dark when chipped.
export function abrasion(mesh,rest,carbon){
  const attr=new T.BufferAttribute(new Float32Array(rest.length/3),1)
  const m=mesh.material=mesh.material.clone()
  mesh.geometry.setAttribute('loadMark',attr)
  mesh.geometry.setAttribute('pristine',new T.BufferAttribute(rest,3))
  m.customProgramCacheKey=()=>carbon?'carbon-mark':'enamel-mark'
  m.onBeforeCompile=shader=>{
    const decl='varying vec3 vRest; varying float vMark;\n'
    shader.vertexShader=decl+'attribute vec3 pristine; attribute float loadMark;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vRest=pristine; vMark=loadMark;')
    shader.fragmentShader=decl+`
      float grainAt(vec2 p){
        vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float scuff(vec2 p){
        vec2 i=floor(p),t=fract(p);
        t=t*t*(3.-2.*t);
        return mix(mix(grainAt(i),grainAt(i+vec2(1,0)),t.x),
          mix(grainAt(i+vec2(0,1)),grainAt(i+1.),t.x),t.y);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float rubbed=0.;
      if(vMark>.035){
        vec2 p=vec2(vRest.x+vRest.z*.47,vRest.y-vRest.z*.64+vRest.x*.09);
        vec2 q=vec2(vRest.x-vRest.z*.87,vRest.y+vRest.z*.81-vRest.x*.14);
        float patchy=scuff(q*7.)*.6+scuff(p*10.)*.4;
        float gouge=scuff(p*vec2(9.,86.));
        float scratch=scuff(q*vec2(11.,151.)+gouge*.26);
        float fleck=scuff(67.*p+48.*q.yx);
        float cut=.16*gouge+.21*scratch+.06*fleck+.57*patchy+.247*min(vMark,1.);
        float rub=pow(max(0.,1.-abs(patchy-.61)*6.),2.)*smoothstep(.25,.93,vMark);
        cut+=.026*rub;
        float wear=smoothstep(.871,.959,cut);
        float deep=smoothstep(.923,1.04,cut);
        vec3 base=${carbon?'vec3(.011,.014,.017)':'mix(vec3(.015,.018,.02),vec3(.31,.335,.365),smoothstep(.59,.76,vRest.y))'};
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.026,.032,.037)*(.35+fleck),wear);
        diffuseColor.rgb=mix(diffuseColor.rgb,base*(.66+.72*scratch),deep);
        ${carbon?`
          float fibre=sin(2120.*p.x+2780.*p.y+.62*fleck);
          float peel=smoothstep(.53,.93,vMark)*smoothstep(.4,.78,patchy+.16*gouge);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.027,.031,.032)*(.9+.25*fibre+fleck),peel);
          wear=max(wear,peel);
        `:`
          float edge=1.-smoothstep(.0,.021,abs(cut-.929));
          diffuseColor.rgb+=vec3(.105,.12,.145)*edge*wear;
        `}
        rubbed=wear;
      }
    `).replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.68,rubbed);')
  }
  return attr
}

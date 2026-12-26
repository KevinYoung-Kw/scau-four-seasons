// SPDX-License-Identifier: MIT
// Renderer-independent attachment recipes. Local XYZ is in metres, +Z aft.
// Bounds provide both a component-centre selector and an optional fallback
// support volume for simulations without the GLB. The rendered vehicle uses
// measured material vertices instead. Paired parts are authored on +X.
const kinds=['carbon','trim','lamp','lens','mirror','steel','rubber','cargo','glass','laminate']
const fields=new Set(['key','mesh','surface','bounds','material','kg','stroke','shock',
  'paired','anchors','flexible','seamJPerM'])
const point=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
const positive=n=>Number.isFinite(n)&&n>0
const tag=n=>typeof n==='string'&&n.trim().length>0
function names(value){
  if(value===undefined)return []
  const list=Array.isArray(value)?value:[value]
  if(!list.every(tag))throw Error('无效的载具网格名或材质名')
  return list.slice()
}

export function attachments(spec){
  const rules=spec.attachments
  if(rules===undefined)return []
  const fail=key=>{throw Error('无效的部件定义 '+spec.id+'/'+(key??'?'))}
  if(!Array.isArray(rules))fail()
  const keys=new Set()
  let mass=0
  return rules.map(rule=>{
    if(!rule||Object.keys(rule).some(k=>!fields.has(k)))fail(rule?.key)
    const {key,material,paired=false,flexible=false,anchors,bounds,seamJPerM}=rule
    const mesh=names(rule.mesh),surface=names(rule.surface)
    if(!tag(key)||!/^[a-z0-9_-]+$/i.test(key)||keys.has(key)||!kinds.includes(material)||
       typeof paired!=='boolean'||typeof flexible!=='boolean'||
       ![rule.kg,rule.stroke,rule.shock].every(positive)||
       (!mesh.length&&!surface.length&&!bounds))fail(key)
    keys.add(key)
    if(paired)for(const k of [key+'-L',key+'-R']){
      if(keys.has(k))fail(k)
      keys.add(k)
    }
    mass+=rule.kg*(paired?2:1)
    if(mass>=spec.mass)fail(key)
    if(bounds!==undefined&&(!Array.isArray(bounds)||bounds.length!==2||!bounds.every(point)||
       bounds[0].some((s,i)=>s>=bounds[1][i])||paired&&bounds[0][0]<0))fail(key)
    if(anchors!==undefined&&(!Array.isArray(anchors)||anchors.length<2||anchors.length>8||
       !anchors.every(point)||new Set(anchors.map(a=>a.join(','))).size!==anchors.length))fail(key)
    if(seamJPerM!==undefined&&(!positive(seamJPerM)||!['carbon','trim'].includes(material)))fail(key)
    if(flexible&&!['carbon','trim'].includes(material))fail(key)
    return {...rule,mesh,surface,paired,flexible,bounds:bounds?.map(a=>a.slice()),
      anchors:anchors?.map(a=>a.slice())}
  })
}

export function selector(rule){
  const {mesh,surface,bounds,paired}=rule
  const lo=bounds?.[0].map(x=>x*1000),hi=bounds?.[1].map(x=>x*1000)
  return a=>{
    if(mesh.length&&!mesh.includes(a.name)||surface.length&&!surface.includes(a.mat))return false
    if(!lo)return true
    const x=paired?a.x:a.cx
    return x>=lo[0]&&x<=hi[0]&&a.y>=lo[1]&&a.y<=hi[1]&&a.z>=lo[2]&&a.z<=hi[2]
  }
}
export function properties(rule,side){
  const {kg,material,stroke,shock,seamJPerM}=rule
  const anchors=rule.anchors?.map(([x,y,z])=>[side<0?-x:x,y,z])
  return {kg,material,stroke,shock,seamJPerM,anchors,side}
}

export function proxies(rules){
  const out=[]
  for(const rule of rules){
    if(!rule.bounds)continue
    const [lo,hi]=rule.bounds
    const size=lo.map((x,i)=>hi[i]-x)
    const points=[]
    for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5])
      points.push([x*size[0],y*size[1],z*size[2]])
    for(const side of rule.paired?[-1,1]:[0]){
      const key=rule.key+(side<0?'-L':side>0?'-R':'')
      const center=lo.map((x,i)=>.5*(x+hi[i]))
      if(side<0)center[0]*=-1
      out.push({...properties(rule,side),key,center,size,points,cloud:points.flat(),
        flexible:rule.flexible})
    }
  }
  return out
}

// Legacy covers have a left and a right clip. Authored brackets can
// have more than two lugs, in any order and on different faces.
export function pinStress({pins,spec},x,y,z){
  const {anchors,center,size}=spec
  if(!anchors){
    const u=Math.min(1,Math.max(0,.5+(x-center[0])/Math.max(.04,size[0])))
    return pins[0]*(1-u)+pins[1]*u
  }
  let stress=0,sum=0
  for(let i=0;i<anchors.length;i++){
    const a=anchors[i]
    const d=(x-a[0])**2+(y-a[1])**2+(z-a[2])**2
    if(d<1e-12)return pins[i]
    const w=1/d
    stress+=pins[i]*w;sum+=w
  }
  return stress/sum
}

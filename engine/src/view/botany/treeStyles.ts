// SPDX-License-Identifier: MIT
// Signed finish profiles apply to a particular export only. Keep positions,
// plant identity, pick triangles and all author-owned material slots intact.
import * as T from 'three'
import profiles from './treeProfiles.json'
import type {SurfaceData} from '../../content/surface'
import type {materials} from './materials'

export function trunkPaint(s:SurfaceData){
  const heights=new Map<number,number>()
  for(const row of profiles.forest){
    const placement=s.layers?.cuts?.sites.find(v=>v.asset===row.asset&&v.sha256===row.sha256)
    if(!placement)continue
    for(const t of row.trunks){
      if(!placement.treeSizes?.some(([i])=>i===t.id))continue
      const k=t.id*6,a=s.trees
      if(Math.hypot(a[k]-t.x,a[k+2]-t.z)<.001&&Math.abs(a[k+3]*.045-t.radius)<.001&&
        Math.abs(a[k+4]-t.height)<.001)heights.set(t.id,t.wash)
    }
  }
  s.saplings.forEach(({wash},i)=>{if(wash)heights.set(s.shape.trees+i,wash)})
  return heights
}

type Environment=ReturnType<typeof materials>['grove']
const applied=new WeakSet<T.Mesh>()

/** One byte per vertex of a mixed, streamed object. No new tree meshes,
 * draws, copied indices, shadow maps or texture downloads. */
export function plantRegions(g:T.BufferGeometry,bands:number[][]){
  const index=g.index
  const positions=g.getAttribute('position')
  if(!index||!positions||index.count%3||!bands.length)return
  const ranges=new Uint8Array(positions.count)
  let last=0
  for(const [first,count,code]of bands){
    if(![first,count,code].every(Number.isSafeInteger)||first<last||count<=0||code<1||code>2||
      (first+count)*3>index.count)return
    last=first+count
    for(let j=first*3;j<last*3;j++)ranges[index.getX(j)]=code
  }
  // Shared vertices at a material boundary must be split by the exporter.
  // A mixed face must never tint the facade or move it with the wind.
  let band=0
  for(let k=0;k<index.count;k+=3){
    const face=k/3
    if(band<bands.length&&face===bands[band][0]+bands[band][1])band++
    const row=bands[band],expected=row&&face>=row[0]?row[2]:0
    if(ranges[index.getX(k)]!==expected||ranges[index.getX(k+1)]!==expected||
      ranges[index.getX(k+2)]!==expected)return
  }
  return ranges
}

export function dressTrees(root:T.Object3D,asset:string,digest:string,env:Environment){
  const entry=profiles.authored.find(v=>v.asset===asset&&v.sha256===digest)
  if(!entry)return 0
  let count=0
  root.traverse(o=>{
    if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh||!o.name||
      o.name!==T.PropertyBinding.sanitizeNodeName(entry.node)&&o.name!==entry.node)return
    const g=o.geometry,m=o.material
    if(!(m instanceof T.MeshStandardMaterial)||m.map||!m.vertexColors||m.transparent||applied.has(o))return
    const region=plantRegions(g,entry.faces)
    if(!region)return
    g.setAttribute('plantBand',new T.BufferAttribute(region,1))
    const mat=m.clone(),setup=m.onBeforeCompile,key=m.customProgramCacheKey()
    mat.customProgramCacheKey=()=>key+'|campus-tree-1'
    mat.onBeforeCompile=(s,r)=>{
      setup.call(mat,s,r)
      s.uniforms.groveTime=env.windClock
      s.uniforms.groveWind=env.windStrength
      s.uniforms.groveWet=env.wet
      s.uniforms.groveSeason=env.season
      s.uniforms.groveNoise=env.surfaceNoise
      s.vertexShader=`attribute float plantBand;
        varying vec4 grovePoint;
        uniform float groveTime,groveWind;
      `+s.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 rest=(modelMatrix*vec4(position,1.)).xyz;
        grovePoint=vec4(rest,plantBand);
        if(plantBand>1.5){
          float wave=dot(rest.xz,vec2(-.165,.061))+groveTime*1.35;
          float breeze=.035*sin(wave)+.012*sin(2.31*wave+1.7);
          transformed+=vec3(1.,.23,-.38)*groveWind*breeze;
        }
      `)
      s.fragmentShader=`varying vec4 grovePoint;
        uniform float groveWet,groveSeason;
        uniform sampler2D groveNoise;
      `+s.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        if(grovePoint.w>.5){
          vec3 p=grovePoint.xyz;
          vec2 coord=vec2(p.x+.66*p.z,p.y);
          vec3 grain=texture2D(groveNoise,coord*vec2(.33,.14)).rgb-.5;
          if(grovePoint.w<1.5){
            float ring=abs(fract(p.y*6.8+.16*grain.g)-.5);
            float marks=1.-smoothstep(.009,.042+fwidth(p.y),ring);
            diffuseColor.rgb*=1.01+.39*grain.r+.28*grain.b-.24*marks;
          }else{
            vec3 season=groveSeason==1.?vec3(.77,.92,.97):groveSeason==2.?vec3(1.08,.92,.94):
              groveSeason==3.?vec3(1.2,.93,.87):vec3(1.);
            diffuseColor.rgb=(diffuseColor.rgb*.72+vec3(.032,.062,.018))*season*(1.+.13*grain.r);
          }
          diffuseColor.rgb*=mix(vec3(1.),vec3(.91,.953,1.04),groveWet)*(1.-.18*groveWet);
        }
      `).replace('#include <opaque_fragment>',`
        if(grovePoint.w>1.5)outgoingLight+=diffuseColor.rgb*.084*(1.-.32*groveWet);
        #include <opaque_fragment>
      `)
    }
    o.material=mat
    applied.add(o)
    count++
  })
  return count
}

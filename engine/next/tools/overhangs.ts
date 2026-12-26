// SPDX-License-Identifier: MIT
// Recover actual horizontal canopy and awning faces adjacent to authored
// vertical building sheets. The source WSP, projection rules and credits
// are the same as for the approach pavement in ground.ts.
import {compileAtlas} from '../../src/content/compileAtlas'
import {SpatialPages} from '../../src/adapters/mapGeometryPages'
import {alignJoints} from '../../src/view/joints'

export function overhangs(){
  const {meta,surface}=compileAtlas('content/campus/atlas.json')
  const pages=new SpatialPages(meta,'.')
  const round=(v:number)=>Math.round(v*1000)/1000
  // Spatial bins bound the search to walls the player could reach. Never
  // fabricate a roof out of a wall perimeter. Retain only original upward
  // faces overlapping a probe at the lip.
  const probes=new Map<number,number[][]>()
  const key=(x:number,z:number)=>Math.floor(x/4)*10000+Math.floor(z/4)
  for(const page of new Set(Array.from(surface.pages.values()).flat())){
    if(!/^wall-(urban|built)/.test(page.kind))continue
    const xyz=surface.triangles(page)
    for(let i=0;i<xyz.length;i+=9){
      const [a,b,c]=[i,i+3,i+6].sort((j,k)=>xyz[k+1]-xyz[j+1])
      const y=xyz[a+1]
      const height=y-xyz[c+1]
      if(height<.45||height>3.6||y-xyz[b+1]>.03)continue
      const dx=xyz[a]-xyz[b],dz=xyz[a+2]-xyz[b+2],length=Math.hypot(dx,dz)
      if(length<.36)continue
      const count=Math.ceil(length/.72)
      for(let j=0;j<count;j++){
        const x=xyz[b]+dx*(j+.5)/count,z=xyz[b+2]+dz*(j+.5)/count
        const d=y-surface.height(x,z)
        if(!isFinite(d)||d<.34||d>3.68)continue
        const k=key(x,z)
        if(!probes.has(k))probes.set(k,[])
        probes.get(k)!.push([x,y,z])
      }
    }
  }
  const faces:number[][]=[]
  for(const ref of pages.near(0,0,Infinity)){
    if(ref.level!==0)continue
    const r=ref.bounds
    let near=false
    for(let x=Math.floor(r[4]/4);x<=Math.floor(r[7]/4)&&!near;x++)
      for(let z=Math.floor(r[6]/4);z<=Math.floor(r[9]/4);z++)if(probes.has(x*10000+z)){near=true;break}
    if(!near)continue
    for(const b of pages.blocks(ref)){
      const [,x,y,z,step]=b.part
      if(!(b.ink instanceof Uint8Array))continue
      const vertices=b.position.slice(),ink=b.ink.slice(),layers=surface.layers
      layers?.elevation?.adjust(ref.page,b.fragment,vertices)
      layers?.cuts?.render(ref.page,b.chunk,b.fragment,vertices)
      layers?.roadbed?.render(ref.page,b.chunk,b.fragment,vertices)
      alignJoints(surface.shape.joins,vertices,x,y,z,step)
      layers?.fit?.render(ref.page,b.chunk,b.fragment,vertices,ink)
      surface.alignRoad?.(vertices,x,y,z,step)
      for(let i=0;i<vertices.length;i+=9){
        if(Math.abs(vertices[i+1]-vertices[i+4])>.01/step||Math.abs(vertices[i+1]-vertices[i+7])>.01/step)continue
        const ax=x+vertices[i]*step,ay=y+vertices[i+1]*step,az=z+vertices[i+2]*step
        const bx=x+vertices[i+3]*step,bz=z+vertices[i+5]*step,cx=x+vertices[i+6]*step,cz=z+vertices[i+8]*step
        const area=(bx-ax)*(cz-az)-(bz-az)*(cx-ax)
        if(area>-.105)continue
        const xmin=Math.min(ax,bx,cx),xmax=Math.max(ax,bx,cx),zmin=Math.min(az,bz,cz),zmax=Math.max(az,bz,cz)
        let matched=false
        for(let u=Math.floor(xmin/4);u<=Math.floor(xmax/4)&&!matched;u++){
          for(let w=Math.floor(zmin/4);w<=Math.floor(zmax/4)&&!matched;w++){
            const q=probes.get(u*10000+w)
            if(!q)continue
            for(const [px,py,pz] of q){
              if(py-ay>.128||ay-py>.348)continue
              const l=((px-ax)*(cz-az)-(pz-az)*(cx-ax))/area
              const m=((bx-ax)*(pz-az)-(bz-az)*(px-ax))/area
              if(l<0||m<0||l+m>1)continue
              matched=true
              break
            }
          }
        }
        if(matched)faces.push([ax,ay,az,bx,y+vertices[i+4]*step,bz,cx,y+vertices[i+7]*step,cz].map(round))
      }
    }
  }
  return {panels:faces,geometry:meta.geometry.sha256}
}

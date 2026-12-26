// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {SurfaceData} from '../../content/surface'
import {bedFragment} from './material'

/** Dry neighbours may be atop a bank, pier or retaining wall. Their land
 * elevation is correct for walking but would bridge across the water if we
 * extended it to the optical bottom. Use the adjacent submerged shelf for
 * these boundary vertices, keeping measured dry terrain entirely separate. */
export function bedHeight(i:number,c:number,grid:Int16Array,floor:Int16Array,depth:Uint8Array){
  let y=floor[i]
  if(!depth[i])for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++){
    const j=i+z*c+x
    if(depth[j])y=Math.min(y,grid[j]-12,floor[j]+8)
  }
  return y*.01-.065
}

/** Source terrain and the submerged contact grid use the same lattice
 * and diagonal. Only the small patch near the eye needs bottom geometry.
 * Depth is a one-byte-per-grid-sample optical approximation. */
export function basinBed(land:SurfaceData,floor:Int16Array,waveMap:T.Texture,day:{value:number},time:{value:number}){
  const h=land.shape,c=land.cols,r=land.rows,px=h.step
  const depth=new Uint8Array(c*r),grid=land.grid
  const info=new T.DataTexture(depth,c,r,T.RedFormat,T.UnsignedByteType)
  info.name='水深 · 相对原始地表'
  info.minFilter=info.magFilter=T.LinearFilter
  const uv=new T.Vector4(h.x-px*.5,h.z-px*.5,1/(px*c),1/(px*r))
  let baked=false
  const span=32,n=span+1
  const vertices=new T.BufferAttribute(new Float32Array(n*n*3),3).setUsage(T.DynamicDrawUsage)
  const index=new T.BufferAttribute(new Uint16Array(span*span*6),1).setUsage(T.DynamicDrawUsage)
  const g=new T.BufferGeometry()
  g.setAttribute('position',vertices);g.setIndex(index)
  const mat=new T.ShaderMaterial({uniforms:{waveMap:{value:waveMap},day,weatherTime:time},vertexShader:`
    varying vec3 surface;
    void main(){
      surface=position;
      gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
    }`,fragmentShader:bedFragment})
  const mesh=new T.Mesh(g,mat)
  mesh.name='近岸 · 湖床';mesh.visible=false;mesh.frustumCulled=false
  let lastX=-1,lastZ=-1,count=0
  function update(eye:T.Vector3,near:boolean){
    mesh.visible=near&&count>0
    if(!near)return
    if(!baked){
      // WaterField.channel only changes survey samples marked wet. Dry
      // texels already start at zero, including whole bytes of dry land.
      for(let byte=0;byte<land.wet.length;byte++){
        const bits=land.wet[byte]
        if(!bits)continue
        for(let j=0;j<8;j++)if(bits&(1<<j)){
          const i=byte*8+j
          depth[i]=Math.min(255,Math.max(0,Math.round((grid[i]-floor[i])*.4)))
        }
      }
      info.needsUpdate=true;baked=true
    }
    const left=Math.round((eye.x-h.x)/(px*4))*4-span/2
    const top=Math.round((eye.z-h.z)/(px*4))*4-span/2
    if(left===lastX&&top===lastZ)return
    lastX=left;lastZ=top;count=0
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const a=left+x,b=top+y,i=b*c+a,k=y*n+x
      if(a<0||b<0||a>=c||b>=r)continue
      vertices.setXYZ(k,h.x+a*px,bedHeight(i,c,grid,floor,depth),h.z+b*px)
      if(x===span||y===span||a>=c-1||b>=r-1||land.omitted(b*(c-1)+a))continue
      if(!depth[i]&&!depth[i+1]&&!depth[i+c]&&!depth[i+c+1])continue
      const p=index.array
      p[count++]=k;p[count++]=k+n;p[count++]=k+1
      p[count++]=k+1;p[count++]=k+n;p[count++]=k+n+1
    }
    index.needsUpdate=true;vertices.needsUpdate=true
    g.setDrawRange(0,count);mesh.visible=count>0
  }
  return {mesh,info,uv,update,get triangles(){return mesh.visible?count/3:0}}
}

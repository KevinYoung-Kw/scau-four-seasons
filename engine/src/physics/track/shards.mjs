// SPDX-License-Identifier: MIT
import * as T from 'three'
import {chipSolid,variants} from './chip.mjs'

// Batch the physical particles by material. Different silhouettes are used
// for glazing, folded plate, composite splinters, rubber and peeled paint.
function chipGeometry(key,id){
  const {points,faces}=chipSolid(key,id),p=[],colours=[]
  for(const [i,j,k,tint] of faces){
    for(const q of [i,j,k]){
      p.push(...points[q])
      colours.push(tint,tint,tint)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colours,3))
  g.computeVertexNormals()
  return g
}
// Every opaque material draws its six physical shapes in one batch.
// Keep the original per-face tint and flat normal with each point. A
// shorter shape ends with zero-area triangles. The depth pass reads
// exactly the same positions, and transparent shards keep their own
// sort centres and draw order.
function packShapes(mesh,key,capacity){
  const all=Array.from({length:variants},(_,i)=>i?chipGeometry(key,i):mesh.geometry)
  const width=Math.max(...all.map(g=>g.attributes.position.count))
  const data=new Float32Array(width*variants*8)
  for(let i=0;i<variants;i++){
    const {position,normal,color}=all[i].attributes
    for(let j=0;j<position.count;j++){
      const a=(2*i*width+j)*4,b=a+4*width
      data[a]=position.getX(j);data[a+1]=position.getY(j);data[a+2]=position.getZ(j)
      data[a+3]=color.getX(j)
      data[b]=normal.getX(j);data[b+1]=normal.getY(j);data[b+2]=normal.getZ(j)
    }
  }
  const texture=new T.DataTexture(data,width,variants*2,T.RGBAFormat,T.FloatType)
  texture.needsUpdate=true
  const g=mesh.geometry=all.find(g=>g.attributes.position.count===width)
  const id=new T.InstancedBufferAttribute(new Uint8Array(capacity),1)
  id.setUsage(T.DynamicDrawUsage)
  g.setAttribute('chipId',id)
  g.addEventListener('dispose',()=>texture.dispose())
  function bind(shader){
    shader.uniforms.shapes={value:texture}
    shader.vertexShader=`
      attribute float chipId;
      uniform highp sampler2D shapes;
      vec4 chip(int row){return texelFetch(shapes,ivec2(gl_VertexID,2*int(chipId)+row),0);}
    `+shader.vertexShader.replace('#include <begin_vertex>','vec3 transformed=chip(0).xyz;')
      .replace('#include <beginnormal_vertex>','vec3 objectNormal=chip(1).xyz;')
      .replace('#include <color_vertex>','vColor.rgb=instanceColor*chip(0).w;')
  }
  mesh.material.onBeforeCompile=bind
  mesh.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  mesh.customDepthMaterial.onBeforeCompile=bind
}

const paints={
  su7:0x08b4d0,formula:0x006133,delivery:0xfff1df,b110s:0xf3ebd7,e125s:0x973136,
  nqi:0xaeb6ba,uqi:0xa72f33,scooter:0x323941,'e2-plus':0x454b57,
  tractor:0xa42d24,tricycle:0x14736c,courier:0xece8d8,s76zijing:0xd6d6c4,
  cart:0x386356,blue:0x1671ad,yellow:0xf6c22a,cycle:0xdfe4df,moped:0x205444,
  coach:0xebe9cc,wagon:0xbdbbb5,fastback:0xba4950,hatch:0x756e60,sedan:0x506179,so7:0x97bebb,cove:0x6c7889
}
function batch(scene,key,id,cap){
  const dust=key==='dust',spark=key==='spark'
  const glass=key==='glass'||key==='lens',metal=key==='steel'||key==='paint'
  const g=dust?new T.PlaneGeometry(2,2):spark?new T.BoxGeometry(1,1,1):chipGeometry(key,id)
  const mat=dust?new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 vUv;
      varying vec3 tint;
      void main(){
        vUv=uv;
        tint=instanceColor;
        vec4 center=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        center.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 vUv;
      varying vec3 tint;
      void main(){
        vec2 p=vUv*2.-1.;
        float d=dot(p,p);
        float f=sin(5.*p.x+2.*p.y)*sin(6.*p.y-1.4*p.x);
        float alpha=pow(max(0.,1.-d),2.4)*tint.r*(.91+.19*f);
        gl_FragColor=vec4(.335,.323,.292,alpha);
        #include <colorspace_fragment>
      }`
  }):spark?new T.MeshBasicMaterial({toneMapped:false,blending:T.AdditiveBlending,transparent:true,depthWrite:false}):
    new T.MeshStandardMaterial({vertexColors:true,metalness:key==='steel'?.72:metal?.44:glass?.23:.075,
      roughness:glass?.098:metal?.31:key==='rubber'?.86:key==='carbon'?.42:.53,
      transparent:glass,depthWrite:!glass,opacity:glass?.6:1,envMapIntensity:glass?2.93:1.15})
  const mesh=new T.InstancedMesh(g,mat,cap)
  mesh.name='debris-'+key+'-'+id
  if(!glass&&!dust&&!spark)packShapes(mesh,key,cap)
  mesh.count=0;mesh.frustumCulled=false
  mesh.receiveShadow=mesh.castShadow=!spark&&!dust&&!glass
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  if(dust)mesh.renderOrder=8
  scene.add(mesh)
  return mesh
}

export function particleView(scene){
  const batches={},matrix=new T.Matrix4(),color=new T.Color(),p=new T.Vector3()
  const q=new T.Quaternion(),e=new T.Euler(),scale=new T.Vector3()
  const axis=new T.Vector3(0,0,1),velocity=new T.Vector3()
  // Allocate each instanced material before launch. An empty batch has
  // no triangles to draw but already owns its matrix and colour buffers.
  for(const key of ['dust','spark','lens','glass','steel','carbon','paint','rubber','trim']){
    const count=key==='lens'||key==='glass'?variants:1
    for(let i=0;i<count;i++){
      const mesh=batches[key+i]=batch(scene,key,i,1080)
      mesh.setColorAt(0,color)
      mesh.instanceColor.setUsage(T.DynamicDrawUsage)
    }
  }
  let lastA,lastB,tick
  return (car,other)=>{
    const sample=car.poseTime??car.steps
    if(car===lastA&&lastB===other&&tick===sample)return
    tick=sample;lastA=car;lastB=other
    for(const m of Object.values(batches))m.count=0
    for(const c of [car,other]){
      if(!c)continue
      for(const part of c.debris.items){
        const {x,y,z,key,size,h,breadth,age,life,variant}=part
        const id=key==='lens'||key==='glass'?variant:0
        const mesh=batches[key+id]
        const i=mesh.count++
        const shape=mesh.geometry.attributes.chipId
        if(shape&&shape.array[i]!==variant){
          shape.array[i]=variant
          shape.needsUpdate=true
        }
        if(part.dust){
          const t=age/life
          const radius=size*(1.1+5.2*Math.sqrt(t))
          q.identity()
          scale.set(radius*1.35,radius,1)
          color.setScalar(.057*(1-t)**2*Math.min(1,t*16))
        }else if(part.hot){
          velocity.set(part.vx,part.vy,part.vz)
          const length=Math.min(.104,velocity.length()*.004)*Math.min(1,2*(1-age/life))
          q.setFromUnitVectors(axis,velocity.normalize())
          scale.set(.0017,.0018,length)
          color.set(variant%3===1?0xffedbf:0xff933e).multiplyScalar(1.59*(1-age/life))
        }else{
          q.setFromEuler(e.set(part.pitch,part.yaw,part.roll,'YXZ'))
          scale.set(size,h,breadth)
          color.set(key==='paint'?(paints[c.model]??0x636e75):
            key==='steel'?0xa4a2a0:key==='rubber'?0x262624:key==='carbon'?0x343c40:
            key==='glass'?0xaddddc:key==='lens'?0xd1dcea:0x464b4e)
          color.multiplyScalar(part.tint)
        }
        mesh.setMatrixAt(i,matrix.compose(p.set(x,y,z),q,scale))
        mesh.setColorAt(i,color)
      }
    }
    for(const m of Object.values(batches)){
      m.visible=!!m.count
      if(!m.visible)continue
      // Keep the full fracture capacity but upload only live instances.
      for(const a of [m.instanceMatrix,m.instanceColor]){
        a.clearUpdateRanges()
        a.addUpdateRange(0,m.count*a.itemSize)
        a.needsUpdate=true
      }
    }
  }
}

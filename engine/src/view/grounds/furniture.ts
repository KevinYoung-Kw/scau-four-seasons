// SPDX-License-Identifier: MIT
import * as T from 'three'
import {Shape,type GroundsBox,type XYZ} from './shape'
const steel=0x414e50,lightSteel=0x899496,trim=0xc4cdc7

function bench(batch:Shape,x:number,z:number,w:number,d:number){
  for(const side of [-1,1]){
    const p=x+side*(w*.5-.25)
    batch.block(p,.13,z,.19,.08,.54,steel)
    for(const k of [-1,1])batch.block(p,.335,z+.191*k,.074,.36,.08,steel)
    batch.block(p,.465,z,.089,.11,.57,lightSteel)
    batch.block(p,.68,z+.248,.076,.48,.076,steel)
    batch.block(p,.60,z-.153,.05,.18,.048,steel)
    batch.block(p,.721,z+.022,.059,.063,.40,steel)
  }
  for(let i=0;i<5;i++)batch.block(x,.525,z-d*.392+i*.108,w,.051,.096,[0xac6539,0xb8794d,0xb57247][i%3])
  for(let i=0;i<3;i++)batch.block(x,.633+.119*i,z+.188,w,.103,.052,[0xa36443,0xbb7641,0xaa6d47][i])
}

function basin(batch:Shape,x:number,z:number,w:number,d:number){
  batch.block(x,.254,z,w-.086,.32,d-.086,0x887665)
  // The cap overlaps the pedestal vertically by 14.5 mm. Give it a
  // 12 mm overhang so their side faces never share a depth value.
  batch.block(x,.41,z,w-.024,.072,d-.024,0x907e68)
  batch.block(x,.457,z,w-.14,.036,d-.14,0x524338)
  for(const t of [-1,1]){
    batch.block(x,.476,z+t*(d/2-.08),w,.089,.16,0xcebfa8)
    batch.block(x+t*(w/2-.08),.476,z,.16,.089,d-.327,0xc6b8a4)
  }
}

function luminaire(batch:Shape,x:number,z:number){
  batch.rod([x,.085,z],[x,.537,z],.13,.10,steel,10)
  batch.rod([x,.5,z],[x,6.87,z],.079,.049,0x577075,8)
  batch.rod([x,6.83,z],[x,6.83,z+.79],.047,.04,steel)
  batch.rod([x,6.4,z],[x,6.83,z+.61],.026,.026,steel)
  batch.block(x,6.81,z+.88,.425,.096,.806,0x4c5d63)
  batch.block(x,6.755,z+.88,.357,.043,.735,0xf7efd6)
}

function fence(batch:Shape,box:GroundsBox){
  const [x,,z]=box.center,[w,,d]=box.size
  const alongX=w>d
  const len=Math.max(w,d)
  const rail=(s:number,y:number,l:number,h:number,t:number,paint:number)=>{
    batch.block(x+(alongX?s:0),y,z+(alongX?0:s),alongX?l:t,h,alongX?t:l,paint)
  }
  const segments=Math.ceil(len/2.89)
  const span=len/segments
  // Low planting wall with a narrow metal fence and a wood handrail.
  // Use removable gate panels and reflectors at both ends of the road.
  rail(0,1.627,len,.107,.20,0xa8704c)
  rail(0,1.508,len,.088,.114,steel)
  rail(0,.362,len,.083,.113,steel)
  for(let i=0;i<=segments;i++){
    const start=-len/2+i*span
    const road=!alongX&&Math.abs(z+start+span*.5-482.5)<8
    const gate=road||box.id==='fence-plaza'
    rail(start,.852,.119,1.53,.21,steel)
    rail(start,.186,.176,.196,.237,lightSteel)
    if(i===segments)break
    const mid=start+span*.5
    if(gate){
      rail(mid,.808,span-.115,.165,.121,trim)
      rail(mid,1.29,span-.112,.181,.123,trim)
      for(let j=0;j<4;j++){
        const cx=start+span*((j+.5)/4)
        for(const y of [.808,1.29])rail(cx,y,span/8,.166,.13,0xb95631)
      }
      for(const j of [-1,0,1])rail(mid+span*.25*j,.918,.039,1.09,.072,steel)
    }else{
      rail(mid,.201,span-.121,.237,.238,0x928979)
      rail(mid,.274,span-.119,.081,.237,0xc8bdab)
      rail(mid,1.248,span-.097,.038,.083,steel)
      for(let j=1;j<8;j++)rail(start+span*j/8,1,.028,1.245,.056,steel)
    }
  }
}

function extendHandrail(batch:Shape,{center:[x,y,z],size:[w,h,d]}:GroundsBox){
  // The original top rail remains at 1.198 m. Mount a slim matching cap on
  // it at the exposed edge of the promenade, with a clear central entry.
  const top=y+h/2
  const length=Math.max(w,d),n=Math.ceil(length/2.28)
  batch.block(x,top-.041,z,w>d?w:.11,.082,w>d?.11:d,0xac7550)
  batch.block(x,top-.108,z,w>d?w:.057,.051,w>d?.057:d,steel)
  for(let i=0;i<=n;i++){
    const step=(length-.06)*(i/n-.5)
    batch.block(x+(w>d?step:0),(top+1.09)*.5,z+(w>d?0:step),.056,top-1.24,.056,steel)
  }
}

function treadEdge(batch:Shape,{id,center:[x,y,z],size:[w,h,d]}:GroundsBox){
  // Narrow anti-slip nosings emphasize the true stepped profile in backlight.
  const side=id.startsWith('east-')?1:-1
  const top=y+h/2
  batch.block(x+side*(w*.5-.055),top+.0028,z,.066,.004,d-.52,0x958976)
  batch.block(x+side*(w*.5+.0026),top-.026,z,.004,.042,d-.52,0xab9f8f)
}

export function furniture(root:T.Group,boxes:GroundsBox[],mineral?:T.Texture){
  const batch=new Shape()
  for(const box of boxes){
    const [x,,z]=box.center,[w,,d]=box.size
    if(box.id.startsWith('bench-'))bench(batch,x,z,w,d)
    if(box.id.startsWith('basin-'))basin(batch,x,z,w,d)
    if(box.id.startsWith('streetlight-'))luminaire(batch,x,z)
    if(box.id.startsWith('fence-'))fence(batch,box)
    if(/^walkway-(front|return|rear)$/.test(box.id))extendHandrail(batch,box)
    if(box.id.includes('-step-'))treadEdge(batch,box)
  }
  const mesh=new T.Mesh(batch.geometry(true),new T.MeshStandardMaterial({
    flatShading:true,vertexColors:true,roughness:.73,metalness:.025
  }))
  if(mineral){
    mesh.material.customProgramCacheKey=()=>'plaza-timber'
    mesh.material.onBeforeCompile=shader=>{
      shader.uniforms.mineral={value:mineral}
      shader.fragmentShader='uniform sampler2D mineral;\n'+shader.fragmentShader
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          vec3 seat=cameraPosition-vViewPosition*mat3(viewMatrix);
          vec3 tint=diffuseColor.rgb;
          if(tint.r>tint.g*1.75&&seat.y<1.8){
            // The broad faces and edges of the seat share a continuous grain.
            vec2 board=vec2(seat.x,seat.y+.67*seat.z);
            vec3 warp=texture2D(mineral,board*vec2(.003,.031)).rgb-.5;
            vec3 vein=texture2D(mineral,board*vec2(.011,.365)+warp.r*.027).rgb-.5;
            diffuseColor.rgb*=vec3(1.03,.975,.913)*(1.+.29*vein.g+.17*warp.b+.14*vein.r);
          }else if(seat.y<.523&&tint.r>tint.g*1.12){
            vec3 quartz=texture2D(mineral,vec2(seat.x+seat.y*.43,seat.z+seat.y*.81)*.37).rgb-.5;
            float foot=.55+.45*smoothstep(.095,.31,seat.y);
            float lip=exp(-abs(seat.y-.427)*39.);
            diffuseColor.rgb*=foot*(1.-.28*lip+.21*quartz.x+.113*quartz.y);
          }`)
    }
  }
  mesh.name='NQ · promenade'
  mesh.castShadow=mesh.receiveShadow=true
  root.add(mesh)
}

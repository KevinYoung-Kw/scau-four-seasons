// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Entity} from '../../content/schema'

// Use the presented skeleton and wheel sockets, including the first-person
// limbs cropped from the main view. No readback or per-lamp shadow camera.
// Two nearby vehicles at most, independent of the number on the map.
const joints=['hip','thorax','head','kneeL','footL','kneeR','footR']
type Bike={mesh:T.Object3D;anchors:T.Vector3[]}
export class StreetCasters{
  readonly points=Array.from({length:joints.length+6},()=>new T.Vector3(0,-1000,0))
  private bikes:Bike[]=[]
  private body:T.Object3D[]=[]
  private pose:T.Object3D[]=[]
  setAvatar(root:T.Object3D){
    const nodes=joints.map(id=>root.getObjectByName(id))
    if(!nodes.every(b=>!!b))return
    this.body=nodes as T.Object3D[]
    // Refresh the shared spine and pelvis only once. Traversing the whole
    // avatar here would also visit clothing and unrelated hand props.
    const chain=new Set<T.Object3D>()
    function include(node:T.Object3D){
      if(chain.has(node))return
      if(node!==root&&node.parent)include(node.parent)
      chain.add(node)
    }
    this.body.forEach(include)
    this.pose=[...chain]
  }
  vehicle(mesh:T.Object3D,s:NonNullable<Entity['ride']>){
    if(!s.frontHub||!s.rearHub)return
    this.bikes.push({mesh,anchors:[s.frontHub,s.rearHub,s.seat].map(p=>new T.Vector3(...p))})
  }
  update(eye:T.Vector3){
    for(let i=0;i<this.pose.length;i++)this.pose[i].updateWorldMatrix(i===0,false)
    for(let i=0;i<this.body.length;i++)this.points[i].setFromMatrixPosition(this.body[i].matrixWorld)
    let a:Bike|undefined,b:Bike|undefined,first=24**2,second=first
    for(const item of this.bikes){
      if(!item.mesh.visible)continue
      const d=eye.distanceToSquared(item.mesh.position)
      if(d<first){b=a;second=first;a=item;first=d}
      else if(d<second){b=item;second=d}
    }
    for(let j=0;j<2;j++){
      const item=j?b:a
      for(let k=0;k<3;k++){
        const point=this.points[joints.length+j*3+k]
        if(item)point.copy(item.anchors[k]).applyQuaternion(item.mesh.quaternion).add(item.mesh.position)
        else point.y=-1000
      }
    }
  }
}

export const castStreet=/*glsl*/`
uniform vec3 streetPart[13];
// Project each joint through this light onto the receiving road or slab.
// Blur grows with object separation, leaving sharp contact at the tyres.
vec3 streetDrop(vec3 p,vec3 lamp,vec3 joint){
  float stretch=clamp((joint.y-p.y)/max(.6,lamp.y-joint.y),0.,1.25);
  return vec3((joint.xz-p.xz)+(joint.xz-lamp.xz)*stretch,stretch);
}
float streetSpan(vec3 a,vec3 b,float radius){
  vec2 ab=b.xy-a.xy;
  float f=clamp(-dot(a.xy,ab)/max(.00001,dot(ab,ab)),0.,1.);
  vec3 q=mix(a,b,f);
  float width=radius*(1.+q.z*.71);
  float penumbra=.048+q.z*.46;
  return 1.-smoothstep(max(0.,width-penumbra),width+penumbra,length(q.xy));
}
float streetVisibility(vec3 p,vec3 lamp){
  float mask=0.;
  vec3 delta=streetPart[0]-p;
  if(delta.y>.22&&delta.y<2.3&&dot(delta.xz,delta.xz)<64.){
    vec3 hip=streetDrop(p,lamp,streetPart[0]),chest=streetDrop(p,lamp,streetPart[1]);
    vec3 head=streetPart[2];head.y+=.07;
    mask=max(streetSpan(hip,chest,.225),streetSpan(chest,streetDrop(p,lamp,head),.129));
    for(int i=3;i<=5;i+=2){
      vec3 knee=streetDrop(p,lamp,streetPart[i]);
      vec3 shoe=streetDrop(p,lamp,streetPart[i+1]);
      mask=max(mask,max(streetSpan(hip,knee,.101),streetSpan(knee,shoe,.077)));
    }
  }
  for(int i=7;i<=10;i+=3){
    vec3 seat=streetPart[i+2]-p;
    if(seat.y<.07||seat.y>2.2||dot(seat.xz,seat.xz)>30.)continue;
    vec3 a=streetDrop(p,lamp,streetPart[i]),b=streetDrop(p,lamp,streetPart[i+1]);
    vec3 top=streetDrop(p,lamp,streetPart[i+2]);
    float shade=max(streetSpan(a,b,.157),max(streetSpan(a,top,.163),streetSpan(b,top,.21)));
    mask=max(mask,shade*(1.-smoothstep(18.,23.,distance(cameraPosition,streetPart[i+2]))));
  }
  return 1.-.86*mask;
}`

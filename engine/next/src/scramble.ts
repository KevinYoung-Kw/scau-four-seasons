// SPDX-License-Identifier: MIT
// Resolve the climb in the measured lip frame. The collision capsule and
// contact validation remain authoritative in traversal.ts. All offsets are m.
import {Vector3,Quaternion,Euler,type Bone} from 'three'
import {makeParkour} from './parkour'
import {clamp,local,type P} from './ground'
import type {Traverse} from './traversal'
import type {Person} from './sim'
const V=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const Q=()=>new Quaternion()
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const ramp=(t:number,a:number,b:number)=>{t=clamp((t-a)/(b-a));return t*t*(3-2*t)}
const pulse=(t:number,a:number,b:number,c:number,d:number)=>ramp(t,a,b)*(1-ramp(t,c,d))
const {sin,cos,PI,min,max,sqrt,abs}=Math
const ankle=.095754
export interface ContactFrame{
 kind:Traverse['kind'];phase:Traverse['phase'];grips:Vector3[];height:number
 edge:Vector3;start:number;end:number;drop:number
 run:boolean;travel:number;release:number;strideEnd:number
}
export function contactFrame(a:Person):ContactFrame|undefined{
 const t=a.climb
 if(!t)return
 const point=(v:P)=>{
   const p=local(a,a.yaw,v)
   return V(p.x,v.y-a.y,p.z)
 }
 return {kind:t.kind,phase:t.phase,grips:t.grips.map(point),height:t.edge.y-t.from.y,
   run:t.run,travel:t.travel,strideEnd:t.strideEnd,release:t.release,edge:point(t.edge),start:-t.front,end:t.length-t.front,drop:t.edge.y-t.to.y}
}

export function makeHold(bones:Record<string,Bone>,w:Record<string,Quaternion>){
 const reference=makeParkour(),ref=V()
 const sole=[V(0,-ankle,-.06),V(0,-ankle,.119),V(0,-.0955,.138),V(0,-.0912,.17)]
 const from=V(),v=V(),u=V(),end=V(),aim=V(),pole=V(),point=V(),top=V()
 const q=Q(),rotation=Q(),vRoll=Q(),axis=V(1),angle=new Euler()
 const sides=['left','right'].map((s,i)=>({
   i,s,sign:i?-1:1,clav:s+'Shoulder',arm:s+'UpperArm',elbow:s+'LowerArm',wrist:s+'Hand',
   thigh:s+'UpperLeg',shin:s+'LowerLeg',ankle:s+'Foot',toe:s+'Toes'
 }))
 // Bend in model coordinates, preserving each measured segment length.
 // The reference pitch keeps the shortest swing away from the overhead
 // singularity during a grab and from a deep knee bend on the way over.
 function pointAt(key:string,rest:Vector3,target:Vector3,pitch:number,k:number){
   rotation.setFromEuler(angle.set(pitch,0,0,'XYZ'))
   point.copy(rest).applyQuaternion(rotation).normalize()
   q.setFromUnitVectors(point,target.normalize()).multiply(rotation)
   w[key].slerp(q,k)
 }
 function solve(a:string,b:string,c:string,k:number,first:number,second:number){
   const link=bones[b].position,distal=bones[c].position
   const x=link.length(),y=distal.length()
   aim.subVectors(end,from)
   // Soften near full extension. A hard clip creates a large elbow
   // rotation in a single frame as the wrist leaves the surface.
   const span=x+y-.0006,soft=b.endsWith('Arm')?.022:.014,start=span-soft
   const d=max(abs(x-y)+.003,aim.length())
   const length=d<start?d:span-soft*Math.exp((start-d)/soft)
   aim.normalize()
   const along=(x*x+length*length-y*y)/(2*length),across=sqrt(max(0,x*x-along*along))
   pole.addScaledVector(aim,-aim.dot(pole)).normalize()
   v.copy(aim).multiplyScalar(along).addScaledVector(pole,across)
   u.copy(aim).multiplyScalar(length).sub(v)
   pointAt(a,link,v,first,k)
   pointAt(b,distal,u,second,k)
 }
 function addJoint(p:Vector3,n:string){
   p.add(v.copy(bones[n].position).applyQuaternion(w[bones[n].parent!.name]))
 }
 function set(j:string,x:number,y:number,z:number,k:number){
   w[j].slerp(q.setFromEuler(angle.set(x,y,z,'YXZ')),k)
 }
 return (root:Vector3,f:ContactFrame,t:number,clock:number)=>{
   const {edge,height,start,end:finish,drop}=f
   const ledge=f.kind==='ledge',pass=f.kind==='vault'
   if(f.release)t=.32
   const src=reference(f.kind,t,clock,f.run)
   const k=pulse(t,0,.084,.906,1)*(1-ramp(f.release,0,1))
   const startY=.814-height,ground=ankle-height
   const plant=ledge?pulse(t,.014,.268,.66,.812):pass?pulse(t,0,.178,.304,.511):pulse(t,0,.184,.388,.605)
   const hang=ledge?pulse(t,.12,.283,.397,.57):0
   const load=ledge?pulse(t,.126,.276,.35,.532):0
   const cross=pass?pulse(t,.174,.41,.642,.86):0
   const fold=ledge?pulse(t,.405,.626,.75,.958):pass?pulse(t,.01,.291,.545,.796):pulse(t,.03,.342,.532,.848)
   const impact=pass?pulse(t,.762,.918,.93,1):0
   const actualLean=Math.atan2(src.chest.z-src.root.z,src.chest.y-src.root.y)
   const lean=.316*load+(ledge?.20*pulse(t,.546,.608,.683,.815):.025*fold)+mix(fold*(pass?1.36:1.114)+.107*hang+.352*impact+.039,clamp(actualLean,-.17,1.65),.314)
   const twist=.057*fold+.453*(src.rightShoulder.z-src.leftShoulder.z)
   const roll=-.46*(src.chest.x-src.root.x)
   let z:number,y:number
   if(ledge){
     // Hang under the lip until a second input. The hands own the first
     // half of the pull. Shift weight onto the lead shoe before rising.
     z=mix(start-.074,-.317,ramp(t,.035,.27))+.16*ramp(t,.481,.688)
     z=mix(z,finish-.076,ramp(t,.665,.965))
     y=mix(startY,-.719,ramp(t,.066,.287))-.053*pulse(t,0,.063,.081,.19)
     y+=.004*sin(clock*2.81)*hang+.878*ramp(t,.32,.604)-.077*load
     z-=.078*load+.033*f.release+.151*pulse(t,.346,.478,.584,.728)
     y=mix(y,.814,ramp(t,.591,.96))+.049*pulse(t,.568,.65,.69,.80)
   }else if(pass){
     z=mix(start-.074,-.284,ramp(t,.012,.196))
     z=mix(z,finish-.076,ramp(t,.24,.881))
     y=mix(startY,-.075,ramp(t,0,.106))+.614*ramp(t,.115,.503)
     y+=.107*(src.root.y-.22)*fold
     y+=.034*pulse(t,.324,.535,.536,.672)
     z+=f.travel-.132*pulse(t,.039,.192,.285,.436)
     y=mix(y,.814-drop,ramp(t,.573,.938))-.156*impact
   }else{
     z=mix(start-.074,-.331,ramp(t,0,.166))+.165*ramp(t,.261,.497)
     z=mix(z,finish-.076,ramp(t,.476,.932))-.128*pulse(t,.042,.166,.376,.589)
     y=mix(startY,-.073,ramp(t,0,.13))+.295*ramp(t,.13,.463)
     y=mix(y,.814,ramp(t,.30,.899))
   }
   root.lerp(point.set(edge.x+src.root.x*.55*k,edge.y+y,edge.z+z),k)
   set('hips',.46*fold+.25*load,-twist*.4-.069*load,-.055*cross-.043*load,k)
   set('spine',lean*.86,twist*.6,roll*.5,k)
   set('chest',lean*.94,twist,roll,k)
   set('upperChest',lean,twist,roll,k)
   set('neck',lean*.71-.255*hang,twist*.76,roll*.78,k)
   set('head',lean*.428-.56*hang,twist*.34,roll*.44,k)
   top.copy(root)
   for(const n of ['spine','chest','upperChest'])addJoint(top,n)

   for(const limb of sides){
     const {s:side,sign:s,i,clav,arm,elbow,wrist,thigh,shin,ankle:shoe,toe}=limb
     set(clav,lean*.28,twist-.118*s*plant,s*(.248*hang+.416*load-.11*fold),k)
     from.copy(top);addJoint(from,clav);addJoint(from,arm)
     // A palm bears on the horizontal face. Roll about the outstretched
     // hand, so the index finger points forward and the thumb stays inside.
     const swing=pass?pulse(t,.326,.549,.738,.942):fold
     end.set(from.x+s*(.08+.144*swing),from.y-.418+.175*swing,
       from.z+.032-.257*swing+.12*impact)
     ref.subVectors(src[side+'Wrist'],src[side+'Shoulder']).multiplyScalar(.85).add(from)
     end.lerp(ref,(pass?.72:.433)*pulse(t,ledge?.624:.25,ledge?.808:.54,.818,.994))
     const grip=f.grips[i],arc=4*plant*(1-plant)
     end.lerp(point.set(grip.x+.035*s,grip.y+.0206,grip.z-.0804),plant)
     if(ledge&&t<.272){
       end.x+=.123*arc*s
       end.y+=.172*arc
       end.z+=.083*arc-.159*pulse(t,.067,.166,.236,.276)
     }else{
       end.z-=.087*arc
       end.y+=(t<.25?.104+.016*ramp(t,.05,.095):.162)*arc
       const clear=ledge?pulse(t,.653,.714,.787,.875):pass?pulse(t,.389,.518,.58,.77):pulse(t,.39,.528,.67,.858)
       end.x+=s*clear*(ledge?(i?.013:.046):pass?.166:.196)
       end.z-=clear*(pass?.081:ledge?(i?.011:.099):.046)
     }
     const free=ramp(f.release,.02,1)
     if(f.release){
       // A direct blend of overhead arm rotations to the falling clip
       // can wrap around the shoulder. Follow one arc in hand space.
       end.lerp(point.set(from.x+s*.302,from.y-.278,from.z+.038),free)
       end.z-=.107*sin(PI*f.release)
       end.x+=s*.063*sin(PI*f.release)
       end.y+=.026*pulse(f.release,0,.21,.32,.65)
     }
     pole.set(.604*s,-.46,-1.04)
     ref.subVectors(src[side+'Elbow'],src[side+'Shoulder']).multiplyScalar(3.73)
     pole.lerp(ref,.394).lerp(point.set(.22*s,-.417,-1),load)
     pole.x+=s*.379*(pass?cross:fold)
     solve(arm,elbow,wrist,f.release?1:k,-1.12*hang*(1-free),(-1.39*plant-.779*hang-.128*(ledge?pulse(t,.04,.132,.23,.257):0))*(1-free))
     q.setFromEuler(angle.set(-.242+1.032*swing-.6*impact,-s*.12,0,'YXZ'))
     rotation.setFromEuler(angle.set(-PI/2,0,s*PI/2,'ZXY'))
     rotation.premultiply(vRoll.setFromAxisAngle(axis,-.17))
     w[wrist].slerp(q.slerp(rotation,plant*(1-free)),f.release?1:k)
     if(f.release)w[wrist].slerp(w[elbow],ramp(f.release,.37,.956))

     // Keep the shoe on the near side of the wall until its entire sole
     // has cleared the edge. The trailing sole must also clear the far
     // face before descent begins.
     from.copy(root);addJoint(from,thigh)
     const home=i?-.196:-.155
     let ax=.087*s,ay=ground,az=start+home,pitch=0,spread=0,up=0
     if(ledge){
       const take=ramp(t,i?.135:.11,i?.304:.27)
       const brace=pulse(t,.105,.275,.365,.512)
       const lift=ramp(t,i?.36:.343,i?.571:.537)
       const step=ramp(t,i?.565:.483,i?.812:.632)
       const forward=ramp(t,i?.791:.588,i?.947:.70)
       const swing=.016*sin(clock*2.43)
       ax+=s*((i?.015:.043)*brace+(i?.012:-.009)*pulse(t,.395,.539,.656,.773))
       pitch=(i?.483+swing:-.72)*brace
       const hung=i?-1.495:-1.361
       ay=mix(ground,max(ground+.093,hung),take)
       ay=mix(ay,i?-.567:-.507,lift)
       ay=mix(ay,i?.189:.129,step)
       ay=mix(ay,ankle,ramp(t,i?.858:.638,i?.959:.677))
       az=mix(az,i?-.369+swing:-.190,take)
       az=mix(az,i?-.266:-.403,ramp(t,.357,.551))
       az=mix(az,finish+home,forward)
       spread=pulse(t,.363,.506,i?.646:.591,i?.89:.803)
       up=pulse(t,.38,.593,.791,.938)
     }else if(pass){
       const rise=ramp(t,i?.142:.101,i?.421:.366)
       const forward=ramp(t,i?.344:.287,i?.778:.738)
       const descend=ramp(t,i?.697:.668,i?.921:.879)
       ax+=.177*src.root.x+.028*s*cross
       ay=mix(ground,i?.262:.267,rise)
       ay=mix(ay,ankle-drop,descend)
       az=mix(start+home,-.442,ramp(t,0,.238))
       az=mix(az,finish+home,forward)
       pitch=.514*pulse(t,.106,.279,.468,.669)+.196*pulse(t,.684,.774,.802,.885)
       spread=pulse(t,.08,.249,.655,.884)
       up=.92*pulse(t,.143,.278,.537,.725)
     }else{
       const lift=ramp(t,i?.171:.091,i?.696:.469)
       const forward=ramp(t,i?.613:.409,i?.90:.69)
       ay=mix(ground,.165,lift)
       ay=mix(ay,ankle,ramp(t,i?.769:.588,i?.936:.744))
       az=mix(start+home,i?-.331:-.438,ramp(t,0,.231))
       az=mix(az,finish+home,forward)
       ax+=s*.011*pulse(t,.16,.322,i?.612:.385,i?.894:.561)
       spread=pulse(t,.043,.192,i?.575:.337,i?.838:.533)
       up=pulse(t,.127,.377,.643,.808)
     }
     if(ledge){
       if(!i)ay-=.084*pulse(t,.521,.593,.61,.64)
       az-=i?.179*pulse(t,.43,.564,.731,.817):.084*pulse(t,.384,.524,.58,.629)
     }else{
       ay-=pass?.099*pulse(t,.126,.303,.319,.388):.094*pulse(t,.138,.38,.414,.49)
       az-=pass?.161*pulse(t,.105,.215,.291,.391):.142*pulse(t,.09,.271,.419,.584)
     }
     const through=pass?ramp(f.travel,0,.031):0
     if(through){
       // The extra forward stride cannot drag both shoes. The right
       // supports the first half, then follows through after toe-off.
       const step=i?ramp(t,.925,1):ramp(t,.876,.963)
       const swing=sin(PI*step)
       az+=step*(f.strideEnd+(i?.094:-.028)*through)
       ay+=(i?.083:.042)*swing*through
       pitch+=.18*swing*through
     }
     end.set(edge.x+ax,edge.y+ay,edge.z+az)
     const bend=ref.subVectors(src[side+'Knee'],src.root)
     const lateral=clamp(.034+abs(bend.x)*.238,.054,.103)
     pole.set(lateral*s,end.z-from.z,from.y-end.y)
     pole.lerp(point.set(.195*s,.04,1),load)
     const legWeight=mix(k,1,through)
     solve(thigh,shin,shoe,legWeight,-.745*up,.94*up+.353*spread)
     set(shoe,pitch,0,0,legWeight)
     set(toe,pitch,0,0,legWeight)
     // A clip blend interpolates angles, which can arc the shoe below
     // its support plane. Preserve the existing bend on that last step.
     if(k<1){
       pole.copy(bones[shin].position).applyQuaternion(w[thigh])
       end.copy(from).add(pole)
       addJoint(end,shoe)
       let low=Infinity
       for(const p of sole)low=min(low,v.copy(p).applyQuaternion(w[shoe]).y)
       const floor=edge.y-(t<.5?height:drop)
       if(end.y+low<floor-.0001){
         end.y=floor-low
         solve(thigh,shin,shoe,1,0,0)
       }
     }
   }
 }
}

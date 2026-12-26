// SPDX-License-Identifier: MIT
// Resolve the climb in the measured lip frame. The collision capsule and
// contact validation remain authoritative in traversal.ts. All offsets are m.
import {Vector3,Quaternion,Euler,type Bone} from 'three'
import {makeParkour} from './parkour'
import {clamp,local,off,type P} from './ground'
import {overTime,transferStart,transferEnd,type Traverse} from './traversal'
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
 handline?:Traverse['handline'];tuck?:Traverse['tuck'];rise?:number;lead?:number
 fall?:boolean;over?:boolean;airStart?:boolean;run:boolean;travel:number;release:number;strideEnd:number
}
export function contactFrame(a:Person):ContactFrame|undefined{
 const t=a.climb
 if(!t)return
 const point=(v:P)=>{
   const p=local(a,a.yaw,v)
   return V(p.x,v.y-a.y,p.z)
 }
 // Keep shoe targets in the physical cap frame. Replace only the
 // palms when a top tube is angled or recessed between taller posts.
 const handline=t.handline
 const grips=t.grips.map(p=>{
   if(!handline)return point(p)
   const x=local(t.edge,t.angle,p).x
   return point({...off(t.edge,t.angle,x,handline.forward+x*handline.slope),y:t.edge.y+handline.up+handline.grade*x})
 })
 return {kind:t.kind,phase:t.phase,grips,handline,tuck:t.tuck,lead:t.lead,height:t.edge.y-t.from.y,
   rise:t.edge.y-(t.takeoffY??t.from.y),
   fall:!!t.landing,over:t.over,airStart:t.airStart,run:t.run,travel:t.travel,strideEnd:t.strideEnd,release:t.release,edge:point(t.edge),start:-t.front,end:t.length-t.front,drop:t.edge.y-t.to.y}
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
 const apply=(root:Vector3,f:ContactFrame,t:number,clock:number)=>{
   const {edge,height,start,end:finish,drop}=f
   const ledge=f.kind==='ledge',pass=f.kind==='vault'
   if(f.release)t=.32
   const src=reference(f.kind,t,clock,f.run)
   const k=pulse(t,0,.084,f.fall?.556:.906,1)*(1-ramp(f.release,0,1))
   // A jumper's approach begins in the air. The old support plane is
   // still the take-off floor, not the height where the grip was found.
   const startY=.814-height,ground=ankle-(f.rise??height)
   const mantle=ledge&&!f.over
   const support=mantle?pulse(t,.476,.628,.682,.801):0
   const contact=ledge?pulse(t,f.airStart?0:.014,f.airStart?.212:.268,.66,.812):pass?pulse(t,0,.178,.304,.511):pulse(t,0,.184,.388,.605)
   const hang=ledge?pulse(t,.12,.283,.397,.57):0
   const load=ledge?pulse(t,.126,.276,.35,.532):0
   const cross=pass?pulse(t,.174,.41,.642,.86):0
   const fold=ledge?pulse(t,.405,.626,.75,.958):pass?pulse(t,.01,.291,.545,.796):pulse(t,.03,.342,.532,.848)
   const impact=pass&&!f.fall?pulse(t,.762,.918,.93,1):0
   const actualLean=Math.atan2(src.chest.z-src.root.z,src.chest.y-src.root.y)
   let lean=.316*load+(ledge?.20*pulse(t,.546,.608,.683,.815):.025*fold)+mix(fold*(pass?1.36:1.114)+.107*hang+.352*impact+.039,clamp(actualLean,-.17,1.65),.314)
   let twist=.057*fold+.453*(src.rightShoulder.z-src.leftShoulder.z)
   let roll=-.46*(src.chest.x-src.root.x)
   let z:number,y:number
   if(ledge){
     // Hang under the lip until a second input. The hands own the first
     // half of the pull. Shift weight onto the lead shoe before rising.
     z=mix(start-.074,-.317,ramp(t,.035,.27))+.16*ramp(t,.481,.688)
     z=mix(z,finish-.076,ramp(t,.665,.965))
     y=mix(startY,-.719,ramp(t,f.airStart?.024:.066,.287))
     if(!f.airStart)y-=.053*pulse(t,0,.063,.081,.19)
     y+=.004*sin(clock*2.81)*hang+.878*ramp(t,.32,.604)-.077*load
     z-=.078*load+.033*f.release+.151*pulse(t,.346,.478,.584,.728)
     y=mix(y,.814,ramp(t,.591,.96))+.049*pulse(t,.568,.65,.69,.80)
     if(mantle){
       // Rotate the pelvis over the loaded knee. Derive the arc from
       // the receiving skeleton instead of compressing a shin to zero.
       const weight=pulse(t,.452,.638,.792,.954)
       const angle=.99*(1-ramp(t,.589,.807))-.15*ramp(t,.765,.843)
       const femur=bones.leftLowerLeg.position.length()
       const clear=pulse(t,.476,.574,.593,.642)
       y=mix(y,.088+femur*cos(angle),weight)+.041*clear+.019*pulse(t,.55,.578,.593,.616)
       z=mix(z,.103-femur*sin(angle),weight)-.088*clear
       lean=mix(lean,1.43-.65*ramp(t,.62,.784),pulse(t,.481,.594,.778,.867))
       roll+=.097*support
     }
   }else if(pass){
     z=mix(start-.074,-.284,ramp(t,.012,.196))
     z=mix(z,finish-.076,ramp(t,.24,.881))
     const launch=f.airStart?0:.116*pulse(t,.004,.079,.091,.19)
     const ready=f.airStart?0:mix(.116,.062,ramp(height,1.18,1.54))
     y=mix(startY,-.075,ramp(t,ready,f.airStart?.106:.214))+.614*ramp(t,.131,.503)-launch
     y+=.107*(src.root.y-.22)*fold
     y+=.034*pulse(t,.324,.535,.536,.672)
     z+=f.travel-.132*pulse(t,.039,.192,.285,.436)
     if(f.fall){
       // Release into a tucked split stride. Feet and pelvis follow the
       // airborne root, not an invisible level landing on the cap.
       const u=ramp(t,.452,.813)
       z=mix(z,-edge.z-.066,u)
       y=mix(y,-edge.y+.561,u)
     }else y=mix(y,.814-drop,ramp(t,.573,.938))-.156*impact
   }else{
     z=mix(start-.074,-.331,ramp(t,0,.166))+.165*ramp(t,.261,.497)
     z=mix(z,finish-.076,ramp(t,.476,.932))-.128*pulse(t,.042,.166,.376,.589)
     y=mix(startY,-.073,ramp(t,0,.13))+.295*ramp(t,.13,.463)
     y=mix(y,.814,ramp(t,.30,.899))
   }
   // Keep low kerbs and planters in the feet. The first foot steps on
   // a wide top, or clears the far lip of a narrow bed before landing.
   const step=ledge||f.fall||f.airStart?0:1-ramp(height,.57,.77)
   const drive=pulse(t,.05,.285,.37,.705)-.81*pulse(t,.422,.716,.783,.984)
   const push=pulse(t,.018,.142,.168,.333)
   const settle=pass?pulse(t,.715,.802,.826,.981):pulse(t,.69,.805,.84,.985)
   const run=f.run?1:0
   const swingStep=(f.lead?-drive:drive)*(pass?.84+.16*run:.72)
   const crossStep=pass?ramp(t,.179,.86):ramp(t,.298,.884)
   const ready=min(-.279,start-.074)
   const approach=mix(ready,-.302,ramp(t,.018,.309))
   if(step){
     const goalZ=mix(approach,finish-.088,crossStep)+f.travel
     // Compress on the takeoff foot, drive through the lead knee, then
     // absorb the landing. All distances use the lip as the origin so a
     // collision sweep raising the root does not drag the trailing shoe.
     const vaultRise=.291+.44*(height-.38)+run*.048
     const vaultY=.786-height+vaultRise*pulse(t,.136,.512,.515,.801)+(height-drop)*ramp(t,.48,.798)
     const stepY=.789-height*(1-ramp(t,.358,.752))-.051*pulse(t,.199,.339,.393,.545)
     y=mix(y,(pass?vaultY:stepY)-.064*push-(pass?.121:.034)*settle+.019*ramp(t,.823,.991),step)
     z=mix(z,goalZ,step)
     lean=mix(lean,.066+.215*push+(pass?.135+.087*run:.253)*pulse(t,.15,.353,.475,.77)+.143*settle,step)
     twist=mix(twist,.169*swingStep,step)
     roll=mix(roll,.048*swingStep,step)
   }
   if(f.handline){
     // The torso follows some of the reach. Keep the hips away from the
     // near plinth, and regain full height before the knees pass the tips.
     const support=ledge?pulse(t,.105,.282,.412,.609):pulse(t,.057,.177,.266,.463)
     y+=support*f.handline.up*.62
     z+=support*f.handline.forward*.35
     lean+=.07*support
     roll+=.44*Math.atan(f.handline.grade)*support
   }
   const sideShift=mix(src.root.x*.55,(f.lead?.033:-.033)*drive,step)-.027*support+.032*pulse(t,.605,.734,.786,.921)*(mantle?1:0)
   root.lerp(point.set(edge.x+sideShift*k,edge.y+y,edge.z+z),k)
   set('hips',mix(.46*fold+.25*load,.085*push,step),-twist*.4-.069*load,-.055*cross*(1-step)-.043*load,k)
   set('spine',lean*.86+.129*support,twist*.6,roll*.5,k)
   set('chest',lean*.94+.051*support,twist,roll,k)
   set('upperChest',lean,twist,roll,k)
   set('neck',lean*.71-.255*hang,twist*.76,roll*.78,k)
   set('head',lean*.428-.56*hang,twist*.34,roll*.44,k)
   top.copy(root)
   for(const n of ['spine','chest','upperChest'])addJoint(top,n)

   for(const limb of sides){
     const {s:side,sign:s,i,clav,arm,elbow,wrist,thigh,shin,ankle:shoe,toe}=limb
     // Free the lead arm first, while the far arm remains a strut.
     // The front knee can now pass the lip without crossing a forearm.
     const plant=mantle?pulse(t,f.airStart?0:.014,f.airStart?.212:.268,i?.648:.527,i?.766:.652):contact
     set(clav,lean*.28,twist-.118*s*plant*(1-step),s*(.248*hang+.416*load-.11*fold*(1-step)),k)
     from.copy(top);addJoint(from,clav);addJoint(from,arm)
     // A palm bears on the horizontal face. Roll about the outstretched
     // hand, so the index finger points forward and the thumb stays inside.
     const swing=pass?pulse(t,.326,.549,.738,.942):fold
     end.set(from.x+s*(.08+.144*swing),from.y-.418+.175*swing,
       from.z+.032-.257*swing+.12*impact)
     ref.subVectors(src[side+'Wrist'],src[side+'Shoulder']).multiplyScalar(.85).add(from)
     end.lerp(ref,(pass?.72:.433)*pulse(t,ledge?.624:.25,ledge?.808:.54,.818,.994))
     const brace=ledge?pulse(t,.305,.491,.661,.736):0
     const grip=f.grips[i],arc=4*plant*(1-plant)
     const pad=mantle?.035:.05
     const inset=i&&mantle?.055*support:0
     end.lerp(point.set(grip.x+.035*s,grip.y+pad+(f.handline?.grade??0)*s*.035,grip.z-.0804+.026*brace+inset),plant)
     if(ledge&&t<.272){
       end.x+=.123*arc*s
       end.y+=.172*arc
       end.z+=.083*arc-.159*pulse(t,.067,.166,.236,.276)
     }else{
       end.z-=.087*arc
       if(pass&&t<.18)end.y+=.06*pulse(t,.074,.124,.141,.169)
       end.y+=(t<.25?.104+.016*ramp(t,.05,.095):.162)*arc
       const clear=ledge?pulse(t,.653,.714,.787,.875):pass?pulse(t,.389,.518,.58,.77):pulse(t,.39,.528,.67,.858)
       end.x+=s*clear*(ledge?(i?.013:.046):pass?.166:.196)
       if(mantle){
         const reach=i?pulse(t,.646,.757,.8,.915):pulse(t,.52,.64,.738,.89)
         end.lerp(point.set(from.x+.121*s,from.y-.266,from.z+.093),reach)
       }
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
     if(step){
       const swing=s*swingStep
       const bend=abs(swing)+run*.32
       end.lerp(point.set(from.x+s*(.074+.026*bend),from.y-.413+.174*bend,
         from.z+.046-.266*swing+.063*settle),step)
       pole.lerp(point.set(.263*s,-.48,-1),step)
     }
     solve(arm,elbow,wrist,f.release?1:k,-1.12*hang*(1-free),(-1.39*plant-.779*hang-.128*(ledge?pulse(t,.04,.132,.23,.257):0))*(1-free)*(1-step))
     q.setFromEuler(angle.set(-.242+1.032*swing-.6*impact,-s*.12,0,'YXZ'))
     rotation.setFromEuler(angle.set(-PI/2,0,s*PI/2,'ZXY'))
     rotation.premultiply(vRoll.setFromAxisAngle(axis,-.17))
     if(mantle)rotation.premultiply(vRoll.setFromAxisAngle(axis,.202*plant))
     if(ledge){
       // Keep the free wrist in line with the forearm while reaching
       // and during the return. Do not let it dangle as the elbow rises.
       const freeArm=1-ramp(t,.105,.257)
       q.slerp(w[elbow],max(freeArm,fold,.86*ramp(t,.541,.667))*.89)
     }
     q.slerp(rotation,plant*(1-free))
     if(step)q.slerp(w[elbow],step)
     w[wrist].slerp(q,f.release?1:k)
     if(f.release)w[wrist].slerp(w[elbow],ramp(f.release,.37,.956))

     // Keep the shoe on the near side of the wall until its entire sole
     // has cleared the edge. The trailing sole must also clear the far
     // face before descent begins.
     from.copy(root);addJoint(from,thigh)
     const home=i?-.196:-.155
     let ax=.087*s,ay=ground,az=start+home,pitch=0,spread=0,up=0
     if(ledge){
       const take=ramp(t,f.airStart?.024:i?.135:.11,i?.304:.27)
       const brace=pulse(t,.105,.275,.365,.512)
       const lift=ramp(t,i?.36:.343,i?.571:.537)
       const step=ramp(t,i?.565:.483,i?.812:.632)
       const forward=ramp(t,i?.791:.588,i?.947:.70)
       const swing=.016*sin(clock*2.43)
       ax+=s*((i?.015:.043)*brace+(i?.012:-.009)*pulse(t,.395,.539,.656,.773))
       pitch=(i?.483+swing:-.72)*brace
       const hung=i?-1.495:-1.361
       ay=mix(f.airStart?ankle-height+(i?.147:.224):ground,max(ground+.093,hung),take)
       if(mantle){
         az=mix(az,i?-.367+swing:-.185,take)
         const plantKnee=pulse(t,.41,.624,.811,.885)
         if(!i){
           // The knee receives the load first. The shin lies almost
           // horizontally across the edge and the boot hangs outside.
           // Only retrieve this foot after the opposite sole has landed.
           const shinAngle=mix(.38,1.345,ramp(t,.475,.609))
           const d=bones[shoe].position.length()
           const footY=.086-d*cos(shinAngle)
           const footZ=.103-d*sin(shinAngle)
           const retrieve=ramp(t,.827,.957)
           ay=mix(ay,footY,ramp(t,.421,.62))
           ay=mix(ay,.188,ramp(t,.802,.885))
           ay=mix(ay,ankle,ramp(t,.884,.957))
           az=mix(az,footZ,ramp(t,.388,.596))-.106*pulse(t,.431,.551,.59,.642)
           az=mix(az,finish+home,retrieve)
           pitch=mix(pitch,1.54,plantKnee)
           ax-=.024*plantKnee
         }else{
           // The inside of the other shoe presses the face, then clears
           // the lip toes first. There is never a second imaginary ledge.
           const swing=ramp(t,.624,.783)
           ay=mix(ay,mix(y-.688,.151,swing),ramp(t,.423,.575))
           ay=mix(ay,ankle,ramp(t,.791,.829))
           az=mix(az,-.202,ramp(t,.365,.517))-.182*pulse(t,.596,.675,.7,.765)
           az=mix(az,finish+home,ramp(t,.747,.831))
           pitch=.41*brace+.18*pulse(t,.4,.544,.679,.77)-.14*pulse(t,.723,.771,.782,.829)
         }
       }else{
         ay=mix(ay,i?-.567:-.507,lift)
         ay=mix(ay,i?.189:.129,step)
         ay=mix(ay,ankle,ramp(t,i?.858:.638,i?.959:.677))
         az=mix(az,i?-.369+swing:-.190,take)
         az=mix(az,i?-.266:-.403,ramp(t,.357,.551))
         az=mix(az,finish+home,forward)
       }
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
       if(f.fall){
         const free=ramp(t,.457,.816)
         ay=mix(ay,-edge.y+(i?.227:.234),free)
         az=mix(az,-edge.z+(i?-.261:.068),free)
       }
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
       if(!mantle){
         if(!i)ay-=.084*pulse(t,.521,.593,.61,.64)
         az-=i?.179*pulse(t,.43,.564,.731,.817):.084*pulse(t,.384,.524,.58,.629)
       }
     }else{
       ay-=pass?.099*pulse(t,.126,.303,.319,.388):.094*pulse(t,.138,.38,.414,.49)
       az-=pass?.161*pulse(t,.105,.215,.291,.391):.142*pulse(t,.09,.271,.419,.584)
     }
     if(pass&&!f.airStart){
       const prepare=1-ramp(t,.119,.226)
       const long=ramp(-start,.49,.99)
       const gather=ramp(t,i?.008:.055,i?.116:.181)
       const rest=i?-.076:-.14
       const toeOff=pulse(t,i?.116:.09,i?.184:.154,i?.194:.161,i?.255:.238)
       const planted=mix(start+rest,-.465+rest,gather*long)
       const tip=.354*toeOff
       az=mix(az,planted+.035*toeOff,prepare)
       ay=mix(ay,ground+.047*toeOff+.062*long*sin(PI*gather),prepare)
       pitch=mix(pitch,tip,prepare)
     }
     const trail=f.lead?1-i:i
     if(step){
       // Alternate the supporting foot on successive risers. Delay the trailing toe
       // until it has cleared the front edge. On a step the lead foot
       // stays planted on the top from touchdown to weight transfer.
       const lift=pass?(trail?ramp(t,.272,.498):ramp(t,.086,.288)):(trail?ramp(t,.41,.665):ramp(t,.047,.272))
       const land=pass?(trail?ramp(t,.725,.903):ramp(t,.622,.761)):(trail?ramp(t,.686,.854):ramp(t,.282,.412))
       const move=pass?(trail?ramp(t,.402,.842):ramp(t,.205,.718)):(trail?ramp(t,.583,.847):ramp(t,.211,.418))
       const swing=lift*(1-land)
       const rest=i?-.076:-.14
       // At a short approach, pivot around the ball of the rear shoe
       // instead of sliding the ankle up to the planter. On a long
       // approach take an extra short gathering step before pushing off.
       const long=ramp(-start,.484,.845)
       const close=ramp(t,.017,trail?.192:.287)
       const brace=mix(start+rest,-.443,long*close)
       const toeOff=trail?(pass?pulse(t,.157,.313,.322,.508):pulse(t,.314,.434,.47,.654)):0
       const rear=mix(brace,-.347,trail?lift:ramp(t,.076,.278))+.037*toeOff
       const targetZ=finish+rest
       const pitchStep=(trail?.37:.14)*swing+.43*toeOff-.105*pulse(t,trail?.771:.55,trail?.832:.637,trail?.848:.667,trail?.918:.762)
       const transfer=trail?.060*toeOff+.058*long*sin(PI*close):0
       const arc=pass?(trail?.04*pulse(t,.412,.57,.573,.685)-.039*ramp(t,.598,.718):
         .047*pulse(t,.253,.392,.407,.569)-.035*ramp(t,.446,.608)):0
       const heightStep=mix(mix(ground+transfer,ankle+(trail?.113:.093)+(pass?.026:0)+arc,lift),ankle-drop,land)
       ay=mix(ay,heightStep,step)
       az=mix(az,mix(rear,targetZ,move),step)
       ax=mix(ax,s*(.081+.013*swing),step)
       pitch=mix(pitch,pitchStep,step)
       up=mix(up,swing,step)
       spread=mix(spread,0,step)
     }
     const through=pass||step?ramp(f.travel,0,.031):0
     if(through){
       // Let the trailing shoe support the first half and then follow
       // through after toe-off instead of sliding both feet.
       const transfer=trail?ramp(t,.925-.027*step,1):ramp(t,.876,.963)
       const swing=sin(PI*transfer)
       az+=transfer*(f.strideEnd+(i?.094:-.028)*through*(1-step))
       ay+=(trail?.083-.042*step:.042)*swing*through
       pitch+=.18*swing*through
     }
     end.set(edge.x+ax,edge.y+ay,edge.z+az)
     const bend=ref.subVectors(src[side+'Knee'],src.root)
     const lateral=clamp(.034+abs(bend.x)*.238,.054,.103)
     pole.set(lateral*s,end.z-from.z,from.y-end.y)
     pole.lerp(point.set(.195*s,.04,1),load)
     if(mantle&&!i){
       pole.lerp(point.set(edge.x+.061,edge.y+.086,edge.z+.103).sub(from),
         pulse(t,.51,.625,.801,.868))
     }
     // Do not blend planted shoes back to the free clip in the last
     // three frames. Its ankle offsets differ from the stride's stance.
     const planted=step*ramp(t,.831,.901)
     const legWeight=mix(k,1,max(planted,through))
     solve(thigh,shin,shoe,legWeight,-.745*up,.94*up+.353*spread)
     set(shoe,pitch,s*.054*planted,0,legWeight)
     set(toe,pitch,s*.054*planted,0,legWeight)
     // A clip blend interpolates angles, which can arc the shoe below
     // its support plane. Preserve the existing bend on that last step.
     if(k<1&&!(f.fall&&t>.5)){
       pole.copy(bones[shin].position).applyQuaternion(w[thigh])
       end.copy(from).add(pole)
       addJoint(end,shoe)
       let low=Infinity
       for(const p of sole)low=min(low,v.copy(p).applyQuaternion(w[shoe]).y)
       const floor=edge.y-(t<.5?(f.rise??height):drop)
       if(end.y+low<floor-.0001){
         end.y=floor-low
         solve(thigh,shin,shoe,1,0,0)
       }
     }
   }
 }
 const transferHip=V()
 const transferFeet=sides.map(()=>({pull:V(),cross:V()}))
 function endpoint(root:Vector3,i:number,p:Vector3){
   const {thigh,shin,ankle}=sides[i]
   p.copy(root);addJoint(p,thigh);addJoint(p,shin);addJoint(p,ankle)
 }
 const transferPose=Object.keys(w).filter(n=>!n.endsWith('Fold')).map(n=>({q:w[n],save:Q()}))
 return (root:Vector3,f:ContactFrame,t:number,clock:number)=>{
   if(!f.over)return apply(root,f,t,clock)
   const blend=ramp(t,transferStart,transferEnd)
   if(blend<1){
     apply(root,{...f,fall:false,end:.315},t,clock)
     if(!blend)return
     transferHip.copy(root)
     for(const {i} of sides)endpoint(root,i,transferFeet[i].pull)
     for(const j of transferPose)j.save.copy(j.q)
   }
   // Both takes use exactly the same two measured palms. Only blend
   // during the supported portion, with neither shoe on a false shelf.
   apply(root,{...f,kind:'vault',height:1.08,start:-.41,airStart:false},overTime(t),clock)
   if(blend<1){
     for(const {i} of sides)endpoint(root,i,transferFeet[i].cross)
     root.lerp(transferHip,1-blend)
     for(const j of transferPose)j.q.slerp(j.save,1-blend)
     // Blending the two thigh rotations directly can choose a different
     // arc on either side of 180 degrees in a deep bend. Interpolate
     // ankles in the lip frame, then reconstruct the knee with one pole.
     for(const {i,sign,thigh,shin,ankle} of sides){
       const {pull,cross}=transferFeet[i]
       end.lerpVectors(pull,cross,blend)
       from.copy(root);addJoint(from,thigh)
       pole.set(.072*sign,end.z-from.z,from.y-end.y)
       solve(thigh,shin,ankle,1,-.76,.96)
     }
   }
 }
}

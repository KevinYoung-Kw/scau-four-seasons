// SPDX-License-Identifier: MIT
// Regions measured on the parked meshes, in mm (x right, y up, z rear).
// Select complete connected shells, never individual vertices. A lamp and
// its reflector can span several materials. They leave as one assembly.
// The two strength estimates are support displacement (m) and inertial
// release (smoothed change of velocity in m/s), NOT test data.
import {selector} from './mounts.mjs'
import {coneSeam,tipSeam} from './nose.mjs'
const {abs}=Math

// Headlamp, rear lens and outer stalk heights differ even for similar bikes.
const bikes={
  b110s:   [782,-448, 593,692, 1201,.128],
  e125s:   [602,-709, 605,844, 1133,.144],
  delivery:[826,-589, 540,887, 1212,.118],
  nqi:     [784,-795, 699,822, 1178,.139],
  uqi:     [916,-719, 720,743, 1082,.115],
  moped:   [646,-661, 627,645,    0,.102]
}
const touring={
  // lamp Y / Z, stop lamp Y / Z, mirror X, sill and lamp bracket rating
  wagon:   [693,-2310,838,2384,1035,.282],
  fastback:[538,-2290,750,2361,1002,.239],
  hatch:   [567,-2197,778,2276,994,.202],
  sedan:   [560,-2376,735,2447,1010,.251],
  so7:     [612,-2320,751,2390,1075,.304],
  cove:    [712,-2315,824,2380,1075,.327]
}
export function fittings(id,p){
  const list=(p.attachments??[]).map(rule=>({...rule,test:selector(rule)}))
  function add(key,material,kg,stroke,shock,paired,test){
    list.push({key,material,kg,stroke,shock,paired,test})
  }
  // Keep glazing separate from steel and one pane separate from the
  // next. Laminated glass keeps its interlayer after the faces fracture.
  if(id==='su7'){
    const glass=a=>a.mat.startsWith('su7-glass_dark')
    add('windscreen','laminate',12.9,.069,19.4,false,a=>glass(a)&&a.z<0&&a.w>1220)
    add('backlight','glass',6.45,.145,41,false,a=>glass(a)&&a.z>1090&&a.w>920)
    add('canopy','laminate',16.1,.239,46,false,a=>glass(a)&&a.y>1320&&a.w>1150)
    add('front-glass','glass',3.85,.087,36,true,a=>glass(a)&&a.x>500&&a.z<330&&a.h>170)
    add('quarter-glass','glass',.83,.114,37,true,a=>glass(a)&&a.x>540&&a.z>1140)
    add('rear-glass','glass',3.24,.109,39,true,a=>glass(a)&&a.x>500&&a.z>330&&a.h>160)
  }else if(touring[id]||id==='coach'||id==='courier'||id==='s76zijing'){
    const bus=id==='coach'
    add('windscreen','laminate',bus?27:p.kind==='trike'?6.2:11.3,
      bus?.146:.081,bus?20.5:18.8,false,a=>a.name==='glassFront'&&a.z< -200)
    if(!bus)add('backlight','glass',5.3,.138,39,false,a=>a.name==='glassSide'&&a.w>915&&a.z>500)
    add('side-glass','glass',bus?1.8:2.4,.112,37,true,
      a=>a.name==='glassSide'&&a.x>500&&a.z<1100&&a.h>143)
    add('quarter-glass','glass',.92,.094,39,true,a=>a.name==='glassSide'&&a.x>500&&a.z>=1100)
    if(bus)add('lower-glass','glass',2.72,.203,32,true,a=>a.name.startsWith('glassDoor')&&a.y<1420)
  }
  if(bikes[id]){
    const [hy,hz,ry,rz,my,strength]=bikes[id]
    if(my)add('mirror','mirror',.26,.23,10.8,true,
      ({x,y,z,h})=>x>170&&y>my-126&&z<0&&h<260)
    add('optic','lamp',.43,strength,11,false,({x,y,z,w,h,d,name})=>
      name==='VehicleHeadlamp'||abs(y-hy)<112&&abs(z-hz)<99&&x<(id==='e125s'?205:128)&&w<410&&h<257&&d<221&&abs(y-hy)<(id==='b110s'?74:112))
    if(id==='moped')add('lever','steel',.083,.169,11.2,true,a=>a.x>175&&a.y>984&&a.z<0)
    if(id==='delivery'){
      add('phone','trim',.32,.14,6.5,false,({x,y,z,d})=>x<190&&y>1075&&z<0&&d<158)
    }
    add('stop','lamp',.23,.098,16,false,({y,z,w,h,d,name})=>
      name==='VehicleStop'||abs(y-ry)<83&&abs(z-rz)<77&&w<410&&d<171&&h<139)
    add('mudguard','trim',.49,.186,13.5,false,({name,y,z,w,h,d})=>
      name==='Steering'&&y<535&&y>278&&z< -410&&w>91&&h<190&&d>129)
  }
  if(id==='scooter'||id==='e2-plus'){
    const large=id==='scooter'
    const y=large?1212:1090,s=large?580:511
    add('grip','rubber',.108,large?.265:.218,12.9,true,
      a=>a.x>(large?104:66)&&abs(a.y-y)<68&&a.h<120)
    add('console','lamp',.196,large?.175:.139,9.25,false,
      a=>a.x<65&&a.y>y-68&&a.w<145&&a.h<128)
    add('rear-light','lamp',.046,.065,14.5,false,a=>a.z>s-48&&a.y>125&&a.d<130)
    add('guard','trim',.16,.115,19.5,false,a=>a.z>s-179&&a.h<160&&a.d>138)
  }
  if(['blue','yellow','cycle'].includes(id)){
    const [y,z,dy,dz]=({blue:[548,-550,101,160],yellow:[739,-470,93,137],cycle:[826,-598,116,168]})[id]
    add('basket',id==='cycle'?'steel':'trim',id==='cycle'?.82:1.52,id==='cycle'?.079:.109,7.2,false,
      a=>a.name==='Steering'&&abs(a.y-y)<dy&&abs(a.z-z)<dz&&a.h<288&&a.w<410)
    add('lever','steel',.082,.18,10,true,a=>a.x>152&&a.y>845&&a.h<131&&a.z<0)
    add('instrument','lamp',.1,.147,9.1,false,a=>a.x<78&&a.y>930&&a.w<180&&a.z<0)
    add('carrier','steel',1.3,.21,19,false,a=>a.z>315&&a.y>454&&a.h<114&&a.d>121)
  }
  if(id==='cart'){
    add('sleeve','rubber',.21,.062,7.8,false,a=>a.y>865)
    add('basket','steel',3.17,.102,10.8,false,a=>a.y>518&&a.y<798&&a.h<285)
  }
  if(id==='tractor'){
    add('lamp','lamp',.83,.174,13.4,true,a=>a.y>866&&a.y<1061&&a.z< -1177&&a.x>61&&a.h<200)
    add('grille','steel',3.68,.293,18,false,a=>a.y>582&&a.y<1060&&a.z< -1085&&a.w<610&&a.d<244)
    add('mirror','mirror',.75,.205,13.7,true,a=>a.x>503&&a.y>1425&&a.z<215&&a.h<420)
    add('beacon','lamp',.43,.41,16,false,a=>a.y>2150&&a.z>960&&a.w<180&&a.d<180)
  }
  if(id==='tricycle'){
    add('round-light','lamp',.8,.143,11,false,a=>a.z< -1260&&a.y>640&&a.x<133&&a.h<260)
    add('mirror','mirror',.245,.207,10.6,true,a=>a.x>250&&a.y>1130&&a.z< -780)
  }
  if(id==='courier'){
    add('lamp','lamp',.68,.146,10.2,true,a=>a.x>114&&a.z< -1257&&a.y>721&&a.y<987&&a.h<260)
    add('mirror','mirror',.378,.183,11,true,a=>a.x>499&&a.y>1264&&a.z< -850&&a.d<260)
    add('chin','trim',1.3,.233,15.2,false,a=>a.z< -1190&&a.y<716&&a.w>265&&a.d<373)
  }
  if(id==='formula'){
    add('mirror','carbon',.436,.32,22,true,
      a=>a.x>366&&a.y>649&&a.z< -397&&a.z> -810&&a.w<290)
    add('winglet','carbon',.43,.168,34,true,
      a=>a.x>536&&a.z>1895&&a.y>450&&a.w<140)
    add('stalk','carbon',.167,.45,32,true,a=>a.x>430&&a.y>585&&a.z< -414&&a.w<420&&a.d<411)
  }
  if(id==='su7'){
    add('mirror','mirror',1.2,.188,21.4,true,
      a=>a.x>843&&a.y>881&&a.z> -847&&a.z< -358&&a.d<360&&a.w<311)
    add('lens','lamp',2.47,.246,18.9,true,
      a=>a.x>492&&a.x<923&&a.y>527&&a.y<845&&a.z< -1870&&a.w<490&&a.h<294&&a.d<585&&
        !a.mat.includes('carpaint')&&!a.mat.includes('dark'))
    add('intake','trim',1.39,.292,19,false,
      a=>a.z< -2220&&a.y<519&&a.x<211&&a.h<255&&a.d<347)
    add('duct','trim',.534,.329,23,true,
      a=>a.z< -2103&&a.x>329&&a.y<495&&a.d<323&&a.w<322&&a.h<263)
    add('rear-lens','lens',1.06,.248,24,false,
      a=>a.z>1960&&a.y>777&&a.y<998&&a.h<208&&a.d<538&&/glass_clear|led|red_illum/.test(a.mat))
    add('diffuser','trim',2.2,.347,25,false,a=>a.z>2248&&a.y<394&&a.h<214&&a.d<377)
  }
  if(touring[id]){
    const [hy,hz,ry,rz,mx,strength]=touring[id]
    add('mirror','mirror',1.07,.212,18.7,true,a=>a.x>mx-152&&a.y>795&&a.z< -501&&a.z> -996&&a.d<269&&a.w<292)
    add('lamp','lamp',.912,strength,16.7,true,
      a=>a.name==='headlamp'||a.x>314&&abs(a.y-hy)<133&&abs(a.z-hz)<211&&a.w<566&&a.h<287&&a.d<425)
    add('grille','trim',1.46,.216,18,false,
      a=>a.y<hy-131&&a.z<hz+145&&a.x<370&&a.d<264&&a.h<261)
    add('tail','lamp',.523,.207,20,true,
      a=>a.name==='brake'&&a.y>496||a.x>175&&abs(a.z-rz)<202&&abs(a.y-ry)<174&&a.w<502&&a.h<204&&a.d<257)
  }
  if(id==='hsparcel42'){
    add('windscreen','laminate',19,.099,19,false,a=>a.name==='glassFront')
    add('side-glass','glass',3.15,.109,31,true,a=>a.name.startsWith('glassDoor'))
    add('lamp','lamp',1.63,.146,15.6,true,a=>a.name==='headlamp'&&a.y<870||a.name==='signal'&&a.z<0)
    add('marker','lens',.32,.126,18,true,a=>a.name==='headlamp'&&a.y>=870)
    add('tail','lamp',.68,.167,21,true,a=>a.name==='reverse'||a.name==='brake'||a.name==='signal'&&a.z>0)
    add('mirror','mirror',2.2,.137,14,true,a=>a.name.startsWith('door')&&a.x>1040&&a.y>1200&&a.w<390)
  }
  if(id==='coach'||id==='s76zijing'){
    const bus=id==='coach'
    add('mirror','mirror',bus?4.2:1.1,.174,bus?17.5:12.5,true,
      a=>a.x>(bus?1192:805)&&a.y>(bus?1811:995)&&a.z<(bus?-3460:-2142)&&a.w<440&&a.d<881)
    add('lamp','lamp',bus?1.83:.76,bus?.248:.175,17.7,true,a=>a.name==='headlamp'||
      a.x>300&&a.z<(bus?-4001:-2513)&&a.y<(bus?1190:777)&&a.h<420&&a.w<600)
    add('sign','trim',.81,.138,16,false,a=>a.name==='route'&&a.y<900&&a.z< -2100)
    add('tail','lamp',.84,.166,21,true,a=>a.name==='brake'&&a.y<1271)
  }
  const fallback=list.length===(p.attachments?.length??0)
  if(p.kind==='car'||id==='coach'){
    add('pane','glass',2.32,.115,36,true,a=>/^glassDoor/.test(a.name)&&a.w<640)
  }
  // A new model with semantic submeshes can opt in without authoring
  // any spatial selectors. Use the actual geometry to locate its mounts.
  if(fallback){
    add('light','lamp',.437,.154,13,true,a=>/headlamp|optic/i.test(a.name))
    add('mirror','mirror',.521,.167,16,true,a=>/mirror/i.test(a.name))
    add('stop','lamp',.285,.126,13,true,a=>/taillight|brake/i.test(a.name))
  }
  return list
}

export function classify(rules,name,mat,center,dims){
  const [cx,y,z]=center,x=abs(cx),[w,h,d]=dims
  const values={x,cx,y,z,w,h,d,name,mat}
  for(const rule of rules)if(rule.test(values)){
    const side=rule.paired?(cx>1?1:cx< -1?-1:0):0
    // On a multi-projector headlamp, the lens and each optic come
    // off their own fasteners. Never saw an LED in half with the lens.
    const lens=rule.material==='lens'||rule.material==='lamp'&&(
      mat==='su7-glass_clear'&&w>380&&h>175||
      /^(glassOptic|glassLamp|VehicleHeadlamp)$/.test(name)||
      name==='headlamp'&&h<61&&d<98||name==='brake'||
      (name==='Frame'||name==='Steering'||name==='steering'||name==='body')&&
        /glass|light|lens|optic|lamp|diffuser/i.test(mat))
    let optic=0
    if(rule.key==='lens'&&rule.material==='lamp'&&!lens&&mat.startsWith('su7-')){
      // Four discrete barrels and their trim, plus one light guide.
      if(x>707&&z< -1890&&abs(y-690)<109&&w<97&&h<92&&d<120){
        optic=1+(x>794?2:0)+(y>(x>794?704:678)?1:0)
      }else if(/led|silver|chrome|glass_clear/.test(mat))optic=5
    }
    return {rule,side,lens,optic,key:rule.key+(side>0?'-R':side<0?'-L':'')}
  }
}
// The painted fascia, composite end cap and reinforced beam cannot be
// recovered by connected-component labels on the single-mesh bakes.
// Front and rear clips use the as-built heights of this fleet, in metres.
const seams={
  su7:[.674,.682,.482,.375],wagon:[.672,.731,.447,.414],
  fastback:[.561,.64,.435,.38],hatch:[.578,.651,.399,.31],
  sedan:[.56,.645,.444,.371],so7:[.514,.654,.45,.352],
  cove:[.599,.716,.492,.399],coach:[.93,.81,.274,.256],
  hsparcel42:[.533,.519,.236,.235],s76zijing:[.598,.522,.296,.263]
}
export function covers(id,p,m){
  if(id==='formula'&&m.name==='body'){
    return [['tip',tipSeam,.61],['cone',coneSeam,2.26]].map(([key,end,kg])=>({
      key,kg,material:'carbon',nose:true,stroke:.271,shock:44,
      planes:[(x,y,z)=>-z-end+.016*Math.sin(78*x+48*y)+.007*Math.sin(187*x-124*y),x=>.176-abs(x)]
    }))
  }
  const profile=seams[id]
  if(!profile)return []
  if(id==='su7'?!/^su7-(carpaint|plasticblack|plasticGlossy|seam)$/.test(m.material.name):m.name!=='body')return []
  const [front,rear,a,b]=profile
  const bus=p.kind==='heavy',width=p.width
  return [0,1].map(end=>{
    const dir=end?1:-1,s=end?p.tail:p.nose,h=end?rear:front,d=end?b:a
    return {key:end?'rear-cover':'skin',material:'trim',kg:bus?2.66:1.48,
      stroke:bus?.223:end?.213:.192,shock:bus?36:32,joint:width*(bus?.49:.43),
      planes:[
        (x,y,z)=>dir*z-s+d-.033*Math.sin(16*y+5*x)-.07*(y-h),
        (x,y)=>{
          // Follow the SU7's measured painted lip as it rises under the
          // lamp, then return to the wing joint beside the wheel arch.
          const trim=h-.085*abs(x/width)**3+.018*Math.cos(x*6.1)
          if(end||id!=='su7')return trim-y
          const lip=.728+.068*Math.min(1,abs(x)/.605)**3
          const a=Math.max(0,Math.min(1,(abs(x)-.585)/.164))
          return lip+(trim-lip)*a*a*(3-2*a)-y
        },
        (x,y)=>y-(bus?.18:.065)
      ]}
  })
}

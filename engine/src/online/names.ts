// SPDX-License-Identifier: MIT
// The room only knows a screen name. Never derive one from the save,
// admission photo, printed number, device or reconnect credential.
export const maxNick=10
const beginnings=[
  '早八','赶车','迷路','蹭课','夜跑','追风','摸鱼','干饭','选课','躲雨','追光','放假',
  '晒背','赶课','插秧','翘尾巴','等小蓝','背单词','没睡醒','要加饭','抢前排','骑错车',
  '赶末班','刚下课','自习中','不想动','赶作业','找教室','蹲日落','吹晚风','等花开','追校巴'
]
const endings=[
  '逃课小橘猫','紫荆桥车神','稻田观察员','竹筒奶茶','华山小肥啾','湖畔大白鹅','树木园园长',
  '木棉大队长','荷园糯米鸡','北门小旋风','水豚学长','一颗荔枝','卷毛小水牛','低空纸飞机',
  '紫荆花精灵','小蓝骑士','饭堂干饭王','在逃菠萝包','榕树小松鼠','芷园肠粉','荷塘锦鲤',
  '西园小笼包','操场显眼包','芒果布丁','图书馆常客','绿豆沙冰','校巴领航员','五山小当家',
  '木棉花鼓手','一只白鹭','凑数守门员','满分布偶猫'
]

export function nicknameIssue(raw:string) {
  if (!raw) return '写个昵称，或点骰子随机取名。'
  if (raw.length>maxNick*2 || Array.from(raw).length>maxNick) return '昵称最多 10 个字，缩短一点再试。'
  if (!/^[\p{Script=Han}A-Za-z0-9 _·-]+$/u.test(raw) || !/[\p{Script=Han}A-Za-z0-9]/u.test(raw))
    return '请用汉字、字母或数字，间隔可用空格、·、_ 或 -。'
  return ''
}
export function cleanNick(raw:string){
  return raw.normalize('NFKC').trim().replace(/ +/g,' ')
}
export function validNick(s:unknown):s is string{
  return typeof s==='string' && !nicknameIssue(s) && cleanNick(s)===s
}
// A finite walk avoids both repeated suggestions and unbounded retries when
// games have a seeded RNG. Include a different prefix and ending in each row.
export function suggestions(except:readonly string[],rng=Math.random){
  const skip=new Set(except), names:string[]=[]
  const a=Math.floor(rng()*beginnings.length), b=Math.floor(rng()*endings.length)
  for(let i=0;i<beginnings.length && names.length<3;i++){
    const name=beginnings[(a+i*7)%beginnings.length]+'的'+endings[(b+i*13)%endings.length]
    if(!skip.has(name))names.push(name)
  }
  return names
}

// A suffix is local to a full seat, including its reconnect window. Names
// never identify a player for permissions, commands or substitutions.
export function availableNick(request:string,otherNames:Iterable<string>){
  const taken=new Set(Array.from(otherNames,s=>s.toLowerCase()))
  for(let n=1;;n++){
    const label=n===1?request:request+'·'+n
    if(!taken.has(label.toLowerCase()))return label
  }
}

const key='wushan.rooms.nickname.1'
export function storeNick(value:string,storage?:Pick<Storage,'setItem'>){
  if(!validNick(value))return false
  try{(storage??localStorage).setItem(key,value);return true}catch{return false}
}
export function localNick(storage?:Pick<Storage,'getItem'|'setItem'>){
  try{
    const name=(storage??localStorage).getItem(key)
    if(validNick(name))return name
  }catch{/* Private browsing can play with an in-memory nickname. */}
  const name=suggestions([])[0]
  storeNick(name,storage)
  return name
}

import {
  UsersRound,UserRoundPlus,KeyRound,Crown,Wifi,LockKeyhole,LockKeyholeOpen,Copy,LogOut,Leaf,Flower2,Wheat,Flower,Trees,
  CloudRain,CloudSun,CloudFog,Smartphone,Bus,CarFront,Bike,ShoppingCart,Map as FoldMap,MapPin,Compass,Sun,Camera,SwitchCamera,Volume2,VolumeX,Menu,X,Check,Footprints,
  ArrowUp,ArrowLeft,ArrowRight,LocateFixed,Navigation,Crosshair,Move3d,Box,Package,Timer,Flag,CircleDot,Gamepad2,
  User,Hand,Grab,RotateCcw,RotateCw,ChevronRight,ChevronLeft,Play,CornerUpLeft,Bell,Zap,CircleStop,Focus,
  Save,FolderOpen,Expand,Maximize,Minimize,CirclePause,Settings,MapPinned,Undo2,Target,Info,Pause,List,MapPinCheck,
  Route,MousePointer2,Laptop,SlidersHorizontal,Moon,Sunset,Medal,History,ScanLine,ArrowUpRight,ArrowDown,
  CircleArrowUp,Armchair,Volleyball,Bookmark,Share2,FileJson,BadgeCheck,Radio,Dot,Aperture,SunMedium,Monitor,
  Eye,Mouse,BellRing,ParkingCircle,Shirt,FolderClock,Loader,Download,Milestone,Ellipsis,Keyboard,Drama,WifiOff,
  BetweenHorizontalEnd,ChevronUp,ChartNoAxesCombined,Locate,Rotate3d,Send,Flashlight,Search,RotateCwSquare,Github,Clapperboard,Heart,Shuffle,Image as StillImage,PhoneCall,PackageOpen,ShoppingBag,CameraOff
} from 'lucide'
const symbols={
  friends:UsersRound,invite:UserRoundPlus,ticket:KeyRound,crown:Crown,wifi:Wifi,lock:LockKeyhole,unlock:LockKeyholeOpen,
  copy:Copy,leave:LogOut,
  leaf:Leaf,bloom:Flower2,wheat:Wheat,flower:Flower,trees:Trees,
  heart:Heart,shuffle:Shuffle,picture:StillImage,call:PhoneCall,unbox:PackageOpen,bag:ShoppingBag,cameraOff:CameraOff,github:Github,film:Clapperboard,
  rain:CloudRain,cloud:CloudSun,fog:CloudFog,phone:Smartphone,bus:Bus,car:CarFront,bike:Bike,cart:ShoppingCart,map:FoldMap,pin:MapPin,compass:Compass,sun:Sun,camera:Camera,switch:SwitchCamera,
  sound:Volume2,mute:VolumeX,menu:Menu,close:X,check:Check,walk:Footprints,up:ArrowUp,back:ArrowLeft,next:ArrowRight,
  locate:LocateFixed,nav:Navigation,cross:Crosshair,move:Move3d,box:Package,cube:Box,timer:Timer,flag:Flag,ring:CircleDot,
  game:Gamepad2,person:User,hand:Hand,grab:Grab,left:RotateCcw,right:RotateCw,more:ChevronRight,less:ChevronLeft,
  play:Play,revert:CornerUpLeft,bell:Bell,ride:Zap,stop:CircleStop,focus:Focus,save:Save,load:FolderOpen,expand:Expand,
  fullscreen:Maximize,min:Minimize,brake:CirclePause,settings:Settings,places:MapPinned,undo:Undo2,target:Target,
  info:Info,pause:Pause,list:List,visited:MapPinCheck,route:Route,pointer:MousePointer2,desktop:Laptop,adjust:SlidersHorizontal,
  moon:Moon,evening:Sunset,medal:Medal,history:History,scan:ScanLine,go:ArrowUpRight,down:ArrowDown,jump:CircleArrowUp,
  bench:Armchair,ball:Volleyball,bookmark:Bookmark,share:Share2,json:FileJson,success:BadgeCheck,radio:Radio,dot:Dot,
  shutter:Aperture,day:SunMedium,monitor:Monitor,eye:Eye,mouse:Mouse,horn:BellRing,garage:ParkingCircle,shirt:Shirt,
  saves:FolderClock,loading:Loader,download:Download,sign:Milestone,etc:Ellipsis,keys:Keyboard,mask:Drama,offline:WifiOff,
  door:BetweenHorizontalEnd,upmore:ChevronUp,chart:ChartNoAxesCombined,relative:Locate,search:Search,axes:Rotate3d,turnScreen:RotateCwSquare,send:Send,light:Flashlight,
}
export type Icon=keyof typeof symbols
export const hasIcon=(id:string):id is Icon=>Object.hasOwn(symbols,id)
const cache=new Map<Icon,string>()
export function ico(id:Icon){
  if(cache.has(id))return cache.get(id)!
  const body=symbols[id].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')
  const svg='<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>'
  cache.set(id,svg);return svg
}
export const esc=(v:unknown)=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export function clock(hour:number){
  const minutes=Math.round(hour*60)
  return [Math.floor(minutes/60)%24,minutes%60].map(n=>String(n).padStart(2,'0')).join(':')
}
export const distance=(m:number)=>m>=1000?(m/1000).toFixed(2)+' 公里':m<10?m.toFixed(1)+' 米':Math.round(m)+' 米'
export function timeLeft(s:number){
  const left=Math.ceil(Math.max(s,0))
  return Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
}
/** Inline symbol and caption shared by the campus and network touch pads. */
export const touchFace=(icon:Icon,label:string)=>ico(icon)+'<span>'+esc(label)+'</span>'
export function btn(action:string,icon:Icon,name:string,label='',cls=''){
  return '<button type="button" class="'+cls+'" data-action="'+esc(action)+'" aria-label="'+esc(name)+'" title="'+esc(name)+'">'+ico(icon)+label+'</button>'
}

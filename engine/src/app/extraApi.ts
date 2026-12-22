// SPDX-License-Identifier: MIT
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import type {Fact} from '../kernel/events'
import type {HUD} from '../ui/hud'
import type * as Inventory from '../systems/inventory'
import type * as Art from '../ui/bagArt'
import type {createAvatar} from '../view/avatar'
import type {drawChest} from '../view/itemChest'
import type {esc} from '../ui/icons'
import type {placement} from '../systems/acoustics'

// Only locally compiled, byte-for-byte approved optional modules use this API.
// Neither public gamekit JSON nor save data can register code.
export type ExtraHost={
  world:World;view:View;sound:HUD['sound'];placement:typeof placement;panel:HTMLElement;overlay:HTMLElement
  gfx:typeof import('./extraGraphics')
  inventory:typeof Inventory;art:typeof Art;avatar:()=>ReturnType<typeof createAvatar>
  chest:typeof drawChest;esc:typeof esc
  modal:(visible:boolean)=>void;exit:()=>void;notice:(s:string)=>void
  resetForActivity:()=>void
}
export interface Extension{
  handle:(action:string)=>boolean
  key:(ev:KeyboardEvent)=>boolean
  beforeStep:()=>void
  afterStep:(events:readonly Fact[])=>void
  draw:(dt:number)=>void
  status:()=>unknown
  dispose:()=>void
}
export interface CampusUI {
  market:import('./market').GameMarket
  blocked:boolean
  inActivity:boolean
  panel:HTMLElement
  snapshot:()=>unknown
  prepareRestore:(data:unknown)=>()=>void
  route:(action:string)=>boolean
  beforeStep:()=>void
  afterStep:(events:readonly Fact[])=>void
  status:()=>unknown
}

// SPDX-License-Identifier: MIT
// Static geometry and all landmarks in metres. Origin horizontally at
// geometric hull centre, ground y = 0, x = anatomical left, +Z forward.
// Pack the flattened model as {id}.glb (nodes in canonical coordinates,
// no transforms). Each name below maps to one node, no shared ownership.
export type Vec = [number,number,number]
export type Wheel={mesh:string,hub:Vec,radius:number,width:number,steer:boolean,paired?:boolean,casterPivot?:Vec}
export type Door={meshes:string[],hinge:Vec,handle:Vec,axis:Vec,angle:number,rail?:Vec,sill?:Vec,inner?:Vec,slide?:Vec,step?:{mesh:string,slide:Vec}}
export type Seat={hip:Vec,eye:Vec,feet:[Vec,Vec],exit:Vec,door?:number,yaw?:number,approach?:Vec[]}
export type Mount={
 id:string,name:string,kind:'car'|'bus'|'bike'|'trike'|'board'|'cart'|'tractor'|'race',
 source:string,sourceSHA256:string,license:string,
 width:number,length:number,height:number,
 wheels:Wheel[],doors:Door[],seats:Seat[], // seat 0 is the driver
 steering:{meshes:string[],pivot:Vec,axis:Vec,grips:[Vec,Vec]}, // left first
 pedals?:{meshes:string[],pivot:Vec,axis:Vec,radius:number},
 details?:string[]
}

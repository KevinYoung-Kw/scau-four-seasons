// SPDX-License-Identifier: MIT
// The HUD and the room must describe the same release and contact windows.
export const liftLabel=(power:number)=>power>=.95?'极限高远':power>=.75?'高远球':power>=.25?'深挑':'小挑球'
export const smashHeight=1.83
export const attackLabel=(height:number)=>height>=smashHeight?'扣杀':height>=1.18?'平抽':'挡网'

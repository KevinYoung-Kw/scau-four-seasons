// SPDX-License-Identifier: MIT
import * as T from 'three'

/** Shared by fitting room and garage. Never remove a live game object from
 * its scene or allocate a second GL context to draw an in-device view. */
export class Turntable{
  private surface=new T.WebGLRenderTarget(2,2,{samples:4})
  private data=new Uint8Array(0)
  private image?:ImageData
  constructor(private r:T.WebGLRenderer,private c:HTMLCanvasElement){
    this.surface.texture.colorSpace=T.SRGBColorSpace
  }
  // The offscreen output colour space affects shader variants. Restore the
  // world's target immediately, before any asynchronous compilation wait.
  async prepare(scene:T.Scene,cam:T.Camera){
    const {r,surface}=this,old=r.getRenderTarget()
    try{
      r.setRenderTarget(surface)
      return r.compileAsync(scene,cam)
    }finally{r.setRenderTarget(old)}
  }
  paint(scene:T.Scene,cam:T.Camera,fixed?:readonly [number,number]){
    const {r,c,surface:target}=this,ctx=c.getContext('2d')
    if(!ctx||(!fixed&&(!c.isConnected||!c.clientWidth||!c.clientHeight)))return
    const ratio=fixed?1:Math.min(2,728/Math.max(c.clientWidth,c.clientHeight))
    const w=fixed?.[0]??Math.max(1,Math.round(c.clientWidth*ratio)),h=fixed?.[1]??Math.max(1,Math.round(c.clientHeight*ratio))
    if(!this.image||w!==c.width||h!==c.height){
      c.width=w;c.height=h;target.setSize(w,h)
      this.data=new Uint8Array(w*h*4);this.image=ctx.createImageData(w,h)
    }
    const old=r.getRenderTarget(),color=r.getClearColor(new T.Color()),alpha=r.getClearAlpha()
    const xr=r.xr.enabled,auto=r.autoClear
    try{
      r.xr.enabled=false;r.autoClear=true;r.setRenderTarget(target);r.setClearColor(0,0)
      r.render(scene,cam)
      r.setRenderTarget(old)
      r.readRenderTargetPixels(target,0,0,w,h,this.data)
    }finally{
      r.setRenderTarget(old);r.setClearColor(color,alpha);r.xr.enabled=xr;r.autoClear=auto
    }
    for(let y=0;y<h;y++)this.image.data.set(this.data.subarray(y*w*4,(y+1)*w*4),(h-y-1)*w*4)
    ctx.putImageData(this.image,0,0)
    c.dispatchEvent(new Event('previewpaint',{bubbles:true}))
  }
  dispose(){this.surface.dispose()}
}

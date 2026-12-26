// SPDX-License-Identifier: MIT
// Run with node --test tests/frame-finish-browser.mjs. Compare the shipped
// composite with a scalar 3x3 reference in the same WebGL2 context.
import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {launch} from '../scripts/chrome.mjs'

const scalar=`
    vec4 echo=vec4(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
      vec2 st=start+vec2(float(i),float(j))*sampleSize;
      vec4 s=texture2D(shade,st);
      float dz=(s.a-z)/(.023+.016*z);
      vec2 v=1.-smoothstep(vec2(.12),vec2(1.5),abs((st-uv0)/sampleSize));
      float w=v.x*v.y/(1.+dz*dz);
      if(coat>.005)echo+=w*texture2D(reflection,st);
      amount+=w*s.rgb;
      weight+=w;
    }
    echo/=weight+.01;
    color=color*(1.-coat*echo.a)+echo.rgb*coat;
`

test('contact reconstruction keeps thin occluders, wet reflections and odd-size borders',async()=>{
  const js=await build({stdin:{resolveDir:process.cwd(),contents:`
    export {Finish} from './src/view/finish'
    export {WebGLRenderer,Scene,PerspectiveCamera,DataTexture,RGBAFormat,FloatType,LinearFilter} from 'three'`},
    bundle:true,write:false,platform:'browser',globalName:'kit'})
  const browser=await launch()
  try{
    const page=await browser.newPage()
    const errors=[]
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await page.addScriptTag({content:js.outputFiles[0].text})
    const rows=await page.evaluate(scalar=>{
      const r=new kit.WebGLRenderer(),gl=r.getContext(),finish=kit.Finish.supported(gl)
      if(!finish)throw Error('The desktop HDR path requires four-sample RGBA16F.')
      const pass=finish.finish,m=pass.material,u=m.uniforms,original=m.fragmentShader
      const reference=original.replace(/    vec2 offset=\(start-uv0\)[\s\S]*?(?=    vec3 transfer=)/,scalar)
      if(reference===original)throw Error('Could not substitute the scalar reference.')
      const results=[]
      for(const [w,h] of [[64,36],[63,36],[64,35],[63,35]]){
        r.setSize(w,h)
        finish.render(r,new kit.Scene(),new kit.PerspectiveCamera(60,w/h,1,100))
        const sw=Math.ceil(w/2),sh=Math.ceil(h/2)
        const texture=(width,height,fn)=>{
          const data=new Float32Array(width*height*4)
          for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(fn(x,y),4*(y*width+x))
          const map=new kit.DataTexture(data,width,height,kit.RGBAFormat,kit.FloatType)
          map.needsUpdate=true
          return map
        }
        // An asymmetric pattern exposes transposed weights. Include a thin
        // obstacle, a discontinuity and a region beyond the contact range.
        const depth=x=>x===6?2:x<sw*.55?4:x<sw*.85?8:65
        u.sceneDepth.value=texture(w,h,x=>[(100-100/depth(Math.floor(x*sw/w)))/99,0,0,1])
        u.shade.value=texture(sw,sh,(x,y)=>[.4+.06*(x%9),.4+.08*(y%7),.7,depth(x)+.025*(y%4)])
        u.reflection.value=texture(sw,sh,(x,y)=>[.08,.04*(x%9),.06*(y%7),.6])
        if(gl.getExtension('OES_texture_float_linear'))
          u.reflection.value.minFilter=u.reflection.value.magFilter=kit.LinearFilter
        const draw=source=>{
          m.fragmentShader=source;m.needsUpdate=true
          r.render(pass,finish.camera)
          const pixels=new Uint8Array(w*h*4)
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          if(gl.getError())throw Error('WebGL readback failed')
          return pixels
        }
        const frames=[]
        let largest=0
        for(const coat of [0,.7]){
          u.sceneColor.value=texture(w,h,()=>[.29,.41,.54,1+coat])
          const expected=draw(reference),actual=draw(original)
          for(let i=0;i<actual.length;i++)largest=Math.max(largest,Math.abs(expected[i]-actual[i]))
          frames.push(actual)
        }
        results.push({w,h,largest,wet:frames[0].filter((v,i)=>v!==frames[1][i]).length})
      }
      return results
    },scalar)
    assert.deepEqual(errors,[])
    for(const row of rows){
      assert.ok(row.wet>row.w*row.h,'wet reflection missing '+JSON.stringify(row))
      assert.ok(row.largest<=1,'contact drift '+JSON.stringify(row))
    }
  }finally{await browser.close()}
})

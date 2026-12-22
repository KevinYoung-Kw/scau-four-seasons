import {createServer} from 'node:http'
import {statSync,existsSync,createReadStream,readFileSync,watch} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve,sep,extname,join,basename} from 'node:path'
const cloud=process.argv.includes('--cloud')
const staged=process.argv.includes('--staged')
const market=process.argv.includes('--market')
if(market&&(cloud||staged||process.argv.includes('--dev')))throw Error('Use --market with a prebuilt campus')
const marketRoot=resolve(fileURLToPath(new URL('../local/market/',import.meta.url)))
if(staged&&cloud)throw Error('Local preview cannot be used with --cloud')
const root=resolve(fileURLToPath(new URL(market?'../dist/worlds/campus/':cloud||staged?'../local/preview/':'../dist/',import.meta.url)))
// Keep the preview confined to the active build, even after rebuilding.
const meta=join(root,'meta.json')
let revision,artifacts
function allowed(file){
  const stamp=statSync(meta).mtimeMs
  if(revision!==stamp){
    artifacts=new Set(Object.keys(JSON.parse(readFileSync(meta,'utf8')).artifacts))
    revision=stamp
  }
  return artifacts.has(file)
}
if(market&&(!existsSync(meta)||!allowed('index.html')||!existsSync(join(root,'index.html'))))
  throw Error('Run npm run market:build before serving the app market')
const dev=process.argv.includes('--dev')
function build(){return spawnSync(process.execPath,['scripts/build.mjs','--community',...(dev?['--dev']:[])],{stdio:'inherit'}).status}
if((staged||cloud)&&(dev||(!existsSync(root+'/index.html')&&!(staged&&existsSync(root+'/worlds')))))throw Error('Run npm run stage before starting the preview')
if(!staged&&(dev||!existsSync(root+'/index.html'))&&build()!==0)process.exit(1)
if(dev){
 let timer
 for(const path of ['src','public','content',...(existsSync('../game/packs')?['../game/packs']:[])])watch(path,{recursive:true},()=>{
  clearTimeout(timer)
  timer=setTimeout(()=>{if(build())console.error('Build failed. Serving last successful bundle.')},180)
 })
}
const mime={'.svg':'image/svg+xml','.wspack':'application/octet-stream','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.txt':'text/plain; charset=utf-8','.gz':'application/octet-stream',
 '.webm':'video/webm','.mp4':'video/mp4','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp',
 '.zip':'application/zip','.csv':'text/csv; charset=utf-8','.md':'text/plain; charset=utf-8'}
const server=createServer((req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://local/').pathname)
    const store=market&&pathname.startsWith('/market/')
    const folder=store?marketRoot:root
    const relative=store?pathname.slice(8):(pathname.endsWith('/')?pathname+'index.html':pathname).slice(1)
    if(store?!/^v1\/(?:catalog\.json|[a-z][a-z0-9.-]*\.[0-9a-f]{64}\.(?:wspack|svg))$/.test(relative):
      market&&!allowed(relative))throw Error()
    const file=resolve(folder,'./'+relative)
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end()}
    if(!file.startsWith(folder+sep)||/\.(part|tmp)$/.test(file)||!statSync(file).isFile())throw Error()
    const zipped=!req.headers.range&&/\bgzip\b/.test(req.headers['accept-encoding']??'')&&existsSync(file+'.gz')
    const path=zipped?file+'.gz':file
    const st=statSync(path)
    const download=store&&pathname.endsWith('.wspack')||pathname.startsWith('/delivery/')&&/\.(zip|patch\.gz|bundle|html\.gz|tar\.gz)$/.test(file)
    const headers={'Content-Type':mime[extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff',
      'Cache-Control':store?'no-store':/[./][0-9a-f]{12,16}\./.test(pathname)?'private,max-age=31536000,immutable':'private,no-cache',
      'Accept-Ranges':'bytes',Vary:'Accept-Encoding',...(zipped?{'Content-Encoding':'gzip'}:{}),
      ...(download?{'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(basename(file))}:{})}
    let start=0,end=st.size-1,status=200
    if(req.headers.range){
      const r=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
      if(r&&(r[1]||r[2])){
        start=r[1]?Number(r[1]):Math.max(0,st.size-Number(r[2]))
        end=r[1]&&r[2]?Math.min(Number(r[2]),end):end
      }else start=st.size
      if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+st.size});return res.end()}
      status=206;headers['Content-Range']='bytes '+start+'-'+end+'/'+st.size
    }
    res.writeHead(status,{...headers,'Content-Length':end-start+1})
    if(req.method==='HEAD'||!st.size)return res.end()
    const stream=createReadStream(path,{start,end})
    res.on('close',()=>stream.destroy())
    stream.on('error',()=>res.destroy())
    stream.pipe(res)
  }catch{res.writeHead(404);res.end('Not found')}
})
const port=cloud?3000:Number(process.env.PORT||4187)
const host=staged||market?'127.0.0.1':cloud?'0.0.0.0':process.env.HOST||'127.0.0.1'
server.listen(port,host,()=>console.log('五山引擎 http://'+host+':'+server.address().port+'/'))

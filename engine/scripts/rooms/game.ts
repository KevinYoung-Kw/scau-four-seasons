// SPDX-License-Identifier: MIT
import {constants} from 'node:fs'
import {lstat, open} from 'node:fs/promises'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {networkInterfaces} from 'node:os'
import {pipeline} from 'node:stream/promises'
import type {ServerOptions} from './server'
import {serviceLimits} from './traffic'

function privateV4(ip: string) {
  const [a,b] = ip.split('.').map(Number)
  return a === 10 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168
}

export function networkChoices(adapters = networkInterfaces){
  const candidates=new Set<string>()
  for (const list of Object.values(adapters())) {
    for (const nic of list ?? []) {
      if (nic.family === 'IPv4' && !nic.internal && privateV4(nic.address)) candidates.add(nic.address)
    }
  }
  return candidates
}

/** Decoupled from listen() so tests never need to open a LAN socket. */
export function serverOptions(args: string[], env: NodeJS.ProcessEnv, adapters = networkInterfaces): ServerOptions {
  const game = args.includes('--game')
  const files = args.includes('--files')
  const lan = args.includes('--lan')
  if (args.some(x => x !== '--game' && x !== '--lan' && x !== '--files') || lan && !game && !files || game && files) {
    throw new Error('Usage: node wushan-room.mjs [--game|--files] [--lan]')
  }
  const port = Number(env.ROOM_PORT ?? '4188')
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid ROOM_PORT')
  const configured = env.ROOM_HOST
  if (!game && !files) return {
    ...serviceLimits(env), host: configured ?? '127.0.0.1', port,
    origins: env.ROOM_ORIGINS?.split(',').map(s => s.trim())
  }
  // A Wi-Fi hop may swallow the close frame. Detect the silent seat within
  // two 4 s probes, matching the client's 8 s stale-frame watchdog.
  // Hosted rooms above keep their own service policy.
  const bind=(host:string):ServerOptions=>({
    host,port,heartbeatMs:4_000,...(files?{origins:['null']}:{game:true})
  })
  if (!lan) {
    if (configured && configured !== '127.0.0.1') throw new Error('Use --lan for an explicit private interface')
    return bind('127.0.0.1')
  }
  const candidates=networkChoices(adapters)
  if (!configured && candidates.size !== 1) throw new Error('请用 ROOM_HOST 指定本机的一张私网 IPv4 网卡')
  const host = configured ?? [...candidates][0]
  if (!candidates.has(host)) throw new Error('ROOM_HOST 必须是本机网卡的 RFC1918 IPv4 地址')
  return bind(host)
}

/** Serve a single fixed, regular sibling of the deployed bundle. No path comes from a request. */
export async function gamePage() {
  const source = new URL('./wushan.html', import.meta.url)
  const pinned = await lstat(source)
  if (!pinned.isFile()) throw new Error('wushan.html must be a regular file beside the server')
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.url !== '/' || req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(404).end()
      return
    }
    try {
      const file = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.dev !== pinned.dev || stat.ino !== pinned.ino) {
          res.writeHead(404).end()
          return
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8', 'Content-Length': stat.size,
          'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
          'Cross-Origin-Resource-Policy': 'same-origin'
        })
        if (req.method === 'HEAD') res.end()
        else await pipeline(file.createReadStream(), res)
      } finally { await file.close() }
    } catch {
      if (res.headersSent) res.destroy()
      else res.writeHead(404).end()
    }
  }
}

// SPDX-License-Identifier: MIT
import { gamePage } from './game'
import { allowance, isTopic, RoomLobby } from './lobby'
import type { Listing,RoomFrame,VehiclePose } from '../../src/online/types'
import {difference,validRules,type Difference,type Rules} from '../../src/online/packs'
import {paceStream,RoomStream} from './stream'
import {courtProtocol,withVehicleMotion} from '../../src/online/stream'
import {Traffic,charge,type Limits} from './traffic'
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'

/** No client-provided player IDs, scene state, scripts or game assets cross this boundary. */
export interface RoomSimulation {
  add(id: string): void
  student?(id:string,name:unknown):boolean
  remove(id: string): void
  suspend?(id: string): void
  resume?(id: string): void
  input(id: string, value: unknown): boolean
  step(): void
  frame(): unknown
}
function supportsPause(game: RoomSimulation): game is Required<RoomSimulation> {
  return typeof game.suspend === 'function' && typeof game.resume === 'function'
}

export interface ServerOptions extends Limits {
  game?: boolean
  host?: string
  port?: number
  origins?: string[]
  createGame?: () => RoomSimulation
  maxRooms?: number
  resumeMs?: number
  helloMs?: number
  heartbeatMs?: number
}

type Room = {
  invite: string
  world: string
  mods:Rules
  stream:RoomStream
  nextSend:number
  pace?:number
  game: RoomSimulation
  lobby: RoomLobby
  seats: Set<Seat>
  step: number
  last: number
}
type Seat = {
  id: string
  resume: string
  player?: Client
  expires?: NodeJS.Timeout
}
type Client = {
  ws: WebSocket
  member?: {room: Room, seat: Seat}
  seq: number
  compact?:boolean
  streamV2?:boolean
  bins?:boolean
  appearance?:Record<string,unknown>
  vehicle?:Pick<VehiclePose,'id'|'cart'>
  received?:number
  tokens: number
  updated: number
  alive: boolean
}
type Fault = Difference | 'pack_invalid' | 'quota' | 'invalid' | 'version' | 'world' | 'invite' | 'resume' | 'active' | 'full'
  | 'busy' | 'rate' | 'timeout' | 'input' | 'internal' | 'locked' | 'gone'
const token = () => randomBytes(24).toString('base64url')
const keyPattern = /^[A-Za-z0-9_-]{32}$/
const loopback = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '::ffff:127.0.0.1'])
const listKeys = ['type', 'v', 'world', 'mods']
const helloKeys = [...listKeys, 'invite', 'resume', 'make', 'listing']
const isOnline = (seat: Seat) => seat.player?.ws.readyState === WebSocket.OPEN
const countOnline = (room: Room) => [...room.seats].filter(isOnline).length
const inputKeys = ['type', 'seq', 'input']

function originFilter(host: string, origins?: string[]) {
  if (!origins && !loopback.has(host)) throw new Error('Set ROOM_ORIGINS for a non-loopback host')
  const allow = new Set(origins)
  const valid = (s: string) => {
    try { return /^https?:\/\//.test(s) && new URL(s).origin === s } catch { return false }
  }
  for (const s of allow) if (s !== 'null' && !valid(s)) throw new Error('Invalid ROOM_ORIGINS entry')
  return ({headers: {origin}, socket}: IncomingMessage) => {
    if (origins) return origin !== undefined && allow.has(origin)
    // For offline file:// builds and local CLI tests only. Set exact origins behind a proxy.
    if (!loopback.has(socket.remoteAddress ?? '')) return false
    return origin === undefined || origin === 'null' || (valid(origin) && loopback.has(new URL(origin).hostname))
  }
}

export async function startServer(options: ServerOptions = {}) {
  const {host = '127.0.0.1', port = 4188, maxRooms = 64, resumeMs = 30_000,
    // A black-holed TCP connection needs both an initial ping and the
    // following deadline before we can suspend play. Keep the hosted
    // service within the client's eight-second silent transport window.
    helloMs = 5_000, heartbeatMs = options.compactOnly ? 4_000 : 10_000} = options
  const seatsPerRoom=options.seatsPerRoom??6
  if(!Number.isInteger(seatsPerRoom)||seatsPerRoom<2||seatsPerRoom>6)throw Error('Invalid seatsPerRoom')
  const traffic=new Traffic(options)
  const page = options.game ? await gamePage() : undefined
  function pageHost(req: IncomingMessage) {
    const {localAddress, localPort} = req.socket
    return localPort === 80 ? localAddress : localAddress + ':' + localPort
  }
  const allowed = page
    ? (req: IncomingMessage) => req.headers.host === pageHost(req) && req.headers.origin === 'http://' + pageHost(req)
    : originFilter(host, options.origins)
  async function loadGame(): Promise<() => RoomSimulation> {
    const {RoomGame} = await import('../../src/online/room')
    return () => new RoomGame()
  }
  const factory = options.createGame ?? (await loadGame())
  const http = createServer({headersTimeout: 5000, requestTimeout: 8000}, (req, res) => {
    if (page) {
      if (req.headers.host !== pageHost(req)) { res.writeHead(403).end(); return }
      void page(req, res)
      return
    }
    const health = req.method === 'GET' && req.url === '/healthz'
    res.writeHead(health ? 200 : 404, {'Content-Type': 'text/plain', 'Cache-Control': 'no-store'})
    res.end(health ? 'ok\n' : 'not found\n')
  })
  const wss = new WebSocketServer({noServer: true, perMessageDeflate: false,
    maxPayload: 2048, maxFragments: 16, autoPong: false})
  const rooms = new Map<string, Room>()
  const active = new Set<Room>()
  const clients = new Set<Client>()
  const canList = options.kbps ? allowance(20, 6) : allowance(128, 64)
  const canConnect = options.kbps ? allowance(30, 8) : undefined
  const canCreate = allowance(16, 2)
  let counter = 0
  let clock: NodeJS.Timeout | undefined
  let shutdown: Promise<void> | undefined

  function prune(room: Room) {
    if (!room.seats.size) rooms.delete(room.invite)
    if (![...room.seats].some(s => s.player)) active.delete(room)
    if (clock && !active.size) { clearInterval(clock); clock = undefined }
  }
  function retire(room: Room, seat: Seat) {
    if (!room.seats.delete(seat)) return
    room.lobby.retired(seat.id, [...room.seats].find(isOnline)?.id)
    clearTimeout(seat.expires)
    prune(room)
    // Legacy games already removed their actor when the reservation started.
    if (seat.expires && !supportsPause(room.game)) return
    try { room.game.remove(seat.id) } catch { discard(room) }
  }
  function remove(client: Client, reserve: boolean) {
    if (!client.member) return
    const {room, seat} = client.member
    client.member = undefined
    seat.player = undefined
    if (!reserve || resumeMs <= 0) return retire(room, seat)
    try {
      if (supportsPause(room.game)) room.game.suspend(seat.id)
      else room.game.remove(seat.id)
    } catch { discard(room); return }
    // Seat expiry uses wall time even when the last connection stops the simulation.
    seat.expires = setTimeout(() => retire(room, seat), resumeMs)
    prune(room)
  }
  function reject(client: Client, code: Fault, pack?:string) {
    remove(client, false)
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify({type: 'error', code, pack}))
      client.ws.close(1008, code)
    }
  }
  // A faulty simulation should never stop other rooms.
  function discard(room: Room) {
    for (const seat of room.seats) {
      clearTimeout(seat.expires)
      if (seat.player) {
        seat.player.member = undefined
        reject(seat.player, 'internal')
      }
    }
    room.seats.clear()
    prune(room)
  }

  function publish(room:Room,now:number) {
    if (now < room.nextSend) return
    const listeners:Client[]=[]
    for (const {player} of room.seats) {
      if (!player || player.ws.readyState!==WebSocket.OPEN) continue
      if (player.ws.bufferedAmount>64*1024) {
        // Resynchronise on the next writable frame. Never enqueue old poses.
        player.received=undefined
        continue
      }
      listeners.push(player)
    }
    if (!listeners.length) return
    if (traffic.exhausted()) {
      for (const player of listeners) reject(player,'quota')
      return
    }
    const frame=room.lobby.frame(room.game.frame()) as RoomFrame
    const compact=listeners.some(c=>c.compact) && Array.isArray(frame.actors)
    const stream=compact ? room.stream.prepare(frame,listeners.some(c=>c.compact && c.received===undefined)) : undefined
    let full:string|undefined,legacy:string|undefined,withoutBins:string|undefined
    const sends:[Client,string][]=[]
    let cost=0
    for(const player of listeners){
      if(compact && player.compact && !stream)continue
      const delta=player.bins?stream?.withBins:player.streamV2 ? stream?.packed :
        player.ws.protocol===courtProtocol ? stream?.court ?? stream?.delta : stream?.delta
      const data=player.compact && player.received===stream?.base && delta ||
        (!player.streamV2 && (frame.vehicles||frame.bins)
          ? legacy??=JSON.stringify({type:'frame',frame:{...frame,vehicles:undefined,bins:undefined}})
          : !player.bins&&frame.bins ? withoutBins??=JSON.stringify({type:'frame',frame:{...frame,bins:undefined}})
          : full??=JSON.stringify({type:'frame',frame}))
      cost+=charge(data)
      sends.push([player,data])
    }
    if(!sends.length || !traffic.take(cost,now))return
    for(const [player,data] of sends){
      player.ws.send(data)
      player.received=frame.tick
    }
    stream?.commit()
    const interval = traffic.interval(cost, active.size)
    // Keep full-frame v1 clients on the original per-packet schedule.
    if (listeners.every(c => c.compact)) paceStream(room,now,interval)
    else {room.pace=undefined;room.nextSend=now+interval}
  }

  /** Wall-clock stalls can cost a few frames but must not queue a burst of stale snapshots. */
  function tick() {
    const now = performance.now()
    for (const room of active) {
      const due = Math.floor((now - room.last) * 60 / 1000)
      if (due < 1) continue
      room.last += due * 1000 / 60
      try {
        let ready = false
        for (let i = 0; i < Math.min(due, 5); i++) {
          room.game.step()
          if (++room.step % 3 === 0) ready = true
        }
        if (ready) publish(room,now)
      } catch { discard(room) }
    }
  }

  function discover(client: Client, world: string, mods:Rules) {
    if (!canList()) return reject(client, 'rate')
    const available: Listing[] = []
    for (const room of active) {
      if (room.world !== world || difference(room.mods,mods)) continue
      const entry = room.lobby.listing(room.seats.size, countOnline(room))
      if (entry) available.push(entry)
    }
    const value=JSON.stringify({type:'list', rooms:available})
    if(!traffic.take(charge(value)))return reject(client,traffic.exhausted()?'quota':'rate')
    client.ws.send(value)
    client.ws.close(1000)
  }

  function hello(client: Client, msg: Record<string, unknown>) {
    const keys = msg.type === 'hello' ? helloKeys : msg.type === 'list' ? listKeys : undefined
    if (!keys || Object.keys(msg).some(k => !keys.includes(k))) return reject(client, 'invalid')
    if (msg.v!==1 && msg.v!==2 || msg.v===2 && !('mods' in msg) ||
        msg.v===1 && (options.compactOnly || 'mods' in msg)) return reject(client, 'version')
    const mods=msg.v===2 ? msg.mods : []
    if(!validRules(mods))return reject(client,'pack_invalid')
    client.compact=msg.v===2
    if(traffic.exhausted())return reject(client,'quota')
    const {invite, world, resume, listing, make} = msg
    if (typeof world !== 'string' || !/^[A-Za-z0-9._:-]{1,100}$/.test(world)) return reject(client, 'world')
    if (msg.type === 'list') return discover(client, world, mods)
    if (make !== undefined && (!isTopic(make) || invite !== undefined || resume !== undefined || listing !== undefined))
      return reject(client, 'invalid')
    if (listing !== undefined && (typeof listing !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(listing)
      || invite !== undefined || resume !== undefined)) return reject(client, 'invalid')
    if (invite !== undefined && (typeof invite !== 'string' || !keyPattern.test(invite))) return reject(client, 'invite')
    if (resume !== undefined && (!invite || typeof resume !== 'string' || !keyPattern.test(resume))) return reject(client, 'resume')
    let room: Room
    if (listing) {
      const current = [...active].find(r => r.world === world && r.lobby.matches(listing))
      if (!current || !countOnline(current) || difference(current.mods,mods)) return reject(client, 'gone')
      room = current
    } else if (invite) {
      const current = rooms.get(invite)
      if (!current) return reject(client, 'invite')
      const mismatch=difference(current.mods,mods)
      if(mismatch)return reject(client,mismatch.code,mismatch.pack)
      if (current.world !== world) return reject(client, 'world')
      room = current
    } else {
      if (rooms.size >= maxRooms) return reject(client, 'busy')
      if (!canCreate()) return reject(client, 'rate')
      const titles = new Set([...rooms.values()].map(r => r.lobby.title))
      room = {invite: token(), world, mods, stream:new RoomStream(),nextSend:0, game: factory(), lobby: new RoomLobby(titles, make, seatsPerRoom),
        seats: new Set(), step: 0, last: 0}
    }
    let seat: Seat
    if (resume) {
      const saved = [...room.seats].find(s => s.resume === resume)
      if (!saved) return reject(client, 'resume')
      if (saved.player) return reject(client, 'active')
      seat = saved
    } else {
      // No await between this admission check and the insertion below: the last seat is atomic.
      if (room.lobby.locked) return reject(client, 'locked')
      if (room.seats.size >= seatsPerRoom) return reject(client, 'full')
      seat = {id: 'p' + (++counter).toString(36), resume: ''}
    }
    // A short-lived traffic shortage must not destroy an existing reservation.
    const nextToken=token()
    const welcome=JSON.stringify({type: 'welcome', id: seat.id, invite:room.invite, resume: nextToken,
      ...(client.compact && {stream:2,bins:true}),
      ...(client.compact && room.game.student && {student:true})})
    if(!traffic.take(charge(welcome)))return reject(client,traffic.exhausted()?'quota':'busy')
    clearTimeout(seat.expires)
    seat.expires = undefined
    try {
      if (resume && supportsPause(room.game)) room.game.resume(seat.id)
      else room.game.add(seat.id)
    } catch { discard(room); return reject(client, 'internal') }
    seat.resume = nextToken
    seat.player = client
    client.member = {room, seat}
    room.seats.add(seat)
    room.lobby.entered(seat.id)
    rooms.set(room.invite, room)
    if (!active.has(room)) { room.last = performance.now(); active.add(room) }
    if (!clock) clock = setInterval(tick, 8)
    client.ws.send(welcome)
  }

  function processMessage(client: Client, text: string) {
    let msg: Record<string, unknown>
    try { msg = JSON.parse(text) } catch { return reject(client, 'invalid') }
    if (Array.isArray(msg)) {
      const driving=msg[0]==='v'
      if (!client.compact || !client.member || !client.appearance || msg.length!==8 ||
          (!driving&&msg[0]!=='p') || !msg.slice(1,7).every(Number.isSafeInteger)) return reject(client,'invalid')
      const [,sequence,x,y,z,yaw,speed,mode]=msg
      const vehicle=driving&&client.streamV2&&client.vehicle?withVehicleMotion(client.vehicle,mode):undefined
      if(driving&&!vehicle)return reject(client,'invalid')
      // The normal RoomGame pose validator remains the single admission path.
      msg={type:'input',seq:sequence,input:{op:'pose',...client.appearance,
        p:[x/1000,y/1000,z/1000],yaw:yaw/1000,speed:speed/100,...(vehicle?{mode:'ride',vehicle}:{mode})}}
    }
    if (!msg || typeof msg !== 'object') return reject(client, 'invalid')
    if (!client.member) return hello(client, msg)
    if (msg.type==='stream' && msg.v===2 && Object.keys(msg).length===(msg.bins===true?3:2) && client.compact && !client.streamV2) {
      client.streamV2=true
      client.bins=msg.bins===true
      // There may already be a legacy frame in flight. Start this reader
      // from a keyframe with the complete current vehicle roster.
      client.received=undefined
      return
    }
    if (msg.type === 'bye' && Object.keys(msg).length === 1) {
      remove(client, false)
      client.ws.close(1000)
      return
    }
    const {seq} = msg
    if (msg.type !== 'input' || Object.keys(msg).some(k => !inputKeys.includes(k)) ||
        typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1 || !('input' in msg)) return reject(client, 'invalid')
    if (seq <= client.seq) return
    client.seq = seq
    const {room, seat} = client.member
    const command = msg.input
    if(!client.bins&&command&&typeof command==='object'&&'op' in command&&
      (command.op==='bin'||command.op==='pose'&&'bins' in command))return reject(client,'input')
    if(!client.streamV2 && command && typeof command==='object' && 'op' in command &&
      (command.op==='board'||command.op==='alight'||command.op==='glance'||command.op==='pose'&&'vehicle' in command))return reject(client,'input')
    if (command && typeof command==='object' && 'op' in command && command.op==='student') {
      if(!client.compact || Object.keys(command).length!==2 || !('name' in command) ||
        !room.game.student?.(seat.id,command.name))reject(client,'input')
    } else if (command && typeof command === 'object' && 'op' in command && command.op === 'lobby') {
      if (!room.lobby.control(seat.id, command)) reject(client, 'input')
    } else if (!room.game.input(seat.id, command)) reject(client, 'input')
    else if (client.compact && command && typeof command==='object' && 'op' in command && command.op==='pose') {
      const {look,hair,attire,height,dye,vehicle}=command as Record<string,unknown> & {vehicle?:VehiclePose}
      client.appearance={look,hair,attire,height,dye}
      client.vehicle=vehicle?{id:vehicle.id,cart:vehicle.cart}:undefined
    }
  }

  function accept(ws: WebSocket) {
    const client: Client = {ws, seq: 0, tokens: 50, updated: performance.now(), alive: true}
    clients.add(client)
    const deadline = setTimeout(() => reject(client, 'timeout'), helloMs)
    function budget() {
      if (ws.readyState !== WebSocket.OPEN) return false
      const now = performance.now()
      client.tokens = Math.min(50, client.tokens + (now - client.updated) * 0.04)
      client.updated = now
      if (client.tokens < 1) { reject(client, 'rate'); return false }
      client.tokens--
      return true
    }
    ws.on('message', (data, binary) => {
      if (!budget()) return
      if (binary) return reject(client, 'invalid')
      clearTimeout(deadline)
      try { processMessage(client, data.toString()) } catch { reject(client, 'internal') }
    })
    ws.on('ping', data => { if (budget()) ws.pong(data) })
    ws.on('pong', () => { if (budget()) client.alive = true })
    ws.on('error', (err: NodeJS.ErrnoException) => {
      // Malformed or oversized wire frames are not an ordinary network interruption.
      if (err.code?.startsWith('WS_ERR_')) remove(client, false)
      ws.terminate()
    })
    ws.on('close', () => {
      clearTimeout(deadline)
      clients.delete(client)
      remove(client, !shutdown)
    })
    if (clients.size > maxRooms * seatsPerRoom + 24) reject(client, 'busy')
  }

  http.maxConnections = maxRooms * seatsPerRoom + 64
  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (shutdown || req.url !== '/room' || !allowed(req) || canConnect && !canConnect()) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, accept)
  })
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(port, host, () => { http.off('error', reject); resolve() })
  })
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN || !client.alive) client.ws.terminate()
      else { client.alive = false; client.ws.ping() }
    }
  }, heartbeatMs)
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Expected TCP endpoint')
  function close(): Promise<void> {
    return shutdown ??= new Promise<void>(resolve => {
      clearInterval(heartbeat)
      clearInterval(clock)
      for (const room of rooms.values()) for (const seat of room.seats) {
        if (!seat.player) retire(room, seat)
      }
      for (const client of clients) {
        remove(client, false)
        client.ws.terminate()
      }
      wss.close()
      http.close(() => resolve())
      http.closeAllConnections()
    })
  }
  return {port: address.port, close}
}

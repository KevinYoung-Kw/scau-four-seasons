// SPDX-License-Identifier: GPL-3.0-only
'use strict'
const $ = (id) => document.getElementById(id)
const icon = (id, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`
const number = (n) => n.toLocaleString('en-US')
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const title = { banyan: '榕树类', broad: '阔叶树', flower: '开花乔木', cypress: '柏杉类', palm: '棕榈类' }
const hue = { banyan: '#19644b', broad: '#3b814c', flower: '#d16a92', cypress: '#264e4c', palm: '#a37a32' }
const hosts = {
  campus: '校园底图',
  hsnorth: '华山北侧',
  hsactivity: '华山活动区',
  hsfarm: '华山农场',
  hsyard: '华山院落',
  hscourts: '华山球场',
  hslane: '华山沿湖路',
  tsexpress: '泰山快递站',
  huijinggate: '东门与林下车场',
}
const all = D.trees,
  ids = new Map(),
  old = new Map(),
  trees = new Map()
const [left, topZ, right, bottom] = D.box
for (const r of all) {
  ids.set(r.id, r)
  if (r.alias) old.set(r.alias, r)
  if (r.earlier) old.set(r.earlier, r)
  if (r.row != null) trees.set(r.row, r)
}
const names = new Map(D.anchors.map((r) => [r.id, r]))
const aerial = new Image()
const game = D.game
const state = {
  x: (left + right) / 2,
  z: (topZ + bottom) / 2,
  s: 1,
  selected: nearest((left + right) / 2, (topZ + bottom) / 2, all)[0],
  result: all,
  paths: false,
  spot: null,
}
const frame = $('area')
$('play').hidden = $('seeTree').hidden = !game
$('play').href = game
$('version').textContent = '校区版本 · ' + D.world.slice(0, 12)
$('paths').hidden = !D.routes.length
for (const option of $('group').options) {
  if (
    (!D.contacts && option.value === 'review') ||
    (!D.neighborhood && ['upper-level', 'lower-level', 'nearby', 'no-level'].includes(option.value))
  )
    option.hidden = true
}
function historyAt(hash) {
  try {
    history.replaceState(null, '', '#' + hash)
  } catch {}
}
function drawCanvas(el) {
  const w = el.clientWidth,
    h = el.clientHeight
  if (!w || !h || !aerial.naturalWidth) return
  const d = Math.min(devicePixelRatio || 1, 2)
  if (el.width !== Math.round(w * d) || el.height !== Math.round(h * d)) {
    el.width = Math.round(w * d)
    el.height = Math.round(h * d)
  }
  const ctx = el.getContext('2d', { alpha: false })
  ctx.setTransform(d, 0, 0, d, 0, 0)
  ctx.fillStyle = '#d6dfd0'
  ctx.fillRect(0, 0, w, h)
  return { ctx, w, h }
}
function backdrop(ctx, w, h, x, z, s) {
  const ox = w * 0.5 + (left - x) * s,
    oy = h * 0.5 + (topZ - z) * s
  const sx = aerial.width / (right - left),
    sy = aerial.height / (bottom - topZ)
  const dx = Math.max(0, ox),
    dy = Math.max(0, oy)
  const dw = Math.min(w, ox + (right - left) * s) - dx,
    dh = Math.min(h, oy + (bottom - topZ) * s) - dy
  if (dw > 0 && dh > 0)
    ctx.drawImage(
      aerial,
      ((dx - ox) * sx) / s,
      ((dy - oy) * sy) / s,
      (dw * sx) / s,
      (dh * sy) / s,
      dx,
      dy,
      dw,
      dh,
    )
}
function dot(c, x, z, r, color, stroke = 'white', line = 2) {
  c.beginPath()
  c.arc(x, z, r, 0, Math.PI * 2)
  c.fillStyle = color
  c.fill()
  if (line) {
    c.lineWidth = line
    c.strokeStyle = stroke
    c.stroke()
  }
}
function marker(c, x, z, theme = '#ec7540') {
  dot(c, x, z, 18, '#ffffff38', '#fff9', 1.4)
  c.save()
  c.shadowBlur = 8
  c.shadowColor = '#071a1e99'
  dot(c, x, z, 7.8, theme, 'white', 3)
  c.restore()
}
function centerOn(x, z, s) {
  state.x = clamp(x, left, right)
  state.z = clamp(z, topZ, bottom)
  state.s = clamp(s, scaleMin(), 18)
  request()
}
function scaleMin() {
  return Math.min(frame.clientWidth / (right - left), frame.clientHeight / (bottom - topZ)) * 0.98
}
function fit() {
  centerOn((left + right) / 2, (topZ + bottom) / 2, scaleMin())
}
function pointToScreen(x, z) {
  return [
    frame.clientWidth * 0.5 + (x - state.x) * state.s,
    frame.clientHeight * 0.5 + (z - state.z) * state.s,
  ]
}
function screenToPoint(u, v) {
  return [
    state.x + (u - frame.clientWidth * 0.5) / state.s,
    state.z + (v - frame.clientHeight * 0.5) / state.s,
  ]
}
let pending = 0
function request() {
  if (!pending)
    pending = requestAnimationFrame(() => {
      pending = 0
      paint()
    })
}
// Reuse the authored 8 px/m travel tiles, decoding only visible pages.
const tex = new Map(),
  absent = new Set(),
  waiting = new Set()
function detail(c, w, h, x, z, s) {
  if (s < 1.18) return
  const minX = x - w / (2 * s),
    maxX = x + w / (2 * s),
    minZ = z - h / (2 * s),
    maxZ = z + h / (2 * s)
  const visible = []
  for (const page of D.tiles) {
    const [a, b, e, f] = page.box
    if (a >= maxX || e <= minX || b >= maxZ || f <= minZ || absent.has(page.image)) continue
    const width = Math.min(e, maxX) - Math.max(a, minX)
    const height = Math.min(f, maxZ) - Math.max(b, minZ)
    const cx = clamp(x, a, e) - x,
      cz = clamp(z, b, f) - z
    visible.push({ page, score: (width * height) / (1 + cx * cx + cz * cz) })
  }
  visible.sort((a, b) => b.score - a.score)
  const pages = visible.slice(0, w < 600 ? 2 : 4)
  const used = new Set(pages.map((r) => r.page.image))
  for (const key of tex.keys()) if (!used.has(key)) tex.delete(key)
  for (const { page } of pages) {
    const src = page.image
    if (tex.has(src) || waiting.has(src) || waiting.size >= 2) continue
    const img = new Image()
    img.decoding = 'async'
    waiting.add(src)
    img.onload = () => {
      waiting.delete(src)
      tex.set(src, img)
      request()
    }
    img.onerror = () => {
      waiting.delete(src)
      absent.add(src)
      request()
    }
    img.src = src
  }
  for (const { page } of pages.reverse()) {
    const img = tex.get(page.image)
    if (!img) continue
    const [a, b, e, f] = page.box
    const dx = Math.max(minX, a),
      dz = Math.max(minZ, b)
    const mx = Math.min(maxX, e) - dx,
      mz = Math.min(maxZ, f) - dz
    const u = img.width / (e - a),
      v = img.height / (f - b)
    c.drawImage(
      img,
      (dx - a) * u,
      (dz - b) * v,
      mx * u,
      mz * v,
      (dx - minX) * s,
      (dz - minZ) * s,
      mx * s,
      mz * s,
    )
  }
}
function paint() {
  const d = drawCanvas(frame)
  if (!d) return
  const { ctx: c, w, h } = d
  const s = state.s
  backdrop(c, w, h, state.x, state.z, s)
  detail(c, w, h, state.x, state.z, s)
  c.fillStyle = s > 1.2 ? 'rgba(242,247,230,.08)' : 'rgba(242,247,230,.17)'
  c.fillRect(0, 0, w, h)
  const ox = w / 2 - state.x * s,
    oy = h / 2 - state.z * s
  if (state.paths) {
    c.save()
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.beginPath()
    for (const route of D.routes) {
      for (const [i, [x, z]] of route.entries()) c[i ? 'lineTo' : 'moveTo'](ox + x * s, oy + z * s)
    }
    c.strokeStyle = '#102b29bb'
    c.lineWidth = 6
    c.stroke()
    c.strokeStyle = '#ffbf54'
    c.lineWidth = 3.5
    c.stroke()
    c.restore()
  }
  const r = clamp(s * 1.25, 1, 5.2),
    showEvery = state.result.length < 500 || s > 0.6
  const extra = showEvery ? 0 : 22
  const x0 = -extra,
    x1 = w + extra,
    y0 = -extra,
    y1 = h + extra
  c.save()
  if (!showEvery) c.globalAlpha = 0.76
  for (const rec of state.result) {
    const x = ox + rec.p[0] * s,
      z = oy + rec.p[2] * s
    if (x < x0 || x > x1 || z < y0 || z > y1) continue
    const color = rec.review ? '#cb622f' : hue[rec.shape]
    if (!showEvery) {
      c.fillStyle = color
      c.fillRect(x - 1, z - 1, 2, 2)
    } else
      dot(
        c,
        x,
        z,
        Math.max(r, state.result.length < 500 ? 3.8 : 1.7),
        color,
        '#fffef5',
        s > 1.05 || state.result.length < 500 ? 1.15 : 0,
      )
  }
  c.restore()
  if (state.spot) {
    const [x, z] = pointToScreen(...state.spot)
    c.beginPath()
    c.rect(x - 6, z - 6, 12, 12)
    c.strokeStyle = 'white'
    c.lineWidth = 3
    c.stroke()
    c.fillStyle = '#a63416'
    c.fill()
  }
  if (state.selected) {
    const rec = state.selected,
      [u, v] = pointToScreen(rec.p[0], rec.p[2])
    if (u > -25 && u < w + 25 && v > -25 && v < h + 25) {
      marker(c, u, v)
      const text = rec.row != null ? '#' + rec.row : title[rec.shape]
      c.font = 'bold 13px -apple-system, sans-serif'
      const tw = c.measureText(text).width + 19
      const ux = clamp(u - tw / 2, 5, w - tw - 5),
        uy = v < 68 ? v + 21 : v - 49
      c.beginPath()
      c.roundRect(ux, uy, tw, 26, 7)
      c.fillStyle = '#153e32'
      c.fill()
      c.fillStyle = 'white'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(text, ux + tw / 2, uy + 13.25)
    }
  }
  const len = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter((m) => m * s < 100).pop() || 1
  document.querySelector('.scale i').style.width = len * s + 'px'
  document.querySelector('.scale span').textContent = len >= 1000 ? len / 1000 + ' km' : len + ' m'
  $('zoomIn').disabled = s >= 18
  $('zoomOut').disabled = s <= scaleMin() + 0.001
  $('spot').textContent = state.paths ? '实走路线 · ' + D.routes.length + ' 次' : ''
}
function zoom(k, u = frame.clientWidth / 2, v = frame.clientHeight / 2) {
  const [x, z] = screenToPoint(u, v),
    s = clamp(state.s * k, scaleMin(), 18)
  centerOn(x - (u - frame.clientWidth / 2) / s, z - (v - frame.clientHeight / 2) / s, s)
}
$('fit').onclick = fit
$('zoomIn').onclick = () => zoom(1.65)
$('zoomOut').onclick = () => zoom(1 / 1.65)
$('focus').onclick = () => {
  const p = state.selected?.p
  if (p) centerOn(p[0], p[2], Math.max(state.s, 3))
}
$('paths').onclick = () => {
  $('paths').setAttribute('aria-pressed', (state.paths = !state.paths))
  request()
}
frame.onwheel = (e) => {
  e.preventDefault()
  zoom(Math.exp(-e.deltaY * 0.0019), e.offsetX, e.offsetY)
}
const pointers = new Map()
let drag = false,
  start
function pos(e) {
  const box = frame.getBoundingClientRect()
  return [e.clientX - box.left, e.clientY - box.top]
}
function pinch() {
  const [[x, z], [u, v]] = pointers.values()
  return [(x + u) / 2, (z + v) / 2, Math.hypot(u - x, v - z)]
}
frame.onpointerdown = (e) => {
  if (e.button !== 0) return
  frame.setPointerCapture(e.pointerId)
  start = pos(e)
  pointers.set(e.pointerId, start)
  drag = pointers.size > 1
}
frame.onpointermove = (e) => {
  if (!pointers.has(e.pointerId)) return
  const [u, v] = pointers.get(e.pointerId),
    [x, z] = pos(e)
  if (pointers.size > 1) {
    const [a, b, l] = pinch()
    pointers.set(e.pointerId, [x, z])
    const [q, r, t] = pinch()
    if (l > 4 && t > 4) {
      zoom(t / l, a, b)
      centerOn(state.x + (a - q) / state.s, state.z + (b - r) / state.s, state.s)
    }
  } else {
    if (Math.hypot(x - start[0], z - start[1]) > 4) drag = true
    if (drag) {
      centerOn(state.x + (u - x) / state.s, state.z + (v - z) / state.s, state.s)
      pointers.set(e.pointerId, [x, z])
    }
  }
}
frame.onpointercancel = (e) => {
  pointers.delete(e.pointerId)
  drag = true
}
frame.onlostpointercapture = (e) => pointers.delete(e.pointerId)
frame.onpointerup = (e) => {
  if (!pointers.has(e.pointerId)) return
  pointers.delete(e.pointerId)
  if (drag || pointers.size) return
  const [x, z] = screenToPoint(...pos(e))
  const [item, d] = nearest(x, z, state.result)
  if (item && d * state.s <= 22) select(item, Math.max(state.s, 1.5))
  else centerOn(x, z, state.s * 1.55)
}
frame.onkeydown = (e) => {
  const k = e.key
  if (!['+', '=', '-', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(k)) return
  e.preventDefault()
  if (k === 'Home') fit()
  else if (k.length === 1) zoom(k === '-' ? 1 / 1.6 : 1.6)
  else
    centerOn(
      state.x + (({ ArrowLeft: -1, ArrowRight: 1 }[k] || 0) * 88) / state.s,
      state.z + (({ ArrowUp: -1, ArrowDown: 1 }[k] || 0) * 88) / state.s,
      state.s,
    )
}
function nearest(x, z, records) {
  let best = null,
    dist = Infinity
  for (const r of records) {
    const d = (r.p[0] - x) ** 2 + (r.p[2] - z) ** 2
    if (d < dist) {
      best = r
      dist = d
    }
  }
  return [best, Math.sqrt(dist)]
}
function searchText(s) {
  return s.trim().toLowerCase().replace(/\s+/g, '')
}
const compact = (n) => Number(n.toFixed(3)).toString()
const cm = (n) => (n > 0 ? '+' : '') + (n * 100).toFixed(1) + ' cm'
const name = (r) => title[r.shape] || r.shape
const categories = {
  missing: '缺少近地面',
  nearby: '树旁有地面',
  'lower-level': '仅见下方表面',
  'upper-level': '仅见上方表面',
  'no-level': '需查源模型',
}
function formatSource(source) {
  if (!source) return '待核对'
  if (source[0] === 'glb') return 'GLB · ' + source[1] + ' / ' + source[2] + ' / 面 ' + source[5]
  if (source[0] === 'wsp') return 'WSP ' + source[1] + ' / 块 ' + source[2] + ' / 面 ' + source[4]
  return source.join(' / ')
}
function row(label, value, mono = false) {
  return value == null
    ? ''
    : `<div><dt>${esc(label)}</dt><dd${mono ? ' data-mono' : ''}>${esc(value)}</dd></div>`
}
function record() {
  const r = state.selected
  $('count').textContent = number(state.result.length) + ' 株'
  document.querySelector('.actions').hidden = !r
  $('focus').disabled = !r
  if (!r) {
    $('record').innerHTML =
      '<p class="note">这组筛选条件下没有树木。</p><button class="quiet" id="reset" style="margin-top:16px">查看全部</button>'
    $('reset').onclick = () => {
      clearFilters()
      applyFilter()
    }
    return
  }
  const g = r.review,
    addr = r.mesh || g?.nearby?.source || g?.source
  let extra = ''
  if (g) {
    const msg =
      g.kind === 'missing'
        ? '未找到树心旁的近水平面。可生成树根邻域报告，区分坡脚、多层结构和缺面。'
        : g.kind === 'nearby'
          ? `树心未直接找到近地面。向周围 35 cm 取 8 点，其中 ${Number(g.ringHits)} 点命中。${g.ringHits ? '参考来源指向邻近面。' : ''}`
          : g.deltaM != null
            ? `最近的可见面在树心${g.deltaM > 0 ? '下方' : '上方'} ${Math.abs(g.deltaM).toFixed(2)} m。请在原模型中确认楼层或花池。`
            : '上下 4 m 内没有命中可见面，请核对原模型。'
    extra = `<div class="note caution"><strong>待核对 · ${esc(categories[g.kind])}</strong>${msg}</div>`
  } else if (r.reservedBy) {
    extra = `<div class="note"><strong>地块保留树</strong>树位由${esc(hosts[r.reservedBy] || r.reservedBy)}维护，编辑前可查所属模型。</div>`
  } else {
    extra = `<div class="note"><strong>${r.relief ? '随坡面调整 ' + cm(r.relief) : r.alias ? '移栽前后均可查' : '树心与地面'}</strong>高差以树心为基准。正值表示树心高于参考面，斜坡、树池和多层结构需结合现场判断。</div>`
  }
  const [anchor, dist] = nearest(r.p[0], r.p[2], D.anchors)
  $('record').innerHTML =
    `<div class="tree-heading"><h2>${esc(name(r))} ${r.row == null ? '' : '<span>#' + r.row + '</span>'}</h2>
   <div class="tree-nav"><button id="prevTree" aria-label="上一株">${icon('next', 'back')}</button><button id="nextTree" aria-label="下一株">${icon('next')}</button></div></div>
   <code class="tree-id">${esc(r.id)}</code>
   <dl>${row('所属地块', hosts[r.host] || r.host)}
   ${row('最近地点', anchor.name + ' · ' + Math.round(dist) + ' m')}
   ${r.approach ? row('游戏入口', (r.approach.anchor ? names.get(r.approach.anchor).name : r.approach.nearby ? '附近干地' : '树旁') + ' · ' + r.approach.distance + ' m') : ''}
   ${row('坐标 X Y Z', r.p.map(compact).join('  '), true)}
   ${row('树高', compact(r.height) + ' m')}
   ${row(r.addresses?.before === r.alias ? '原址 ID' : r.addresses?.current === r.alias ? '现址 ID' : '另一地址', r.alias, true)}
   ${r.earlier ? row('初始 ID', r.earlier, true) : ''}
   ${row('物理支撑', r.support || '未记录', true)}
   ${row('支撑高差', r.residual == null ? '未记录' : cm(r.residual))}
   ${D.contacts ? row('可见面高差', r.gap == null ? '待核对' : cm(r.gap)) : ''}
   ${D.contacts ? row(g ? '参考来源' : '面片来源', formatSource(addr), true) : ''}
   </dl>${extra}`
  $('prevTree').onclick = () => nextTree(-1)
  $('nextTree').onclick = () => nextTree(1)
  $('prevTree').disabled = $('nextTree').disabled = state.result.length < 2
  const access = r.approach
  if (!access) return
  const fallback = access.anchor && names.get(access.anchor)
  const link = $('seeTree')
  link.firstChild.nodeValue = fallback || access.nearby ? '去附近' : '去树旁'
  link.href = game + '#' + (access.location || access.anchor)
  link.title = fallback ? '从' + fallback.name + '进入' : '从距树约 ' + access.distance + ' 米的干地进入'
}
function nextTree(d) {
  const a = state.result
  if (!a.length) return
  select(a[(a.indexOf(state.selected) + a.length + d) % a.length], Math.max(state.s, 2))
}
function select(r, scale, spot = null) {
  state.selected = r
  state.spot = spot
  if (r) {
    const [x, z] = spot || [r.p[0], r.p[2]]
    if (scale) centerOn(x, z, scale)
    historyAt('tree/' + encodeURIComponent(r.id))
  }
  record()
  request()
}
function clearFilters() {
  $('group').value = ''
  $('family').value = ''
  state.result = all
}
function goToTree(item) {
  clearFilters()
  select(item, 3.6)
}
for (const [key, label] of Object.entries(title)) {
  const opt = document.createElement('option')
  opt.value = key
  opt.textContent = label
  $('family').append(opt)
}
function applyFilter() {
  const g = $('group').value,
    f = $('family').value
  state.result = all.filter(
    (r) =>
      (!f || r.shape === f) &&
      (!g ||
        (g === 'soil'
          ? r.basis === 'forest' && Math.abs(r.residual) > 0.08
          : Object.hasOwn(categories, g)
            ? r.review?.kind === g
            : Boolean(r[g]))),
  )
  $('query').value = ''
  const r = nearest(state.x, state.z, state.result)[0]
  select(r, 0)
  if (!r) fit()
  else {
    const [u, v] = pointToScreen(r.p[0], r.p[2])
    if (u < 10 || v < 10 || u > frame.clientWidth - 10 || v > frame.clientHeight - 10)
      centerOn(r.p[0], r.p[2], state.s)
  }
}
$('family').onchange = $('group').onchange = applyFilter
$('resetAll').onclick = () => {
  clearFilters()
  fit()
  applyFilter()
}
let clearHint
function hint(s) {
  $('hint').textContent = s
  $('hint').hidden = false
  clearTimeout(clearHint)
  clearHint = setTimeout(() => ($('hint').hidden = true), 3600)
}
$('lookup').onsubmit = (e) => {
  e.preventDefault()
  const raw = $('query').value.trim(),
    q = searchText(raw)
  if (!q) return hint('请输入树号、ID、地点或坐标')
  const nums = raw.match(/^\s*(-?(?:\d+\.?\d*|\.\d+))\s*(?:[,，]|\s)\s*(-?(?:\d+\.?\d*|\.\d+))\s*$/)
  const num = q.replace(/^#/, '')
  const r =
    ids.get(q) ||
    old.get(q) ||
    (/^\d+$/.test(num) && trees.get(Number(num))) ||
    all.find((t) => t.id.toLowerCase() === q)
  if (r) {
    goToTree(r)
    if (old.has(q)) hint('另一地址已定位到 #' + r.row)
    else $('hint').hidden = true
    $('query').blur()
    return
  }
  const anchor =
    names.get(q) ||
    D.anchors.find((a) => searchText(a.name) === q) ||
    D.anchors.find((a) => searchText(a.name).includes(q))
  if (nums || anchor) {
    const [x, z] = nums ? [+nums[1], +nums[2]] : [anchor.p[0], anchor.p[2]]
    if (x < left || x > right || z < topZ || z > bottom) return hint('坐标在已装配的校园范围之外')
    const [target, m] = nearest(x, z, all)
    clearFilters()
    select(target, Math.min(4, (Math.min(frame.clientWidth, frame.clientHeight) * 0.38) / Math.max(1, m)), [
      x,
      z,
    ])
    hint((anchor ? anchor.name : '指定点') + ' · 最近一株距此 ' + m.toFixed(1) + ' m')
    $('query').blur()
    return
  }
  hint('未找到记录，可试试 3492 或 西园')
}
$('copyID').onclick = async () => {
  const id = state.selected.id
  try {
    if (!navigator.clipboard?.writeText) throw Error()
    await navigator.clipboard.writeText(id)
  } catch {
    const sel = getSelection(),
      range = document.createRange()
    range.selectNodeContents(document.querySelector('.tree-id'))
    sel.removeAllRanges()
    sel.addRange(range)
    if (!document.execCommand('copy')) return hint('已选中树木 ID，可直接复制')
    sel.removeAllRanges()
  }
  const button = $('copyID')
  button.innerHTML = '已复制'
  setTimeout(() => (button.innerHTML = icon('copy') + '复制 ID'), 1400)
}
$('downloadTree').onclick = () => {
  const r = state.selected
  const obj = {
    schema: 1,
    kind: 'tree',
    world: D.world,
    query: { schema: 1, kind: 'tree', id: r.id },
    tree: r,
  }
  const a = document.createElement('a')
  a.download = `五山树木-${r.row ?? r.id}.json`
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
$('summary').textContent =
  `全校 ${number(all.length)} 株 · ${D.aliases} 组新旧地址` +
  (D.contacts ? ` · 橙色小点为 ${all.filter((r) => r.review).length} 株待核对树木` : '')
function init() {
  const [kind, value] = location.hash.slice(1).split('/')
  if (kind === 'tree' && value) {
    let record
    try {
      const key = decodeURIComponent(value)
      record = ids.get(key) || old.get(key) || trees.get(+key)
    } catch {}
    if (record) {
      goToTree(record)
      return
    }
  }
  clearFilters()
  fit()
  record()
  request()
}
const resize = new ResizeObserver(() => {
  state.s = clamp(state.s, scaleMin(), 18)
  request()
})
resize.observe($('map'))
window.addEventListener('hashchange', init)
aerial.onload = request
aerial.src = D.aerial
init()

// CF-Server-Monitor 版的端到端验收：本地起一个「最小 CFSM Worker」桩（HTTP + WebSocket），
// 伺服 dist/（`npm run build` 的 CFSM 产物），再用无头 Chrome 逐项断 DOM / 请求 / WS 行为。
//
// 用法：node tools/verify_cfsm.mjs [port=5403]
//
// 覆盖：
//   ① 匿名公开站：/api/config、/api/servers 各只请求一次；WS subscribe=all + subscribe ids；
//      卡片默认延迟档（三网延迟来自窗口数组）、概览「本月流量」、分组 / 搜索写回 hash；
//      batchUpdate 合并、断线重连重发 subscribe 且不补 REST；无 /api/me、/api/nodes/* 请求。
//   ② 列表 → 详情：hash 路由 #/server/<uuid>；WS 切单台订阅；/api/history/all 只在该页请求；
//      详情为「本月流量」+ 计费 / 到期；延迟页签写回 ?tab=latency、刻度正常、只在超时点断线。
//   ③ 深链直开详情：不请求 /api/servers；只请求 /api/server?id= 一次；WS 订阅单台。
//   ④ 登录站长：主题设置齿轮、三组五字段弹窗、合并写 rakugaki 键、立即生效、恢复默认不落 themeMode。
//   ⑤ 私有站未登录跳 /admin#/admin；⑦ 登录后可用 7 天历史。
//   ⑥ 跟随站点外观 preferred_theme=dark；⑧ Turnstile 全流程；⑨ 手机 390 无横向溢出。
import { createServer } from "node:http"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { extname, join, normalize, resolve as resolvePath } from "node:path"
import { tmpdir } from "node:os"
import { spawn } from "node:child_process"
import { setTimeout as sleep } from "node:timers/promises"

const PORT = Number(process.argv[2] || 5403)
const CDP_PORT = PORT + 4100
const DIST = resolvePath("dist")
const SHOT_DIR = process.env.CFSM_SHOT_DIR || ""
const FLAGS_DIR = process.env.CFSM_FLAGS_DIR || ""

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
}

/* ------------------------------------------------------------------ 夹具 */

const ID_A = "11111111-1111-4111-8111-111111111111"
const ID_B = "22222222-2222-4222-8222-222222222222"
const ID_C = "33333333-3333-4333-8333-333333333333"

const NOW = Date.now()
const WINDOW_TS = [NOW - 5 * 60_000, NOW - 4 * 60_000, NOW - 3 * 60_000, NOW - 2 * 60_000, NOW - 60_000, NOW]

function makeServers() {
  const base = (over) => ({
    tags: "",
    auto_renewal: "0",
    wss_report_interval: 2,
    is_hidden: "0",
    load_avg: "0.10 0.20 0.30",
    swap_total: 1024,
    swap_used: 64,
    processes: 180,
    tcp_conn: 24,
    udp_conn: 6,
    ping_ct: 43,
    ping_cu: 52,
    ping_cm: 61,
    ping_bd: 88,
    ping_node_1: 31,
    ping_node_2: 0,
    loss_ct: 0,
    loss_cu: 0,
    loss_cm: 0,
    loss_bd: 0,
    loss_node_1: 0,
    cpu_cores: 2,
    cpu_info: "Intel Xeon E5",
    arch: "x86_64",
    os: "Ubuntu 22.04",
    kernel_version: "6.8.0-57-generic",
    agent_version: "1.3.1",
    traffic_calc_type: "total",
    reset_day: 1,
    report_interval: 60,
    ping: WINDOW_TS.map((ts, i) => ({ ts, ct: 41 + i, cu: 52 + i, cm: 61 + i, bd: 88 + i })),
    loss: WINDOW_TS.map((ts, i) => ({ ts, ct: 0, cu: i === 0 ? 0 : 33, cm: 0, bd: 0 })),
    ...over,
  })
  return [
    base({
      id: ID_A,
      name: "东京一",
      server_group: "日本",
      region: "JP",
      sort_order: 1,
      price: "30.00",
      currency: "¥",
      billing_cycle: "month",
      expire_date: "2027-01-15",
      traffic_limit: "1024",
      cpu: 23.4,
      ram_total: 2048,
      ram_used: 1024,
      disk_total: 40960,
      disk_used: 10240,
      net_in_speed: 524288,
      net_out_speed: 131072,
      net_rx: 1099511627776,
      net_tx: 274877906944,
      net_rx_monthly: 322122547200,
      net_tx_monthly: 107374182400,
      boot_time: String(NOW - 400000 * 1000),
      last_updated: NOW - 10_000,
      timestamp: NOW - 10_000,
    }),
    base({
      id: ID_B,
      name: "大阪二",
      server_group: "日本",
      region: "JP",
      sort_order: 2,
      price: "12.5",
      currency: "$",
      billing_cycle: "year",
      expire_date: "2026-06-30",
      traffic_limit: "2048",
      cpu: 8.2,
      ram_total: 1024,
      ram_used: 512,
      disk_total: 20480,
      disk_used: 5120,
      net_in_speed: 262144,
      net_out_speed: 65536,
      net_rx: 549755813888,
      net_tx: 137438953472,
      net_rx_monthly: 107374182400,
      net_tx_monthly: 53687091200,
      boot_time: String(NOW - 200000 * 1000),
      last_updated: NOW - 20_000,
      timestamp: NOW - 20_000,
    }),
    base({
      id: ID_C,
      name: "法兰克福三",
      server_group: "德国",
      region: "DE",
      sort_order: 3,
      price: "0",
      currency: "¥",
      billing_cycle: "month",
      expire_date: "",
      traffic_limit: "0",
      cpu: 55.5,
      ram_total: 4096,
      ram_used: 3072,
      disk_total: 81920,
      disk_used: 61440,
      net_in_speed: 0,
      net_out_speed: 0,
      net_rx: 1048576,
      net_tx: 1048576,
      net_rx_monthly: 1048576,
      net_tx_monthly: 1048576,
      boot_time: String(NOW - 300000 * 1000),
      last_updated: NOW - 3 * 3600_000,
      timestamp: NOW - 3 * 3600_000,
      ping: [],
      loss: [],
    }),
  ]
}

function makeHistory(id) {
  const rows = []
  const n = 48
  const step = (6 * 3600_000) / n
  for (let i = 0; i < n; i++) {
    const timestamp = Math.floor(NOW - 6 * 3600_000 + i * step)
    const wave = (base, amp) => Math.round((base + amp * Math.sin(i / 4.2)) * 10) / 10
    rows.push({
      timestamp,
      cpu: wave(23, 12),
      ram_used: 1024 + Math.round(120 * Math.sin(i / 6)),
      disk_used: 10240 + i * 10,
      net_in_speed: Math.max(0, Math.round(524288 + 200000 * Math.sin(i / 3))),
      net_out_speed: Math.max(0, Math.round(131072 + 60000 * Math.sin(i / 5))),
      tcp_conn: 20 + (i % 9),
      udp_conn: 4 + (i % 3),
      processes: 180 + (i % 5),
      swap_total: 1024,
      swap_used: 64,
      load_avg: "0.10 0.20 0.30",
      ping_ct: i === 30 ? null : 42 + (i % 5),
      ping_cu: 53 + (i % 7),
      ping_cm: 62 + (i % 9),
      ping_bd: 87 + (i % 6),
      loss_ct: i === 30 ? 100 : 0,
      loss_cu: i === 20 ? 50 : 0,
      loss_cm: 0,
      loss_bd: 0,
      ping_node_1: i % 2 === 0 ? 30 + (i % 4) : false,
      loss_node_1: i % 2 === 0 ? 0 : false,
      region: "JP",
      kernel_version: "6.8.0-57-generic",
    })
  }
  return id === ID_A ? rows : []
}

const state = {
  siteConfig: {
    version: "2.8.8",
    is_public: true,
    authorization: false,
    turnstile_enabled: false,
    turnstile_login_enabled: false,
    turnstile_site_key: "",
    site_title: "东京探针站",
    preferred_theme: "auto",
    theme_options: {},
    custom_ct_name: "电信",
    custom_cu_name: "联通",
    custom_cm_name: "移动",
    custom_bd_name: "BGP",
    node_1_name: "Node 1",
    node_2_name: "Node 2",
    node_3_name: "Node 3",
    node_4_name: "Node 4",
    frontend_ws_timeout_minutes: 0,
    long_history_points: 120,
  },
  servers: makeServers(),
  history: { [ID_A]: makeHistory(ID_A), [ID_B]: [], [ID_C]: [] },
}

/* ------------------------------------------------------------------ 请求日志 */

const log = { requests: [], wsConnections: [], wsClientMessages: [] }
const countPath = (pathname) => log.requests.filter((r) => r.pathname === pathname).length

function resetLog() {
  log.requests.length = 0
  log.wsConnections.length = 0
  log.wsClientMessages.length = 0
}

/* ------------------------------------------------------------------ WebSocket（最小实现） */

const sockets = new Set()

function wsSend(socket, text) {
  if (socket.destroyed) return
  const data = Buffer.from(text, "utf8")
  let header
  if (data.length < 126) {
    header = Buffer.from([0x81, data.length])
  } else if (data.length < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(data.length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x81
    header[1] = 127
    header.writeBigUInt64BE(BigInt(data.length), 2)
  }
  socket.write(Buffer.concat([header, data]))
}

function broadcastBatch(updates) {
  for (const conn of sockets) {
    if (conn.closed) continue
    const subscribe = conn.subscribe
    const targets = updates.filter((u) => subscribe === "all" || u.serverId === subscribe)
    if (targets.length > 0) wsSend(conn.socket, JSON.stringify({ type: "batchUpdate", ts: Date.now(), updates: targets }))
  }
}

function handleWsFrame(conn, opcode, payload) {
  if (opcode === 8) {
    conn.closed = true
    try { conn.socket.end() } catch { /* 忽略 */ }
    return
  }
  if (opcode === 9) {
    const h = Buffer.from([0x8a, payload.length])
    try { conn.socket.write(Buffer.concat([h, payload])) } catch { /* 忽略 */ }
    return
  }
  if (opcode !== 1) return
  let msg = null
  try { msg = JSON.parse(payload.toString("utf8")) } catch { return }
  log.wsClientMessages.push({ subscribe: conn.subscribe, msg })
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  const pathname = url.pathname
  const isAuthed = () => {
    const cookie = req.headers.cookie || ""
    if (/(?:^|;\s*)cfsm_auth=ok(?:;|$)/.test(cookie)) return true
    return (req.headers.authorization || "") === "Bearer test-jwt"
  }

  if (pathname.startsWith("/api/")) {
    const chunks = []
    req.on("data", (c) => chunks.push(c))
    req.on("end", () => {
      let body = null
      const rawBody = Buffer.concat(chunks).toString("utf8")
      if (rawBody) { try { body = JSON.parse(rawBody) } catch { body = rawBody } }
      log.requests.push({
        method: req.method,
        pathname,
        search: url.search,
        body,
        hdrs: {
          tsToken: String(req.headers["x-turnstile-token"] || ""),
          tsVerified: String(req.headers["x-turnstile-verified"] || ""),
          auth: String(req.headers.authorization || ""),
        },
      })
      const json = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" })
        res.end(JSON.stringify(data))
      }
      const cfg = state.siteConfig
      const authed = isAuthed()
      const tsOn = cfg.turnstile_enabled === true
      const tsToken = String(req.headers["x-turnstile-token"] || "")
      const tsVerified = String(req.headers["x-turnstile-verified"] || "")
      if (pathname === "/api/config") {
        if (tsOn && tsToken && tsToken !== "good-token") return json(403, { error: "Invalid turnstile token" })
        const issued = tsOn && tsToken === "good-token"
        const verified = tsOn ? tsVerified === "vtok" || issued : false
        return json(200, {
          ...cfg,
          authorization: authed,
          verified,
          ...(issued ? { turnstile_verified: "vtok" } : {}),
        })
      }
      if (tsOn && tsVerified !== "vtok") return json(403, { error: "Turnstile verification required" })
      if (pathname === "/api/theme_options" && req.method === "POST") {
        if (!authed) return json(401, { error: "Unauthorized" })
        if (!body || typeof body.theme_options !== "object" || Array.isArray(body.theme_options) || body.theme_options === null) {
          return json(400, { error: "invalidThemeOptionsFormat" })
        }
        cfg.theme_options = body.theme_options
        return json(200, { success: true, theme_options: cfg.theme_options, message: "updateSuccess" })
      }
      if (!cfg.is_public && !authed) return json(401, { error: "Unauthorized" })
      if (pathname === "/api/servers") {
        return json(200, {
          servers: state.servers,
          stats: { total: 3, online: 2, offline: 1, globalSpeedIn: 786432, globalSpeedOut: 196608, globalNetTx: 0, globalNetRx: 0 },
          regionStats: { JP: 2, DE: 1 },
          sysConfig: { show_price: true, show_expire: true, show_tf: true, show_three_net_details: true, long_history_points: 120 },
        })
      }
      if (pathname === "/api/server") {
        const id = url.searchParams.get("id")
        const serverRow = state.servers.find((s) => s.id === id)
        if (!id) return json(400, { error: "Missing ID" })
        if (!serverRow) return json(404, { error: "Server not found" })
        return json(200, { ...serverRow, sysConfig: { long_history_points: 120 } })
      }
      if (pathname === "/api/history/all") {
        const id = url.searchParams.get("id")
        const hours = Number(url.searchParams.get("hours") || "24")
        if (!id) return json(400, { error: "Missing ID" })
        if (hours > 24 && !authed) return json(401, { error: "Unauthorized" })
        return json(200, state.history[id] || [])
      }
      return json(404, { error: "Not found" })
    })
    return
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
    return res.end("<!doctype html><title>admin stub</title><body>admin</body>")
  }
  if (pathname.startsWith("/flags/")) {
    const code = pathname.slice("/flags/".length)
    const file = /^[a-z0-9-]+\.svg$/.test(code) && FLAGS_DIR ? join(FLAGS_DIR, code) : ""
    res.writeHead(200, { "Content-Type": "image/svg+xml" })
    if (file && existsSync(file)) return res.end(readFileSync(file))
    return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="18"><rect width="24" height="18" fill="#888"/></svg>')
  }
  if (pathname.startsWith("/assets/")) {
    const full = join(DIST, normalize(pathname).replace(/^(\.\.[/\\])+/, ""))
    if (!existsSync(full) || statSync(full).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" })
      return res.end("Not Found")
    }
    res.writeHead(200, { "Content-Type": TYPES[extname(full)] ?? "application/octet-stream", "Cache-Control": "no-store" })
    return res.end(readFileSync(full))
  }
  // 首页 / 其它：index.html（按 CFSM Worker 的样子把 <title> 注入站名）
  const html = readFileSync(join(DIST, "index.html"), "utf8").replace(/<title>.*?<\/title>/i, `<title>${state.siteConfig.site_title}</title>`)
  res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" })
  res.end(html)
})

server.on("upgrade", (req, socket) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  if (url.pathname !== "/api/ws") return socket.destroy()
  const key = req.headers["sec-websocket-key"] || ""
  const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  )
  const conn = {
    socket,
    subscribe: url.searchParams.get("subscribe") || "all",
    token: url.searchParams.get("token") || "",
    closed: false,
  }
  sockets.add(conn)
  log.wsConnections.push({ subscribe: conn.subscribe, token: conn.token })
  wsSend(socket, JSON.stringify({ type: "hello", ts: Date.now(), subscribed: conn.subscribe }))

  let buf = Buffer.alloc(0)
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk])
    for (;;) {
      if (buf.length < 2) break
      const opcode = buf[0] & 0x0f
      const masked = (buf[1] & 0x80) !== 0
      const len0 = buf[1] & 0x7f
      let offset = 2
      let len = len0
      if (len0 === 126) {
        if (buf.length < 4) break
        len = buf.readUInt16BE(2)
        offset = 4
      } else if (len0 === 127) {
        if (buf.length < 10) break
        len = Number(buf.readBigUInt64BE(2))
        offset = 10
      }
      let mask = null
      if (masked) {
        if (buf.length < offset + 4) break
        mask = buf.subarray(offset, offset + 4)
        offset += 4
      }
      if (buf.length < offset + len) break
      const payload = Buffer.from(buf.subarray(offset, offset + len))
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
      buf = buf.subarray(offset + len)
      handleWsFrame(conn, opcode, payload)
    }
  })
  socket.on("close", () => { conn.closed = true; sockets.delete(conn) })
  socket.on("error", () => { conn.closed = true; sockets.delete(conn) })
})

/* ------------------------------------------------------------------ 浏览器 */

async function startBrowser() {
  const CHROME = [
    process.env.CHROME_PATH || "",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/opt/google/chrome/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].find((p) => p && existsSync(p)) || "chrome"
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${CDP_PORT}`,
      "--remote-allow-origins=*",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--hide-scrollbars",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--no-proxy-server",
      `--user-data-dir=${join(tmpdir(), `cfsm-rakugaki-verify-${CDP_PORT}-${Date.now()}`)}`,
      "--no-sandbox",
      "about:blank",
    ],
    { stdio: "ignore" },
  )
  let wsUrl = null
  for (let i = 0; i < 80 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl
    } catch { /* 等 Chrome 起来 */ }
    if (!wsUrl) await sleep(250)
  }
  if (!wsUrl) throw new Error("Chrome 没起来")
  let id = 0
  const pending = new Map()
  const ws = new WebSocket(wsUrl)
  await new Promise((r) => { ws.onopen = r })
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  }
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id
      pending.set(i, res)
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  const evalJS = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) {
      return { __error: r.result.exceptionDetails.text + " " + (r.result.exceptionDetails.exception?.description || "") }
    }
    return r.result?.result?.value
  }
  const waitFor = async (expr, timeoutMs = 8000, every = 100) => {
    const until = Date.now() + timeoutMs
    for (;;) {
      const v = await evalJS(expr)
      if (v) return v
      if (Date.now() > until) return null
      await sleep(every)
    }
  }
  return { chrome, send, evalJS, waitFor, ws }
}

const results = []
function assert(name, cond, detail = "") {
  results.push({ name, ok: Boolean(cond), detail })
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`)
}

async function shot(b, name) {
  if (!SHOT_DIR) return
  mkdirSync(SHOT_DIR, { recursive: true })
  const r = await b.send("Page.captureScreenshot", { format: "png" })
  if (r.result?.data) writeFileSync(join(SHOT_DIR, name), Buffer.from(r.result.data, "base64"))
}

async function gotoFresh(b, url, cookie) {
  await b.send("Page.navigate", { url: "about:blank" })
  await sleep(120)
  await b.send("Network.clearBrowserCookies")
  await b.send("Storage.clearDataForOrigin", { origin: `http://127.0.0.1:${PORT}`, storageTypes: "local_storage" })
  if (cookie) await b.send("Network.setCookie", { name: "cfsm_auth", value: "ok", url: `http://127.0.0.1:${PORT}/` })
  resetLog()
  await b.send("Page.navigate", { url })
  await sleep(150)
}

const CARDS = `document.querySelectorAll('[data-node-card]').length`

async function main() {
  if (!existsSync(join(DIST, "index.html"))) throw new Error("先 npm run build（CFSM 产物在 dist/）")
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r))
  const b = await startBrowser()
  await b.send("Runtime.enable")
  await b.send("Page.enable")
  await b.send("Network.enable")
  await b.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: Number(process.env.CFSM_DPR || 1), mobile: false })
  const base = `http://127.0.0.1:${PORT}`

  // 硬看门狗：Linux 上 headless Chrome / CDP 偶发卡住时别把作业挂到 6 分钟超时。
  let lastStage = "启动"
  const WATCHDOG_MS = Number(process.env.VERIFY_WATCHDOG_MS || 300000)
  const watchdog = setTimeout(() => {
    console.error(`\n⏱ 验收脚本超过 ${Math.round(WATCHDOG_MS / 1000)}s 仍未结束（最后阶段：${lastStage}），中止`)
    try { b.chrome.kill() } catch { /* 忽略 */ }
    try { server.close() } catch { /* 忽略 */ }
    process.exit(2)
  }, WATCHDOG_MS)
  watchdog.unref?.()

  try {
    /* ============================================================ ① 匿名公开站 */
    lastStage = "① 匿名公开站"; console.log("▶ " + lastStage)
    state.siteConfig.is_public = true
    await gotoFresh(b, `${base}/#/`)
    const ready = await b.waitFor(`${CARDS} >= 2`, 10000)
    assert("① 列表页渲染出卡片", ready, `cards=${await b.evalJS(CARDS)}`)
    await sleep(600)
    assert("① /api/config 只请求 1 次", countPath("/api/config") === 1, `实际 ${countPath("/api/config")}`)
    assert("① /api/servers 只请求 1 次", countPath("/api/servers") === 1, `实际 ${countPath("/api/servers")}`)
    assert("① 没有 /api/me、/api/themes/* 请求", !log.requests.some((r) => r.pathname === "/api/me" || r.pathname.startsWith("/api/themes")))
    assert("① 没有 /api/nodes/* 请求", !log.requests.some((r) => r.pathname.startsWith("/api/nodes")))
    assert("① 列表页没有任何历史接口请求", countPath("/api/history/all") === 0 && countPath("/api/server") === 0)

    const wsAll = log.wsConnections.filter((w) => w.subscribe === "all")
    assert("① WS 建连一次且 subscribe=all", log.wsConnections.length === 1 && wsAll.length === 1, JSON.stringify(log.wsConnections))
    const subMsg = log.wsClientMessages.find((m) => m.msg?.type === "subscribe")
    assert(
      "① 建连后发了 subscribe 消息且 ids 含全部服务器 id",
      Boolean(subMsg) && subMsg.msg.scope === "all" && Array.isArray(subMsg.msg.ids) && [ID_A, ID_B, ID_C].every((x) => subMsg.msg.ids.includes(x)),
      JSON.stringify(subMsg?.msg),
    )

    const cardsText = await b.evalJS(`[...document.querySelectorAll('[data-node-card]')].map(c=>c.innerText).join(' || ')`)
    assert("① 卡片含节点名（东京一 / 大阪二）", /东京一/.test(cardsText) && /大阪二/.test(cardsText))
    assert("① 卡片含 CPU 读数（23%）", /23%/.test(cardsText), cardsText.replace(/\s+/g, " ").slice(0, 160))
    const orderTexts = await b.evalJS(`[...document.querySelectorAll('[data-node-card]')].map(c => c.innerText)`)
    assert("① 离线节点沉底（法兰克福三排在最后）", /法兰克福三/.test(orderTexts[orderTexts.length - 1]), JSON.stringify(orderTexts.map((t) => t.slice(0, 10))))
    const bodyText = await b.evalJS(`document.body.innerText`)
    assert("① 概览有「本月流量」、没有「今日流量」", /本月流量/.test(bodyText) && !/今日流量/.test(bodyText))
    assert("① 列表页有概览卡片行与分组标签行（默认 bothBudget）", (await b.evalJS(`document.querySelectorAll('.summary-strip').length`)) === 1 && (await b.evalJS(`document.querySelectorAll('[aria-label="分组"] button').length`)) >= 2)
    assert("① 页脚有 Powered by CF-Server-Monitor", /Powered by CF-Server-Monitor/.test(bodyText))
    const linkTitle = await b.evalJS(`document.querySelector('.powered-by a')?.getAttribute('title') || ''`)
    assert("① Powered by 链接 title 带 version", /v2\.8\.8/.test(linkTitle), linkTitle)
    const creditText = await b.evalJS(`document.querySelector('.theme-credit')?.innerText.trim() || ''`)
    assert("① 页脚署名是 Rakugaki / CFSM（无 Theme: 前缀）", creditText === "Rakugaki / CFSM", creditText)
    const flagInfo = await b.evalJS(`(() => { const img = document.querySelector('[data-node-card] img[alt="JP"]'); return img ? { src: img.getAttribute('src'), nw: img.naturalWidth } : null })()`)
    assert("① 旗帜走 /flags/jp.svg（小写）且加载成功", Boolean(flagInfo) && /\/flags\/jp\.svg$/.test(flagInfo.src) && flagInfo.nw > 0, JSON.stringify(flagInfo))
    assert("① 卡片默认是延迟档：有 [data-latency] 块", (await b.evalJS(`document.querySelectorAll('[data-node-card] [data-latency]').length`)) >= 1)
    const lat = await b.evalJS(`(() => { const el = document.querySelector('[data-node-card] [data-latency]'); if (!el) return null; return { names: [...el.querySelectorAll('[data-probe-name]')].map(n => n.textContent.trim()), text: el.innerText } })()`)
    assert("① 卡面三网延迟来自 window 数组（电信/联通/移动）", Boolean(lat) && lat.names.includes("电信") && lat.names.includes("联通") && lat.names.includes("移动"), JSON.stringify(lat?.names))
    assert("① 延迟块出现丢包（联通 27.5% = 窗口均值）", Boolean(lat) && /27\.5%/.test(lat.text), lat?.text)
    const sparks = await b.evalJS(`(() => { const el = document.querySelector('[data-node-card] [data-latency]'); if (!el) return null; return [...el.children].map(r => ({ text: r.innerText || '', lines: r.querySelectorAll('polyline').length })) })()`)
    const cuSpark = sparks?.find((r) => /联通/.test(r.text))
    assert("① 持续丢包的线路迷你走势线仍连续（loss>0 不断线，不空白）", Boolean(cuSpark) && cuSpark.lines === 1, JSON.stringify(sparks))

    // 分组标签：点「日本」→ 2 台；点「全部」→ 3 台
    const groupTabs = await b.evalJS(`[...document.querySelectorAll('[aria-label="分组"] button')].map(x => x.innerText.trim())`)
    assert("① 分组标签行含 全部/日本/德国", groupTabs.some((t) => t.includes("全部")) && groupTabs.some((t) => t.includes("日本")) && groupTabs.some((t) => t.includes("德国")), JSON.stringify(groupTabs))
    await b.evalJS(`(() => { const t=[...document.querySelectorAll('[aria-label="分组"] button')].find(x=>x.innerText.includes('日本')); t?.click(); return Boolean(t) })()`)
    await sleep(400)
    assert("① 点「日本」分组：列表收窄到 2 台且 hash 带 group", (await b.evalJS(CARDS)) === 2 && String(await b.evalJS(`decodeURIComponent(location.hash)`)).includes("group=日本"), String(await b.evalJS(`decodeURIComponent(location.hash)`)))
    await b.evalJS(`(() => { const t=[...document.querySelectorAll('[aria-label="分组"] button')].find(x=>x.innerText.includes('全部')); t?.click(); return Boolean(t) })()`)
    await sleep(400)
    assert("① 点「全部」分组：回到 3 台", (await b.evalJS(CARDS)) === 3)

    // 搜索：输入「大阪」→ 只剩一台，词写进 hash 地址（?q=），清掉回 3 台
    await b.evalJS(`(() => { const el=document.querySelector('input[type="search"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,'大阪'); el.dispatchEvent(new Event('input',{bubbles:true})); return true })()`)
    const filtered = await b.waitFor(`${CARDS} === 1`, 3000)
    assert("① 搜索过滤：大阪 → 只剩 1 台", filtered, `cards=${await b.evalJS(CARDS)}`)
    await sleep(450)
    assert("① 搜索词写进 hash 地址（?q=大阪）", String(await b.evalJS(`decodeURIComponent(location.hash)`)).includes("q=大阪"), String(await b.evalJS(`decodeURIComponent(location.hash)`)))
    await b.evalJS(`(() => { const el=document.querySelector('input[type="search"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,''); el.dispatchEvent(new Event('input',{bubbles:true})); return true })()`)
    const cleared = await b.waitFor(`${CARDS} === 3`, 3000)
    assert("① 清空搜索词后回到 3 台", cleared)

    // 地球开关
    assert("① 顶栏有地球开关且地球渲染中", (await b.evalJS(`document.querySelectorAll('.globe-toggle').length`)) === 1 && (await b.evalJS(`document.querySelectorAll('.globe-zone').length`)) >= 3)

    // WS 推送合并
    const rec = state.servers[0]
    rec.cpu = 71.9
    rec.net_in_speed = 1048576
    rec.last_updated = Date.now()
    broadcastBatch([{ serverId: ID_A, samples: [{ ts: Date.now(), data: { cpu: 71.9, net_in_speed: 1048576, net_out_speed: 131072 } }] }])
    const updated = await b.waitFor(`document.body.innerText.includes('71.9%')`, 3000)
    assert("① WS 样本合并进界面（CPU 71.9%）", updated)
    await sleep(2500)
    assert("① WS 正常时不产生额外 REST 请求", countPath("/api/servers") === 1 && countPath("/api/config") === 1, `servers=${countPath("/api/servers")} config=${countPath("/api/config")}`)

    // WS 断开 → 自动重连并重发 subscribe，不补 REST
    const wsAllBeforeDrop = log.wsConnections.filter((w) => w.subscribe === "all").length
    const msgBeforeDrop = log.wsClientMessages.length
    for (const c of [...sockets]) {
      if (!c.closed && c.subscribe === "all") { c.closed = true; try { c.socket.destroy() } catch { /* 忽略 */ } }
    }
    const dropDeadline = Date.now() + 5000
    let reconnected = false
    while (Date.now() < dropDeadline) {
      if (log.wsConnections.filter((w) => w.subscribe === "all").length > wsAllBeforeDrop) { reconnected = true; break }
      await sleep(100)
    }
    assert("① WS 断开后自动重连（subscribe=all）", reconnected, `conns=${log.wsConnections.length}`)
    await sleep(300)
    const resub = log.wsClientMessages.slice(msgBeforeDrop).find((m) => m.msg?.type === "subscribe")
    assert("① 重连后重新发 subscribe 且 ids 齐全", Boolean(resub) && resub.msg.ids?.includes(ID_A) && resub.msg.ids?.includes(ID_B), JSON.stringify(resub?.msg))
    assert("① 重连不补发 REST 请求", countPath("/api/servers") === 1 && countPath("/api/config") === 1)

    await shot(b, "cfsm-home-anon.png")

    /* ============================================================ ② 列表 → 详情 */
    lastStage = "② 列表 → 详情"; console.log("▶ " + lastStage)
    // 让第一张卡是东京一（WS 推送后重置夹具、重新加载列表）
    await gotoFresh(b, `${base}/#/`)
    await b.waitFor(`${CARDS} >= 2`, 10000)
    await sleep(400)
    const wsBefore = log.wsConnections.length
    await b.evalJS(`document.querySelector('[data-node-card]').click(); true`)
    const opened = await b.waitFor(`location.hash.startsWith('#/server/')`, 3000)
    assert("② 点卡片后地址变 hash 路由 #/server/<uuid>", opened, String(await b.evalJS(`location.hash`)))
    assert("② 地址里是真实 uuid", /#\/server\/11111111-1111-4111-8111-111111111111/.test(String(await b.evalJS(`location.hash`))))
    const detailReady = await b.waitFor(`document.querySelector('[data-chart]') !== null`, 8000)
    assert("② 详情页图表画出来", detailReady)
    const detailText = await b.evalJS(`document.body.innerText`)
    assert("② 详情信息格是「本月流量」（无「今日流量」）", /本月流量/.test(detailText) && !/今日流量/.test(detailText))
    const infoLabels = await b.evalJS(`[...document.querySelectorAll('dt')].map(d=>d.textContent.trim())`)
    assert("② 详情信息格含 系统/架构/CPU/内存·硬盘/TCP·UDP/本月流量/在线时间/计费/到期",
      ["系统","架构","CPU","内存 / 硬盘","TCP / UDP 连接","本月流量","在线时间","计费","到期"].every((l) => infoLabels.includes(l)),
      JSON.stringify(infoLabels))

    const wsAfterDetail = log.wsConnections.slice(wsBefore)
    assert("② 进详情后 WS 重连为 subscribe=<uuid>", wsAfterDetail.some((w) => w.subscribe === ID_A), JSON.stringify(wsAfterDetail))
    assert("② 详情页请求 /api/history/all 且只查 6h（默认档）", log.requests.some((r) => r.pathname === "/api/history/all" && r.search.includes(`id=${ID_A}`) && r.search.includes("hours=6")))
    assert("② 进详情不重新请求 /api/servers", countPath("/api/servers") === 1, `实际 ${countPath("/api/servers")}`)
    await shot(b, "cfsm-detail.png")

    const beforeLatency = countPath("/api/history/all")
    await b.evalJS(`(() => { const tabs=[...document.querySelectorAll('button[aria-pressed]')].filter(b=>b.textContent.trim()==='网络延迟'); tabs[0]?.click(); return Boolean(tabs[0]) })()`)
    const tabbed = await b.waitFor(`location.hash.includes('tab=latency')`, 3000)
    assert("② 切延迟页签写回地址 ?tab=latency", tabbed, String(await b.evalJS(`location.hash`)))
    await sleep(400)
    assert("② 延迟页签再取一次历史（ping 系列）", countPath("/api/history/all") > beforeLatency)
    const legend = await b.evalJS(`document.body.innerText`)
    assert("② 延迟图例有 电信/联通/移动/BGP/Node 1", /电信/.test(legend) && /联通/.test(legend) && /移动/.test(legend) && /BGP/.test(legend) && /Node 1/.test(legend))
    const xTicks = await b.evalJS(`(() => [...document.querySelectorAll('[data-chart] svg text')].map((n) => (n.textContent || '').trim()).filter((s) => /^\\d{2}:\\d{2}$/.test(s)))()`)
    assert("② 延迟图时间轴刻度是正常时刻（不是清一色 00:00）", xTicks.length > 0 && new Set(xTicks).size >= 2 && !xTicks.every((t) => t === "00:00"), JSON.stringify(xTicks))
    const lineSegments = await b.evalJS(`(() => [...document.querySelectorAll('[data-chart] svg path[fill="none"]')].map((p) => (p.getAttribute('d') || '').split('M').length - 1))()`)
    assert("② 延迟大图只在真正超时点断线（ping=null → 2 段），部分丢包线路不断线", lineSegments.length >= 5 && lineSegments.filter((n) => n === 1).length === 3 && lineSegments.includes(2), JSON.stringify(lineSegments))

    await b.evalJS(`document.querySelector('header button')?.click(); true`)
    const backList = await b.waitFor(`location.hash === '#/' || location.hash === ''`, 3000)
    assert("② 点站名回列表（hash 回 #/）", backList, String(await b.evalJS(`location.hash`)))
    const wsBack = log.wsConnections[log.wsConnections.length - 1]
    assert("② 回列表后 WS 重新 subscribe=all", wsBack?.subscribe === "all", JSON.stringify(wsBack))

    /* ============================================================ ③ 深链直开详情 */
    lastStage = "③ 深链直开详情"; console.log("▶ " + lastStage)
    await gotoFresh(b, `${base}/#/server/${ID_A}`)
    const deepReady = await b.waitFor(`document.querySelector('[data-chart]') !== null`, 10000)
    assert("③ 深链详情页渲染", deepReady, `hash=${String(await b.evalJS(`location.hash`))}`)
    await sleep(500)
    assert("③ 深链直开不请求 /api/servers", countPath("/api/servers") === 0, `实际 ${countPath("/api/servers")}`)
    assert("③ 只请求 /api/server?id=<uuid>", countPath("/api/server") === 1 && log.requests.some((r) => r.pathname === "/api/server" && r.search.includes(ID_A)), JSON.stringify(log.requests.map((r) => r.pathname + r.search)))
    assert("③ 深链 WS 订阅单台 subscribe=<uuid>", log.wsConnections.some((w) => w.subscribe === ID_A), JSON.stringify(log.wsConnections))
    assert("③ 深链详情显示节点名 东京一", /东京一/.test(String(await b.evalJS(`document.body.innerText`))))
    await b.evalJS(`document.querySelector('header button')?.click(); true`)
    const listAfterDeep = await b.waitFor(`${CARDS} >= 2`, 6000)
    assert("③ 深链返回列表后才拉 /api/servers（1 次）", listAfterDeep && countPath("/api/servers") === 1, `servers=${countPath("/api/servers")}`)
    await sleep(700)
    assert("③ 回列表后 WS 订阅 all", log.wsConnections[log.wsConnections.length - 1]?.subscribe === "all")

    /* ============================================================ ④ 登录站长 + 主题设置 */
    lastStage = "④ 登录站长 + 主题设置"; console.log("▶ " + lastStage)
    state.servers = makeServers()
    state.siteConfig.theme_options = { mikus: 1, color_preset: "ocean", three_net_panel_count: 0 }
    await gotoFresh(b, `${base}/#/`, true)
    await b.waitFor(`${CARDS} >= 2`, 10000)
    const gear = await b.evalJS(`document.querySelectorAll('[aria-label="主题设置"]').length`)
    assert("④ 登录后顶栏出现唯一的「主题设置」齿轮", gear === 1, `实际 ${gear}`)
    await b.evalJS(`document.querySelector('[aria-label="主题设置"]').click(); true`)
    const dlg = await b.waitFor(`document.querySelector('[role="dialog"]') !== null`, 3000)
    assert("④ 弹窗打开", Boolean(dlg))
    const dlgGeom = await b.evalJS(`(() => { const d=document.querySelector('[role="dialog"]'); if(!d) return null; const r=d.getBoundingClientRect(); return { t:r.top, l:r.left, b:r.bottom, r:r.right, vw:innerWidth, vh:innerHeight, childOfBody: d.parentElement?.parentElement === document.body, overlayFixed: getComputedStyle(d.parentElement).position } })()`)
    assert("④ 弹窗完整落在视口内且挂在 body 下", Boolean(dlgGeom) && dlgGeom.childOfBody && dlgGeom.overlayFixed === "fixed" && dlgGeom.t >= 0 && dlgGeom.l >= 0 && dlgGeom.b <= dlgGeom.vh + 1 && dlgGeom.r <= dlgGeom.vw + 1, JSON.stringify(dlgGeom))
    await shot(b, "cfsm-settings-dialog.png")
    const dlgInfo = await b.evalJS(`(() => { const d=document.querySelector('[role="dialog"]'); if(!d) return null; return { h: [...d.querySelectorAll('h3')].map(x=>x.textContent.trim()), labels: [...d.querySelectorAll('label')].map(x=>x.textContent.trim()), selects: [...d.querySelectorAll('select')].map(s=>({id:s.id, v:s.value, opts:[...s.options].map(o=>o.textContent)})), text: d.innerText } })()`)
    assert("④ 弹窗三组标题：列表与卡片 / 节点信息 / 外观", JSON.stringify(dlgInfo?.h) === JSON.stringify(["列表与卡片", "节点信息", "外观"]), JSON.stringify(dlgInfo?.h))
    assert("④ 五个设置项都在", ["节点地球", "列表页顶部", "卡片形态", "显示的延迟线路", "主题模式"].every((l) => dlgInfo?.labels.includes(l)), JSON.stringify(dlgInfo?.labels))
    assert("④ 没有「备注显示位置」", !(dlgInfo?.labels || []).includes("备注显示位置"))
    assert("④ 卡片形态下拉 6 档、主题模式下拉 5 档（含跟随站点设置）", dlgInfo?.selects.find((s) => s.id === "cfsm-settings-cardStyle")?.opts.length === 6 && dlgInfo?.selects.find((s) => s.id === "cfsm-settings-themeMode")?.opts[0] === "跟随站点设置")
    const taFit = await b.evalJS(`(() => { const el=document.getElementById('cfsm-settings-pingLines'); if(!el) return null; return { sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth } })()`)
    assert("④ 「显示的延迟线路」文本框默认不溢出（无滚动条）", Boolean(taFit) && taFit.sh <= taFit.ch + 1 && taFit.sw <= taFit.cw + 1, JSON.stringify(taFit))

    await b.evalJS(`(() => {
      const setSel = (id, v) => { const el = document.getElementById(id); const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })) }
      setSel('cfsm-settings-listTop', 'groups')
      setSel('cfsm-settings-themeMode', 'dark')
      document.getElementById('cfsm-settings-globeOn').click()
      return true
    })()`)
    const savesBefore = log.requests.filter((r) => r.pathname === "/api/theme_options").length
    await b.evalJS(`(() => { const btns=[...document.querySelectorAll('[role="dialog"] button')]; const save=btns.find(x=>x.textContent.trim()==='保存'); save?.click(); return Boolean(save) })()`)
    const closed = await b.waitFor(`document.querySelector('[role="dialog"]') === null`, 4000)
    assert("④ 保存后弹窗关闭", closed)
    const saveReq = log.requests.filter((r) => r.pathname === "/api/theme_options")
    assert("④ POST /api/theme_options 发出一次", saveReq.length === savesBefore + 1, `实际 ${saveReq.length - savesBefore}`)
    const savedBag = saveReq[saveReq.length - 1]?.body?.theme_options
    assert(
      "④ 保存内容写入 rakugaki 键且保留其它键（mikus / color_preset / three_net_panel_count）",
      savedBag?.rakugaki?.listTop === "groups" &&
        savedBag?.rakugaki?.globeOn === false &&
        savedBag?.rakugaki?.themeMode === "dark" &&
        savedBag?.rakugaki?.cardStyle === "latency" &&
        savedBag?.mikus === 1 &&
        savedBag?.color_preset === "ocean" &&
        savedBag?.three_net_panel_count === 0,
      JSON.stringify(savedBag),
    )
    await sleep(500)
    assert("④ 保存后立即生效：暗色（html.dark）", Boolean(await b.evalJS(`document.documentElement.classList.contains('dark')`)))
    assert("④ 保存后立即生效：地球关（无 globe-toggle）", (await b.evalJS(`document.querySelectorAll('.globe-toggle').length`)) === 0)
    assert("④ 保存后立即生效：概览卡片关（listTop=groups）", (await b.evalJS(`document.querySelectorAll('.summary-strip').length`)) === 0)
    assert("④ 保存后没有重拉 /api/config", countPath("/api/config") === 1, `实际 ${countPath("/api/config")}`)

    await b.evalJS(`document.querySelector('[aria-label="主题设置"]')?.click(); true`)
    await b.waitFor(`document.querySelector('[role="dialog"]') !== null`, 3000)
    const preReset = log.requests.filter((r) => r.pathname === "/api/theme_options").length
    await b.evalJS(`(() => { const btns=[...document.querySelectorAll('[role="dialog"] button')]; btns.find(x=>x.textContent.trim()==='恢复默认')?.click(); return true })()`)
    await sleep(150)
    await b.evalJS(`(() => { const btns=[...document.querySelectorAll('[role="dialog"] button')]; btns.find(x=>x.textContent.trim()==='保存')?.click(); return true })()`)
    await b.waitFor(`document.querySelector('[role="dialog"]') === null`, 4000)
    const resetReq = log.requests.filter((r) => r.pathname === "/api/theme_options")
    const resetBag = resetReq[resetReq.length - 1]?.body?.theme_options
    assert(
      "④ 恢复默认保存：rakugaki 回到默认且 themeMode 不落库（= 跟随站点）",
      resetReq.length === preReset + 1 &&
        resetBag?.rakugaki?.listTop === "bothBudget" &&
        resetBag?.rakugaki?.globeOn === true &&
        resetBag?.rakugaki?.cardStyle === "latency" &&
        !("themeMode" in (resetBag?.rakugaki || {})) &&
        resetBag?.mikus === 1,
      JSON.stringify(resetBag),
    )
    await sleep(400)
    assert("④ 恢复默认后页面回到亮色（preferred_theme=auto → 跟随系统）", (await b.evalJS(`document.documentElement.classList.contains('dark')`)) === false)
    assert("④ 恢复默认后地球开关回来", (await b.evalJS(`document.querySelectorAll('.globe-toggle').length`)) === 1)

    // 暗色下的弹窗：访客把明暗切到暗色（只存他自己浏览器），核对纸质配色在暗色 token 下也成立。
    await b.evalJS(`localStorage.setItem('theme','dark'); true`)
    await b.send("Page.navigate", { url: "about:blank" })
    await sleep(120)
    await b.send("Page.navigate", { url: `${base}/#/` })
    await b.waitFor(`${CARDS} >= 2`, 8000)
    await sleep(300)
    assert("④ 暗色访客偏好覆盖站点外观（html.dark）", Boolean(await b.evalJS(`document.documentElement.classList.contains('dark')`)))
    await b.evalJS(`document.querySelector('[aria-label="主题设置"]')?.click(); true`)
    await b.waitFor(`document.querySelector('[role="dialog"]') !== null`, 3000)
    await sleep(200)
    await shot(b, "cfsm-settings-dialog-dark.png")
    await b.evalJS(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`)
    await sleep(200)
    assert("④ Esc 关闭弹窗", (await b.evalJS(`document.querySelector('[role="dialog"]') === null`)))

    /* ============================================================ ⑤ 私有站未登录 */
    lastStage = "⑤ 私有站未登录"; console.log("▶ " + lastStage)
    state.siteConfig.is_public = false
    await gotoFresh(b, `${base}/#/`)
    await sleep(900)
    const loc = String(await b.evalJS(`location.pathname + location.hash`))
    assert("⑤ 私有站未登录跳到 /admin#/admin", /^\/admin(#\/admin)?/.test(loc), loc)

    /* ============================================================ ⑦ 私有站 + 已登录 */
    lastStage = "⑦ 私有站 + 已登录"; console.log("▶ " + lastStage)
    await gotoFresh(b, `${base}/#/server/${ID_A}`, true)
    const privReady = await b.waitFor(`document.querySelector('[data-chart]') !== null`, 10000)
    assert("⑦ 私有站带登录 cookie 可看详情", privReady)
    assert("⑦ 私有站登录态详情显示东京一且没被踢去后台", /东京一/.test(String(await b.evalJS(`document.body.innerText`))) && String(await b.evalJS(`location.pathname`)) === "/")
    assert("⑦ 登录后历史范围多出「7 天」按钮", (await b.evalJS(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === '7 天')`)) === true)
    await b.evalJS(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='7 天'); b?.click(); return Boolean(b) })()`)
    await sleep(900)
    assert("⑦ 点「7 天」请求 /api/history/all?hours=168 且没有被踢去后台", log.requests.some((r) => r.pathname === "/api/history/all" && r.search.includes("hours=168")) && String(await b.evalJS(`location.pathname`)) === "/")

    /* ============================================================ ⑥ 跟随站点外观 */
    lastStage = "⑥ 跟随站点外观"; console.log("▶ " + lastStage)
    state.siteConfig.is_public = true
    state.siteConfig.preferred_theme = "dark"
    state.siteConfig.theme_options = { mikus: 1 }
    await gotoFresh(b, `${base}/#/`)
    await b.waitFor(`${CARDS} >= 2`, 10000)
    await sleep(500)
    assert("⑥ preferred_theme=dark 且无 themeMode 键 → 页面是暗色（跟随站点）", Boolean(await b.evalJS(`document.documentElement.classList.contains('dark')`)))
    state.siteConfig.preferred_theme = "auto"

    /* ============================================================ ⑧ Turnstile */
    lastStage = "⑧ Turnstile"; console.log("▶ " + lastStage)
    state.siteConfig.turnstile_enabled = true
    state.siteConfig.turnstile_site_key = "site-key-1"
    const injected = await b.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        window.turnstile = {
          render(el, opts) {
            const bad = document.createElement('button'); bad.type = 'button'; bad.id = 'fake-ts-bad'; bad.textContent = 'Fake Bad';
            bad.onclick = () => opts.callback('bad-token');
            const ok = document.createElement('button'); ok.type = 'button'; ok.id = 'fake-ts-ok'; ok.textContent = 'Fake OK';
            ok.onclick = () => opts.callback('good-token');
            el.appendChild(bad); el.appendChild(ok);
            return 'widget-1';
          },
          remove() {}, reset() {},
        };
      `,
    })
    await gotoFresh(b, `${base}/#/`)
    const challenge = await b.waitFor(`document.body.innerText.includes('人机验证')`, 4000)
    assert("⑧ 开启 Turnstile 且未验证 → 先出人机验证屏", challenge)
    await sleep(300)
    assert("⑧ 验证前不发任何数据请求", countPath("/api/servers") === 0 && countPath("/api/history/all") === 0)
    const fakeOk = await b.waitFor(`document.querySelector('#fake-ts-ok') !== null`, 3000)
    assert("⑧ 验证组件渲染到页面上", fakeOk)
    await b.evalJS(`document.querySelector('#fake-ts-ok').click(); true`)
    const afterTs = await b.waitFor(`${CARDS} >= 2`, 6000)
    assert("⑧ 验证通过后进入页面并渲染卡片", afterTs)
    assert("⑧ turnstile_verified 已落 localStorage", String(await b.evalJS(`localStorage.getItem('turnstile_verified') || ''`)) === "vtok")
    const serversReq = log.requests.find((r) => r.pathname === "/api/servers")
    assert("⑧ 数据请求带 X-Turnstile-Verified: vtok", serversReq?.hdrs.tsVerified === "vtok", JSON.stringify(serversReq?.hdrs))
    assert("⑧ /api/config 共请求 2 次（首次 + 带 token 验证）", countPath("/api/config") === 2, `实际 ${countPath("/api/config")}`)
    await shot(b, "cfsm-turnstile-home.png")

    await b.send("Page.navigate", { url: "about:blank" })
    await sleep(120)
    resetLog()
    await b.send("Page.navigate", { url: `${base}/#/` })
    const afterReload = await b.waitFor(`${CARDS} >= 2`, 8000)
    assert("⑧ 刷新后凭已存凭证直接进页面（不再验证）", afterReload && !(await b.evalJS(`document.body.innerText.includes('人机验证')`)))
    const cfgReq2 = log.requests.find((r) => r.pathname === "/api/config")
    assert("⑧ 刷新后的 /api/config 自带 X-Turnstile-Verified", cfgReq2?.hdrs.tsVerified === "vtok", JSON.stringify(cfgReq2?.hdrs))
    assert("⑧ 刷新后 /api/config 只请求 1 次", countPath("/api/config") === 1)
    try { await b.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected.result?.identifier }) } catch { /* 忽略 */ }
    state.siteConfig.turnstile_enabled = false
    state.siteConfig.turnstile_site_key = ""

    /* ============================================================ ⑨ 手机视口（390×844） */
    lastStage = "⑨ 手机视口（390×844）"; console.log("▶ " + lastStage)
    state.servers = makeServers()
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await gotoFresh(b, `${base}/#/`)
    const mobReady = await b.waitFor(`${CARDS} >= 2`, 8000)
    await sleep(500)
    const mob = await b.evalJS(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`)
    assert("⑨ 手机视口渲染出卡片且无横向溢出", mobReady && mob.sw <= mob.iw + 1, JSON.stringify(mob))
    await shot(b, "cfsm-mobile.png")
    await b.evalJS(`document.querySelector('[data-node-card]').click(); true`)
    const mobDetail = await b.waitFor(`document.querySelector('[data-chart]') !== null`, 8000)
    await sleep(400)
    const mobD = await b.evalJS(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`)
    assert("⑨ 手机上详情页图表渲染且无横向溢出", mobDetail && mobD.sw <= mobD.iw + 1, JSON.stringify(mobD))
    await shot(b, "cfsm-detail-mobile.png")
    // 手机上站长视角：齿轮弹窗也要完整落在视口内
    await gotoFresh(b, `${base}/#/`, true)
    await b.waitFor(`${CARDS} >= 2`, 8000)
    await b.evalJS(`document.querySelector('[aria-label="主题设置"]')?.click(); true`)
    await b.waitFor(`document.querySelector('[role="dialog"]') !== null`, 3000)
    await sleep(200)
    const mg = await b.evalJS(`(() => { const d=document.querySelector('[role="dialog"]'); const r=d.getBoundingClientRect(); return { t:r.top, l:r.left, b:r.bottom, r:r.right, vw:innerWidth, vh:innerHeight } })()`)
    assert("⑨ 手机视口弹窗完整在屏（不超出上下左右）", mg.t >= 0 && mg.l >= 0 && mg.b <= mg.vh + 1 && mg.r <= mg.vw + 1, JSON.stringify(mg))
    const mobSave = await b.evalJS(`(() => { const d=document.querySelector('[role="dialog"]'); const btn=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='保存'); if(!btn) return null; const r=btn.getBoundingClientRect(); return { t:r.top, b:r.bottom, l:r.left, r:r.right, vw:innerWidth, vh:innerHeight } })()`)
    assert("⑨ 手机弹窗底部按钮直接可见（不必滚到底）", Boolean(mobSave) && mobSave.t >= 0 && mobSave.b <= mobSave.vh && mobSave.l >= 0 && mobSave.r <= mobSave.vw, JSON.stringify(mobSave))
    await shot(b, "cfsm-settings-dialog-mobile.png")
    await b.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: Number(process.env.CFSM_DPR || 1), mobile: false })
  } finally {
    clearTimeout(watchdog)
    try { b.ws?.close() } catch { /* 忽略 */ }
    try { b.chrome.kill() } catch { /* 忽略 */ }
    server.close()
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length} PASS / ${failed.length} FAIL`)
  // 显式退出：Linux 上 headless Chrome 的子进程 / CDP WebSocket 可能留一个句柄，
  // 只设 exitCode 会让作业「跑完了却不结束」（GitHub Actions 上挂到超时）。
  process.exit(failed.length ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  try { server.close() } catch { /* 忽略 */ }
  process.exit(1)
})

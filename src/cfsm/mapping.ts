/**
 * CF-Server-Monitor 的数据 → 共享 UI 认识的 `Node` / 历史点。
 *
 * 共享 UI（卡片、详情、地球、搜索……）全部按 Monitor 的 `Node` 形状消费数据；这个文件是
 * 唯一一处知道 CFSM 字段名与单位的地方：
 *
 *   · 内存 / 磁盘 / swap：CFSM 是 **MB**，Monitor 的 `mem_total` 是字节 → ×1024²
 *   · `net_in_speed / net_out_speed`（B/s）→ `metrics.net_rx / net_tx`（速率）
 *   · `net_rx / net_tx` 在 CFSM 是**累计字节**→ `total_rx / total_tx`；`net_*_monthly` → `month_*`
 *   · `traffic_limit` 是 GB 数字（1024 进制）→ 字节；`traffic_calc_type` total/dl/ul/max →
 *     `traffic_mode` sum/down/up/max
 *   · 计费周期 month/quarter/half_year/year/two_years/three_years → Monitor 的英文名
 *   · `currency` 是**符号**（"¥"、"HK$"）→ 币种代码（CNY、HKD）：共享 UI 的汇率与 money() 认代码
 *   · CFSM 没有 `expires_in` / `day_rx` / `day_tx`：到期天数本地按北京日历算；今日流量在
 *     CFSM 版整块换成「本月流量」（见 Summary / NodeDetail 的 IS_CFSM 分支）
 *   · 在线 = `now - last_updated < 5 分钟`（CFSM 官方口径）
 */
import type { Node } from "../lib/api.ts"
import { daysUntil } from "../lib/format.ts"
import { nodeIdOf } from "./ids.ts"

const MB = 1024 * 1024
const GB = 1024 * 1024 * 1024
const ONLINE_WINDOW_MS = 5 * 60 * 1000

export type CfsmProbeKind = "ct" | "cu" | "cm" | "bd" | "node_1" | "node_2" | "node_3" | "node_4"

/** 探测线路：前四条是三网 + BGP，后四条是自定义节点（CFSM 的固定八条）。顺序即 task_id 1..8。 */
export const PROBE_KINDS: CfsmProbeKind[] = ["ct", "cu", "cm", "bd", "node_1", "node_2", "node_3", "node_4"]

export type CfsmProbeNames = Record<CfsmProbeKind, string>

export type CfsmWindowPoint = { ts?: number } & Partial<Record<CfsmProbeKind, number | null | false>>

/** 服务器记录：CFSM 的 Server 形状（字段宽进严出，原始值可能是字符串 / 数字）。 */
export type CfsmServer = { id: string } & Record<string, unknown>

export type CfsmSample = {
  ts?: number | string
  timestamp?: number | string
  data?: Record<string, unknown>
  payload?: Record<string, unknown>
  metrics?: Record<string, unknown>
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v))
const optNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || v === false) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** 币种符号 → ISO 代码（CFSM 后台存的是符号）。顺序与 CFSM 的 CURRENCY_OPTIONS 一致。 */
const CURRENCY_BY_SYMBOL: Record<string, string> = {
  "$": "USD",
  "¥": "CNY",
  "￥": "CNY",
  "€": "EUR",
  "£": "GBP",
  "¥JPY": "JPY",
  "HK$": "HKD",
  "A$": "AUD",
  "C$": "CAD",
  "S$": "SGD",
  "NZ$": "NZD",
  "₣": "CHF",
  "₩": "KRW",
  "₹": "INR",
  "฿": "THB",
  "₫": "VND",
  "₱": "PHP",
  "Rp": "IDR",
  "RM": "MYR",
  "₺": "TRY",
  "₪": "ILS",
  "৳": "BDT",
  "₨": "PKR",
  "LKR": "LKR",
  "₮": "MNT",
  "₽": "RUB",
  "R$": "BRL",
  "kr": "SEK",
  "zł": "PLN",
  "₴": "UAH",
  "₸": "KZT",
  "R": "ZAR",
  "₦": "NGN",
}

/** 行内货币符号（多字符优先：¥JPY 不能被 "¥" 先抢走）。 */
function detectCurrencySymbol(raw: string): string {
  const text = raw.trim()
  if (!text) return ""
  if (text.includes("￥")) return "¥"
  const keys = Object.keys(CURRENCY_BY_SYMBOL).sort((a, b) => b.length - a.length)
  return keys.find((k) => text.includes(k)) ?? ""
}

/** 金额文本 → 数字（CFSM 的 price 可能带符号 / 周期文字 / 千分位；"-1"、0 与空都算免费/未填）。 */
export function parsePrice(value: unknown): number {
  const raw = str(value).trim()
  if (!raw) return 0
  const m = raw.match(/-?[\d.,]+/)
  if (!m) return 0
  const n = Number.parseFloat(m[0].replace(/,/g, ""))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 币种代码：CFSM 的 `currency` 是符号；缺省时从 price 文本里认。 */
export function currencyCode(symbol: unknown, priceText = ""): string {
  const raw = str(symbol).trim()
  if (/^[A-Za-z]{3}$/.test(raw)) return raw.toUpperCase()
  if (raw && CURRENCY_BY_SYMBOL[raw]) return CURRENCY_BY_SYMBOL[raw]
  const fromPrice = detectCurrencySymbol(priceText)
  if (fromPrice) return CURRENCY_BY_SYMBOL[fromPrice]
  return raw
}

/** CFSM 的计费周期 → Monitor 的 `billing_cycle` 取值（`cycleName` / 预算月摊都认的那套）。 */
const BILLING_CYCLES: Record<string, string> = {
  week: "周付",
  month: "monthly",
  quarter: "quarterly",
  half_year: "semiannual",
  year: "yearly",
  two_years: "biennial",
  three_years: "triennial",
  four_years: "48m",
  five_years: "60m",
  thirty_days: "monthly",
}

export function billingCycle(value: unknown): string {
  const raw = str(value).trim().toLowerCase()
  return BILLING_CYCLES[raw] ?? "monthly"
}

/** `traffic_calc_type`（total/dl/ul/max）→ `traffic_mode`（sum/down/up/max）。 */
export function trafficMode(value: unknown): string {
  switch (str(value).trim().toLowerCase()) {
    case "dl":
      return "down"
    case "ul":
      return "up"
    case "max":
      return "max"
    default:
      return "sum"
  }
}

function monthUsageOf(mode: string, rx: number, tx: number): number {
  switch (mode) {
    case "down":
      return rx
    case "up":
      return tx
    case "max":
      return Math.max(rx, tx)
    default:
      return rx + tx
  }
}

/** `load_avg` 是 "0.10 0.20 0.30" 这种空格分隔字符串；缺 / 坏形状按全 0（`safeNodes` 要三个数）。 */
function loadTuple(value: unknown): [number, number, number] {
  const parts = str(value).trim().split(/\s+/).map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return [0, 0, 0]
  return [parts[0], parts[1], parts[2]] as [number, number, number]
}

/** CFSM `Server` → 共享 UI 的 `Node`。`now` 可注入，便于单测。 */
export function mapServer(server: CfsmServer, now: number = Date.now()): Node {
  const lastUpdated = num(server.last_updated) || num(server.timestamp)
  const online = lastUpdated > 0 && now - lastUpdated < ONLINE_WINDOW_MS
  const bootMs = num(server.boot_time)
  const uptime = bootMs > 0 ? Math.max(0, (now - bootMs) / 1000) : 0

  const rx = num(server.net_rx)
  const tx = num(server.net_tx)
  const monthRx = num(server.net_rx_monthly)
  const monthTx = num(server.net_tx_monthly)
  const mode = trafficMode(server.traffic_calc_type)
  const monthUsed = monthUsageOf(mode, monthRx, monthTx)

  const ramTotal = num(server.ram_total)
  const diskTotal = num(server.disk_total)
  const hasMetrics = lastUpdated > 0 || num(server.cpu) > 0 || ramTotal > 0

  const expiresAt = str(server.expire_date).trim() || null
  const region = str(server.region).trim().toUpperCase()
  const hidden = server.is_hidden === 1 || server.is_hidden === "1"
  const priceText = str(server.price)

  const ping = Array.isArray(server.ping) ? (server.ping as CfsmWindowPoint[]) : undefined
  const loss = Array.isArray(server.loss) ? (server.loss as CfsmWindowPoint[]) : undefined

  return {
    id: nodeIdOf(server.id),
    name: str(server.name) || "未命名节点",
    sort: num(server.sort_order),
    public: !hidden,
    online,
    country: /^[A-Z]{2}$/.test(region) ? region : "",
    group: str(server.server_group),
    last_seen: lastUpdated > 0 ? Math.floor(lastUpdated / 1000) : 0,
    last_seen_ago: lastUpdated > 0 ? Math.max(0, Math.floor((now - lastUpdated) / 1000)) : null,
    metrics: hasMetrics
      ? {
          uptime,
          cpu: num(server.cpu),
          load: loadTuple(server.load_avg),
          mem_total: ramTotal * MB,
          mem_used: num(server.ram_used) * MB,
          swap_total: num(server.swap_total) * MB,
          swap_used: num(server.swap_used) * MB,
          disk_total: diskTotal * MB,
          disk_used: num(server.disk_used) * MB,
          net_rx: num(server.net_in_speed),
          net_tx: num(server.net_out_speed),
          total_rx: rx,
          total_tx: tx,
          month_rx: monthRx,
          month_tx: monthTx,
          tcp: optNum(server.tcp_conn),
          udp: optNum(server.udp_conn),
          procs: optNum(server.processes),
        }
      : null,
    os: str(server.os),
    kernel: str(server.kernel_version),
    arch: str(server.arch),
    virt: "",
    cpu_name: str(server.cpu_info),
    cpu_cores: num(server.cpu_cores),
    mem_total: ramTotal * MB,
    swap_total: num(server.swap_total) * MB,
    disk_total: diskTotal * MB,
    agent_version: str(server.agent_version),
    price: parsePrice(server.price),
    currency: currencyCode(server.currency, priceText),
    billing_cycle: billingCycle(server.billing_cycle),
    expires_at: expiresAt,
    expires_in: expiresAt ? daysUntil(expiresAt) : null,
    traffic_limit: Math.max(0, num(server.traffic_limit)) * GB,
    traffic_mode: mode,
    traffic_reset_day: num(server.reset_day),
    traffic_base: 1024,
    total_rx: rx,
    total_tx: tx,
    month_rx: monthRx,
    month_tx: monthTx,
    month_used: monthUsed,
    month_start: "",
    // CFSM 没有「今日流量」：置 0，CFSM 版界面不展示这一项（换成「本月流量」）。
    day_rx: 0,
    day_tx: 0,
    ping_window: ping,
    loss_window: loss,
  }
}

/** 探针上报里属于「站长配置 / 身份」的键：增量样本里的同名键不许覆盖它们。 */
const PROTECTED_KEYS = new Set([
  "id",
  "name",
  "server_group",
  "tags",
  "sort_order",
  "is_hidden",
  "price",
  "billing_cycle",
  "auto_renewal",
  "currency",
  "expire_date",
  "traffic_limit",
  "traffic_calc_type",
  "reset_day",
  "note",
  "created_at",
  "updated_at",
])

/**
 * 把一条 `batchUpdate` 样本合并进服务器记录（就地改）。
 * 样本是**增量**：高频点只有 CPU / 内存 / Swap / 网速；最后一个样本带报告级字段。
 * 缺失字段保留旧值（不做整对象替换），`ts` 推进 `last_updated` 让在线判定保持新鲜。
 */
export function mergeSample(server: CfsmServer, sample: CfsmSample): void {
  const patch = sample.data ?? sample.payload ?? sample.metrics
  if (patch && typeof patch === "object") {
    for (const [key, value] of Object.entries(patch)) {
      if (!PROTECTED_KEYS.has(key)) server[key] = value
    }
  }
  const ts = num(sample.ts) || num(sample.timestamp)
  if (ts > 0 && ts > num(server.last_updated)) server.last_updated = ts
}

/* ------------------------------------------------------------------ 历史 */

export type CfsmHistoryRow = Record<string, unknown>

export type HistoryPoint = {
  /** 秒（共享 UI 的 NodeDetail 会 ×1000；Monitor 的 `/metrics` 也回秒）。 */
  ts: number
  cpu: number
  mem_used: number
  disk_used: number
  net_rx: number
  net_tx: number
  tcp: number | null
  udp: number | null
  procs: number | null
}

export type HistoryPingPoint = {
  task_id: number
  /** 秒（与 Monitor 的 `/metrics?series=ping` 口径一致；NodeDetail 画图时会 ×1000 成 ms）。 */
  ts: number
  latency: number | null
  loss?: number
}

export type HistoryView = {
  metrics: HistoryPoint[]
  ping: HistoryPingPoint[]
  probes: Record<string, string>
  loss: Record<string, number>
}

/**
 * CFSM `/api/history/all` 的行 → 共享 UI 的两种形状：
 *   · metrics：cpu / 内存 / 硬盘 / 速率 / 连接 · 进程（字段名与单位换回 Monitor 口径）
 *   · ping：八条线路各一条序列（task_id 1..8），行里本来就带 `ping_* / loss_*`
 * 注意 `ping` / `loss` 两半会在**同一次** history 请求里一起拿到（CFSM 不像 Monitor 那样分
 * `series=metrics|ping`），调用方按 `series` 参数只取对应那一半。
 */
export function mapHistory(rows: CfsmHistoryRow[], names: CfsmProbeNames): HistoryView {
  const sorted = [...rows].sort((a, b) => num(a.timestamp) - num(b.timestamp))
  const metrics: HistoryPoint[] = sorted.map((row) => ({
    ts: num(row.timestamp) / 1000,
    cpu: num(row.cpu),
    mem_used: num(row.ram_used) * MB,
    disk_used: num(row.disk_used) * MB,
    net_rx: num(row.net_in_speed),
    net_tx: num(row.net_out_speed),
    tcp: optNum(row.tcp_conn),
    udp: optNum(row.udp_conn),
    procs: optNum(row.processes),
  }))

  const ping: HistoryPingPoint[] = []
  const probes: Record<string, string> = {}
  const loss: Record<string, number> = {}
  PROBE_KINDS.forEach((kind, index) => {
    const taskId = index + 1
    const pingKey = `ping_${kind}`
    const lossKey = `loss_${kind}`
    // 有样本 = 至少一行里这个键在、且不是 false（false = 探针未启用 / 未配置）。
    const present = sorted.some((row) => pingKey in row && row[pingKey] !== false)
    if (!present) return
    probes[String(taskId)] = names[kind] || `探测 ${taskId}`
    let lossSum = 0
    let lossCount = 0
    for (const row of sorted) {
      if (!(pingKey in row) || row[pingKey] === false) continue
      const raw = row[pingKey]
      const latency = typeof raw === "number" && Number.isFinite(raw) ? raw : null
      const lossValue = row[lossKey]
      const bucketLoss = typeof lossValue === "number" && Number.isFinite(lossValue) ? lossValue : undefined
      ping.push({
        task_id: taskId,
        // ★秒，不是 CFSM 给的 ms：下游 NodeDetail 会把 ping 点的 ts 再 ×1000 成图表用的
        //   毫秒时间戳（和 metrics 同一口径）。这里若直接塞 ms，轴会跨到几万年以后，
        //   刻度全印成 00:00（实测 2026-12-29）。
        ts: num(row.timestamp) / 1000,
        latency,
        ...(bucketLoss !== undefined ? { loss: bucketLoss } : {}),
      })
      if (bucketLoss !== undefined) {
        lossSum += bucketLoss
        lossCount++
      }
    }
    if (lossCount > 0) {
      const avg = Math.round((lossSum / lossCount) * 10) / 10
      if (avg > 0) loss[String(taskId)] = avg
    }
  })
  return { metrics, ping, probes, loss }
}

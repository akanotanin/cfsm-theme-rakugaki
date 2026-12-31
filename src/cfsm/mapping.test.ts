// CFSM 数据 → 共享 UI 的 Node / 历史点：单位换算（MB、GB、符号→币种、周期名、在线窗口）
// 与增量样本合并的口径。跑法同其它几个：`npm test`（Node 自己剥类型，不需要 runner）。
import { daysUntil } from "../lib/format.ts"
import {
  billingCycle,
  currencyCode,
  mapHistory,
  mapServer,
  mergeSample,
  parsePrice,
  trafficMode,
  type CfsmProbeNames,
  type CfsmServer,
} from "./mapping.ts"
import { nodeIdOf } from "./ids.ts"

const MB = 1024 * 1024
const GB = 1024 * 1024 * 1024
const NOW = 1_800_000_000_000

let failed = 0
function eq(got: unknown, want: unknown, what: string) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) {
    failed++
    console.error(`✗ ${what}\n    得到 ${a}\n    期望 ${b}`)
  }
}

const base: CfsmServer = {
  id: "u-1",
  name: "东京一",
  region: "jp",
  server_group: "日本",
  sort_order: 2,
  cpu: 33.3,
  ram_total: 2048,
  ram_used: 1024,
  swap_total: 1024,
  swap_used: 128,
  disk_total: 40960,
  disk_used: 10240,
  net_in_speed: 1024,
  net_out_speed: 2048,
  net_rx: 5000,
  net_tx: 6000,
  net_rx_monthly: 7000,
  net_tx_monthly: 8000,
  traffic_limit: "1024",
  traffic_calc_type: "total",
  price: "30.00",
  currency: "¥",
  billing_cycle: "month",
  expire_date: "2027-01-15",
  boot_time: String(NOW - 3600_000),
  last_updated: NOW - 1000,
  load_avg: "0.10 0.20 0.30",
  tcp_conn: 10,
  udp_conn: 2,
  processes: 100,
  is_hidden: "0",
  os: "Ubuntu 22.04",
  kernel_version: "6.8.0",
  arch: "x86_64",
  cpu_cores: 2,
  cpu_info: "Xeon",
  agent_version: "1.3.1",
  reset_day: 1,
}

const n = mapServer(base, NOW)
eq(n.id, nodeIdOf("u-1"), "id = cyrb53(UUID)")
eq(n.online, true, "1 秒前上报 → 在线（5 分钟窗口）")
eq(n.country, "JP", "region 统一大写")
eq(n.group, "日本", "分组原样")
eq(n.sort, 2, "排序值")
eq(n.public, true, "is_hidden=0 → 公开")
eq(n.last_seen, Math.floor((NOW - 1000) / 1000), "last_seen 取秒")
eq(n.last_seen_ago, 1, "last_seen_ago 取秒差")
eq(n.metrics?.mem_total, 2048 * MB, "ram_total：MB → 字节")
eq(n.metrics?.mem_used, 1024 * MB, "ram_used：MB → 字节")
eq(n.metrics?.swap_total, 1024 * MB, "swap_total：MB → 字节")
eq(n.metrics?.disk_total, 40960 * MB, "disk_total：MB → 字节")
eq(n.metrics?.disk_used, 10240 * MB, "disk_used：MB → 字节")
eq(n.metrics?.net_rx, 1024, "net_in_speed → metrics.net_rx（速率）")
eq(n.metrics?.net_tx, 2048, "net_out_speed → metrics.net_tx（速率）")
eq(n.metrics?.total_rx, 5000, "net_rx（累计）→ total_rx")
eq(n.metrics?.month_rx, 7000, "net_rx_monthly → month_rx")
eq(n.metrics?.month_tx, 8000, "net_tx_monthly → month_tx")
eq(n.metrics?.tcp, 10, "tcp_conn → tcp")
eq(n.metrics?.udp, 2, "udp_conn → udp")
eq(n.metrics?.procs, 100, "processes → procs")
eq(n.metrics?.uptime, 3600, "uptime = (now − boot_time)/1000")
eq(n.metrics?.load, [0.1, 0.2, 0.3], "load_avg 空格串 → 三元组")
eq(n.metrics?.cpu, 33.3, "cpu")
eq(n.cpu_cores, 2, "cpu_cores")
eq(n.cpu_name, "Xeon", "cpu_info → cpu_name")
eq(n.mem_total, 2048 * MB, "顶层 mem_total 同为字节")
eq(n.disk_total, 40960 * MB, "顶层 disk_total")
eq(n.price, 30, "price 文本 → 数字")
eq(n.currency, "CNY", "¥ → CNY")
eq(n.billing_cycle, "monthly", "month → monthly")
eq(n.traffic_limit, 1024 * GB, "traffic_limit：GB → 字节")
eq(n.traffic_mode, "sum", "total → sum")
eq(n.month_used, 15000, "total 口径月用量 = rx + tx")
eq(n.total_rx, 5000, "顶层 total_rx")
eq(n.month_rx, 7000, "顶层 month_rx")
eq(n.month_tx, 8000, "顶层 month_tx")
eq(n.day_rx, 0, "今日流量在 CFSM 恒为 0（界面不展示）")
eq(n.expires_at, "2027-01-15", "到期日原样")
eq(n.expires_in, daysUntil("2027-01-15"), "到期天数按北京日历日算")
eq(n.ping_window, undefined, "没有 ping 时窗口为 undefined")
eq(n.loss_window, undefined, "没有 loss 时窗口为 undefined")

// 在线窗口：5 分钟（CFSM 官方口径）
eq(mapServer({ ...base, last_updated: NOW - 299_000 }, NOW).online, true, "4 分 59 秒前 → 在线")
eq(mapServer({ ...base, last_updated: NOW - 301_000 }, NOW).online, false, "5 分 01 秒前 → 离线")
eq(mapServer({ ...base, last_updated: 0, timestamp: NOW - 1000 }, NOW).online, true, "last_updated 缺 → 退用 timestamp")
eq(mapServer({ ...base, last_updated: 0, timestamp: 0 }, NOW).online, false, "两者都没有 → 离线")
eq(mapServer({ ...base, is_hidden: "1" }, NOW).public, false, "is_hidden=1 → 不公开")
eq(mapServer({ id: "u-x", name: "空壳" }, NOW).metrics, null, "没有任何读数 → metrics 为 null")
eq(mapServer({ ...base, ping: [{ ts: 1, ct: 41 }], loss: [{ ts: 1, ct: 0 }] }, NOW).ping_window, [{ ts: 1, ct: 41 }], "ping 窗口原样带出")

// 流量口径
eq(mapServer({ ...base, traffic_calc_type: "dl", net_rx_monthly: 100, net_tx_monthly: 999 }, NOW).month_used, 100, "dl 只算下行")
eq(mapServer({ ...base, traffic_calc_type: "ul", net_rx_monthly: 100, net_tx_monthly: 999 }, NOW).month_used, 999, "ul 只算上行")
eq(mapServer({ ...base, traffic_calc_type: "max", net_rx_monthly: 100, net_tx_monthly: 999 }, NOW).month_used, 999, "max 取大者")
eq(trafficMode("DL"), "down", "大写 dl 也认")
eq(trafficMode("??"), "sum", "未知回落 sum")

// 币种 / 金额 / 周期
eq(currencyCode("$", ""), "USD", "$ → USD")
eq(currencyCode("¥JPY", ""), "JPY", "¥JPY 不被 ¥ 抢走")
eq(currencyCode("", "HK$ 20/mo"), "HKD", "缺 currency 时从价格文本里认 HK$")
eq(currencyCode("usd", ""), "USD", "已经是代码的原样大写")
eq(parsePrice("12.5"), 12.5, "价格文本 → 数字")
eq(parsePrice("1,234.50"), 1234.5, "千分位")
eq(parsePrice("-1"), 0, "-1 当未填")
eq(parsePrice("免费"), 0, "无数字 → 0")
eq(parsePrice(""), 0, "空 → 0")
eq(billingCycle("quarter"), "quarterly", "quarter")
eq(billingCycle("half_year"), "semiannual", "half_year")
eq(billingCycle("year"), "yearly", "year")
eq(billingCycle("two_years"), "biennial", "two_years")
eq(billingCycle("three_years"), "triennial", "three_years")
eq(billingCycle("weird"), "monthly", "未知周期回落 monthly")

// mergeSample：增量样本只覆盖度量字段，不碰站长字段
const live: CfsmServer = { ...base }
mergeSample(live, { ts: NOW + 5000, data: { cpu: 50, name: "HACK", price: "0", last_updated: 123 } })
eq(live.cpu, 50, "样本里的 cpu 合并进记录")
eq(live.name, "东京一", "样本里夹带 name 也不许覆盖（protected）")
eq(live.price, "30.00", "样本里夹带 price 也不许覆盖")
eq(live.last_updated, NOW + 5000, "ts 推高 last_updated（在线判定保持新鲜）")
const viaPayload: CfsmServer = { ...base }
mergeSample(viaPayload, { timestamp: NOW + 9000, payload: { net_in_speed: 4096 } })
eq(viaPayload.net_in_speed, 4096, "payload 形状同样合并")
eq(viaPayload.last_updated, NOW + 9000, "timestamp 同样推进 last_updated")
const viaMetrics: CfsmServer = { ...base }
mergeSample(viaMetrics, { metrics: { cpu: 1 } })
eq(viaMetrics.cpu, 1, "metrics 形状同样合并")
eq(viaMetrics.last_updated, base.last_updated, "样本没有 ts → last_updated 不动")

// mapHistory
const names: CfsmProbeNames = {
  ct: "电信",
  cu: "联通",
  cm: "移动",
  bd: "BGP",
  node_1: "IPLC-1",
  node_2: "Node 2",
  node_3: "Node 3",
  node_4: "Node 4",
}
const view = mapHistory(
  [
    { timestamp: 2000, cpu: 10, ram_used: 100, disk_used: 200, net_in_speed: 1, net_out_speed: 2, tcp_conn: 3, udp_conn: 4, processes: 5, ping_ct: 40, loss_ct: 0.5, ping_bd: false },
    { timestamp: 1000, cpu: 20, ram_used: 50, disk_used: 60, net_in_speed: 7, net_out_speed: 8, tcp_conn: 9, udp_conn: 10, processes: 11, ping_ct: null, loss_ct: 1.5 },
    { timestamp: 3000, cpu: 30, ping_ct: 50, loss_ct: 0, ping_node_1: 25 },
  ],
  names,
)
eq(view.metrics.map((p) => p.ts), [1, 2, 3], "metrics 按时间升序、ts 换算成秒")
eq(view.metrics[0].cpu, 20, "最早一行的 cpu")
eq(view.metrics[0].mem_used, 50 * MB, "ram_used MB → 字节")
eq(view.metrics[0].disk_used, 60 * MB, "disk_used MB → 字节")
eq(view.metrics[0].net_rx, 7, "net_in_speed 原样（B/s）")
eq(view.metrics[0].net_tx, 8, "net_out_speed 原样")
eq([view.metrics[0].tcp, view.metrics[0].udp, view.metrics[0].procs], [9, 10, 11], "连接 / 进程")
eq(view.metrics[2].procs, null, "行里没 processes → null（不印假 0）")

eq(view.probes, { "1": "电信", "5": "IPLC-1" }, "只输出有样本的线路（ct=1 + node_1=5）；false 的 bd 不出现")
eq(view.ping.filter((p) => p.task_id === 1).length, 3, "ct 三个点（含 null 超时点）")
eq(view.ping.filter((p) => p.task_id === 1).map((p) => p.latency), [null, 40, 50], "null 保留为超时；顺序按时间")
eq(view.ping.filter((p) => p.task_id === 1).map((p) => p.ts), [1, 2, 3], "★ping 点 ts 是秒（Monitor 接口口径，下游再 ×1000）")
eq(view.ping.filter((p) => p.task_id === 5), [{ task_id: 5, ts: 3, latency: 25 }], "node_1（task_id 5）一个点、没有 loss 键")
eq(view.loss, { "1": 0.7 }, "丢包：三行 (1.5+0.5+0)/3 = 0.7；没有丢包键的线路不出现在 loss 表")
eq(mapHistory([], names), { metrics: [], ping: [], probes: {}, loss: {} }, "空历史 → 全空")

if (failed) {
  console.error(`\ncfsm mapping：${failed} 条不通过`)
  process.exit(1)
}
console.log("✓ cfsm mapping: 全部通过")

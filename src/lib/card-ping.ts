/**
 * 卡片底部「三网延迟」在 **Monitor 版**的数据源：`/api/nodes/{id}/metrics?series=ping`。
 *
 * 这一段原来住在 `src/components/Latency.tsx`；为让 CFSM 版（不吃这个接口，改由 `/api/servers`
 * 自带的窗口数组供数）能换数据源而抽到 lib 里 —— 组件侧看到的是同一个 `Probe[]` 形状。
 * 行为逐字未变：3 并发队列、60 秒 TTL、页面在后台不拉。
 */
import { useEffect, useRef, useState } from "react"

import { api } from "./api.ts"

/** `/api/nodes/{id}/metrics?series=ping` 返回里，本组件用到的几块（形状同详情页）。 */
export type PingPoint = {
  task_id: number
  ts: number
  latency: number | null
  band?: [number, number]
  loss?: number
}
export type Probes = Record<string, string>
export type Loss = Record<string, number>

export type Probe = { id: number; name: string; points: PingPoint[]; loss: number }

/**
 * 每张卡片各要一条延迟历史，节点一多就是几十条并发。hub 建历史窗口是有并发上限的
 * （详情页那段注释写着它会把 agent 上报的那条连接占住），一次全打过去会换回一串 503。
 * 所以这里自己排个队：最多同时三条，其余排队等着，谁先下来谁放行下一个。
 */
const MAX_CONCURRENT = 3
let running = 0
const waiting: Array<() => void> = []
function acquire(): Promise<void> {
  if (running < MAX_CONCURRENT) {
    running++
    return Promise.resolve()
  }
  return new Promise((resolve) => waiting.push(() => { running++; resolve() }))
}
function release() {
  running--
  waiting.shift()?.()
}

function normalize(d: { ping?: PingPoint[]; probes?: Probes; loss?: Loss }): Probe[] {
  const ping = d.ping ?? []
  const names = d.probes ?? {}
  const loss = d.loss ?? {}
  return [...new Set(ping.map((p) => p.task_id))]
    .map((id) => ({
      id,
      name: names[String(id)] ?? `探测 ${id}`,
      points: ping.filter((p) => p.task_id === id).sort((a, b) => a.ts - b.ts),
      loss: Number(loss[String(id)] ?? 0),
    }))
    .filter((p) => p.points.length > 0)
}

/**
 * 卡片的延迟数据多久算过期。页面上其余数字跟着 hub 的快照在跳，这一块要是只在挂载时
 * 取一次，访客开着页面看十几分钟仍是进页面那一刻的延迟。到点重新取一次，成本与首屏
 * 相同（仍走上面那个三条并发的队列）。
 */
const TTL = 60_000

/**
 * 拉本节点最近一小时的延迟：点数取 40，够画一条能看出起伏的走势线，又不至于让每张
 * 卡片多背一大坨。失败与「这段时间没有延迟数据」都收敛成空数组，卡片上什么都不画。
 *
 * 每 `TTL` 刷新一次；页面切到后台时不发（省掉访客看不见的流量），回到前台时若手上这份
 * 已经过期就补一次。同一时刻只允许一条在飞，避免慢请求叠着打。
 */
export function useNodePing(id: number, active = true): Probe[] | null {
  const [probes, setProbes] = useState<Probe[] | null>(null)
  // 最后一次发出的时刻跨 effect 存活：active 由 false 翻 true 时若上一份还在 TTL 内，
  // 不重复发（IntersectionObserver 那层「靠近才拉」与 TTL 不打架）。
  const fetchedAtRef = useRef(0)
  useEffect(() => {
    // 还没进视口附近：一条都不发（探针卡 / 30 台大机群首屏不再把三并发队列塞满）。
    if (!active) return
    let alive = true
    let busy = false
    let fetchedAt = fetchedAtRef.current
    const load = () => {
      if (busy || Date.now() - fetchedAt < TTL) return
      busy = true
      fetchedAt = Date.now()
      fetchedAtRef.current = fetchedAt
      acquire().then(() => {
        if (!alive) {
          busy = false
          release()
          return
        }
        api<{ ping?: PingPoint[]; probes?: Probes; loss?: Loss }>(
          `/nodes/${id}/metrics?hours=1&points=40&series=ping`,
        )
          .then((d) => { if (alive) setProbes(normalize(d)) })
          .catch(() => { if (alive) setProbes([]) })
          .finally(() => { busy = false; release() })
      })
    }
    const onVisible = () => { if (document.visibilityState === "visible") load() }
    load()
    const timer = window.setInterval(onVisible, TTL)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [id, active])
  return probes
}

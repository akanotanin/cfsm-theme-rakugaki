/**
 * 卡片底部「三网延迟」在 CFSM 版的数据源。
 *
 * Monitor 版每张卡要按 TTL 轮询 `/nodes/{id}/metrics?series=ping`（`Latency.tsx` 的
 * `useNodePing`，带 3 并发闸门）——CFSM 的配额规则明确禁止这种在列表页逐台查历史的写法；
 * 它要求卡片小图只用 `/api/servers` 里 `servers[].ping / .loss` 自带的窗口数组（最多 20 点，
 * 仅后台开启「三网详情」时非空）。所以 CFSM 版在这里把窗口数组摊成同一副 `Probe[]` 形状，
 * 零额外请求；数组为空（三网详情关闭 / 还没采到）时返回空数组，卡片那块自然不显示。
 */
import { useMemo } from "react"

import type { Probe } from "../lib/card-ping.ts"
import type { Node } from "../lib/api.ts"
import type { CfsmProbeKind, CfsmWindowPoint } from "./mapping.ts"
import { probeNamesOf, useCfsmConfig } from "./site.ts"

/** 列表接口的窗口数组只带三网 + BGP 四条（没有 node_1..4）。 */
const WINDOW_KINDS: CfsmProbeKind[] = ["ct", "cu", "cm", "bd"]

type PingPoint = {
  task_id: number
  ts: number
  latency: number | null
  loss?: number
}

export function useCfsmCardProbes(node: Node, active: boolean): Probe[] | null {
  const cfg = useCfsmConfig()
  const names = probeNamesOf(cfg)
  const ping = node.ping_window
  const loss = node.loss_window

  return useMemo(() => {
    if (!active) return null
    if (!Array.isArray(ping) || ping.length === 0) return []
    const lossByTs = new Map<number, CfsmWindowPoint>()
    if (Array.isArray(loss)) {
      for (const point of loss) {
        if (typeof point.ts === "number") lossByTs.set(point.ts, point)
      }
    }
    const out: Probe[] = []
    WINDOW_KINDS.forEach((kind, index) => {
      const taskId = index + 1
      const points: PingPoint[] = []
      let lossSum = 0
      let lossCount = 0
      for (const point of ping) {
        const raw = point[kind]
        // false / undefined = 这条线路这一轮没取样 → 不进序列（与「null = 超时」分开）。
        if (raw === false || raw === undefined) continue
        const ts = typeof point.ts === "number" ? point.ts : 0
        const latency = typeof raw === "number" && Number.isFinite(raw) ? raw : null
        const lossRaw = lossByTs.get(ts)?.[kind]
        const lossValue = typeof lossRaw === "number" && Number.isFinite(lossRaw) ? lossRaw : undefined
        points.push({
          task_id: taskId,
          ts,
          latency,
          ...(lossValue !== undefined ? { loss: lossValue } : {}),
        })
        if (lossValue !== undefined) {
          lossSum += lossValue
          lossCount++
        }
      }
      if (points.length === 0) return
      points.sort((a, b) => a.ts - b.ts)
      out.push({
        id: taskId,
        name: names[kind],
        points,
        loss: lossCount > 0 ? Math.round((lossSum / lossCount) * 10) / 10 : 0,
      })
    })
    return out
  }, [active, ping, loss, names])
}

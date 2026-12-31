/**
 * CF-Server-Monitor 的实时数据层：`/api/servers` 拉一次 + `/api/ws` 增量推送。
 *
 * 与 Monitor 版的差别（也是 CFSM 主题开发铁律要求的部分）：
 *   · 列表数据只在进入列表时拉一次 `/api/servers`；**不做任何定时 REST 轮询**（Monitor 版
 *     断线时会挂 5 秒轮询兜底，CFSM 规则禁止）。
 *   · 实时更新来自 `/api/ws?subscribe=all` + 建连后发 `{type:"subscribe", scope:"all", ids}`
 *     的 `batchUpdate` 增量样本，合并进本地记录（`mergeSample`），**最多每秒渲染一次**。
 *   · 详情页（`#/server/<uuid>`）改走单服务器订阅 `subscribe=<id>`；深链直开详情页时用
 *     `/api/server?id=` 取单台，不拉全量列表（列表等真的回到首页再拉）。
 *   · 断线重连：指数退避 1→2→4→8→16→30s，最多 8 次；耗尽后亮「实时连接已断开」+ 重试。
 *   · `visibilitychange`：隐藏即关 WS（保留静态数据），回前台先补一次 REST 再重连。
 *   · `frontend_ws_timeout_minutes > 0`：到点主动断开并暂停，等用户点「继续连接」，不静默重连。
 */
import { useEffect, useRef, useState } from "react"

import { safeNodes, sample, type Node } from "../lib/api.ts"
import { uuidOfNodeId } from "./ids.ts"
import { mapServer, mergeSample, type CfsmSample, type CfsmServer } from "./mapping.ts"
import { cfsmFetch, getSiteSnapshot, isSameOriginApi, loadSiteConfig, redirectToAdmin, storedJwt, wsBase } from "./site.ts"

// 与 CFSM 自带前端一致：初始 1s、逐次翻倍封顶 30s、最多 10 次。
const MAX_STRIKES = 10
const BACKOFF_CAP = 30_000
const CONNECT_GRACE = 3_000

export type CfsmNodesResult = {
  nodes: Node[] | null
  error: string | null
  closed: boolean
  stalled: boolean
  retry: () => void
  /** WS 到达 `frontend_ws_timeout_minutes` 后暂停：等访客点「继续」（resume）或关掉横幅（dismiss）。 */
  paused: boolean
  resume: () => void
  dismiss: () => void
}

type WsMessage = {
  type?: string
  ts?: number
  updates?: { serverId?: string; samples?: CfsmSample[] }[]
}

function wsUrl(detailUuid: string | null): string {
  const params = new URLSearchParams()
  params.set("subscribe", detailUuid ?? "all")
  // 同域：登录后浏览器自带 cfsm_auth cookie；跨域（纯静态托管）才需要把 JWT 放进查询串。
  const jwt = storedJwt()
  if (jwt && !isSameOriginApi()) params.set("token", jwt)
  return `${wsBase()}/api/ws?${params.toString()}`
}

export function useCfsmNodes(openId: number | null = null): CfsmNodesResult {
  const [nodes, setNodes] = useState<Node[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const [stalled, setStalled] = useState(false)
  const [paused, setPaused] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // 跨 effect 重跑保留：切列表 ⇄ 详情不该把已拉到的数据丢掉。
  const records = useRef(new Map<string, CfsmServer>())
  const listLoaded = useRef(false)

  useEffect(() => {
    const detailUuid = openId !== null ? uuidOfNodeId(openId) : null
    const detailMode = detailUuid !== null
    const startedAt = Date.now()

    let alive = true
    let socket: WebSocket | null = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let flushTimer: ReturnType<typeof setTimeout> | null = null
    let expiryTimer: ReturnType<typeof setTimeout> | null = null
    let graceTimer: ReturnType<typeof setTimeout> | null = null
    let strikes = 0
    let everFrame = false
    let dirty = false
    let stopped = false
    let visible = typeof document === "undefined" || document.visibilityState !== "hidden"
    let unauthorized = false

    /** 把内存记录按当前模式摊成 `Node[]`（详情深链只拿到单台时就只给那一台）。 */
    const emit = () => {
      if (!alive) return
      dirty = false
      let list: CfsmServer[]
      if (listLoaded.current) list = [...records.current.values()]
      else if (detailMode && detailUuid) {
        const one = records.current.get(detailUuid)
        list = one ? [one] : []
      } else list = [...records.current.values()]
      const mapped = safeNodes(list.map((s) => mapServer(s)))
      sample(mapped)
      setNodes(mapped)
    }

    const flushNow = () => {
      if (flushTimer !== null) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
      emit()
    }

    /** 合并高频样本时**最多每秒渲染一次**（CFSM 规则：首页渲染 ≤ 1 次/秒）。 */
    const scheduleFlush = () => {
      dirty = true
      if (flushTimer !== null) return
      flushTimer = setTimeout(() => {
        flushTimer = null
        if (alive && dirty) emit()
      }, 1_000)
    }

    const fail = (e: unknown) => {
      if (!alive) return
      const err = e as { status?: number; message?: string }
      setError(err?.message || "网络错误")
      if (err?.status === 401) {
        unauthorized = true
        setClosed(true)
        redirectToAdmin()
      }
    }

    const fetchServers = async () => {
      const r = await cfsmFetch("/api/servers", { timeoutMs: 15_000 })
      const data = (r.data || {}) as { servers?: CfsmServer[] }
      const list = Array.isArray(data.servers) ? data.servers : []
      for (const s of list) {
        if (s && typeof s.id === "string") records.current.set(s.id, { ...s })
      }
      listLoaded.current = true
      return list
    }

    const fetchDetail = async (id: string) => {
      const r = await cfsmFetch(`/api/server?id=${encodeURIComponent(id)}`, { timeoutMs: 15_000 })
      const s = r.data as CfsmServer
      if (s && typeof s.id === "string") records.current.set(s.id, { ...s })
    }

    const clearExpiry = () => {
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer)
        expiryTimer = null
      }
    }
    const clearGrace = () => {
      if (graceTimer !== null) {
        clearTimeout(graceTimer)
        graceTimer = null
      }
    }
    const clearRetry = () => {
      if (retryTimer !== null) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
    }

    const closeSocket = () => {
      clearExpiry()
      clearGrace()
      if (!socket) return
      const ws = socket
      socket = null
      ws.onmessage = null
      ws.onerror = null
      ws.onclose = null
      try {
        ws.close()
      } catch {
        // 已经没了。
      }
    }

    const armGrace = () => {
      if (graceTimer !== null || everFrame) return
      const left = Math.max(0, CONNECT_GRACE - (Date.now() - startedAt))
      graceTimer = setTimeout(() => {
        graceTimer = null
        if (alive && !everFrame && visible && !stopped) setStalled(true)
      }, left + 20)
    }

    const armExpiry = () => {
      clearExpiry()
      const mins = getSiteSnapshot()?.frontend_ws_timeout_minutes || 0
      if (!(mins > 0)) return
      expiryTimer = setTimeout(() => {
        expiryTimer = null
        // 到点：主动断开并暂停（不自动重连，等访客明确点「继续连接」）。
        stopped = true
        closeSocket()
        if (alive) setPaused(true)
      }, mins * 60_000)
    }

    /** 掉线/握手失败的统一处置：亮告警 → 退避重连 → 次数耗尽就停手并提示「重试」。 */
    const dropped = () => {
      if (!alive || stopped || !visible) return
      clearExpiry()
      if (everFrame || Date.now() - startedAt > CONNECT_GRACE) setStalled(true)
      else armGrace()
      strikes += 1
      if (strikes > MAX_STRIKES) {
        setStalled(false)
        setError("实时连接已断开，点「重试」重新连接")
        return
      }
      const delay = Math.min(1_000 * 2 ** (strikes - 1), BACKOFF_CAP)
      clearRetry()
      retryTimer = setTimeout(() => {
        retryTimer = null
        connect()
      }, delay)
    }

    const connect = () => {
      if (!alive || stopped || unauthorized || !visible) return
      clearRetry()
      let ws: WebSocket
      try {
        ws = new WebSocket(wsUrl(detailMode ? detailUuid : null))
      } catch {
        dropped()
        return
      }
      closeSocket()
      socket = ws
      ws.onopen = () => {
        if (socket !== ws) return
        strikes = 0
        setStalled(false)
        // 官方前端也是连上就发 subscribe：scope=all 时必须报上要哪几台（serverIds 为空的
        // all 订阅一条更新都收不到，见 Worker 的 `_shouldDeliver`）；单台详情发 scope=<id>、ids 空。
        try {
          ws.send(
            JSON.stringify(
              detailMode && detailUuid
                ? { type: "subscribe", scope: detailUuid, ids: [] }
                : { type: "subscribe", scope: "all", ids: [...records.current.keys()] },
            ),
          )
        } catch {
          // 发不出去等 onclose。
        }
        armExpiry()
      }
      ws.onmessage = (event) => {
        if (socket !== ws) return
        let msg: WsMessage
        try {
          msg = JSON.parse(String(event.data)) as WsMessage
        } catch {
          return
        }
        if (!msg || typeof msg !== "object") return
        if (msg.type === "ping") {
          try {
            ws.send(JSON.stringify({ type: "pong", ts: msg.ts ?? Date.now() }))
          } catch {
            // 忽略
          }
          everFrame = true
          setStalled(false)
          return
        }
        if (msg.type !== "batchUpdate") return
        const updates = Array.isArray(msg.updates) ? msg.updates : []
        let touched = false
        for (const update of updates) {
          const record = records.current.get(String(update?.serverId ?? ""))
          if (!record) continue
          for (const s of Array.isArray(update.samples) ? update.samples : []) {
            mergeSample(record, s)
            touched = true
          }
        }
        // 一帧读出来了：连接确实活着 → 撤掉「实时数据中断」。
        // 注意：到期计时**只从 open 起算**、不因收到消息而顺延（CFSM 的 connectionLifetime 语义）。
        everFrame = true
        setStalled(false)
        setError(null)
        if (touched) scheduleFlush()
      }
      ws.onerror = () => {
        try {
          ws.close()
        } catch {
          // 忽略
        }
      }
      ws.onclose = () => {
        if (socket !== ws) return
        socket = null
        if (!alive || stopped || !visible) return
        dropped()
      }
    }

    const boot = async () => {
      try {
        await loadSiteConfig()
      } catch (e) {
        fail(e)
        return
      }
      if (!alive) return
      if (detailMode && detailUuid) {
        if (!records.current.has(detailUuid)) {
          try {
            await fetchDetail(detailUuid)
          } catch (e) {
            if (!alive) return
            const err = e as { status?: number }
            if (err.status === 404) setNodes([])
            fail(e)
            if (err.status === 404) return
          }
        }
      } else if (!listLoaded.current) {
        try {
          await fetchServers()
        } catch (e) {
          fail(e)
          return
        }
      }
      if (!alive) return
      flushNow()
      if (visible) connect()
    }

    /** 回前台 / 恢复可见：先按当前页面类型补一次 REST，再重连（CFSM 文档口径）。 */
    const refreshAndReconnect = async () => {
      try {
        if (detailMode && detailUuid) await fetchDetail(detailUuid)
        else await fetchServers()
        if (!alive) return
        flushNow()
      } catch (e) {
        fail(e)
        return
      }
      strikes = 0
      connect()
    }

    const onVisibility = () => {
      const next = document.visibilityState !== "hidden"
      if (next === visible) return
      visible = next
      if (!visible) {
        clearRetry()
        closeSocket()
      } else if (!stopped && !unauthorized) {
        void refreshAndReconnect()
      }
    }
    document.addEventListener("visibilitychange", onVisibility)

    void boot()

    return () => {
      alive = false
      stopped = true
      document.removeEventListener("visibilitychange", onVisibility)
      clearRetry()
      clearExpiry()
      clearGrace()
      if (flushTimer !== null) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
      closeSocket()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, attempt])

  return {
    nodes,
    error,
    closed,
    stalled,
    retry: () => {
      setError(null)
      setStalled(false)
      setPaused(false)
      setAttempt((n) => n + 1)
    },
    paused,
    resume: () => {
      setPaused(false)
      setAttempt((n) => n + 1)
    },
    /** 「关闭」超时横幅：保持静止、不再自动重连（与 CFSM 自带的「关闭」同义）。 */
    dismiss: () => setPaused(false),
  }
}

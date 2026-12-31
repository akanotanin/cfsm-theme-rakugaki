/**
 * Monitor 协议仿真层：共享 UI 里那几处 `api("/...")` 调用（`/me`、主题设置、节点列表、
 * 单节点历史）在 CFSM 版里由这里翻译成 CFSM 的六个白名单接口，并回填成 Monitor 的形状。
 *
 * 只允许碰 CFSM 文档里的接口（`/api/config`、`/api/servers`、`/api/server`、
 * `/api/history/all`、`/api/ws`、`POST /api/theme_options`）——走到别的路径一律抛错，
 * 让漏网的 Monitor 专属调用当场暴露（而不是悄悄打到 404）。
 */
import type { Node } from "../lib/api.ts"
import { mapHistory, mapServer, type CfsmServer, type CfsmWindowPoint } from "./mapping.ts"
import { uuidOfNodeId } from "./ids.ts"
import { cfsmFetch, loadSiteConfig, probeNamesOf, type CfsmSiteConfig } from "./site.ts"

/** 允许的 hours 白名单（CFSM 的 `/api/history/all` 只认这九个值）。 */
const ALLOWED_HOURS = [0.167, 0.5, 1, 6, 12, 24, 48, 96, 168]

function pickHours(raw: string | null): number {
  const n = Number(raw)
  return ALLOWED_HOURS.includes(n) ? n : 6
}

/** `theme_options.rakugaki`：CFSM 的站点配置里属于本主题的那一格（缺省/坏形状按空对象）。 */
export function themeOptionsOf(cfg: CfsmSiteConfig | null): Record<string, unknown> {
  const bag = cfg?.theme_options
  if (!bag || typeof bag !== "object" || Array.isArray(bag)) return {}
  const mine = (bag as Record<string, unknown>).rakugaki
  return mine && typeof mine === "object" && !Array.isArray(mine) ? (mine as Record<string, unknown>) : {}
}

/**
 * 站点配置 → 共享 UI 的 `ThemeConfig` 原始值（`normalizeConfig` 会再收窄一遍）。
 *
 * 两处 CFSM 专属规则：
 *   · `themeMode` 缺省（或存成 "site"）时**跟随站点**：用 `/api/config` 的 `preferred_theme`
 *     （auto→system、dark→dark、light→light）。主题规范要求深浅色尊重后台外观设置。
 *   · `remarkPlacement` 强制 `none`：CFSM 的公开接口不下发备注，这一块在 CFSM 版不存在。
 */
export function themeConfigForUi(cfg: CfsmSiteConfig): Record<string, unknown> {
  const raw = themeOptionsOf(cfg)
  const preferred = cfg.preferred_theme
  const siteMode = preferred === "dark" ? "dark" : preferred === "light" ? "light" : "system"
  const stored = raw.themeMode
  const themeMode =
    stored === "system" || stored === "auto" || stored === "light" || stored === "dark" ? stored : siteMode
  return { ...raw, themeMode, remarkPlacement: "none" }
}

export async function cfsmApi<T>(path: string, _init?: RequestInit): Promise<T> {
  const qIndex = path.indexOf("?")
  const pathname = qIndex >= 0 ? path.slice(0, qIndex) : path
  const query = new URLSearchParams(qIndex >= 0 ? path.slice(qIndex + 1) : "")

  if (pathname === "/me") {
    const cfg = await loadSiteConfig()
    return {
      authed: cfg.authorization,
      github: false,
      site_name: cfg.site_title || "CF Server Monitor",
      public_page: cfg.is_public,
      // 时间范围按钮由「保留天数」生成：CFSM 匿名只能查 ≤24h，登录后能到 7 天（168h）。
      history_days: cfg.authorization ? 7 : 1,
    } as T
  }

  if (pathname === "/themes/rakugaki/config") {
    const cfg = await loadSiteConfig()
    return themeConfigForUi(cfg) as T
  }

  if (pathname === "/nodes") {
    const r = await cfsmFetch("/api/servers", { timeoutMs: 15_000 })
    const data = (r.data || {}) as { servers?: CfsmServer[] }
    const list = Array.isArray(data.servers) ? data.servers : []
    const nodes: Node[] = list.map((s) => mapServer(s))
    return { nodes } as T
  }

  const metricsMatch = /^\/nodes\/(\d+)\/metrics$/.exec(pathname)
  if (metricsMatch) {
    const uuid = uuidOfNodeId(Number(metricsMatch[1]))
    if (!uuid) throw Object.assign(new Error("节点不存在或未公开"), { status: 404 })
    const hours = pickHours(query.get("hours"))
    const series = query.get("series") || "metrics"
    const cfg = await loadSiteConfig()
    // 历史接口对匿名用户只放开 ≤24h；更长的窗口上面已经由 history_days 掐掉了，
    // 这里再兜一层（万一站长在登录态打开页面后又掉线）。
    const r = await cfsmFetch(`/api/history/all?id=${encodeURIComponent(uuid)}&hours=${hours}`, {
      redirectOn401: false,
      timeoutMs: 30_000,
    })
    const rows = Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : []
    const view = mapHistory(rows, probeNamesOf(cfg))
    if (series === "ping") {
      return { metrics: [], ping: view.ping, probes: view.probes, loss: view.loss } as T
    }
    return { metrics: view.metrics, ping: [], probes: {}, loss: {} } as T
  }

  throw new Error(`CF-Server-Monitor 主题没有这个接口：/api${path}`)
}

/** 给卡片延迟块用：CFSM 版不再逐卡查历史，直接用 `/api/servers` 附带的窗口数组。 */
export function windowPoints(node: { ping_window?: CfsmWindowPoint[]; loss_window?: CfsmWindowPoint[] }): {
  ping: CfsmWindowPoint[]
  loss: CfsmWindowPoint[]
} {
  return {
    ping: Array.isArray(node.ping_window) ? node.ping_window : [],
    loss: Array.isArray(node.loss_window) ? node.loss_window : [],
  }
}

/**
 * CF-Server-Monitor 站点侧：`/api/config` 的缓存、鉴权头、Turnstile、以及运行时地址。
 *
 * 页面生命周期内 `/api/config` 只请求一次（CFSM 的主题开发铁律）——之后所有需要站点配置的
 * 地方都读这份内存快照；验证 Turnstile 成功那一次会带 token 再问一次、把快照换成已验证版
 * （文档里的标准流程）。
 */
import { useSyncExternalStore } from "react"

import type { CfsmProbeNames } from "./mapping.ts"

export type CfsmSiteConfig = {
  version: string
  is_public: boolean
  authorization: boolean
  turnstile_enabled: boolean
  turnstile_login_enabled: boolean
  turnstile_site_key: string
  site_title: string
  preferred_theme: "auto" | "dark" | "light"
  theme_options: Record<string, unknown>
  custom_ct_name: string
  custom_cu_name: string
  custom_cm_name: string
  custom_bd_name: string
  node_1_name: string
  node_2_name: string
  node_3_name: string
  node_4_name: string
  frontend_ws_timeout_minutes: number
  long_history_points: number
  verified: boolean
  turnstile_verified: string | null
}

const JWT_KEY = "jwt_token"
const TURNSTILE_TOKEN_KEY = "turnstile_token"
const TURNSTILE_VERIFIED_KEY = "turnstile_verified"

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) || ""
  } catch {
    return ""
  }
}
function writeStorage(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    // 隐私模式：记不住就算了，这一次会话仍照常走。
  }
}

export const storedJwt = (): string => readStorage(JWT_KEY)
export const storedTurnstileToken = (): string => readStorage(TURNSTILE_TOKEN_KEY)
export const storedTurnstileVerified = (): string => readStorage(TURNSTILE_VERIFIED_KEY)

/**
 * 运行时 API 根：CFSM Worker 会在送主题 HTML 时注入 `<meta name="apiBase">`（同源部署时
 * 通常就是当前 origin）；纯静态托管（GitHub Pages）时由站长自己在 `<meta>` 里配 Worker 地址。
 * 多个地址用逗号分隔——v1 只取第一个（多站聚合另见 README 的说明）。
 */
export function apiBase(): string {
  let fromMeta = ""
  try {
    fromMeta = document.querySelector<HTMLMetaElement>('meta[name="apiBase"]')?.content?.split(",")[0]?.trim() || ""
  } catch {
    fromMeta = ""
  }
  const base = fromMeta || (typeof location !== "undefined" ? location.origin : "")
  return base.replace(/\/+$/, "")
}

export function wsBase(): string {
  return apiBase().replace(/^http/i, "ws")
}

export function isSameOriginApi(): boolean {
  try {
    return new URL(apiBase()).origin === location.origin
  } catch {
    return true
  }
}

/** CFSM 后台登录地址（主题不实现登录页，所有「去登录」都跳这里）。 */
export function adminUrl(): string {
  return `${apiBase()}/admin#/admin`
}

let redirecting = false
/** 401：清 JWT，并把访客送去 CFSM 管理后台登录（文档口径；同一页面生命周期只跳一次）。 */
export function redirectToAdmin(): void {
  if (redirecting) return
  redirecting = true
  writeStorage(JWT_KEY, "")
  if (typeof location === "undefined") return
  if (location.pathname.startsWith("/admin")) return
  location.assign(adminUrl())
}

/** 请求头：JWT（`Authorization`）+ Turnstile（优先复用已验证凭证，其次一次性 token）。 */
export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra }
  const jwt = storedJwt()
  if (jwt) headers.Authorization = `Bearer ${jwt}`
  const verified = storedTurnstileVerified()
  if (verified) headers["X-Turnstile-Verified"] = verified
  const token = storedTurnstileToken()
  if (token) headers["X-Turnstile-Token"] = token
  return headers
}

export type RawResult = { status: number; ok: boolean; data: unknown }

/**
 * 最底层的 fetch：拼 apiBase、带鉴权头、超时 12s、统一处理 401/403 与 `turnstile_verified` 回写。
 * 任何非 2xx 都抛出带 `status` 的 Error（保留服务端给的错误串，供界面直接展示）。
 */
export async function cfsmFetch(
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number; redirectOn401?: boolean } = {},
): Promise<RawResult> {
  const { method = "GET", body, timeoutMs = 12_000, redirectOn401 = true } = options
  const headers = authHeaders(body !== undefined ? { "Content-Type": "application/json" } : {})
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
  } catch {
    clearTimeout(timer)
    throw Object.assign(new Error("请求超时或网络错误"), { status: 0 })
  }
  clearTimeout(timer)

  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }

  if (res.status === 401) {
    writeStorage(JWT_KEY, "")
    if (redirectOn401) redirectToAdmin()
    throw Object.assign(new Error("需要登录"), { status: 401 })
  }
  if (res.status === 403) {
    // Turnstile 验证失效：清掉缓存凭证并把站点快照作废（Gate 会从「加载中」重新取一次
    // `/api/config` → 拿到 verified=false → 重画人机验证框）。不在这里自动 reload 整页。
    writeStorage(TURNSTILE_TOKEN_KEY, "")
    writeStorage(TURNSTILE_VERIFIED_KEY, "")
    if (snapshot) {
      snapshot = null
      for (const cb of listeners) cb()
    }
    throw Object.assign(new Error("人机验证已失效"), { status: 403 })
  }
  if (!res.ok) {
    const message =
      (data && typeof data === "object" && (data as { error?: string; message?: string }).error) ||
      (data && typeof data === "object" && (data as { message?: string }).message) ||
      `请求失败（HTTP ${res.status}）`
    throw Object.assign(new Error(String(message)), { status: res.status })
  }
  if (data && typeof data === "object" && typeof (data as { turnstile_verified?: unknown }).turnstile_verified === "string") {
    writeStorage(TURNSTILE_VERIFIED_KEY, (data as { turnstile_verified: string }).turnstile_verified)
    writeStorage(TURNSTILE_TOKEN_KEY, "")
  }
  return { status: res.status, ok: true, data }
}

/* ------------------------------------------------------------------ 站点配置 */

function normalizeConfig(raw: unknown): CfsmSiteConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const text = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback)
  const pref = text(r.preferred_theme, "auto").toLowerCase()
  return {
    version: text(r.version),
    is_public: r.is_public === true,
    authorization: r.authorization === true,
    turnstile_enabled: r.turnstile_enabled === true,
    turnstile_login_enabled: r.turnstile_login_enabled === true,
    turnstile_site_key: text(r.turnstile_site_key),
    site_title: text(r.site_title),
    preferred_theme: pref === "dark" || pref === "light" ? pref : "auto",
    theme_options: r.theme_options && typeof r.theme_options === "object" && !Array.isArray(r.theme_options)
      ? (r.theme_options as Record<string, unknown>)
      : {},
    custom_ct_name: text(r.custom_ct_name, "电信"),
    custom_cu_name: text(r.custom_cu_name, "联通"),
    custom_cm_name: text(r.custom_cm_name, "移动"),
    custom_bd_name: text(r.custom_bd_name, "BGP"),
    node_1_name: text(r.node_1_name, "Node 1"),
    node_2_name: text(r.node_2_name, "Node 2"),
    node_3_name: text(r.node_3_name, "Node 3"),
    node_4_name: text(r.node_4_name, "Node 4"),
    frontend_ws_timeout_minutes: Number.isFinite(Number(r.frontend_ws_timeout_minutes))
      ? Math.max(0, Math.min(1440, Math.trunc(Number(r.frontend_ws_timeout_minutes))))
      : 0,
    long_history_points: Number.isFinite(Number(r.long_history_points)) ? Number(r.long_history_points) : 120,
    verified: r.verified === true,
    turnstile_verified: typeof r.turnstile_verified === "string" ? r.turnstile_verified : null,
  }
}

let snapshot: CfsmSiteConfig | null = null
let inflight: Promise<CfsmSiteConfig> | null = null
const listeners = new Set<() => void>()

function publish(next: CfsmSiteConfig): void {
  snapshot = next
  for (const cb of listeners) cb()
}

export function getSiteSnapshot(): CfsmSiteConfig | null {
  return snapshot
}

export function subscribeSite(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** 取站点配置（整页只请求一次；已缓存直接回）。 */
export function loadSiteConfig(force = false): Promise<CfsmSiteConfig> {
  if (snapshot && !force) return Promise.resolve(snapshot)
  if (!inflight) {
    inflight = cfsmFetch("/api/config", { redirectOn401: false })
      .then((r) => {
        const cfg = normalizeConfig(r.data)
        publish(cfg)
        return cfg
      })
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

/** 拿改动后的 theme_options 回写内存快照（保存设置后用它，不用重拉 `/api/config`）。 */
export function patchThemeOptions(options: Record<string, unknown>): void {
  if (!snapshot) return
  publish({ ...snapshot, theme_options: options })
}

/** 题头页脚用：整页共用的站点配置快照（还没回来时 null）。 */
export function useCfsmConfig(): CfsmSiteConfig | null {
  return useSyncExternalStore(subscribeSite, getSiteSnapshot, getSiteSnapshot)
}

/**
 * Turnstile 回调：把一次性 token 记下，再带它问一次 `/api/config` —— CFSM 在响应里回
 * `turnstile_verified`（1 小时有效的加密凭证，`cfsmFetch` 自动落盘），同时把快照换成
 * `verified: true` 的新版。失败（403）返回 false，界面重画一次人机验证即可。
 */
export async function verifyTurnstile(token: string): Promise<boolean> {
  writeStorage(TURNSTILE_TOKEN_KEY, token)
  try {
    const r = await cfsmFetch("/api/config", { redirectOn401: false })
    const cfg = normalizeConfig(r.data)
    publish(cfg)
    return cfg.verified === true || Boolean(storedTurnstileVerified())
  } catch {
    writeStorage(TURNSTILE_TOKEN_KEY, "")
    return false
  }
}

/** 八条探测线路的显示名（CFSM 后台可自定义；缺省电信/联通/移动/BGP + Node 1–4）。 */
export function probeNamesOf(cfg: CfsmSiteConfig | null): CfsmProbeNames {
  return {
    ct: cfg?.custom_ct_name || "电信",
    cu: cfg?.custom_cu_name || "联通",
    cm: cfg?.custom_cm_name || "移动",
    bd: cfg?.custom_bd_name || "BGP",
    node_1: cfg?.node_1_name || "Node 1",
    node_2: cfg?.node_2_name || "Node 2",
    node_3: cfg?.node_3_name || "Node 3",
    node_4: cfg?.node_4_name || "Node 4",
  }
}

/** CFSM 自带的国家旗：小写文件名、挂在 Worker 静态目录 `/flags/`（同源或 apiBase 域名）。 */
export function flagSrc(code: string): string {
  // Worker 的国旗目录全是小写文件名；TW 沿用官方前端的映射（`getFlagRegionCode`）落到 cn.svg。
  const lower = code.trim().toLowerCase()
  const file = lower === "tw" ? "cn" : lower
  return `${apiBase()}/flags/${file}.svg`
}

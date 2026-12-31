/**
 * 平台适配开关：同一份源码两个构建目标。
 *   · 默认（`__CFSM__ === false`）：Monitor 主题（原 rakugaki，行为逐字不变）
 *   · `vite build --mode cfsm`：CF-Server-Monitor 主题
 *
 * 共享组件只从这里拿"会因平台而异"的那几样东西（API、实时节点、卡片延迟数据源、路由、
 * 旗子地址、后台入口、页脚身份、站长设置入口）。所有 Monitor 分支都直接包着原有实现，
 * 没有改动行为。
 */
import type { ReactElement } from "react"

import { api as monitorApi, useNodes as useMonitorNodes, type Node } from "@/lib/api"
import { useNodePing, type Probe } from "@/lib/card-ping"

import { cfsmApi } from "@/cfsm/api"
import { useCfsmCardProbes } from "@/cfsm/card-probes"
import { useCfsmNodes } from "@/cfsm/nodes"
import { nodeIdOf, uuidOfNodeId } from "@/cfsm/ids"
import {
  hashDetailUrl,
  hashListUrl,
  readHashQuery,
  readNodeKey,
  replaceHashQuery,
} from "@/cfsm/route"
import { CfsmSettingsEntry } from "@/cfsm/SettingsDialog"
import { adminUrl as cfsmAdminUrl, flagSrc as cfsmFlagSrc, useCfsmConfig } from "@/cfsm/site"

export type RouteFilters = { group: string | null; continent: string | null; region: string | null; q: string }

/** 两个平台共用的实时节点 hook 形状（CFSM 版多出 paused / resume）。 */
export type NodesHook = {
  nodes: Node[] | null
  error: string | null
  closed: boolean
  stalled: boolean
  retry: () => void
  paused?: boolean
  resume?: () => void
  dismiss?: () => void
}

/** 构建期常量：本仓库默认构建（Monitor）为 false；`--mode cfsm` 为 true。 */
export const IS_CFSM: boolean = __CFSM__

/* ------------------------------------------------------------------ 数据 */

export const api = __CFSM__ ? cfsmApi : monitorApi

function useMonitorNodesCompat(_openId?: number | null): NodesHook {
  return useMonitorNodes()
}
export const useNodes: (openId?: number | null) => NodesHook = __CFSM__ ? useCfsmNodes : useMonitorNodesCompat

function useMonitorCardProbes(node: Node, active: boolean): Probe[] | null {
  return useNodePing(node.id, active)
}
export const useCardProbes: (node: Node, active: boolean) => Probe[] | null = __CFSM__ ? useCfsmCardProbes : useMonitorCardProbes

/* ------------------------------------------------------------------ 站点身份 / 设置入口 */

function useMonitorSiteInfo(): { version: string; authorization: boolean } | null {
  return null
}
function useCfsmSiteInfo(): { version: string; authorization: boolean } | null {
  const cfg = useCfsmConfig()
  return cfg ? { version: cfg.version, authorization: cfg.authorization } : null
}
/** 站点级信息：CFSM 版给页脚「Powered by」带 version；Monitor 版没有。 */
export const useSiteInfo = __CFSM__ ? useCfsmSiteInfo : useMonitorSiteInfo

function MonitorSettingsEntry(): ReactElement | null {
  return null
}
/** 顶栏「主题设置」入口：只在 CFSM 版存在（登录站长看得到齿轮）。 */
export const SettingsEntry: () => ReactElement | null = __CFSM__ ? CfsmSettingsEntry : MonitorSettingsEntry

export const ADMIN_URL: string = __CFSM__ ? cfsmAdminUrl() : "/admin/"
export const REPO_URL: string = __CFSM__
  ? "https://github.com/akanotanin/cfsm-theme-rakugaki"
  : "https://github.com/akanotanin/monitor-theme-rakugaki"
export const SITE_KIND: string = __CFSM__ ? "CFSM" : "MONITOR"
export const SITE_KIND_LABEL: string = __CFSM__ ? "CF-Server-Monitor 主题" : "Monitor 探针主题"
export const SITE_ICON_FALLBACK: string = __CFSM__ ? "./assets/favicon.svg" : "/favicon.svg"

export function flagSrc(code: string): string {
  return __CFSM__ ? cfsmFlagSrc(code) : `/flags/${code}.svg?v=4`
}

/* ------------------------------------------------------------------ 路由 */

/** 当前地址里的详情节点数字 id（Monitor 的 `/node/<id>` / CFSM 的 `#/server/<uuid>`）。 */
export function readRouteId(): number | null {
  if (__CFSM__) {
    const key = readNodeKey()
    return key ? nodeIdOf(key) : null
  }
  const match = location.pathname.match(/^\/node\/(\d+)/)
  return match ? Number(match[1]) : null
}

/** 地址里的查询串（筛选三件套 / 页签）：Monitor 在 `location.search`，CFSM 在 hash 里。 */
export function readRouteQuery(): URLSearchParams {
  return __CFSM__ ? readHashQuery() : new URLSearchParams(location.search)
}

/** 切页签时把 `?tab=latency` 写回地址（replace，不新增历史条目）。 */
export function replaceRouteTab(tab: "latency" | null): void {
  if (__CFSM__) {
    replaceHashQuery((p) => {
      if (tab === "latency") p.set("tab", "latency")
      else p.delete("tab")
    })
    return
  }
  const url = new URL(location.href)
  if (tab === "latency") url.searchParams.set("tab", "latency")
  else url.searchParams.delete("tab")
  history.replaceState({}, "", url)
}

function filterQuery(s: RouteFilters): string {
  const p = new URLSearchParams()
  if (s.group !== null) p.set("group", s.group)
  if (s.continent !== null) p.set("continent", s.continent)
  if (s.region !== null) p.set("region", s.region)
  if (s.q.trim() !== "") p.set("q", s.q)
  return p.toString()
}

export function buildListUrl(s: RouteFilters): string {
  if (__CFSM__) return hashListUrl(s)
  const qs = filterQuery(s)
  return `/${qs ? `?${qs}` : ""}`
}

export function buildDetailUrl(id: number, tab: "latency" | null, s: RouteFilters): string {
  if (__CFSM__) return hashDetailUrl(uuidOfNodeId(id) ?? String(id), tab, s)
  const p = new URLSearchParams(filterQuery(s))
  if (tab) p.set("tab", tab)
  const qs = p.toString()
  return `/node/${id}${qs ? `?${qs}` : ""}`
}

/** 后退/前进（以及 CFSM 下的手改 hash）都要重新同步路由。 */
export function onRouteChange(cb: () => void): () => void {
  addEventListener("popstate", cb)
  if (__CFSM__) addEventListener("hashchange", cb)
  return () => {
    removeEventListener("popstate", cb)
    if (__CFSM__) removeEventListener("hashchange", cb)
  }
}

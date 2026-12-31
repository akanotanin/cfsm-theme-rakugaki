/**
 * CF-Server-Monitor 主题的路由约定：hash 路由，首页 `/#/`、详情页 `/#/server/<id>`。
 * 筛选三件套（分组 / 地区 / 搜索词）与 `?tab=latency` 都跟在 hash 里的路径后面：
 *   `#/?group=东京&q=jp`
 *   `#/server/<uuid>?tab=latency&group=东京`
 * （CFSM 主题由 Worker 反代或静态托管，没有服务端路由可依赖，只能用 hash。）
 */

export type ListFilterState = { group: string | null; continent: string | null; region: string | null; q: string }

function hashParts(): { path: string; params: URLSearchParams } {
  const raw = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash
  const cut = raw.indexOf("?")
  const pathPart = cut >= 0 ? raw.slice(0, cut) : raw
  const queryPart = cut >= 0 ? raw.slice(cut + 1) : ""
  const path = pathPart.startsWith("/") ? pathPart : `/${pathPart}`
  return { path, params: new URLSearchParams(queryPart) }
}

/** 当前 hash 里的路径（`/` 或 `/server/<uuid>`）。 */
export function readHashPath(): string {
  return hashParts().path
}

/** 详情页路由里的服务器 id（UUID）；首页 / 其它路径返回 null。 */
export function readNodeKey(): string | null {
  const m = /^\/server\/([^/]+)\/?$/.exec(readHashPath())
  if (!m) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}

/** hash 里的查询串（筛选 / 页签）。 */
export function readHashQuery(): URLSearchParams {
  return hashParts().params
}

/** 当前页签是不是「网络延迟」。 */
export function readTabParam(): "latency" | null {
  return readHashQuery().get("tab") === "latency" ? "latency" : null
}

/** 就地改 hash 里的查询串（replaceState，不新增历史条目）；路径默认沿用当前。 */
export function replaceHashQuery(mutate: (params: URLSearchParams) => void, path?: string): void {
  const cur = hashParts()
  const params = new URLSearchParams(cur.params)
  mutate(params)
  const qs = params.toString()
  const next = `#${path ?? cur.path}${qs ? `?${qs}` : ""}`
  history.replaceState({}, "", next)
}

function filterQuery(s: ListFilterState): string {
  const p = new URLSearchParams()
  if (s.group !== null) p.set("group", s.group)
  if (s.continent !== null) p.set("continent", s.continent)
  if (s.region !== null) p.set("region", s.region)
  if (s.q.trim() !== "") p.set("q", s.q)
  return p.toString()
}

export function hashListUrl(state: ListFilterState): string {
  const qs = filterQuery(state)
  return `#/${qs ? `?${qs}` : ""}`
}

export function hashDetailUrl(uuid: string, tab: "latency" | null, state: ListFilterState): string {
  const p = new URLSearchParams(filterQuery(state))
  if (tab) p.set("tab", tab)
  const qs = p.toString()
  return `#/server/${encodeURIComponent(uuid)}${qs ? `?${qs}` : ""}`
}

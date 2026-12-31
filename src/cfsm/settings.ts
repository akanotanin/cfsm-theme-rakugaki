/**
 * CFSM 版的站点设置：表单 schema（站长弹窗按它现画）+ 读写。
 *
 * 文案与 Monitor 版 theme.json 同源（字段名、label、help、选项文案逐字照抄；只有 CFSM
 * 没有的两处调整：listTop 的说明写「本月流量」、themeMode 多一档「跟随站点设置」）。
 * 存在站点配置 `theme_options.rakugaki` 里——CFSM 后台的 `theme_options` 是内置主题与本主题
 * 共用的一个对象（`mikus` / `color_preset` / `three_net_panel_count` 在别的键上），所以
 * 写的时候必须**合并**、不能整对象覆盖。
 */
import { cardStyleOrNull, DEFAULTS, type ThemeConfig } from "../lib/site-settings.ts"
import { themeOptionsOf } from "./api.ts"
import { cfsmFetch, getSiteSnapshot, patchThemeOptions, type CfsmSiteConfig } from "./site.ts"

export type CfsmThemeMode = "site" | ThemeConfig["themeMode"]

export type CfsmFormValues = {
  globeOn: boolean
  listTop: ThemeConfig["listTop"]
  cardStyle: ThemeConfig["cardStyle"]
  pingLines: string
  themeMode: CfsmThemeMode
}

/** 默认档：共享的四项与 Monitor 版 DEFAULTS 逐项一致；themeMode 缺省＝跟随站点（CFSM 后台的深浅色）。 */
export const CFSM_DEFAULTS: CfsmFormValues = {
  globeOn: DEFAULTS.globeOn,
  listTop: DEFAULTS.listTop,
  cardStyle: DEFAULTS.cardStyle,
  pingLines: DEFAULTS.pingLines,
  themeMode: "site",
}

export type CfsmFieldDef =
  | { type: "title"; label: string }
  | { type: "boolean"; key: "globeOn"; label: string; help: string }
  | { type: "text"; key: "pingLines"; label: string; help: string }
  | {
      type: "select"
      key: "listTop" | "cardStyle" | "themeMode"
      label: string
      help: string
      options: { value: string; label: string }[]
    }

/** 弹窗的字段表：三组、五个设置项（原版六项里去掉「备注显示位置」——CFSM 不下发备注）。 */
export const CFSM_FIELDS: CfsmFieldDef[] = [
  { type: "title", label: "列表与卡片" },
  {
    type: "boolean",
    key: "globeOn",
    label: "节点地球",
    help: "列表页顶部那颗会自转的地球；关掉＝整块不渲染，顶栏那枚开关也一起收起（开着时访客可自行关）。",
  },
  {
    type: "select",
    key: "listTop",
    label: "列表页顶部",
    help: "分组标签行与概览卡片行各要哪一档；概览卡片分原版与价值版两种排法；「本月流量」那张卡悬停或点一下可摊出每台节点的本月流量。",
    options: [
      { value: "none", label: "都不显示" },
      { value: "groups", label: "只显示分组标签" },
      { value: "summary", label: "只显示概览卡片·原版" },
      { value: "budget", label: "只显示概览卡片·价值版" },
      { value: "both", label: "两个都显示·概览卡片原版" },
      { value: "bothBudget", label: "两个都显示·概览卡片价值版" },
    ],
  },
  {
    type: "select",
    key: "cardStyle",
    label: "卡片形态",
    help: "访客默认看到的档位；访客可在顶栏自行更换。",
    options: [
      { value: "classic", label: "经典：网络速率与总量分两行（2×2 四格），不含延迟" },
      { value: "plain", label: "简约：网络合成一行，标签提亮、进度条更细，不含延迟" },
      { value: "latency", label: "延迟：网络合成一行，下方带三网延迟" },
      { value: "detailed", label: "详细：在延迟之上再加在线时长、价格与到期" },
      { value: "wide", label: "宽卡：一行三张，四格读数 + 上传下载两栏 + 总流量条" },
      { value: "compact", label: "紧凑：一行一台的表格，密度最高" },
    ],
  },
  { type: "title", label: "节点信息" },
  {
    type: "text",
    key: "pingLines",
    label: "显示的延迟线路",
    help: "每行一条探测线路的名称（电信 / 联通 / 移动 / BGP / Node 1–4 的自定义名），最多三条；留空自动取前三条。",
  },
  { type: "title", label: "外观" },
  {
    type: "select",
    key: "themeMode",
    label: "主题模式",
    help: "站点明暗；「跟随站点设置」用 CF-Server-Monitor 后台外观里的深浅色；按北京时间自动＝19:00–07:00 用暗色（访客可自行覆盖）。",
    options: [
      { value: "site", label: "跟随站点设置" },
      { value: "system", label: "随系统设置" },
      { value: "auto", label: "随北京时间自动切换" },
      { value: "light", label: "亮色" },
      { value: "dark", label: "暗色" },
    ],
  },
]

const LIST_TOPS: ThemeConfig["listTop"][] = ["none", "groups", "summary", "budget", "both", "bothBudget"]
const MODES: CfsmThemeMode[] = ["site", "system", "auto", "light", "dark"]

/** 站点配置（`theme_options.rakugaki`）→ 弹窗表单的当前值；认不出的值回落默认。 */
export function readFormFromConfig(cfg: CfsmSiteConfig | null): CfsmFormValues {
  const raw = themeOptionsOf(cfg)
  return {
    globeOn: typeof raw.globeOn === "boolean" ? raw.globeOn : CFSM_DEFAULTS.globeOn,
    listTop: LIST_TOPS.includes(raw.listTop as ThemeConfig["listTop"])
      ? (raw.listTop as ThemeConfig["listTop"])
      : CFSM_DEFAULTS.listTop,
    cardStyle: cardStyleOrNull(raw.cardStyle) ?? CFSM_DEFAULTS.cardStyle,
    pingLines: typeof raw.pingLines === "string" ? raw.pingLines : CFSM_DEFAULTS.pingLines,
    themeMode: MODES.includes(raw.themeMode as CfsmThemeMode) ? (raw.themeMode as CfsmThemeMode) : CFSM_DEFAULTS.themeMode,
  }
}

/**
 * 保存：把表单并进 `theme_options.rakugaki`，其余键原样保留（`mikus`、`color_preset` 等是内置
 * 主题的），再 `POST /api/theme_options`。成功后就地更新内存快照并广播一个事件，页面的
 * `useThemeConfig` 会重新取一次（不重拉 `/api/config`，读的就是刚更新的那份）。
 */
export async function saveCfsmSettings(next: CfsmFormValues): Promise<void> {
  const cfg = getSiteSnapshot()
  if (!cfg) throw new Error("站点配置尚未就绪，请刷新页面重试")
  const bag =
    cfg.theme_options && typeof cfg.theme_options === "object" && !Array.isArray(cfg.theme_options)
      ? { ...(cfg.theme_options as Record<string, unknown>) }
      : {}
  const mine: Record<string, unknown> = {
    globeOn: next.globeOn,
    listTop: next.listTop,
    cardStyle: next.cardStyle,
    pingLines: next.pingLines,
  }
  // 「跟随站点设置」= 不存这个键（读的时候缺省即跟随），以后改 CFSM 外观就跟着走。
  if (next.themeMode !== "site") mine.themeMode = next.themeMode
  const body = { ...bag, rakugaki: mine }
  const r = await cfsmFetch("/api/theme_options", { method: "POST", body: { theme_options: body } })
  const data = (r.data || {}) as { theme_options?: unknown }
  const saved =
    data.theme_options && typeof data.theme_options === "object" && !Array.isArray(data.theme_options)
      ? (data.theme_options as Record<string, unknown>)
      : body
  patchThemeOptions(saved)
  window.dispatchEvent(new Event("cfsm-theme-config-changed"))
}

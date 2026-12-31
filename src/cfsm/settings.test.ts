// CFSM 版站点设置（src/cfsm/settings.ts）与 /api/config → 共享 UI 配置的转换（themeConfigForUi）。
// 这份字段表就是「站长弹窗」的唯一真源——字段数、可选档位、默认值都在这钉住。
// 跑法同其它几个：`npm test`（Node 自己剥类型，不需要 runner）。
import { CARD_STYLES, DEFAULTS, THEME_MODES, normalizeConfig } from "../lib/site-settings.ts"
import { themeConfigForUi, themeOptionsOf } from "./api.ts"
import { CFSM_DEFAULTS, CFSM_FIELDS, readFormFromConfig, type CfsmFormValues } from "./settings.ts"
import type { CfsmSiteConfig } from "./site.ts"

let failed = 0
function eq(got: unknown, want: unknown, what: string) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) {
    failed++
    console.error(`✗ ${what}\n    得到 ${a}\n    期望 ${b}`)
  }
}

function expectTrue(cond: boolean, what: string) {
  if (!cond) {
    failed++
    console.error(`✗ ${what}`)
  }
}

// ── 字段表：与 Monitor 版 theme.json 同源的那五项 ─────────────────────
const titles = CFSM_FIELDS.filter((f) => f.type === "title").map((f) => f.label)
eq(titles, ["列表与卡片", "节点信息", "外观"], "三组标题与文案同源")

const fields = CFSM_FIELDS.filter((f) => f.type !== "title")
eq(fields.length, 5, "就是 5 个设置项（原版 6 项里去掉备注显示位置）")
eq(fields.map((f) => ("key" in f ? f.key : "")), ["globeOn", "listTop", "cardStyle", "pingLines", "themeMode"], "字段顺序与键名")
expectTrue(!fields.some((f) => "key" in f && String(f.key) === "remarkPlacement"), "没有 remarkPlacement（CFSM 不下发备注）")

const listTop = fields.find((f) => f.type === "select" && f.key === "listTop")
eq(listTop?.type === "select" ? listTop.options.map((o) => o.value) : null, ["none", "groups", "summary", "budget", "both", "bothBudget"], "listTop 六档齐全且顺序不变")
eq(listTop?.type === "select" ? listTop.options.map((o) => o.label) : null, [
  "都不显示",
  "只显示分组标签",
  "只显示概览卡片·原版",
  "只显示概览卡片·价值版",
  "两个都显示·概览卡片原版",
  "两个都显示·概览卡片价值版",
], "listTop 的选项文案同源")
expectTrue(listTop?.type === "select" ? listTop.help.includes("本月流量") : false, "listTop 的说明写的是「本月流量」（CFSM 没有今日流量）")
expectTrue(listTop?.type === "select" ? !listTop.help.includes("今日流量") : false, "说明里不该出现「今日流量」")

const cardStyle = fields.find((f) => f.type === "select" && f.key === "cardStyle")
eq(cardStyle?.type === "select" ? cardStyle.options.map((o) => o.value) : null, CARD_STYLES, "cardStyle 六档与 CARD_STYLES 一致")
eq(cardStyle?.type === "select" ? cardStyle.options.map((o) => o.label) : null, [
  "经典：网络速率与总量分两行（2×2 四格），不含延迟",
  "简约：网络合成一行，标签提亮、进度条更细，不含延迟",
  "延迟：网络合成一行，下方带三网延迟",
  "详细：在延迟之上再加在线时长、价格与到期",
  "宽卡：一行三张，四格读数 + 上传下载两栏 + 总流量条",
  "紧凑：一行一台的表格，密度最高",
], "cardStyle 六档文案同源")

const themeMode = fields.find((f) => f.type === "select" && f.key === "themeMode")
eq(themeMode?.type === "select" ? themeMode.options.map((o) => o.value) : null, ["site", ...THEME_MODES], "themeMode 五档：跟随站点 + 原四档")
eq(themeMode?.type === "select" ? themeMode.options[0].label : null, "跟随站点设置", "默认档是「跟随站点设置」")

const pingLines = fields.find((f) => f.type === "text" && f.key === "pingLines")
expectTrue(Boolean(pingLines && pingLines.type === "text" && pingLines.help.includes("最多三条")), "pingLines 仍是文本项且说明保留「最多三条」")

// ── 默认值 ────────────────────────────────────────────────────────────
eq(CFSM_DEFAULTS.themeMode, "site", "默认 themeMode = site（跟随站点）")
eq(CFSM_DEFAULTS.globeOn, DEFAULTS.globeOn, "globeOn 默认值同源")
eq(CFSM_DEFAULTS.listTop, DEFAULTS.listTop, "listTop 默认值同源")
eq(CFSM_DEFAULTS.cardStyle, DEFAULTS.cardStyle, "cardStyle 默认值同源")
eq(CFSM_DEFAULTS.pingLines, DEFAULTS.pingLines, "pingLines 默认值同源")
eq(Object.keys(CFSM_DEFAULTS).sort(), fields.map((f) => ("key" in f ? f.key : "")).sort(), "表单字段与默认值的键一一对应")

// ── readFormFromConfig：坏数据一律回落默认 ──────────────────────────
eq(readFormFromConfig(null), CFSM_DEFAULTS, "站点配置还没来时 → 默认")
const withValid = readFormFromConfig({
  theme_options: { rakugaki: { globeOn: false, listTop: "groups", cardStyle: "compact", pingLines: "电信,联通", themeMode: "dark" } },
} as unknown as CfsmSiteConfig)
eq(withValid, { globeOn: false, listTop: "groups", cardStyle: "compact", pingLines: "电信,联通", themeMode: "dark" }, "合法值原样读回")
const withGarbage = readFormFromConfig({
  theme_options: { rakugaki: { globeOn: "yes", listTop: "weird", cardStyle: "nope", pingLines: 42, themeMode: "night" } },
} as unknown as CfsmSiteConfig)
eq(withGarbage, CFSM_DEFAULTS, "类型不对 / 不认识的值逐项回落默认")
eq(themeOptionsOf({ theme_options: { rakugaki: ["x"] } } as unknown as CfsmSiteConfig), {}, "rakugaki 不是对象 → 空对象（不炸）")
eq(themeOptionsOf({ theme_options: { rakugaki: { globeOn: true }, mikus: 1 } } as unknown as CfsmSiteConfig), { globeOn: true }, "只取 rakugaki 键")

// ── themeConfigForUi：/api/config → 共享 UI 的 ThemeConfig 原始值 ────
const mk = (over: Partial<CfsmSiteConfig> = {}): CfsmSiteConfig =>
  ({
    version: "1.0.0",
    is_public: true,
    authorization: false,
    turnstile_enabled: false,
    turnstile_login_enabled: false,
    turnstile_site_key: "",
    site_title: "站点",
    preferred_theme: "auto",
    theme_options: {},
    custom_ct_name: "电信",
    custom_cu_name: "联通",
    custom_cm_name: "移动",
    custom_bd_name: "BGP",
    node_1_name: "Node 1",
    node_2_name: "Node 2",
    node_3_name: "Node 3",
    node_4_name: "Node 4",
    frontend_ws_timeout_minutes: 0,
    long_history_points: 120,
    verified: false,
    turnstile_verified: null,
    ...over,
  }) as CfsmSiteConfig

eq(themeConfigForUi(mk()).themeMode, "system", "preferred_theme=auto → 随系统")
eq(themeConfigForUi(mk({ preferred_theme: "dark" })).themeMode, "dark", "preferred_theme=dark → 暗色")
eq(themeConfigForUi(mk({ preferred_theme: "light" })).themeMode, "light", "preferred_theme=light → 亮色")
eq(themeConfigForUi(mk({ theme_options: { rakugaki: { themeMode: "auto" } } })).themeMode, "auto", "站长选了北京时间自动 → 用它的")
eq(themeConfigForUi(mk({ theme_options: { rakugaki: { themeMode: "dark" } }, preferred_theme: "light" })).themeMode, "dark", "站长显式选暗色时不跟随站点")
eq(themeConfigForUi(mk({ theme_options: { rakugaki: { themeMode: "site" } }, preferred_theme: "dark" })).themeMode, "dark", "存着 site（旧）也当跟随站点")
eq(themeConfigForUi(mk()).remarkPlacement, "none", "CFSM 版备注恒为 none（公开接口不下发备注）")
eq(normalizeConfig(themeConfigForUi(mk())).globeOn, DEFAULTS.globeOn, "没配置时 normalizeConfig 兜底 globeOn 用默认")
eq((themeConfigForUi(mk({ theme_options: { rakugaki: { listTop: "groups" } } })) as CfsmFormValues).listTop, "groups", "站长存的 listTop 原样带出")
expectTrue((themeConfigForUi(mk({ theme_options: { mikus: 1, rakugaki: { cardStyle: "wide" } } })) as Record<string, unknown>).cardStyle === "wide", "别的键不干扰 rakugaki 子对象")

if (failed) {
  console.error(`\ncfsm settings：${failed} 条不通过`)
  process.exit(1)
}
console.log("✓ cfsm settings: 全部通过")

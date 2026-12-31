<div align="center">
  <img src="preview-cover.png" alt="RAKUGAKI — CF-Server-Monitor 主题封面" width="920" />
  <h1>RAKUGAKI</h1>
  <p><strong>CF-Server-Monitor 主题</strong> — 把监控读数画成一张张歪着头的手绘纸卡</p>
  <p>
    <code>React 19</code> · <code>Vite</code> · <code>Tailwind CSS 4</code> · <code>WebSocket 实时</code> · <code>MIT</code>
  </p>
</div>

**目录**：[特性](#特性) · [预览](#预览) · [安装](#安装) · [卡片形态](#卡片形态) · [主题设置](#主题设置) · [构建与验收](#构建与验收) · [数据口径与限制](#数据口径与限制)

## 特性

**列表页**

- **六种卡片形态**：经典 / 简约 / 延迟（默认）/ 详细 / 宽卡 / 紧凑；访客可在顶栏自行切换，站长设默认档。
- **节点地球**：正射投影地球，海岸线数据自带、不连外部服务；可拖拽旋转、无人触碰时缓慢自转；地区行与针双向联动，点针或地区行打开对应机器详情。侧栏顶部一排洲标签（全部 + 各洲）可按洲收窄列表与地区行，并把其余洲的针压暗；地址栏带 `continent=`，再点同一格或「全部」取消。
- **概览卡片**：月度预算 / 剩余价值 / 节点 / 最忙节点 / 本月流量 / 实时网速；原版与「价值版」两种排法，窄屏为横向滑动条带；悬停或点一下摊出节点明细（本月流量明细直接来自节点字段，零请求）。
- **分组与搜索**：分组标签行 + 按名称 / 地区 / 系统实时过滤，中英文城市名、国家名与代码、洲名可搜，空格分词需同时命中；搜索词与分组 / 洲 / 地区筛选写进地址栏；`/` 聚焦、`↑` `↓` 移动、`Enter` 打开、`Esc` 收起。

**详情页**

- 资源 / 网络延迟两个页签；时间范围按站点配置生成（未登录 1 / 6 / 24 小时，登录后含 7 天）。
- 折线图支持滚轮缩放（以光标值为锚）、左键拖动平移、双击还原；`←` `→` 按当前筛选顺序切上一台 / 下一台。
- 「本月流量」「计费」「到期」等信息格、各线路延迟曲线与丢包率，全部来自 `/api/history/all`。

**实时与状态**

- **WebSocket 推送**：`/api/ws` 增量样本合并（每秒最多渲染一次），**不做 REST 轮询**；断线 1s → 30s 指数退避重连（最多 10 次），重连后自动重新订阅。
- **超时保护**：超过站点设定的 `frontend_ws_timeout_minutes` 后主动断开并询问是否继续；页面隐藏时断开、回到前台补一次 REST 再重连。
- **状态色**：离线 / 已过期用珊瑚红、7 天内到期用琥珀，其余读数保持纸墨黑白灰；离线保留历史读数快照。
- **明暗**：默认跟随站点外观，可选随系统 / 按北京时间自动切换 / 强制亮色 / 强制暗色；访客可在顶栏自行覆盖。
- **响应式**：桌面 3 列 → 平板 2 列 → 手机单列，窄屏无横向溢出。

## 预览

<table>
  <tr>
    <td colspan="2" align="center"><img src="preview.png" alt="RAKUGAKI 首页（桌面）" width="920" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center">首页（桌面）</td>
  </tr>
  <tr>
    <td width="68%" align="center"><img src="preview-detail.png" alt="节点详情页" /></td>
    <td width="32%" align="center"><img src="preview-mobile.png" alt="手机视口" /></td>
  </tr>
  <tr>
    <td align="center">节点详情</td>
    <td align="center">手机视口（390px）</td>
  </tr>
</table>

## 安装

### 方式一：官方主题商店

1. 进入后台 → **主题商店**，找到 **RAKUGAKI**（主题 id `rakugaki`）。
2. 点「预览」确认效果，再点「应用」。

主题商店会跟进仓库 `build` 分支的更新（按 commit 锁定版本）；想固定版本可在方式二里填 `build` 上的具体 commit。

### 方式二：自定义主题 URL

1. 进入后台 → **主题商店** → 底部展开「**自定义主题 URL**」。
2. 填入：

   ```text
   https://github.com/akanotanin/cfsm-theme-rakugaki/tree/build
   ```

3. 点「预览」确认效果，没问题再点「应用自定义主题」。

- 填 `build` 分支会自动跟进最新构建（分支缓存约 1 小时）；填 `build` 上的具体 commit（40 位）可固定版本（缓存 24 小时）。
- 需要支持 `theme_options` 的较新版本 CF-Server-Monitor（用到 `/api/config` 的 `preferred_theme`、`/api/servers` 的 `ping[] / loss[]` 窗口等字段）。

### 方式三：纯静态托管

```bash
API_BASE=https://your-worker.example.com npm run build
```

构建时注入 `<meta name="apiBase" content="...">`（多个地址用逗号分隔，本主题取第一个）；同时需要在 Worker 的 `CORS_ALLOWED_ORIGINS` 里加入主题所在域名。纯静态部署时站点图标只能用包内自带的两枚，国旗仍需 Worker 的 `/flags/` 可访问。

## 卡片形态

| 形态 | 说明 |
| --- | --- |
| 经典 | 网络速率与总量分两行（2×2 四格），不含延迟 |
| 简约 | 网络合成一行，标签提亮、进度条更细，不含延迟 |
| 延迟（默认） | 网络合成一行，下方带三网延迟与丢包 |
| 详细 | 在延迟之上再加在线时长、价格与到期 |
| 宽卡 | 一行三张的宽卡：四格读数 + 上传下载两栏 + 总流量条 |
| 紧凑 | 一行一台的表格，密度最高；点一行可就地展开延迟图 |

## 主题设置

登录后在顶栏最右出现一枚齿轮（匿名访客看不到）。弹窗三组、五个设置项：

| 分组 | 字段 | 默认 | 说明 |
| --- | --- | --- | --- |
| 列表与卡片 | 节点地球 | 开 | 列表页顶部地球整块显示 / 隐藏；关掉时顶栏那枚开关一起收起 |
| 列表与卡片 | 列表页顶部 | 两个都显示·价值版 | 都不显示 / 只显示分组标签 / 只显示概览卡片（原版 · 价值版）/ 两个都显示（原版 · 价值版） |
| 列表与卡片 | 卡片形态 | 延迟 | 访客默认看到的档位：经典 / 简约 / 延迟 / 详细 / 宽卡 / 紧凑 |
| 节点信息 | 显示的延迟线路 | 空（自动） | 每行一条探测线路的名称（电信 / 联通 / 移动 / BGP / Node 1–4 的自定义名），最多三条；留空取前三条 |
| 外观 | 主题模式 | 跟随站点设置 | 跟随站点设置 / 随系统 / 随北京时间自动 / 亮色 / 暗色 |

<details>
<summary>设置存在哪、怎么保存</summary>

- 读：站点配置 `theme_options.rakugaki`，随 `/api/config` 一次带回（不额外发包）。
- 写：`POST /api/theme_options`，写入前与现有 `theme_options` 合并，不会动内置主题的其它键。
- 保存后页面立即生效，不刷新、也不重拉 `/api/config`。
- 「跟随站点设置」= 不落 `themeMode` 键，按 `/api/config` 的 `preferred_theme` 走。

</details>

## 构建与验收

```bash
npm ci
npm run build      # 产物 dist/：index.html + assets/（只这两个）
npm test           # Node 直接跑 .ts 单测
npm run lint
npm run check      # 发布产物注释门禁
npm run verify     # 端到端验收：本地 CFSM 桩 + 无头 Chrome（需要本机装了 Chrome）
```

`npm run verify` 自带一个最小 CF-Server-Monitor 桩（HTTP + WebSocket），逐项验证：

- 只请求白名单接口，无 `/api/me`、无 `/api/nodes/*`、无外部接口、无 REST 轮询；
- WebSocket `subscribe` 语义（列表 `all` + 全部服务器 id / 详情单台）、`batchUpdate` 合并、断线自动重连并重发订阅；
- 深链直开详情不拉列表，`/api/history/all` 只在详情页请求，`?tab=latency` 写回地址；
- 卡片默认延迟档（三网延迟来自窗口数组）、概览「本月流量」、分组标签 / 搜索 / 洲筛选写回地址；
- 主题设置弹窗保存与合并写、立即生效、恢复默认不落 `themeMode`；
- 私有站未登录跳 `/admin#/admin`，登录后可用 7 天历史；`preferred_theme` 跟随；
- Turnstile 验证前零数据请求 → 验证 → 凭证落 `localStorage` → 刷新免验证；
- 手机 390 视口无横向溢出。

## 目录结构

```text
src/
├─ cfsm/        CF-Server-Monitor 适配层（API / WS / 路由 / 设置弹窗 / Turnstile）
├─ platform/    平台开关（__CFSM__ 宏）与跨平台接口
├─ components/  共享 UI（卡片 / 详情 / 图表 / 地球 / 概览…）
└─ lib/         纯函数与单测（格式化、汇率、搜索、设置规范化…）
tools/
└─ verify_cfsm.mjs  端到端验收（自带 CFSM 桩 + CDP）
```

## 数据口径与限制

- 只调用 CF-Server-Monitor 的公开接口：`/api/config`、`/api/servers`、`/api/server?id=`、`/api/history/all?id=&hours=`、`/api/ws`、`POST /api/theme_options`。
- **本月流量**：CF-Server-Monitor 不提供「今日流量」，概览与详情页展示「本月流量」（`net_rx_monthly / net_tx_monthly`，按站点的流量计算口径汇总）；列表页不逐台查历史。
- **卡面三网延迟**：来自 `/api/servers` 里的 `ping[] / loss[]` 窗口数组（最多 20 点）；站点关闭「三网详情」或还没采到时该块不显示（不发额外请求）。
- **节点备注**：公开接口不下发备注，因此没有备注显示位置这项设置，卡片与详情页也不摊备注。
- **历史范围**：未登录只能查 ≤24 小时，登录后可查更长的窗口（历史接口返回 401 会清掉本地 token 并跳转 `/admin#/admin`）。
- **在线判定**：距上次上报 5 分钟内为在线（与 CF-Server-Monitor 口径一致）。
- **汇率**：月度预算 / 剩余价值折成人民币时，优先用 `open.er-api.com` 的每日汇率（该域名在 CF-Server-Monitor 的默认 CSP `connect-src` 白名单里）；备源 `cdn.jsdelivr.net` 不在默认白名单时会被 CSP 拦下，两个源都取不到就用内置汇率表。

## 许可

MIT（见 [LICENSE](LICENSE)）。随包的字体（`public/fonts/`）按 SIL Open Font License 1.1 授权，声明见 [FONTS.md](FONTS.md)。

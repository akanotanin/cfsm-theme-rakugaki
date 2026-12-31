import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { defineConfig, minify, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

/**
 * 同一份源码两个构建目标（`__CFSM__` 编译期常量，见 src/platform/index.ts）：
 *   · 默认 `vite build`        → Monitor 主题（产物 dist-monitor/，行为与原 rakugaki 一致）
 *   · `vite build --mode cfsm` → CF-Server-Monitor 主题（产物 dist/：index.html + assets/）
 *
 * CFSM 主题的产物约定（见 CFSM 的 theme-develop.md）：
 *   · 只生成 `index.html` 与 `assets/`，静态资源用相对路径 `assets/...`（Worker 会改写成 /assets/）
 *   · 国旗 / OS 图标走默认皮肤的 `/flags/<code>.svg`、`/os-icons/...`（不打包进主题）——本主题只用到国旗
 *   · 标题 / 站点图标 / 背景 / 深浅色由 Worker 在服务端注入与 `/api/config` 控制，主题不写死
 */

// dist/ 是访客能直接 View Source 的公开产物：源码里的说明注释只留给维护者，
// 打包时统一剥掉 —— HTML 注释、内联 <script> 里的 JS 注释、public/title-probe.js
// 的头部说明（后者原样拷进 dist，不压就带着整段中文说明上公网）。
function stripShippedComments(outDir: string, hasProbe: boolean): Plugin {
  return {
    name: "strip-shipped-comments",
    apply: "build" as const,
    async transformIndexHtml(html: string) {
      const clean = html.replace(/<!--[\s\S]*?-->/g, "")
      const re = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi
      let out = ""
      let last = 0
      for (let m; (m = re.exec(clean)); ) {
        out += clean.slice(last, m.index)
        try {
          out += `<script${m[1]}>${(await minify("inline.js", m[2], {})).code}</script>`
        } catch {
          out += m[0]
        }
        last = m.index + m[0].length
      }
      return out + clean.slice(last)
    },
    async closeBundle() {
      if (!hasProbe) return
      const file = new URL(`./${outDir}/title-probe.js`, import.meta.url)
      try {
        writeFileSync(file, (await minify("title-probe.js", readFileSync(file, "utf8"), {})).code)
      } catch {
        // 没有独立探针文件的主题跳过
      }
    },
  }
}

/**
 * CFSM 版的 HTML 改写（构建与 dev 都生效）：
 *   · 去掉「标签页标题缓存」那段内联脚本与 `/title-probe.js` 引用 —— CFSM 的 Worker 会在送
 *     HTML 时把 `<title>` 注入成站名，缓存脚本反而可能把旧站名盖回去，探针还会去打不存在的 /api/me。
 *   · 站点图标指向包内的 `./assets/...`（站点在后台设了图标时，Worker 的 injectFavicon 会搬走这两条链接）。
 *   · `<title>` 的静态占位改成平台名（Worker 注入站名后它就不在页面上了；静态托管时先顶一下）。
 *   · 可选：构建时 `API_BASE=...` 注入 `<meta name="apiBase">`（纯静态托管用；同源部署由 Worker 注入）。
 */
function cfsmHtml(cfsm: boolean): Plugin {
  return {
    name: "cfsm-html",
    transformIndexHtml(html: string) {
      if (!cfsm) return html
      let out = html
      out = out.replace(/<script>\s*;\(function \(\) \{[\s\S]*?rakugaki:site_name[\s\S]*?<\/script>\s*/g, "")
      out = out.replace(/<script src="\/title-probe\.js"[^>]*><\/script>\s*/g, "")
      out = out.replace('href="/favicon.svg"', 'href="./assets/favicon.svg"')
      out = out.replace('href="/apple-touch-icon.png"', 'href="./assets/apple-touch-icon.png"')
      out = out.replace("<title>Monitor</title>", "<title>CF Server Monitor</title>")
      const apiBaseEnv = (process.env.API_BASE || "").trim().replace(/"/g, "")
      if (apiBaseEnv) {
        out = out.replace("</head>", `    <meta name="apiBase" content="${apiBaseEnv}" />\n  </head>`)
      }
      return out
    },
  }
}

/** CFSM 版不拷 public/（flags 与 title-probe 都不该进包）：只把两枚站点图标兜底与字体发到 assets/。 */
function cfsmAssets(cfsm: boolean): Plugin {
  return {
    name: "cfsm-assets",
    apply: "build" as const,
    generateBundle(_options, bundle) {
      if (!cfsm) return
      for (const name of ["favicon.svg", "apple-touch-icon.png"]) {
        this.emitFile({
          type: "asset",
          fileName: `assets/${name}`,
          source: readFileSync(new URL(`./public/${name}`, import.meta.url)),
        })
      }
      // 字体随包分发（OFL，见 FONTS.md）：CSS 里的 /fonts/... 是 Monitor 的 public 路径，
      // CFSM 构建改成 assets/fonts/，并把这些文件一起发出去。
      const fontDir = new URL("./public/fonts/", import.meta.url)
      for (const name of readdirSync(fontDir)) {
        this.emitFile({
          type: "asset",
          fileName: `assets/fonts/${name}`,
          source: readFileSync(new URL(`./public/fonts/${name}`, import.meta.url)),
        })
      }
      this.emitFile({
        type: "asset",
        fileName: "assets/fonts/FONTS.md",
        source: readFileSync(new URL("./FONTS.md", import.meta.url)),
      })
      for (const entry of Object.values(bundle)) {
        if (entry.type === "asset" && entry.fileName.endsWith(".css") && typeof entry.source === "string") {
          entry.source = entry.source.replace(/url\((["']?)\/fonts\//g, "url($1./fonts/")
        }
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const cfsm = mode === "cfsm"
  const outDir = cfsm ? "dist" : "dist-monitor"
  return {
    plugins: [
      react(),
      tailwindcss(),
      cfsmHtml(cfsm),
      stripShippedComments(outDir, !cfsm),
      cfsmAssets(cfsm),
    ],
    // 共享代码里的平台开关（src/platform/index.ts）。
    define: { __CFSM__: JSON.stringify(cfsm) },
    base: cfsm ? "./" : "/",
    // CFSM 版：public/ 不进产物（flags 走 Worker 的 /flags，title-probe 在 CFSM 下没有意义）。
    publicDir: cfsm ? false : "public",
    // import.meta.dirname rather than new URL(...).pathname: the latter is
    // URL-encoded, so a checkout under a path containing a space or a non-ASCII
    // name resolves to %20 and the alias silently points nowhere.
    resolve: { alias: { "@": import.meta.dirname + "/src" } },
    build: {
      outDir,
      chunkSizeWarningLimit: 900,
      ...(cfsm ? { assetsDir: "assets" } : {}),
    },
    server: cfsm
      ? {
          // CFSM 版本地 dev：/api 与 /flags 反代到 CFSM Worker（任意一台开了状态页的 Worker 都能当数据源）：
          //   CFSM_HUB=https://your-worker.workers.dev npm run dev
          proxy: Object.fromEntries(
            ["/api", "/flags"].map((path) => [
              path,
              { target: process.env.CFSM_HUB || "http://127.0.0.1:8787", changeOrigin: true, ws: path === "/api" },
            ]),
          ),
        }
      : {
          // A theme reads public data only, so any hub with its status page open can
          // serve as the source: MONITOR_HUB=https://hub.example.com npm run dev.
          proxy: Object.fromEntries(
            ["/api", "/chicken"].map((path) => [
              path,
              { target: process.env.MONITOR_HUB || "http://127.0.0.1:9911", changeOrigin: true, ws: path === "/api" },
            ]),
          ),
        },
  }
})

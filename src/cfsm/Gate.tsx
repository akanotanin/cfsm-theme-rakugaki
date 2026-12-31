/**
 * CFSM 版的外壳闸门：
 *   1. 先把站点配置 (`/api/config`) 拿到 —— 它给 `is_public` / `turnstile_*` / `theme_options`。
 *   2. 启用了全局 Turnstile 且还没有有效凭证时，按文档流程先渲染 Turnstile 组件拿一次性
 *      token → 带 `X-Turnstile-Token` 再问一次 `/api/config` → 响应回 `turnstile_verified`
 *      （`site.ts` 自动缓存 1 小时）→ 才放行。
 *   3. 私有站且未登录：App 自己会跳 `/admin#/admin`（主题不实现登录页），这里不拦。
 */
import { useEffect, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { loadSiteConfig, storedTurnstileVerified, useCfsmConfig, verifyTurnstile } from "@/cfsm/site"

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js"

type TurnstileApi = {
  render: (
    el: HTMLElement,
    opts: {
      sitekey: string
      callback?: (token: string) => void
      "error-callback"?: () => void
      "expired-callback"?: () => void
    },
  ) => string
  remove?: (id: string) => void
  reset?: (id: string) => void
}

function turnstileApi(): TurnstileApi | null {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile ?? null
}

export function CfsmGate({ children }: { children: ReactNode }) {
  const cfg = useCfsmConfig()
  const [error, setError] = useState("")
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    // 已有快照（含验证成功 publish 的那次）就不再拉；403 会把快照作废 → 这里重取配置 →
    // 拿到 verified=false 后自然回到人机验证屏（不需要整页 reload）。
    if (cfg) return
    let alive = true
    loadSiteConfig().catch((e: unknown) => {
      if (!alive) return
      setError((e as { message?: string })?.message || "站点配置加载失败")
    })
    return () => {
      alive = false
    }
  }, [cfg, nonce])

  if (!cfg) {
    return (
      <div className="grid min-h-svh place-items-center p-6 text-sm text-muted-foreground">
        {error ? (
          <div className="space-y-3 text-center">
            <p role="alert">加载失败：{error}</p>
            <Button
              onClick={() => {
                setError("")
                setNonce((n) => n + 1)
              }}
            >
              重试
            </Button>
          </div>
        ) : (
          "加载中…"
        )}
      </div>
    )
  }

  const needsTurnstile = cfg.turnstile_enabled && !cfg.verified && !storedTurnstileVerified()
  if (needsTurnstile) {
    return <TurnstileChallenge siteKey={cfg.turnstile_site_key} />
  }
  return <>{children}</>
}

function TurnstileChallenge({ siteKey }: { siteKey: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [failed, setFailed] = useState("")
  const widgetRef = useRef<string | null>(null)

  useEffect(() => {
    let alive = true
    const host = hostRef.current
    if (!host) return

    const ensureScript = () =>
      new Promise<void>((resolve, reject) => {
        if (turnstileApi()) return resolve()
        const existing = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_SRC}"]`)
        if (existing) {
          existing.addEventListener("load", () => resolve(), { once: true })
          existing.addEventListener("error", () => reject(new Error("script")), { once: true })
          return
        }
        const s = document.createElement("script")
        s.src = TURNSTILE_SCRIPT_SRC
        s.async = true
        s.onload = () => resolve()
        s.onerror = () => reject(new Error("script"))
        document.head.appendChild(s)
      })

    ensureScript()
      .then(() => {
        if (!alive) return
        const api = turnstileApi()
        if (!api) throw new Error("script")
        host.innerHTML = ""
        widgetRef.current = api.render(host, {
          sitekey: siteKey,
          callback: async (token: string) => {
            const ok = await verifyTurnstile(token)
            if (!ok) {
              setFailed("验证未通过，请再试一次")
              try {
                if (widgetRef.current) api.reset?.(widgetRef.current)
              } catch {
                // 忽略
              }
            }
            // 成功：verifyTurnstile 已把最新配置 publish 出去，Gate 会自己重渲染放行。
          },
          "error-callback": () => setFailed("人机验证出错，请刷新页面重试"),
          "expired-callback": () => {
            setFailed("验证已过期，请再点一下验证框")
          },
        })
      })
      .catch(() => {
        if (alive) setFailed("人机验证脚本加载失败：请检查网络后刷新页面")
      })

    return () => {
      alive = false
      const api = turnstileApi()
      try {
        if (widgetRef.current) api?.remove?.(widgetRef.current)
      } catch {
        // 忽略
      }
      widgetRef.current = null
    }
  }, [siteKey])

  return (
    <div className="grid min-h-svh place-items-center p-6">
      <div className="max-w-sm space-y-3 text-center text-sm">
        <p className="text-foreground">本站开启了人机验证，完成验证后即可查看监控数据。</p>
        <div ref={hostRef} className="flex justify-center" data-turnstile-host="" />
        {failed && <p role="alert" className="text-xs text-destructive">{failed}</p>}
        <p className="text-xs text-muted-foreground">验证凭证会缓存 1 小时，期间刷新页面无需重复验证。</p>
      </div>
    </div>
  )
}

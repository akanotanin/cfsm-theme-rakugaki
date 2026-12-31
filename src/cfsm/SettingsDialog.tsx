/**
 * 「主题设置」入口与弹窗 —— 只给登录的站长看（`/api/config` 的 `authorization`）。
 *
 * 原版在 Monitor 面板的「主题 → 主题设置」里；CFSM 的后台没有第三方主题的动态表单（只有一格
 * `theme_options` JSON 文本框），所以把那张表单搬进主题：字段、分组、文案都照原版，保存走
 * 官方留给第三方主题的 `POST /api/theme_options`。匿名访客看不到这枚齿轮，页面与原版一致。
 */
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Settings } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  CFSM_DEFAULTS,
  CFSM_FIELDS,
  readFormFromConfig,
  saveCfsmSettings,
  type CfsmFormValues,
} from "@/cfsm/settings"
import { getSiteSnapshot, useCfsmConfig } from "@/cfsm/site"

export function CfsmSettingsEntry() {
  const cfg = useCfsmConfig()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  if (!cfg?.authorization) return null
  const close = () => {
    setOpen(false)
    // 焦点还给触发按钮（键盘用户不用从头 Tab）。
    requestAnimationFrame(() => triggerRef.current?.focus())
  }
  return (
    <>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        className="cfsm-settings-toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="主题设置"
        title="主题设置"
        onClick={() => setOpen(true)}
      >
        <Settings />
      </Button>
      {/* ★必须 portal 到 body：这个入口长在 <header> 里，而 header 带 `backdrop-blur`
          （backdrop-filter 会把自己变成 position:fixed 后代的包含块）——不 portal 的话
          `fixed inset-0` 的遮罩只盖住顶栏那 56px，弹窗被劫持成以顶栏为中心、上端伸出
          视口外，前三个设置项永远看不到（用户实测反馈）。 */}
      {open && createPortal(<CfsmSettingsDialog onClose={close} />, document.body)}
    </>
  )
}

function CfsmSettingsDialog({ onClose }: { onClose: () => void }) {
  const [values, setValues] = useState<CfsmFormValues>(() => readFormFromConfig(getSiteSnapshot()))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const panelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  // 弹窗开着时锁住页面滚动（portal 到 body 之后 fixed 遮罩自己管滚动，底下的列表不动）。
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose, saving])

  const setField = <K extends keyof CfsmFormValues>(key: K, value: CfsmFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }))
  }

  const save = async () => {
    if (saving) return
    setSaving(true)
    setError("")
    try {
      await saveCfsmSettings(values)
      setSaving(false)
      onClose()
    } catch (e) {
      setSaving(false)
      setError((e as Error)?.message || "保存失败")
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cfsm-settings-title"
        tabIndex={-1}
        className="max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-t-xl border bg-card p-5 text-card-foreground shadow-xl outline-none sm:rounded-xl"
      >
        <h2 id="cfsm-settings-title" className="text-base font-semibold">主题设置</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">站点级默认；访客仍可在顶栏自行切换卡片形态、地球与明暗。</p>

        <div className="mt-4 space-y-4">
          {CFSM_FIELDS.map((field, i) => {
            if (field.type === "title") {
              return (
                <h3
                  key={`t-${i}`}
                  className={`text-xs font-medium text-muted-foreground ${i === 0 ? "" : "border-t pt-3"}`}
                >
                  {field.label}
                </h3>
              )
            }
            const id = `cfsm-settings-${field.key}`
            const helpId = `${id}-help`
            if (field.type === "boolean") {
              return (
                <div key={field.key} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <label htmlFor={id} className="text-sm font-medium">{field.label}</label>
                    <p id={helpId} className="mt-0.5 text-xs text-muted-foreground">{field.help}</p>
                  </div>
                  <button
                    id={id}
                    type="button"
                    role="switch"
                    aria-checked={values.globeOn}
                    aria-describedby={helpId}
                    disabled={saving}
                    onClick={() => setField("globeOn", !values.globeOn)}
                    className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
                      values.globeOn ? "bg-foreground" : "bg-muted"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block size-3.5 rounded-full bg-background shadow-sm transition-transform ${
                        values.globeOn ? "translate-x-[1.1rem]" : "translate-x-[0.1rem]"
                      }`}
                    />
                  </button>
                </div>
              )
            }
            if (field.type === "select") {
              const value = values[field.key]
              return (
                <div key={field.key}>
                  <label htmlFor={id} className="text-sm font-medium">{field.label}</label>
                  <p id={helpId} className="mt-0.5 text-xs text-muted-foreground">{field.help}</p>
                  <select
                    id={id}
                    aria-describedby={helpId}
                    value={value}
                    disabled={saving}
                    onChange={(e) => {
                      if (field.key === "listTop") setField("listTop", e.target.value as CfsmFormValues["listTop"])
                      else if (field.key === "cardStyle") setField("cardStyle", e.target.value as CfsmFormValues["cardStyle"])
                      else setField("themeMode", e.target.value as CfsmFormValues["themeMode"])
                    }}
                    className="mt-1.5 w-full rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
                  >
                    {field.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              )
            }
            return (
              <div key={field.key}>
                <label htmlFor={id} className="text-sm font-medium">{field.label}</label>
                <p id={helpId} className="mt-0.5 text-xs text-muted-foreground">{field.help}</p>
                <textarea
                  id={id}
                  aria-describedby={helpId}
                  rows={3}
                  value={values.pingLines}
                  disabled={saving}
                  onChange={(e) => setField("pingLines", e.target.value)}
                  className="mt-1.5 w-full resize-y rounded-md border bg-background px-2 py-1.5 font-mono text-xs text-foreground"
                  spellCheck={false}
                />
              </div>
            )
          })}
        </div>

        {error && (
          <p role="alert" className="mt-3 text-xs text-destructive">保存失败：{error}</p>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => {
              setValues({ ...CFSM_DEFAULTS })
              setError("")
            }}
          >
            恢复默认
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>取消</Button>
            <Button size="sm" disabled={saving} onClick={() => void save()}>
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

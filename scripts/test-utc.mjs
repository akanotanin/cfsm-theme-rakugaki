// 用 UTC 跑那几支「按日历日数天数」的单测（日历日口径在 UTC 的 CI 上会差一天）。
import { spawnSync } from "node:child_process"

const files = [
  "src/lib/format.test.ts",
  "src/lib/money.test.ts",
  "src/lib/today-traffic.test.ts",
]
for (const file of files) {
  const r = spawnSync(process.execPath, [file], {
    stdio: "inherit",
    env: { ...process.env, TZ: "UTC" },
  })
  if (r.status !== 0) {
    console.error(`\n${file} 在 TZ=UTC 下未通过（本地时区能过、UTC 过不了 = 夹具依赖了本地日历日）`)
    process.exit(r.status ?? 1)
  }
}
console.log("\nTZ=UTC 口径：全部通过")

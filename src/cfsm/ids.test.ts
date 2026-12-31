// 节点 id 映射（UUID ↔ 数字 id）：共享 UI 依赖「同一 UUID 永远同一数字」。
// 跑法同其它几个：`npm test`（Node 自己剥类型，不需要 runner）。
import { hashNodeId, nodeIdOf, uuidOfNodeId } from "./ids.ts"

let failed = 0
function eq(got: unknown, want: unknown, what: string) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) {
    failed++
    console.error(`✗ ${what}\n    得到 ${a}\n    期望 ${b}`)
  }
}

const A = "11111111-1111-4111-8111-111111111111"
const B = "22222222-2222-4222-8222-222222222222"

const idA = nodeIdOf(A)
eq(idA, nodeIdOf(A), "同一 UUID 两次映射得到同一数字")
eq(typeof idA, "number", "映射结果是数字")
eq(Number.isSafeInteger(idA), true, "落在安全整数范围内（React key / 路由都能带）")
eq(idA > 0, true, "是正整数")
eq(hashNodeId(A) === hashNodeId(B), false, "不同 UUID 不会撞成同一个值")
eq(uuidOfNodeId(idA), A, "反查表：数字 id → 原 UUID")
eq(uuidOfNodeId(nodeIdOf(B)), B, "另一台也能反查")
eq(uuidOfNodeId(123456789), null, "没见过的数字 id 返回 null（不瞎猜）")

if (failed) {
  console.error(`cfsm ids：${failed} 条失败`)
  process.exit(1)
}
console.log("✓ cfsm ids: 全部通过")

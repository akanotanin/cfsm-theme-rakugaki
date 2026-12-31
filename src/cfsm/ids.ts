/**
 * CF-Server-Monitor 的服务器 id 是 UUID 字符串，而共享 UI（路由 / 地球 data-node / 选中态 /
 * 缓存 Map）一律按数字 id 走。这里用 cyrb53 的 53 位哈希把 UUID 稳定地映成数字：同一个 UUID
 * 永远得到同一个数字，而且**不用等节点列表回来**就能把 `#/server/<uuid>` 解析成页面里的
 * 选中 id —— 详情页的深链刷新因此不用先拉一遍列表。
 *
 * 53 位空间下几千台机器的碰撞概率可以忽略；真撞了也只是 React key 撞，不会崩。
 */

const uuidById = new Map<number, string>()

/** cyrb53：短字符串的高质量 53 位哈希（返回 [1, 2^53)）。 */
export function hashNodeId(text: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const id = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  return id > 0 ? id : 1
}

/** UUID → 页面里的数字 id（顺带记下反查表）。 */
export function nodeIdOf(uuid: string): number {
  const id = hashNodeId(uuid)
  uuidById.set(id, uuid)
  return id
}

/** 数字 id → UUID；没见过（比如直开详情页、列表还没加载）返回 null。 */
export function uuidOfNodeId(id: number): string | null {
  return uuidById.get(id) ?? null
}

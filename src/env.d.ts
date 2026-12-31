/// <reference types="vite/client" />

/**
 * 构建期常量（见 vite.config.ts 的 define）：
 *   false = 原版 Monitor 主题构建（同一份源码的默认目标）
 *   true  = CF-Server-Monitor 主题构建（`vite build --mode cfsm`）
 */
declare const __CFSM__: boolean

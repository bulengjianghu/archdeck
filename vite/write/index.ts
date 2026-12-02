/**
 * 写入层（第二十八轮 AP-5，agent-interface §2）：描述的全部写入收在这一层，页面路由与 scripts/agent/ 只调这里。
 */
export * from './types'
export * from './governance'
export * from './model'
export * from './notes'
export * from './sketch'
export * from './status'
export * from './explainer'
export * from './atomic'
export * from './decisions'
export * from './actions'
// 与旧的同名追加函数（./model）重名：入口导出新签名（ctx），旧的从 ./model 或旧路径 vite/writeModel 引
export { appendAllow, appendIgnore, appendReviewed } from './actions'
export * from './principles'

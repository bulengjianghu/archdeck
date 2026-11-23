/**
 * E2E 全局准备：环境变量检查；整轮结束后删掉本轮的临时模型根目录（playwright.config.ts 准备，ADR-0077）。
 * 用例只在临时目录里写（指纹、拦截记录、临时设计），被服务的工作树 model/ 不动，跑完不需要恢复。
 */
import fs from 'node:fs'

export default function globalSetup() {
  // G9（CLAUDE.md §4）：ARCH_WORKSPACE_ROOT 指向上游检出时，冻结快照的试点项目源码取得到、涉及它们的用例全量跑；
  // 没设时这些用例逐条跳过（helpers.ts 的 PILOT_FIXTURE），不打假红警告
  const tmp = process.env.E2E_TMP_ROOT
  return () => {
    if (tmp) for (const d of [tmp, `${tmp}-src`]) fs.rmSync(d, { recursive: true, force: true })
  }
}

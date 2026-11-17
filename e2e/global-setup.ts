/**
 * E2E 全局准备：环境变量检查；整轮结束后删掉本轮的临时模型根目录（playwright.config.ts 准备，ADR-0077）。
 * 用例只在临时目录里写（指纹、拦截记录、临时设计），被服务的工作树 model/ 不动，跑完不需要恢复。
 */
import fs from 'node:fs'

export default function globalSetup() {
  // G9（CLAUDE.md §4）：缺 ARCH_WORKSPACE_ROOT 时 h5player 等被描述项目的源码读不到（source.missing），相关用例全红；打显眼的警告，别让人去修用例
  if (!process.env.ARCH_WORKSPACE_ROOT)
    console.warn('\n⚠ 缺环境变量 ARCH_WORKSPACE_ROOT：被描述项目（h5player 等）的源码读不到，代码事实类用例将假红。按 CLAUDE.md §4 设好再跑。\n')
  const tmp = process.env.E2E_TMP_ROOT
  return () => {
    if (tmp) for (const d of [tmp, `${tmp}-src`]) fs.rmSync(d, { recursive: true, force: true })
  }
}

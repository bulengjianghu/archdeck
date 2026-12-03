/**
 * 浏览器端 E2E（ADR-0013）：本机 Chrome + 自带的开发服务器（独立端口）。
 * 开发服务器读写每次运行复制出的临时模型根目录（ADR-0077：本项目是冻结的快照，其余是 model/ 的副本），不碰被服务的工作树。
 * 运行：npm run test:e2e
 */
import { defineConfig } from '@playwright/test'
import { prepareE2eModelRoot } from './e2e/modelRoot'

// 多个工作副本并行跑 E2E 时用 E2E_PORT 各用各的端口，避免复用到别的副本的开发服务器
const PORT = Number(process.env.E2E_PORT ?? 5393)

// 配置在主进程与每个 worker 里各求值一次：只在主进程准备临时模型根目录，经环境变量传给 worker 与开发服务器
if (!process.env.E2E_MODEL_ROOT) {
  const r = prepareE2eModelRoot()
  process.env.E2E_TMP_ROOT = r.root
  process.env.E2E_MODEL_ROOT = r.modelRoot
  process.env.E2E_SELF_SOURCE = r.selfSource
}

export default defineConfig({
  testDir: 'e2e',
  // 环境变量检查；整轮结束后删掉临时模型根目录（e2e/global-setup.ts）
  globalSetup: './e2e/global-setup.ts',
  // 首次打开项目时布局在 Worker 中计算、开发服务器按需编译，留足余量；120s：本机（2026-12-03 迁移后实测）冷服务器上首屏可到 30s+
  timeout: 120_000,
  expect: { timeout: 10_000 },
  // 30 分钟是本机的硬预算（2026-12-03 迁移实测：4 workers 全量 ~12 分钟）：超过就是环境问题，先查开发服务器与端口再谈红绿（G9，CLAUDE.md §4）
  globalTimeout: 30 * 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'line' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    // 不复用已在端口上的服务：它读的不是本轮的临时模型根目录（可能就是负责人的走查服务）；端口被占就报错，换 E2E_PORT
    reuseExistingServer: false,
    timeout: 120_000,
    // DA-11：自动化一律用假 agent 替身（剧本按输入里的「#名字」挑），不调真实 claude；超时给 20s（「延迟到超时」剧本靠停止按钮结束）
    env: {
      ARCH_MODEL_ROOT: process.env.E2E_MODEL_ROOT!,
      ARCH_SOURCE_ROOT_ARCHDECK: process.env.E2E_SELF_SOURCE!,
      ARCH_AGENT_COMMAND: JSON.stringify(['node', 'scripts/agent/fake-agent.mjs', '--dir', 'scripts/agent/scripts']),
      ARCH_AGENT_TIMEOUT_MS: '20000',
      // SY-9：个人记录写进本轮临时目录，不写负责人的 ~/.archdeck
      ARCH_HOME: `${process.env.E2E_TMP_ROOT}/arch-home`,
    },
  },
})

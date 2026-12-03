// 测试里起子进程的公共帮助函数。
//
// 一律异步起（spawn），不用 spawnSync / execFileSync 起 `arch` 命令行：一个文件里一串同步子进程
// 会把 vitest 工作线程的事件循环占满几十秒，全量并行时 worker 来不及回 RPC，报
// `Timeout calling "onTaskUpdate"`（68 §3.1，第二十八轮 T6 修复波）。git 这类毫秒级的同步调用不受此限。
import { spawn } from 'node:child_process'
import path from 'node:path'

export type RunResult = { status: number | null; stdout: string; stderr: string }

export function runAsync(cmd: string, args: string[], o: { cwd?: string; env?: Record<string, string | undefined>; input?: string } = {}) {
  return new Promise<RunResult>((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: o.cwd, env: (o.env ?? process.env) as NodeJS.ProcessEnv })
    let stdout = ''
    let stderr = ''
    // setEncoding：多字节字符跨两块时按 UTF-8 拼好再交出（逐块 toString 会把汉字切成乱码）
    p.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d))
    p.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d))
    p.on('error', reject)
    p.on('close', status => resolve({ status, stdout, stderr }))
    p.stdin.end(o.input ?? '')
  })
}

/** 在包目录里跑 `arch` 命令行（vite-node scripts/arch.ts -- …） */
export const runArch = (pkg: string, args: string[], env: Record<string, string | undefined>) =>
  runAsync(path.join(pkg, 'node_modules', '.bin', 'vite-node'), ['scripts/arch.ts', '--', ...args], { cwd: pkg, env })

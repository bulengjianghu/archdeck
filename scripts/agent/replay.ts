/**
 * 回答写法的真实回放（第二十三轮 R2、R3，DL-55、DL-57，ADR-0065）：把回归样例（scripts/agent/regression/*.json，走查里的真实问题）
 * 按当前版本、当前提示词交给真实 claude（与开发服务器同一条接入：startTurn → 子进程 → 逐行读法），逐问打印回答的篇幅与形状——
 * 正文字数（对照预算约 300 字）、段数、引用数、可画的方案数、没收下的块。会花真实的 token，只在调提示词时由人跑。
 *
 * 用法：npx vite-node scripts/agent/replay.ts -- [--file <样例.json>] [--only 1,3] [--project h5p-arch-desk]
 * 模型与推理强度照开发服务器的配置（ARCH_AGENT_MODEL[_ASK] / ARCH_AGENT_EFFORT[_ASK]，DL-59）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentBlock } from '../../src/model'
import { agentConfigFromEnv, createAgentRunner, type DialogueEvent } from '../../vite/agentProcess'
import { startTurn } from '../../vite/agentTurn'
import { resolveModelRoot } from '../../vite/readModelDir'

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')
const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const file = flag('--file') ?? path.join(root, 'scripts/agent/regression/walkthrough-r23.json')
const project = flag('--project') ?? 'h5p-arch-desk'
const only = flag('--only')
  ?.split(',')
  .map(n => Number(n))
  .filter(n => n > 0)

interface Question {
  source?: string
  mode: 'ask' | 'edit'
  anchor: { kind: 'module'; module: string }
  text: string
}
const reg = JSON.parse(fs.readFileSync(file, 'utf8')) as { budget?: { chars?: number }; questions: Question[] }
const budget = reg.budget?.chars ?? 500

function stats(blocks: AgentBlock[]) {
  const answers = blocks.filter(b => b.kind === 'answer')
  const parts = answers.flatMap(b => b.parts)
  return {
    chars: parts.reduce((n, p) => n + p.text.length, 0),
    parts: parts.length,
    cites: parts.reduce((n, p) => n + (p.cites?.length ?? 0), 0),
    options: answers.reduce((n, b) => n + (b.options?.length ?? 0), 0),
    invalid: blocks.filter(b => b.kind === 'invalid').map(b => (b.kind === 'invalid' ? `${b.of ?? '行'}：${b.error}` : '')),
    first: parts[0]?.text.split('\n')[0].slice(0, 80) ?? '',
  }
}

async function ask(q: Question, n: number): Promise<DialogueEvent> {
  return new Promise(resolve => {
    const runner = createAgentRunner(agentConfigFromEnv(process.env, root), (_p, e) => {
      if (e.type !== 'text') resolve(e)
    })
    void startTurn({ modelRoot: resolveModelRoot(root), root, runner }, project, {
      session: 'replay',
      turn: `replay-${n}`,
      mode: q.mode,
      anchor: q.anchor,
      text: q.text,
    }).then(r => {
      if (!r.ok) resolve({ turn: `replay-${n}`, type: 'error', message: r.error })
    })
  })
}

for (const [i, q] of reg.questions.entries()) {
  const n = i + 1
  if (only && !only.includes(n)) continue
  const started = Date.now()
  const e = await ask(q, n)
  const secs = Math.round((Date.now() - started) / 1000)
  console.log(`\n#${n} [${q.anchor.module}] ${q.text.split('\n')[0].slice(0, 60)}（${secs}s）`)
  if (e.type !== 'done') {
    console.log(`  ✗ ${e.type === 'error' ? e.message : e.type}`)
    continue
  }
  const s = stats(e.blocks)
  console.log(`  正文 ${s.chars} 字（预算约 ${budget}${s.chars > budget * 1.5 ? '，超了' : ''}）· ${s.parts} 段 · 引用 ${s.cites} · 可画的方案 ${s.options}`)
  console.log(`  首句：${s.first}`)
  for (const x of s.invalid) console.log(`  没收下：${x}`)
}

/**
 * 设计记录的接入（DL-67–DL-70，ADR-0068）：一轮收尾时写 notes.yaml（推送「说完」之前）、结果随「说完」报出；
 * 每轮的上下文包带设计记录全文与页面给的最近几轮摘要；面板的改与删；采纳目标写 design.yaml 并登记指纹。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { parseDesignNotes } from '../../src/model'
import { createAgentRunner, type DialogueEvent } from '../../vite/agentProcess'
import { recentOf, startTurn } from '../../vite/agentTurn'
import { applyRecordOps, editRecord, readDesignRecord, setDesignGoal } from '../../vite/designNotes'

const ROOT = path.resolve(import.meta.dirname, '../..')
const FAKE = path.join(ROOT, 'scripts/agent/fake-agent.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-record-'))
const modelRoot = path.join(tmp, 'model')
const P = path.join(modelRoot, 'p')
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

function write(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
const read = (rel: string) => fs.readFileSync(path.join(P, rel), 'utf8')

beforeEach(() => {
  fs.rmSync(P, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p, name: P }\n')
  write('modules/m.yaml', 'modules:\n  - { id: m, name: 模块 }\n')
  write('designs/d1/design.yaml', 'design:\n  name: D1\n  status: draft\n  goal: |\n    旧目标\n')
})

function turn(body: Record<string, unknown>) {
  const dump = path.join(tmp, `pack-${Math.random().toString(36).slice(2)}.json`)
  process.env.FAKE_AGENT_DUMP = dump
  return new Promise<{ events: DialogueEvent[]; pack: Record<string, unknown> }>((resolve, reject) => {
    const events: DialogueEvent[] = []
    const runner = createAgentRunner(
      { command: process.execPath, args: [FAKE, '--dir', path.join(ROOT, 'scripts/agent/scripts')], protocol: 'thin', input: 'json', timeoutMs: 10_000 },
      (_p, e) => {
        events.push(e)
        if (e.type !== 'text')
          setTimeout(() => {
            delete process.env.FAKE_AGENT_DUMP
            resolve({ events, pack: JSON.parse(fs.readFileSync(dump, 'utf8')) })
          }, 30)
      },
    )
    startTurn({ modelRoot, root: tmp, runner }, 'p', { session: 's', turn: `t${Math.random().toString(36).slice(2, 6)}`, ...body }).then(
      r => (r.ok ? undefined : reject(new Error(r.error))),
      reject,
    )
  })
}

const SKETCH = {
  design: 'd1',
  mount: 'm',
  current: { mount: 'm', modules: [] },
  others: [],
  baseline: { modules: [], relations: [] },
  changes: [],
  principle: null,
}

describe('DL-67 记录操作在一轮收尾时落盘', () => {
  it('「改」一轮的记录操作按序写进 notes.yaml，不合格的单条记原因；结果随「说完」报出、随转录落盘', async () => {
    const { events } = await turn({ mode: 'edit', anchor: { kind: 'module', module: 'm', sheet: 'm' }, text: '#record 定下来', design: 'd1', sketch: SKETCH })
    const done = events.at(-1)!
    expect(done).toMatchObject({
      type: 'done',
      outcome: {
        record: {
          written: [
            '记待定 q1：编辑会话放哪一层',
            '记决定 d1：降到 state.transition',
            '结项 q1（d1）',
            expect.stringMatching(/^记血缘 l1：state.transition.session ← state.desk.edit.session/),
          ],
          skipped: [expect.stringMatching(/^第 4 条：.*move \/ merge \/ split/)],
        },
      },
    })
    const notes = parseDesignNotes(read('designs/d1/notes.yaml')).notes
    expect(notes.decisions[0]).toMatchObject({ id: 'd1', choice: '降到 state.transition', by: 'ai' })
    expect(notes.open[0].closed).toMatchObject({ decision: 'd1' })
    expect(notes.lineage).toHaveLength(1)
    // 转录里这一轮的结果带着写记录的结果（读回时并进提议卡）
    const line = JSON.parse(read('designs/d1/dialogue/transcript.jsonl').trim().split('\n')[0])
    expect(line.result.outcome.record.written).toHaveLength(4)
  })

  it('没有记录操作时不碰文件；当前版本上的「问」不写', () => {
    expect(applyRecordOps(modelRoot, 'p', 'd1', [{ kind: 'edit', ops: [{ op: 'remove', sketch: 'm', id: 'm.a' }] }])).toBeNull()
    expect(fs.existsSync(path.join(P, 'designs/d1/notes.yaml'))).toBe(false)
  })
})

describe('DL-69 每轮带记忆', () => {
  it('设计里的一轮：上下文包带设计记录全文与页面给的最近几轮（至多 3 条、截断），提示词要求以记录为准、不读整份转录', async () => {
    write('designs/d1/notes.yaml', 'notes:\n  decisions:\n    - { id: d1, question: 放哪层, choice: 规则层, at: t, by: ai }\n')
    const recent = [1, 2, 3, 4].map(n => ({ question: `第 ${n} 问`, conclusion: n === 4 ? '长'.repeat(300) : `结论 ${n}` }))
    const { pack } = await turn({ mode: 'edit', anchor: { kind: 'module', module: 'm', sheet: 'm' }, text: '接着上一轮', design: 'd1', sketch: SKETCH, recent })
    const memory = pack.memory as { record: string; recent: { question: string; conclusion: string }[] }
    expect(memory.record).toContain('choice: 规则层')
    expect(memory.recent.map(r => r.question)).toEqual(['第 2 问', '第 3 问', '第 4 问'])
    expect(memory.recent[2].conclusion.length).toBeLessThanOrEqual(121)
    expect((pack.output as string[]).join('\n')).toContain('不要去读 designs/<设计>/dialogue/transcript.jsonl 整份转录')
  })

  it('第二十七轮审核 F4：接入层收下扩出来的锚点（系统、对象），上下文包的锚点带名字；不认识的种类拒绝', async () => {
    const sys = await turn({ mode: 'ask', anchor: { kind: 'system' }, text: '整体？' })
    expect(sys.pack.anchor).toMatchObject({ kind: 'system', name: 'P' })
    const obj = await turn({ mode: 'ask', anchor: { kind: 'object', ref: 'file:src/a.ts' }, text: '这个文件？' })
    expect(obj.pack.anchor).toMatchObject({ kind: 'object', name: 'file:src/a.ts' })
    await expect(turn({ mode: 'ask', anchor: { kind: 'weird' }, text: '?' })).rejects.toThrow()
  })
  it('当前版本上的对话不带记忆；形状不对的摘要丢掉', async () => {
    const { pack } = await turn({ mode: 'ask', anchor: { kind: 'none' }, text: '这个系统分几块？' })
    expect(pack.memory).toBeNull()
    expect(recentOf([{ question: 'q' }, 'x', { question: 'a', conclusion: 'b' }])).toEqual([{ question: 'a', conclusion: 'b' }])
    expect(recentOf('no')).toEqual([])
  })
})

describe('DL-68 面板改与删', () => {
  it('改一条记成人写；删一条号不复用；已放弃的设计只看', () => {
    applyRecordOps(modelRoot, 'p', 'd1', [
      {
        kind: 'edit',
        ops: [
          { op: 'noteDecision', question: 'q', choice: 'c' },
          { op: 'noteDecision', question: 'q2', choice: 'c2' },
        ],
      },
    ])
    const r = editRecord(modelRoot, 'p', 'd1', { update: { id: 'd1', patch: { why: '人补的' } } })
    expect(parseDesignNotes(r.text).notes.decisions[0]).toMatchObject({ why: '人补的', by: 'human' })
    editRecord(modelRoot, 'p', 'd1', { remove: 'd2' })
    expect(parseDesignNotes(readDesignRecord(modelRoot, 'p', 'd1')!).notes.seq.d).toBe(3)
    expect(() => editRecord(modelRoot, 'p', 'd1', { update: { id: 'd1', patch: { choice: '' } } })).toThrow(/choice/)
    expect(() => editRecord(modelRoot, 'p', 'd1', {})).toThrow()
    write('designs/d1/design.yaml', 'design:\n  name: D1\n  status: abandoned\n')
    expect(() => editRecord(modelRoot, 'p', 'd1', { remove: 'd1' })).toThrow(/只看/)
  })
})

describe('DL-90 页面的记录操作（record {op}）', () => {
  it('交接结项、作废、保留草图写法写进 notes.yaml，by 记人；不合格的拒；AI 的记录操作不收这几种', () => {
    applyRecordOps(modelRoot, 'p', 'd1', [{ kind: 'edit', ops: [{ op: 'noteLineage', from: 'a.x', to: 'a.y', kind: 'move' }] }])
    editRecord(modelRoot, 'p', 'd1', { op: { op: 'closeHandoff', key: '定名字|', text: '定名字', round: 2, outcome: 'dropped' } })
    editRecord(modelRoot, 'p', 'd1', { op: { op: 'voidNote', id: 'l1', reason: '不画了' } })
    const r = editRecord(modelRoot, 'p', 'd1', { op: { op: 'keepSketch', ids: ['rel.x'] } })
    const n = parseDesignNotes(r.text).notes
    expect(n.handoffs[0]).toMatchObject({ id: 'h1', outcome: 'dropped', round: 2, by: 'human' })
    expect(n.lineage[0].void).toMatchObject({ reason: '不画了' })
    expect(n.decisions.at(-1)).toMatchObject({ keeps: ['rel.x'], by: 'human' })
    expect(() => editRecord(modelRoot, 'p', 'd1', { op: { op: 'voidNote', id: 'q9' } })).toThrow(/没有可作废/)
    expect(applyRecordOps(modelRoot, 'p', 'd1', [{ kind: 'edit', ops: [{ op: 'closeHandoff', key: 'k', text: 't', outcome: 'done' }] }] as never)).toBeNull()
  })
})

describe('DL-70 目标归人', () => {
  it('采纳目标：写 design.yaml 的 goal 并登记指纹（不出 owned.changed）；空目标、非起草中的设计拒绝', () => {
    setDesignGoal(modelRoot, 'p', 'd1', { goal: '新目标：拆开编辑组\n第二行' }, tmp)
    expect(read('designs/d1/design.yaml')).toContain('新目标：拆开编辑组')
    const owned = JSON.parse(read('governance/owned.json'))
    expect(JSON.stringify(owned)).toContain('designs/d1/design.yaml')
    expect(() => setDesignGoal(modelRoot, 'p', 'd1', { goal: ' ' }, tmp)).toThrow()
    write('designs/d1/design.yaml', 'design:\n  name: D1\n  status: accepted\n')
    expect(() => setDesignGoal(modelRoot, 'p', 'd1', { goal: 'x' }, tmp)).toThrow(/起草中/)
  })
})

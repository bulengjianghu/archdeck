/**
 * 第二十四轮 A 线（ADR-0068）在视图状态层：最近几轮的摘要（DL-69）、一轮的结果并上写设计记录的结果（DL-67）、
 * 协调者——两轮对话里后一轮的请求带着前一轮的问题与结论、记录操作不交给编辑分组、读回的转录并上记录。
 */
import { shallowRef } from 'vue'
import { describe, expect, it } from 'vitest'
import { invalidBlock, loadModel, type AgentBlock, type TranscriptRecord } from '../../src/model'
import {
  createDialogue,
  firstSentence,
  mergeRecord,
  recentRounds,
  transcriptEntries,
  type AgentPush,
  type AgentTransport,
  type AgentTurnRequest,
  type DialogueEntry,
  type DialogueSketchPort,
} from '../../src/state/desk/dialogue'

const user = (id: string, text: string): DialogueEntry => ({ id, role: 'user', anchor: { kind: 'none' }, input: { text, mode: 'edit', images: [] } })
const agent = (id: string, blocks: AgentBlock[]): DialogueEntry => ({ id, role: 'agent', anchor: { kind: 'none' }, turn: id, text: '', blocks })

describe('DL-69 最近几轮的摘要（页面从转录取）', () => {
  it('一问一答成一轮，取最近 3 轮；结论取回答第一段的第一句（去掉 Markdown 记号），没有回答取改动块的一句话，出错 / 停止写一句；还没回答的那一问不算', () => {
    const t: DialogueEntry[] = [
      user('u1', '第一问'),
      agent('a1', [{ kind: 'answer', parts: [{ text: '答一。细节。' }] }]),
      user('u2', '把 A 拆开'),
      agent('a2', [{ kind: 'edit', ops: [{ op: 'split' }], summary: '拆开 A' }]),
      user('u3', '编辑会话放哪层？'),
      agent('a3', [{ kind: 'answer', parts: [{ text: '### 结论\n**降到规则层**！其余略。' }] }]),
      user('u4', '再问'),
      { id: 'e4', role: 'error', anchor: { kind: 'none' }, turn: 't4', message: '起不来' },
      user('u5', '还在想'),
    ]
    expect(recentRounds(t)).toEqual([
      { question: '把 A 拆开', conclusion: '改了草图：拆开 A' },
      { question: '编辑会话放哪层？', conclusion: '结论' },
      { question: '再问', conclusion: '出错：起不来' },
    ])
    expect(firstSentence('- **降到规则层**！其余略。')).toBe('降到规则层！')
  })
  it('每句截到 120 字', () => {
    const r = recentRounds([user('u', '问'.repeat(300)), agent('a', [{ kind: 'answer', parts: [{ text: '答'.repeat(300) }] }])])
    expect(r[0].question.length).toBe(121)
    expect(r[0].conclusion.length).toBe(121)
  })
})

describe('DL-67 一轮的结果并上写设计记录的结果', () => {
  const proposal = { kind: 'proposal' as const, applied: true as const, round: 1, numbers: [1], impact: { modules: 0, scenarios: 0, fresh: true } }
  const record = { written: ['记决定 d1：x'], skipped: [] }
  it('有提议卡：带上 record；只有记录：只含记录的结果；都没有：空；形状不对的记录不认', () => {
    expect(mergeRecord(proposal, { record })).toEqual({ ...proposal, record })
    expect(mergeRecord(undefined, { record })).toEqual({ kind: 'record', record })
    expect(mergeRecord(undefined, undefined)).toBeUndefined()
    expect(mergeRecord(proposal, { record: { written: 'x' } })).toEqual(proposal)
  })
  it('读回：提议卡结果与「说完」里的记录并起来；只有记录的一轮；旧读法的 invalid 问答卡换回问答卡（DL-74）', () => {
    const raw = '{"type":"block","block":{"kind":"answer","paragraphs":[{"text":"答。"}]}}'
    const recs: TranscriptRecord[] = [
      {
        turn: 't1',
        request: { mode: 'edit', anchor: { kind: 'none' }, text: 'q', images: [] },
        result: { type: 'done', blocks: [invalidBlock('问答卡缺 parts', raw, 'answer')], outcome: { record } },
        outcome: proposal,
      },
      { turn: 't2', request: { mode: 'edit', anchor: { kind: 'none' }, text: 'q2', images: [] }, result: { type: 'done', blocks: [], outcome: { record } } },
    ]
    const [, a1, , a2] = transcriptEntries(recs)
    expect(a1).toMatchObject({ role: 'agent', outcome: { ...proposal, record }, blocks: [{ kind: 'answer', parts: [{ text: '答。' }] }] })
    expect(a2).toMatchObject({ role: 'agent', outcome: { kind: 'record', record } })
  })
})

describe('DL-69、DL-67 协调者：两轮对话', () => {
  function harness() {
    let push: (e: AgentPush) => void = () => {}
    const sent: AgentTurnRequest[] = []
    const applied: AgentBlock[][] = []
    const recorded: unknown[] = []
    const transport: AgentTransport = {
      turn: async (_p, req) => (sent.push(req), { ok: true }),
      stop: async () => {},
      outcome: async (_p, r) => void recorded.push(r.outcome),
      subscribe: (_p, cb) => ((push = cb), () => {}),
    }
    const port: DialogueSketchPort = {
      active: () => true,
      design: () => 'd1',
      mount: () => 'p',
      context: () => ({
        design: 'd1',
        mount: 'p',
        current: { id: 'd1', mount: 'p' },
        others: [],
        baseline: { modules: [], relations: [] },
        changes: [],
        principle: null,
      }),
      apply: blocks => {
        applied.push([...blocks])
        return blocks.some(b => b.kind === 'edit')
          ? { kind: 'proposal', applied: true, round: 1, numbers: [1], impact: { modules: 0, scenarios: 0, fresh: true } }
          : undefined
      },
      nameOf: () => undefined,
    }
    const { index } = loadModel([{ path: 'm.yaml', text: 'system: { id: s, name: S }\nmodules: [{ id: p, name: P }]' }])
    const d = createDialogue({
      project: 'proj',
      index: shallowRef(index),
      selection: shallowRef(null),
      step: shallowRef(null),
      perspective: shallowRef('sketch'),
      transport,
      openTab: () => {},
      sketch: port,
    })
    const finish = (blocks: AgentBlock[], outcome?: unknown) => {
      const run = d.state.value.run
      push({ turn: run.status === 'running' ? run.turn : '', type: 'done', blocks, ...(outcome ? { outcome } : {}) } as AgentPush)
    }
    return { d, sent, applied, recorded, finish }
  }

  it('后一轮的请求带着前一轮的问题与结论（第一轮不带）；草图里一律按「改」发', async () => {
    const { d, sent, finish } = harness()
    d.send({ text: '编辑会话放哪层？', mode: 'ask', images: [] })
    await Promise.resolve()
    expect(sent[0]).toMatchObject({ mode: 'edit', recent: [] })
    finish([{ kind: 'answer', parts: [{ text: '降到规则层。理由略。' }] }])
    d.send({ text: '那就这么改', mode: 'edit', images: [] })
    await Promise.resolve()
    expect(sent[1].recent).toEqual([{ question: '编辑会话放哪层？', conclusion: '降到规则层。' }])
  })

  it('记录操作不交给编辑分组：只剩记录的改动块整块拿掉；结果并上接入层写记录的结果，提议卡随转录补记', async () => {
    const { d, applied, recorded, finish } = harness()
    const record = { written: ['记决定 d1：降到规则层'], skipped: [] }
    d.send({ text: '定了', mode: 'edit', images: [] })
    await Promise.resolve()
    finish([{ kind: 'edit', ops: [{ op: 'noteDecision', question: 'q', choice: 'c' }] }], { record })
    expect(applied[0]).toEqual([])
    expect(d.state.value.transcript.at(-1)).toMatchObject({ role: 'agent', outcome: { kind: 'record', record } })
    expect(recorded).toEqual([])
    d.send({ text: '再加个框并记下', mode: 'edit', images: [] })
    await Promise.resolve()
    finish(
      [
        {
          kind: 'edit',
          ops: [
            { op: 'edit', sketch: 'p', edit: { op: 'addModule', parent: 'p', name: 'X' } },
            { op: 'noteLineage', from: 'a', to: 'b', kind: 'move' },
          ],
        },
      ],
      { record },
    )
    expect(applied[1]).toEqual([{ kind: 'edit', ops: [{ op: 'edit', sketch: 'p', edit: { op: 'addModule', parent: 'p', name: 'X' } }] }])
    expect(d.state.value.transcript.at(-1)).toMatchObject({ outcome: { kind: 'proposal', record } })
    expect(recorded[0]).toMatchObject({ kind: 'proposal', record })
  })
})

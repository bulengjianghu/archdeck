/**
 * EX-21（R6，ADR-0079）：检查单「没有图解的新模块」的批量生成——逐个排队成对话的一轮（每轮锚到那个模块），上一轮说完才发下一个，可停。
 * 在假 agent（只记请求、由测试推送 done 的传输）下跑真实的对话分组。
 */
import { nextTick, shallowRef } from 'vue'
import { describe, expect, it } from 'vitest'
import { loadModel } from '../../src/model'
import { createExplainerQueue, enqueueJobs, finishJob, stopJobs } from '../../src/state/desk/edit/explainerQueue'
import { createDialogue, type AgentPush, type AgentTransport } from '../../src/state/desk/dialogue'

describe('EX-21 队列的纯转移', () => {
  it('加入：已在排 / 在跑的不重复；做完、已停的重新排', () => {
    const a = enqueueJobs([], ['p.a', 'p.b', 'p.a'])
    expect(a.map(j => `${j.target}:${j.status}`)).toEqual(['p.a:queued', 'p.b:queued'])
    const b = enqueueJobs(
      [
        { target: 'p.a', status: 'running', turn: 't1' },
        { target: 'p.b', status: 'done' },
      ],
      ['p.a', 'p.b'],
    )
    expect(b.map(j => `${j.target}:${j.status}`)).toEqual(['p.a:running', 'p.b:queued'])
  })
  it('一轮说完记做完；停下把排着的与在跑的都标已停', () => {
    const jobs = [
      { target: 'p.a', status: 'running' as const, turn: 't1' },
      { target: 'p.b', status: 'queued' as const },
    ]
    expect(finishJob(jobs, 't1')[0].status).toBe('done')
    expect(finishJob(jobs, 'tx')[0].status).toBe('running')
    expect(stopJobs(jobs).map(j => j.status)).toEqual(['stopped', 'stopped'])
  })
})

const DESIGN = loadModel([
  {
    path: 'modules/m.yaml',
    text: `
system: { id: s, name: 系统 }
modules:
  - id: p
    name: 父
    children:
      - { id: p.a, name: 甲 }
      - { id: p.b, name: 乙 }
      - { id: p.c, name: 丙 }
`,
  },
]).index

function harness() {
  const sent: { text: string; anchor: unknown }[] = []
  let push: (e: AgentPush) => void = () => {}
  const stops: string[] = []
  const transport: AgentTransport = {
    turn: async (_p, req) => {
      const r = req as { text?: string; message?: string; anchor?: unknown }
      sent.push({ text: r.text ?? r.message ?? '', anchor: r.anchor })
      return { ok: true }
    },
    stop: async (_p, turn) => void stops.push(turn),
    subscribe: (_p, cb) => ((push = cb), () => {}),
  }
  const d = createDialogue({
    project: 'x',
    index: shallowRef(DESIGN),
    selection: shallowRef(null),
    step: shallowRef(null),
    perspective: shallowRef('sketch'),
    transport,
    openTab: () => {},
  })
  const q = createExplainerQueue({
    running: () => (d.state.value.run.status === 'running' ? d.state.value.run.turn : null),
    generate: target => {
      d.open(target)
      d.send({ text: `给（${target}）生成图解。`, mode: 'ask', images: [] })
    },
    stop: () => d.dispatch({ type: 'stop' }),
  })
  const turn = () => (d.state.value.run.status === 'running' ? d.state.value.run.turn : null)
  const done = async () => {
    push({ turn: turn()!, type: 'done', blocks: [{ kind: 'answer', parts: [{ text: '好' }] }] })
    await Promise.resolve()
    await nextTick()
  }
  return { d, q, sent, stops, turn, done }
}

describe('EX-21 在假 agent 下逐个排队', () => {
  it('为全部生成：先发第一个，说完才发下一个；每轮锚到那个模块', async () => {
    const { d, q, done, turn } = harness()
    q.enqueue(['p.a', 'p.b', 'p.c'])
    expect(q.statusOf('p.a')).toBe('running')
    expect(q.statusOf('p.b')).toBe('queued')
    expect(d.state.value.anchor).toMatchObject({ kind: 'module', module: 'p.a' })
    const first = turn()
    await done()
    expect(q.statusOf('p.a')).toBe('done')
    expect(q.statusOf('p.b')).toBe('running')
    expect(turn()).not.toBe(first)
    expect(d.state.value.anchor).toMatchObject({ module: 'p.b' })
    await done()
    await done()
    expect(['p.a', 'p.b', 'p.c'].map(q.statusOf)).toEqual(['done', 'done', 'done'])
    expect(q.busy()).toBe(false)
    expect(d.state.value.transcript.filter(e => e.role === 'user')).toHaveLength(3)
  })
  it('可停：没发的不再发，正在跑的本队列那一轮停下', async () => {
    const { d, q, done, stops } = harness()
    q.enqueue(['p.a', 'p.b', 'p.c'])
    await done()
    q.stop()
    await nextTick()
    expect(['p.a', 'p.b', 'p.c'].map(q.statusOf)).toEqual(['done', 'stopped', 'stopped'])
    expect(stops).toHaveLength(1)
    expect(d.state.value.run.status).toBe('idle')
    expect(d.state.value.transcript.filter(e => e.role === 'user')).toHaveLength(2)
  })
  it('对话正忙（人发的一轮在跑）时先等，空闲了再发；单个「生成」同一条队列', async () => {
    const { d, q, done } = harness()
    d.send({ text: '人问的', mode: 'ask', images: [] })
    q.enqueue(['p.c'])
    expect(q.statusOf('p.c')).toBe('queued')
    await done()
    expect(q.statusOf('p.c')).toBe('running')
  })
})

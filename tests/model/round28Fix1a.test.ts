/**
 * 第二十八轮 1a 修错（plans/arch-desk-round28/00-field-mp103.md O1、O3、O4、O5、O13）：在冻结的 mp103-session（tests/fixtures/mp103.ts）上回归。
 */
import { describe, expect, it } from 'vitest'
import {
  deletionRecord,
  designTaskMarkdown,
  isolateBySheet,
  notesDigest,
  parseDesignNotes,
  recordMismatches,
  serializeNotes,
  splitEditBlock,
  applyNoteOps,
  validateSketch,
  type DesignNotes,
  type DesignEditContext,
  type EditBlock,
} from '../../src/model'
import { editOpsOf, mp103, notesBeforeVoid } from '../fixtures/mp103'

/** 照做那一节（到「图解」为止） */
const doSection = (md: string) => md.slice(md.indexOf('### 讨论里定下的决定（照做）'), md.indexOf('### 图解'))

/** O1：AI 按新规则记决定时会填的 supersedes（mp103 的记录是旧格式，这里按 00-field O1 列的取代关系补上，只改输入） */
function withSupersedes(n: DesignNotes): DesignNotes {
  const map: Record<string, string[]> = { d28: ['d2'], d18: ['d10'], d13: ['d11'], d14: ['d12'], d26: ['d15'], d29: ['d23', 'd24', 'd25'] }
  return { ...n, decisions: n.decisions.map(d => (map[d.id] ? { ...d, supersedes: map[d.id] } : d)) }
}

function tasks(notes: DesignNotes) {
  const m = mp103()
  return designTaskMarkdown({
    design: 'mp103-session',
    name: m.design.name,
    status: 'accepted',
    sketches: m.sketches,
    baseline: m.baseline,
    current: m.current,
    accepted: [],
    table: m.table,
    facts: null,
    brief: {
      ...briefOf(notes),
    },
  })
}

// 与页面、命令行同一个函数
import { taskBrief } from '../../src/model'
const briefOf = (notes: DesignNotes) => taskBrief('mp103-session', notes, mp103().explainers, mp103().sketches)

describe('O1 任务单不抄作废、被取代的决定', () => {
  it('作废的 d23–d25 不进「照做」（旧格式记录、没有 supersedes 时也成立）', () => {
    const s = doSection(tasks(mp103().notes))
    for (const id of ['d23', 'd24', 'd25']) expect(s).not.toMatch(new RegExp(`^- ${id} `, 'm'))
    expect(s).toContain('已作废（不照做）：d23、d24、d25')
    expect(s).not.toContain('容器级 rel.element-run 由三条具体边代替')
  })

  it('验收：带上 supersedes 重导，「照做」里没有 d2、d10、d11、d12、d23–d25 的原文，也没有 d15 的末句', () => {
    const n = withSupersedes(mp103().notes)
    const s = doSection(tasks(n))
    for (const id of ['d2', 'd10', 'd11', 'd12', 'd15', 'd23', 'd24', 'd25']) expect(s).not.toMatch(new RegExp(`^- ${id} `, 'm'))
    expect(s).not.toContain('新目录 src/session/')
    // d15 末句只在 d26 的问题里被引述（「…还成立吗」），不作为要照做的结论出现
    expect(s.split('\n').filter(l => l.includes('input 经 queries 关系调用 pipeline.playback.run')).every(l => l.startsWith('- d26 '))).toBe(true)
    expect(s).toContain('已被取代（不照做，以取代它的为准）：d2 → d28、d10 → d18、d11 → d13、d12 → d14、d15 → d26')
    // 取代者照常在
    for (const id of ['d28', 'd18', 'd13', 'd14', 'd26', 'd29']) expect(s).toMatch(new RegExp(`^- ${id} `, 'm'))
  })

  it('上下文包的记录摘要：作废、被取代的只留一行问题，不带原文', () => {
    const lines = notesDigest(withSupersedes(mp103().notes))
    const d2 = lines.find(l => l.startsWith('d2 '))!
    expect(d2).toBe('d2 决定（已被 d28 取代）：会话规则放在哪一层')
    expect(lines.find(l => l.startsWith('d23 '))).not.toContain('rel.element-run')
    expect(lines.find(l => l.startsWith('d28 '))).toContain('；取代 d2')
  })

  it('supersedes 读写往返；旧记录没有这个字段也能读；AI 记决定可带 supersedes，引用不存在的决定这一条不收', () => {
    const n = withSupersedes(mp103().notes)
    const back = parseDesignNotes(serializeNotes(n)).notes
    expect(back.decisions.find(d => d.id === 'd28')?.supersedes).toEqual(['d2'])
    expect(parseDesignNotes(mp103().notesText).issues).toEqual([])
    const r = applyNoteOps(
      mp103().notes,
      [
        { op: 'noteDecision', question: 'q', choice: 'c', supersedes: ['d2'] },
        { op: 'noteDecision', question: 'q2', choice: 'c2', supersedes: ['d99'] },
      ],
      '2026-12-01T00:00:00Z',
    )
    expect(r.notes.decisions.at(-1)).toMatchObject({ question: 'q', supersedes: ['d2'] })
    expect(r.outcome.skipped).toEqual(['第 2 条：supersedes 引用的决定 d99 不存在'])
  })
})

describe('O13 任务单重复文案', () => {
  it('同一处改动的两步不再写成「修改关系 X：…；修改关系 X：…」，标题不重复「新增 · 新增」', () => {
    const md = tasks(mp103().notes)
    const heads = md.split('\n').filter(l => l.startsWith('### #'))
    expect(heads.length).toBeGreaterThan(30)
    for (const h of heads) {
      const pieces = h.split(' · ').at(-1)!.split('；')
      expect(new Set(pieces).size, h).toBe(pieces.length)
      expect(h, h).not.toMatch(/ · (新增|修改|删除|合并|拆分|改 ID|移动|换带) · \1/)
    }
    expect(md).toContain('修改关系 输入流本职 → mse 路线管线：type、description')
    expect(md).not.toContain('修改关系 输入流本职 → mse 路线管线：type、description；修改关系 输入流本职 → mse 路线管线')
  })
})

describe('O5 删除记录不算记录与草图不一致', () => {
  /** 设计里找得到的 ID：各张草图里的模块、关系、接口，连同基线（与页面的设计索引同一口径的近似：没动过的部分取基线） */
  function designIds() {
    const m = mp103()
    const ids = new Set<string>()
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk)
      else if (x && typeof x === 'object') {
        const o = x as Record<string, unknown>
        if (typeof o.id === 'string') ids.add(o.id)
        Object.values(o).forEach(walk)
      }
    }
    for (const e of m.entities) walk(e.def)
    return [...ids]
  }

  it('复现：作废前的 d23、d24 提到设计里删掉的容器级关系，旧口径判不一致', () => {
    const r = recordMismatches(notesBeforeVoid(), designIds())
    expect(r.map(x => x.id)).toEqual(expect.arrayContaining(['d23', 'd24']))
  })

  it('验收：带上设计的删除记录（基线、编号表、血缘、转录里的删除操作），作废前的 d23–d25 不报不一致', () => {
    const m = mp103()
    const removed = deletionRecord({
      baseline: [...m.baseline.modules.keys(), ...m.baseline.relations.keys(), ...m.baseline.interfaces.keys()],
      tableKeys: m.table.items.map(x => x.key),
      lineage: m.notes.lineage,
      ops: m.transcript.flatMap(r => r.result?.blocks?.filter(b => b.kind === 'edit').flatMap(b => b.ops ?? []) ?? []),
    })
    expect(removed.has('rel.element-run')).toBe(true)
    expect(removed.has('providers.stream-input.policy')).toBe(true)
    const r = recordMismatches(notesBeforeVoid(), designIds(), removed)
    expect(r.filter(x => ['d23', 'd24', 'd25'].includes(x.id))).toEqual([])
  })

  it('真的找不到的仍然报（不是删除记录，也不在设计里）', () => {
    const n: DesignNotes = { ...notesBeforeVoid(), decisions: [{ id: 'd1', question: 'q', choice: '加 rel.never-existed', at: '', by: 'ai' }], lineage: [] }
    expect(recordMismatches(n, designIds(), new Set(['rel.element-run'])).map(x => x.missing)).toEqual([['rel.never-existed']])
  })
})

describe('O3 坏字段只丢自己 · O4 ID 冲突只丢那一条', () => {
  const ctx = (): DesignEditContext => ({ design: 'mp103-session', persistent: [], baseline: mp103().baseline })
  const block = (turn: string): EditBlock => ({ kind: 'edit', ops: editOpsOf(turn).filter(o => !String((o as { op: string }).op).startsWith('note') && (o as { op: string }).op !== 'closeOpen') }) as EditBlock

  it('O3 验收：重放第 1 轮（t5）——模块落下，excludes 是数组（字符串自动转成列表并注明）', () => {
    const v = splitEditBlock(block('solz6rns-t5'))
    expect(v.skipped).toEqual([])
    expect(v.fixed?.map(x => x.n)).toEqual([2])
    expect(v.fixed?.[0].error).toContain('已自动转成列表')
    const r = isolateBySheet({}, v.ops, ctx())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.failed).toEqual([])
    expect(r.ops).toHaveLength(5)
  })

  it('O3：转不了的坏值（列表里不是字符串、文字字段给了数组）只丢那一条，写明字段', () => {
    const v = splitEditBlock({
      kind: 'edit',
      ops: [
        { op: 'edit', sketch: 'root', edit: { op: 'updateModule', id: 'pipeline', patch: { excludes: [1, 2] } } },
        { op: 'edit', sketch: 'root', edit: { op: 'updateModule', id: 'pipeline', patch: { responsibility: ['x'] } } },
        { op: 'edit', sketch: 'root', edit: { op: 'updateModule', id: 'pipeline', patch: { responsibility: '好的' } } },
      ],
    } as EditBlock)
    expect(v.ops).toHaveLength(1)
    expect(v.skipped.map(x => x.n)).toEqual([1, 2])
    expect(v.skipped[0].error).toContain('excludes')
    expect(v.skipped[1].error).toContain('responsibility')
  })

  it('O4 验收：第 6 轮（t55）合并到已有 ID 只丢那一条，同张其余 5 条照常落；原因里提示改用 updateModule / merge', () => {
    const v = splitEditBlock(block('solz6rns-t55'))
    expect(v.skipped).toEqual([])
    // 第 6 轮之前：拉流内核那张还没有（按基线推出），其余各张取认可时的（决策律各块已在）
    const { 'providers.stream-input': _s, ...before } = mp103().sketches
    const r = isolateBySheet(before, v.ops, ctx())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.failed).toHaveLength(1)
    expect(r.failed[0]).toMatchObject({ sheet: 'providers.stream-input', ops: 1, op: 1 })
    expect(r.failed[0].reason).toContain('providers.stream-input.input')
    expect(r.failed[0].reason).toMatch(/updateModule|merge/)
    expect(r.ops).toHaveLength(v.ops.length - 1)
  })
})

describe('O4 关系 ID 在整个设计里唯一、同端点同类型不重复（校验）', () => {
  it('验收：认可前的写法（延迟律那张的执行边也叫 rel.run-native-sw）校验报出冲突与重复边；认可时的快照不报', () => {
    const m = mp103()
    const lat = m.sketches['pipeline.latency']
    const ctxOf = (design: typeof m.sketches) => ({
      persistent: [],
      file: 'sketches/pipeline.latency.yaml',
      index: m.current,
      design,
      fallback: { index: m.baseline, label: '863c3702', report: false },
    })
    const clean = validateSketch(lat, ctxOf(m.sketches)).issues.filter(x => x.code === 'sketch.relation-id-conflict' || x.code === 'sketch.duplicate-relation')
    expect(clean).toEqual([])
    const before = {
      ...lat,
      relations: [
        ...(lat.relations ?? []),
        { id: 'rel.run-native-sw', from: 'pipeline.latency.run', to: 'providers.element.native-sw', type: 'commands' as const, description: '旧的执行边' },
      ],
    }
    const issues = validateSketch(before, ctxOf({ ...m.sketches, 'pipeline.latency': before })).issues
    expect(issues.find(x => x.code === 'sketch.relation-id-conflict')).toMatchObject({ severity: 'warning', target: { relation: 'rel.run-native-sw' } })
    expect(issues.find(x => x.code === 'sketch.duplicate-relation')?.message).toContain('rel.run-native-sw-commands')
  })
})

describe('冻结夹具（2026-12-01）', () => {
  it('读得出 mp103-session：7 张草图、30 条决定、转录 77 行、图解 7 份；基线是 863c3702 那一版（还没有播放决策律）', () => {
    const m = mp103()
    expect(Object.keys(m.sketches)).toHaveLength(7)
    expect(m.notes.decisions).toHaveLength(30)
    expect(m.transcript).toHaveLength(77)
    expect(m.explainers).toHaveLength(7)
    expect(m.design.status).toBe('accepted')
    expect(m.current.modules.has('pipeline.playback')).toBe(true)
    expect(m.baseline.modules.has('pipeline.playback')).toBe(false)
    expect(m.baseline.modules.has('providers.stream-input.policy')).toBe(true)
  })
})

describe('O15 回答语言跟随用户', () => {
  it('用户写中文（哪怕夹着英文 ID）→ 中文；纯英文 → 跟随；只贴图 → 按项目描述的语言', async () => {
    const { answerLanguage } = await import('../../src/model/dialogue/contextPack')
    expect(answerLanguage('这条 rel.run-native-sw 为什么要删？')).toBe('zh')
    expect(answerLanguage('why is this edge here?')).toBe('same')
    expect(answerLanguage('', 'media-web-player Web 播放器')).toBe('zh')
    expect(answerLanguage('  ', 'Player')).toBe('same')
  })

  it('每种请求的输出约定第一条都是语言约定（问、改、重讲），包外说明也带一句', async () => {
    const { buildContextPack, packPrompt } = await import('../../src/model/dialogue/contextPack')
    const index = mp103().current
    for (const mode of ['ask', 'edit', 'renarrate'] as const) {
      const pack = buildContextPack(index, { project: 'media-web-player', anchor: { kind: 'system' }, mode, text: '第 49 轮那样的问题：门控为什么不读钟' })
      expect(pack.output[0]).toMatch(/^输出语言：用中文/)
      expect(packPrompt(pack)).toContain('不要整段换成英文')
    }
  })
})

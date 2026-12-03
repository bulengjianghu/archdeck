/**
 * 「两边一致」（1-1 验收、主线完成标志 1；第五节「新增 · H」，ADR-0089）：同一份冻结描述，
 *   浏览：projectLevel(当前版本) + layoutView(…, 浏览的行 layoutTiersOf(当前版本)，同 facts.layoutTiers）
 *   草图：刚复制出的设计 projectLevel(设计索引) + layoutView(…, sketchTiers(当前版本, 代码事实, 设计视图))
 * 节点坐标、行、聚合边、芯片、预算计数、未画条数逐项相等。
 * 「刚复制出的设计」照服务端建设计（createDesign）与草图作为版本（DV-10）的口径：载荷 = 当前版本的 system.yaml + intent/**，
 *   会话里一张 seedFromBaseline(挂载点, 当前版本) 的草图，经 derive.ts 的 designIndex 成为设计索引（引用的范围外模块按当前版本补齐）。
 * 第一段（骨架）：逐层逐项比，结果分「已一致」与「已知差异」两组；已知差异的清单写进报告 59，是第二段的工作依据——
 *   第二段收掉一项就把它从 KNOWN 里删掉，KNOWN 为空即 1-1 验收通过。KNOWN 里的项也要真的不一致（防止清单过期）。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { pilotFrozenSourceAvailable } from '../pilot-fixture'
import { layoutView } from '../../src/layout/layout'
import { rowsFor } from '../../src/layout/rows'
import { budgetLine, foldedLines } from '../../src/layout/budget'
import type { LayoutTiers } from '../../src/layout/tiers'
import type { PositionedView } from '../../src/layout/geometry'
import { isBoundaryEdge } from '../../src/layout/layout'
import {
  applyDesignEdit,
  levelTiers,
  projectLevel,
  ROOT_MOUNT,
  seedFromBaseline,
  bandNodeId,
  undrawnSummary,
  type LevelView,
  type ModelIndex,
  type RawFile,
} from '../../src/model'
import { layoutTiersOf } from '../../src/state/desk/browse/layoutLinks'
import { designIndex, sketchTiers } from '../../src/state/desk/edit/derive'
import { canvasIndex } from '../../src/model'
import { begin } from '../../src/state/transition/session'
import { frozenProject } from './clarity/frozen'
import { readModelDir } from '../../vite/readModelDir'
import { FROZEN_MODEL_ROOT } from '../fixtures/frozen'
import path from 'node:path'

type Project = ReturnType<typeof frozenProject>

/**
 * 草图一侧用哪个索引投影：
 *   canvas —— 画布索引（X60，canvasIndex：当前版本作底 + 草图覆盖）：草图画布实际用的，**必须逐项一致**；
 *   design —— 设计索引（DV-10 载荷：当前版本的 system.yaml + intent/**，经 designIndex）：校验、对比、改动清单用的；
 *             它画出来与浏览不同（D1–D3，报告 59 第三节），留着作两套索引边界的证据。
 */
type Mode = 'canvas' | 'design'
const MODES: readonly Mode[] = ['canvas', 'design']

/** 刚复制出的设计：挂载点 mount 的一张草图（seedFromBaseline），设计索引与画布索引 */
function freshDesign(project: string, current: ModelIndex, mount: string, mode: Mode): ModelIndex {
  const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, project), FROZEN_MODEL_ROOT)
  const payload: RawFile[] = files.filter(f => f.path === 'system.yaml' || f.path.startsWith('intent/'))
  const def = seedFromBaseline(mount, current, { id: 'parity' })
  const s = begin({ kind: 'design', design: 'parity' }, 'parity', { [mount]: { file: `sketches/${mount}.yaml`, hash: '', def } })
  const design = designIndex(payload, s, current)
  return mode === 'design' ? design : canvasIndex(current, design, s.doc.sketches).index
}

/** 画布下沿的预算提示（主张态，同 facts.ts lineBudget 的口径） */
function claimBudget(idx: ModelIndex, v: LevelView) {
  const und = undrawnSummary((v.undrawn ?? []).map(u => ({ from: u.from, to: u.to, count: u.relationIds.length })))
  const folded = foldedLines(v, und.pairs, id => {
    const s = idx.stratumOf.get(id)
    return s && s.parent === v.parentId ? bandNodeId(idx, s) : undefined
  }).total
  const shown = v.edges.filter(e => !isBoundaryEdge(e))
  const actors = new Set(v.nodes.filter(n => n.role === 'actor').map(n => n.id))
  return budgetLine({ shown: shown.length, actors: shown.filter(e => actors.has(e.from) || actors.has(e.to)).length, folded })
}

interface Side {
  view: LevelView
  tiers: LayoutTiers | null
  positioned: PositionedView
  idx: ModelIndex
}

const round = (n: number) => Math.round(n * 10) / 10
/** 逐项比的各个方面（每项化成可直接 toEqual 的纯数据） */
const ASPECTS = {
  /** 节点：ID、角色、模块 */
  nodes: (s: Side) => s.view.nodes.map(n => [n.id, n.role, n.moduleId]).sort(),
  /** 节点坐标 */
  boxes: (s: Side) =>
    [...s.positioned.nodes.entries()]
      .map(([id, b]) => [id, round(b.x), round(b.y), round(b.w), round(b.h)])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  /** 行（来源、成员、可拖） */
  rows: (s: Side) => rowsFor(s.view, s.tiers).map(r => [r.id, r.kind, r.members.join(','), r.draggable]),
  /** 聚合边（主边、核心跨层边、共用件边）与它们代表的关系 */
  edges: (s: Side) =>
    [...s.view.edges, ...(s.view.coreEdges ?? []), ...(s.view.shelfEdges ?? [])]
      .map(e => [e.id, e.kind, [...e.relationIds].sort().join(',')])
      .sort((a, b) => a[0].localeCompare(b[0])),
  /** 框外芯片：方位与本体计数（线 F 的 side、bodyIn / bodyOut） */
  chips: (s: Side) =>
    s.view.nodes
      .filter(n => n.role === 'boundary' || n.role === 'actor')
      .map(n => {
        const x = n as typeof n & { side?: string; bodyIn?: number; bodyOut?: number }
        return [n.id, x.side ?? null, x.bodyIn ?? 0, x.bodyOut ?? 0]
      })
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  /** 预算提示 */
  budget: (s: Side) => claimBudget(s.idx, s.view),
  /** 未画（L61） */
  undrawn: (s: Side) => (s.view.undrawn ?? []).map(u => [u.from, u.to, [...u.relationIds].sort().join(',')]),
  /** 父模块框与环组框的几何 */
  frames: (s: Side) =>
    [s.positioned.parentFrame, s.positioned.frame, s.positioned.shelf, s.positioned.tiers?.groups.map(g => [g.id, g.box])].map(x => JSON.stringify(x ?? null)),
} as const
type Aspect = keyof typeof ASPECTS

interface Level {
  name: string
  project: string
  /** 浏览侧的层次（父模块 ID） */
  parent: (idx: ModelIndex) => string
  /** 草图的挂载点（根的子模块画在根草图里，X9） */
  mount: (idx: ModelIndex) => string
}

/** h5player 一个没声明分层、按依赖深度分行的层（深度 ≥ 2、能当挂载点、层号至少两层）：按路径排序取第一个，冻结夹具下固定 */
function depthLevel(p: Project): string {
  const { index, report } = p
  const ids = [...index.childrenOf.keys()].filter(id => {
    const m = index.modules.get(id)
    if (!m || m.parentId === index.rootId || index.strata.has(id) || (index.childrenOf.get(id)?.length ?? 0) < 3) return false
    const t = report ? levelTiers(index, projectLevel(index, id), report) : null
    return !!t && t.count >= 2
  })
  return ids.sort()[0]
}

// 第二十七轮 ADR-0090（层即模块）：DeskState 不再分层，声明了分层的非根层改用「状态」（成员 state.desk / state.transition / state.layout；
// 根的子模块，画在根草图里）；DeskState 留作非根挂载点（自己的草图）的一层
// 冻结的试点项目源码不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时退出名单（用例保留，环境配好即全量）
const H5PLAYER_FROZEN = pilotFrozenSourceAvailable('h5player')
const LEVELS: Level[] = [
  { name: '状态层（声明了分层、非根，画在根草图里）', project: 'h5p-arch-desk', parent: () => 'state', mount: () => ROOT_MOUNT },
  { name: 'DeskState（非根、自己的草图）', project: 'h5p-arch-desk', parent: () => 'state.desk', mount: () => 'state.desk' },
  { name: '根层', project: 'h5p-arch-desk', parent: idx => idx.rootId, mount: () => ROOT_MOUNT },
  { name: '呈现层（根的子模块，画在根草图里）', project: 'h5p-arch-desk', parent: () => 'present', mount: () => ROOT_MOUNT },
  ...(H5PLAYER_FROZEN ? [{ name: 'h5player 依赖深度的层', project: 'h5player', parent: () => '', mount: () => '' }] : []),
]

/**
 * 已知差异：键为「口径:层」，值为不一致的方面。只有设计索引口径有（D1 范围外的关系、D2 孙模块之间的关系、D3 参与者，报告 59 第三节）；
 * 画布索引口径必须为空——1-1 验收。列出的项也要真的不一致（防止清单过期）。
 */
const KNOWN: Readonly<Record<string, readonly Aspect[]>> = {
  // 第二十七轮：状态层换进来时实测的差异（设计索引口径，另多 rows：带里的核心模块是孙模块，D2）
  'design:状态层（声明了分层、非根，画在根草图里）': ['nodes', 'boxes', 'rows', 'edges', 'chips', 'budget', 'frames'],
  'design:DeskState（非根、自己的草图）': ['nodes', 'boxes', 'edges', 'chips', 'budget', 'frames'],
  'design:根层': ['nodes', 'boxes', 'edges', 'chips', 'budget', 'frames'],
  'design:呈现层（根的子模块，画在根草图里）': ['nodes', 'boxes', 'edges', 'chips', 'budget', 'undrawn', 'frames'],
}

const projects = new Map<string, Project>()
const results = new Map<string, { browse: Side; sketch: Side } | Error>()

async function side(idx: ModelIndex, parent: string, tiers: (v: LevelView) => LayoutTiers | null): Promise<Side> {
  const view = projectLevel(idx, parent)
  const t = tiers(view)
  return { view, tiers: t, positioned: await layoutView(view, {}, t), idx }
}

beforeAll(async () => {
  for (const id of new Set(LEVELS.map(l => l.project))) projects.set(id, frozenProject(id))
  for (const l of LEVELS) {
    const p = projects.get(l.project)!
    const cur = p.index
    const parent = l.project === 'h5player' ? depthLevel(p) : l.parent(cur)
    const mount = l.project === 'h5player' ? parent : l.mount(cur)
    // 审核 S6：浏览侧走产品的路径（facts.layoutTiers = layoutTiersOf → levelPositions）
    const browse = await side(cur, parent, v => layoutTiersOf(cur, v, p.report ?? null))
    for (const mode of MODES) {
      try {
        const design = freshDesign(l.project, cur, mount, mode)
        const sketchParent = parent === cur.rootId ? design.rootId : parent
        const sketch = await side(design, sketchParent, v => sketchTiers(cur, p.report, v))
        results.set(`${mode}:${l.name}`, { browse, sketch })
      } catch (e) {
        results.set(`${mode}:${l.name}`, e as Error)
      }
    }
  }
}, 120_000)

describe('两边一致：浏览当前版本 = 草图里刚复制出的设计（1-1、A1）', () => {
  it.skipIf(!H5PLAYER_FROZEN)('h5player 有可用的依赖深度层，状态层（第二十七轮前为 DeskState）浏览侧确是声明了分层的非根层', () => {
    const p = projects.get('h5player')!
    expect(p.report).toBeTruthy()
    expect(depthLevel(p)).toBeTruthy()
    const r = results.get(`canvas:${LEVELS[0].name}`)
    expect(r).not.toBeInstanceOf(Error)
    if (r && !(r instanceof Error)) expect(r.browse.view.mode).toBe('layered')
  })

  for (const mode of MODES)
    for (const l of LEVELS) {
      const key = `${mode}:${l.name}`
      describe(`${mode === 'canvas' ? '画布索引' : '设计索引（对照）'} · ${l.name}`, () => {
        it('草图侧能投影出这一层', () => {
          const r = results.get(key)
          expect(r instanceof Error ? r.message : 'ok').toBe('ok')
        })
        for (const a of Object.keys(ASPECTS) as Aspect[]) {
          const known = KNOWN[key]?.includes(a)
          it(`${a}${known ? '（已知差异，第二段收掉）' : ''}`, () => {
            const r = results.get(key)
            if (!r || r instanceof Error) throw r ?? new Error('没有结果')
            const [b, s] = [ASPECTS[a](r.browse), ASPECTS[a](r.sketch)]
            if (known) expect(s).not.toEqual(b)
            else expect(s).toEqual(b)
          })
        }
      })
    }
})

describe('sketchTiers（C1「草图的行」，Q3）', () => {
  it.skipIf(!H5PLAYER_FROZEN)('草图新加的模块不进层号、不进孤立列，进「未归层」行（排最下）；其余行与浏览相同', () => {
    const p = projects.get('h5player')!
    const cur = p.index
    const mount = depthLevel(p)
    const { files } = readModelDir(path.join(FROZEN_MODEL_ROOT, 'h5player'), FROZEN_MODEL_ROOT)
    const payload = files.filter(f => f.path === 'system.yaml' || f.path.startsWith('intent/'))
    const seed = seedFromBaseline(mount, cur, { id: 'parity' })
    const r = applyDesignEdit(
      { [mount]: seed },
      { op: 'edit', sketch: mount, edit: { op: 'addModule', parent: mount, name: '新模块', id: `${mount}.brand-new` } },
      {
        design: 'parity',
        persistent: cur.model.sketches,
        baseline: cur,
      },
    )
    if (!r.ok) throw new Error(r.reason)
    const s = begin({ kind: 'design', design: 'parity' }, 'parity', { [mount]: { file: `sketches/${mount}.yaml`, hash: '', def: r.design[mount] } })
    const idx = canvasIndex(cur, designIndex(payload, s, cur), s.doc.sketches).index
    const view = projectLevel(idx, mount)
    const t = sketchTiers(cur, p.report, view)!
    expect(t.tier[`${mount}.brand-new`]).toBeUndefined()
    expect(t.isolated).not.toContain(`${mount}.brand-new`)
    const rows = rowsFor(view, t)
    expect(rows.at(-1)).toMatchObject({ kind: 'unstratified', label: '未归层', draggable: false })
    expect(rows.at(-1)!.members).toContain(`${mount}.brand-new`)
    const browse = rowsFor(projectLevel(cur, mount), layoutTiersOf(cur, projectLevel(cur, mount), p.report!))
    expect(rows.slice(0, browse.length).map(x => [x.id, x.members.filter(m => m !== `${mount}.brand-new`)])).toEqual(browse.map(x => [x.id, x.members]))
  })

  it.skipIf(!H5PLAYER_FROZEN)('没有代码事实 → null（一行）；分层总览 → null（行按声明）；父模块在当前版本里没有 → 空分层（全部进「未归层」）', () => {
    const p = projects.get('h5p-arch-desk')!
    const cur = p.index
    // 第二十七轮 ADR-0090：DeskState 不再分层，分层总览改用「状态」
    const layered = projectLevel(cur, 'state')
    expect(sketchTiers(cur, p.report, layered)).toBeNull()
    const plain = projectLevel(projects.get('h5player')!.index, depthLevel(projects.get('h5player')!))
    expect(sketchTiers(cur, null, plain)).toBeNull()
    const orphan = { ...plain, parentId: 'no.such.parent' }
    const t = sketchTiers(cur, p.report, orphan)!
    expect(t).toEqual({ tier: {}, count: 0, groups: [], isolated: [] })
    expect(rowsFor(orphan, t).map(r => r.kind)).toEqual(['unstratified'])
  })
})

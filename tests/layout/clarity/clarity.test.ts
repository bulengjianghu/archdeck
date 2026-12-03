/**
 * L30（ADR-0039）：线的清晰度——几何检查器自身的单测，与冻结的三个项目所有层次的计数回归（L54，只降不升，见下方 CEILING 的说明）。
 */
import { describe, expect, it } from 'vitest'
import { check, countFindings, KINDS, type CheckLine, type Counts } from './checker'
import path from 'node:path'
import { PROJECTS, checkFrozen as checkProject, checkR28, frozenProject } from './frozen'
import { pilotFrozenSourceAvailable } from '../../pilot-fixture'
import { focusScene, levelScenes, measureClarity, spreadSceneLabels } from './scenes'
import { SELF } from '../../fixtures/frozen'
import { ROOT_BAND, bandColumnsFor, bandTextBoxes } from '../../../src/layout/layout'
import { FROZEN_MODEL_ROOT, frozenEnv } from '../../fixtures/frozen'
import { measureClarityProcess } from '../../../vite/governanceStore'
import { clarityDeltas, clarityIssues, projectLevel } from '../../../src/model'

const line = (id: string, pts: [number, number][], extra: Partial<CheckLine> = {}): CheckLine => ({
  id,
  points: pts.map(([x, y]) => ({ x, y })),
  ends: ['a', 'b'],
  ...extra,
})
const kinds = (f: ReturnType<typeof check>) => f.map(x => x.kind)

describe('L30 几何检查器', () => {
  it('overlap：平行且相距不到 6 px、重叠超过 6 px 的两段算重合；相距一个轨距（10）不算', () => {
    const a = line('a', [
      [0, 0],
      [100, 0],
    ])
    expect(
      kinds(
        check({
          lines: [
            a,
            line('b', [
              [20, 3],
              [80, 3],
            ]),
          ],
          obstacles: [],
          frames: [],
        }),
      ),
    ).toContain('overlap')
    expect(
      kinds(
        check({
          lines: [
            a,
            line('b', [
              [20, 10],
              [80, 10],
            ]),
          ],
          obstacles: [],
          frames: [],
        }),
      ),
    ).not.toContain('overlap')
  })

  it('arrows：两条线的终点相距不到 4 px', () => {
    const f = check({
      lines: [
        line('a', [
          [0, 0],
          [0, 50],
        ]),
        line('b', [
          [40, 0],
          [2, 50],
        ]),
      ],
      obstacles: [],
      frames: [],
    })
    expect(kinds(f)).toContain('arrows')
  })

  it('crossNode：穿过节点内部、或穿过带的文字区；从自己两端节点的边上出入不算', () => {
    const box = { x: 0, y: 40, w: 100, h: 40 }
    const into = line(
      'a',
      [
        [50, 0],
        [50, 40],
      ],
      { ends: ['n', 'x'] },
    )
    const through = line('b', [
      [50, 0],
      [50, 120],
    ])
    const f = check({ lines: [into, through], obstacles: [{ id: 'n', box, kind: 'node' }], frames: [] })
    expect(f.filter(x => x.kind === 'crossNode').map(x => x.ids[0])).toEqual(['b'])
  })

  it('labels：标签互压、标签压节点', () => {
    const l1 = line(
      'a',
      [
        [0, 0],
        [100, 0],
      ],
      { label: { at: { x: 50, y: 0 }, text: '×3 · 2 把手' } },
    )
    const l2 = line(
      'b',
      [
        [0, 8],
        [100, 8],
      ],
      { label: { at: { x: 55, y: 8 }, text: '×2' } },
    )
    expect(kinds(check({ lines: [l1, l2], obstacles: [], frames: [] }))).toContain('labels')
  })

  it('hug：与框线平行、相距不到 6 px、并行超过 24 px', () => {
    const frame = { x: 0, y: 0, w: 200, h: 200 }
    expect(
      kinds(
        check({
          lines: [
            line('a', [
              [20, 4],
              [120, 4],
            ]),
          ],
          obstacles: [],
          frames: [frame],
        }),
      ),
    ).toContain('hug')
    expect(
      kinds(
        check({
          lines: [
            line('a', [
              [20, 14],
              [120, 14],
            ]),
          ],
          obstacles: [],
          frames: [frame],
        }),
      ),
    ).not.toContain('hug')
  })

  it('onFrame：终点落在框线上、不在任何节点的边上', () => {
    const frame = { x: 0, y: 0, w: 200, h: 200 }
    expect(
      kinds(
        check({
          lines: [
            line('a', [
              [50, -40],
              [50, 0],
            ]),
          ],
          obstacles: [],
          frames: [frame],
        }),
      ),
    ).toContain('onFrame')
  })

  it('crossings（第二十九轮 F1，L73）：两条线在各自内部相交记一处；共端点、平行、只碰端点、同一对节点之间、离端点 16 px 内不算；一对线交叉两次记两处', () => {
    const h = line('h', [
      [0, 50],
      [100, 50],
    ])
    const v = line(
      'v',
      [
        [50, 0],
        [50, 100],
      ],
      { ends: ['c', 'd'] },
    )
    const touch = line('t', [
      [100, 50],
      [100, 90],
    ])
    const par = line('p', [
      [0, 60],
      [100, 60],
    ])
    expect(kinds(check({ lines: [h, v], obstacles: [], frames: [] }))).toEqual(['crossings'])
    expect(kinds(check({ lines: [h, touch, par], obstacles: [], frames: [] }))).not.toContain('crossings')
    const zig = line(
      'z',
      [
        [20, 0],
        [20, 100],
        [80, 100],
        [80, 0],
      ],
      { ends: ['e', 'f'] },
    )
    const same = line('s', [
      [50, 0],
      [50, 100],
    ])
    expect(kinds(check({ lines: [h, { ...same, ends: ['b', 'a'] }], obstacles: [], frames: [] }))).not.toContain('crossings')
    const nearTip = line(
      'n',
      [
        [10, 40],
        [10, 100],
      ],
      { ends: ['c', 'd'] },
    )
    expect(kinds(check({ lines: [h, nearTip], obstacles: [], frames: [] }))).not.toContain('crossings')
    const twice = check({ lines: [h, zig], obstacles: [], frames: [] }).filter(f => f.kind === 'crossings')
    expect(twice.map(f => f.ids)).toEqual([
      ['h', 'z', '#1'],
      ['h', 'z', '#2'],
    ])
    expect(countFindings([...twice, ...twice]).crossings).toBe(2)
  })

  it('多个场景里同一组线的同一类问题只计一次', () => {
    const f = { kind: 'overlap' as const, ids: ['a', 'b'], at: { x: 0, y: 0 } }
    expect(countFindings([f, f]).overlap).toBe(1)
  })
})

/**
 * L54（ADR-0077）：计数量的是冻结的三个项目（tests/fixtures/frozen，描述与源码都冻结），所以这里的数只随布局代码变——
 * 上升就是布局代码的回退，拦下；下降时把上限改成新的数（`CLARITY_REPORT=1 npx vitest run tests/layout/clarity/report.test.ts` 打印，
 * `CLARITY_REPORT=levels` 逐层、`CLARITY_LEVEL=<项目>:<层次>` 逐条）。
 * 当前描述（model/）的计数不在这里管：它记在各项目的治理基线里，lint:model 比基线变差报提醒，人 `arch baseline` 推进（L53）。
 * 上限录于快照 2026-11-17（h5p-arch-desk 第二十七轮线 A 换快照 2026-11-20 后重录一次：410b803d 的描述与代码；h5player、media-web-player 为描述各自 source.commit 的代码）。
 * 第二十六轮（ADR-0081）按新引擎全部重定：浏览与草图共用一个引擎（行 = 声明的层或依赖深度，带内次序 = 声明顺序），依赖线不进布局、另行走线（routeOverlay）。
 * 新旧数与口径变化见 plans/arch-desk-round26/51-A-layout-report.md；第一轮至第二十五轮的上调与裁决记录见这个文件的 git 历史与 ADR-0039、0040、0046、0077。
 * CLAIM：主张态的常显线（分层总览含逐个聚焦核心模块；普通层次为内部交互与参与者的线，另加逐个框外芯片聚焦时它的线，L58）；
 * CLAIM_BARE：同上，没有代码事实时（设计版本、提交版本：没有依赖深度，普通层次一行）；
 * FACT：事实态的常显线（有代码事实，缺省显示偏好下画出来的依赖束，经 routeOverlay 走线，ADR-0040 裁决 3）。
 * 对照态的场景与上限由线 G 新增（第二波），不改这里的数。
 */
// 第二十六轮「密度」（线 A）：节点、带、芯片照原型收紧（76×32 等）后全部重定；新旧数与原因见 51-A-layout-report.md「密度」
// 第二十六轮实现审核（线 A，86 / 85）：名字定宽、端口 16、根层聚合线在带右端、线不压框标题（框标题新算作障碍）、一跳线进芯片朝框的一侧后再重定；
// 本轮基点 → 现在见 51-A-layout-report.md「实现审核」
// 第二十七轮线 B（ADR-0091）在 A 的新快照 2026-11-20 上重定（main d9a55f8a + B）：聚焦一组改量按层收束的线（selectionBundles + bundleRoutes /
// sameBandRoutes / actorRoutes，与画布同一份）；单独选中一条核心跨层边的一组改用画布同一个走线器（hopRoutes，此前量的是布局的曲线，与画布不符）；
// 依赖深度不画带、行按位置函数（没有代码事实时按交互推出）。验收 80 号 06b 修复（线不进并列窄带的带头一行、落点让开已有线头、并列带间的几条线落点错开）后再降一次。
// 审核返修（86 S1、S4）：量具按产品布局输入量（7 列、安全区 700×660，分层总览按宽度换排）、聚焦时不画聚焦带的带对带淡线，全部重定；
// 与第二十六轮旧画法在同一把新量具下的对比见 52 报告第十一节（「量具口径变化」与「画法回退」分开）。新旧数与来源见 plans/arch-desk-round27/52-B-canvas-report.md
// 第二十九轮 F 线（线的整洁，round29/flines）全部重定：量具与画布同口径（模块对合成一条 W1 / IA-70、标签按画布散开、放不下的收进悬停）、
// 新增第七类交叉（只数静息态）；同一把新量具下 cae63871 → 现在的对照与少数上升的原因见 plans/arch-desk-round29/30-flines-report.md
const CLAIM: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 34, arrows: 0, crossNode: 17, labels: 11, hug: 12, onFrame: 0, crossings: 184 },
  h5player: { overlap: 33, arrows: 0, crossNode: 0, labels: 7, hug: 13, onFrame: 0, crossings: 99 },
  'media-web-player': { overlap: 48, arrows: 1, crossNode: 11, labels: 5, hug: 23, onFrame: 0, crossings: 66 },
}
const CLAIM_BARE: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 35, arrows: 0, crossNode: 17, labels: 11, hug: 12, onFrame: 0, crossings: 184 },
  h5player: { overlap: 31, arrows: 0, crossNode: 4, labels: 5, hug: 20, onFrame: 0, crossings: 84 },
  'media-web-player': { overlap: 54, arrows: 1, crossNode: 10, labels: 7, hug: 22, onFrame: 0, crossings: 71 },
}
const FACT: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 9, arrows: 0, crossNode: 2, labels: 0, hug: 0, onFrame: 0, crossings: 49 },
  h5player: { overlap: 15, arrows: 0, crossNode: 0, labels: 2, hug: 3, onFrame: 0, crossings: 178 },
  'media-web-player': { overlap: 1, arrows: 0, crossNode: 0, labels: 1, hug: 0, onFrame: 0, crossings: 8 },
}

/**
 * 线 G（ADR-0087）只新增的一组：对照态静息的常显线（canvas/contrast.ts 的同一份线集合；交互线换成对照的标签文字，框外只画有新违规的，
 * 同方向没有交互的依赖差异线另行走线，标签压到别的标签或节点时沿线滑开）。录于 2026-11-19（round26/g，A 的密度合入后 0c0e314d 上重定），不改上面 A 定的数；h5player Infrastructure（最密一层）标签 0 处互压。对照态差异线照写机制字样（L35，2026-11-20）后 h5player、media 标签互压各 +1（13 → 14、2 → 3），Infrastructure 仍为 0。
 * 第二十六轮实现审核（线 A）后再重定，全部只降（24/0/1/1/29 → 21/0/0/1/17 等；见 51「实现审核」）。
 * 审核 I3（线 G，2026-11-20，在 A 的新布局 c7d90052 上）：标签再避开框标题（frameTitleBox）、横段可贴在线上下——h5p-arch-desk 标签互压 1 → 0、h5player 11 → 4，media 仍 1；剩下 h5player 的 4 处：app.plugins 两条到框外的线标签与框标题、相邻两标签，app.plugins.device 一处与框标题，infra.mus 一处压节点 buffer。
 */
const CONTRAST: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 2, arrows: 0, crossNode: 4, labels: 0, hug: 1, onFrame: 0, crossings: 184 },
  h5player: { overlap: 1, arrows: 0, crossNode: 0, labels: 2, hug: 1, onFrame: 0, crossings: 128 },
  'media-web-player': { overlap: 6, arrows: 0, crossNode: 2, labels: 0, hug: 1, onFrame: 0, crossings: 66 },
}

describe('L30、L54 计数回归（冻结的夹具，只降不升）', () => {
  for (const [facts, limits] of [
    [true, CLAIM],
    [false, CLAIM_BARE],
  ] as const)
    for (const p of PROJECTS)
      it(`${p}：主张${facts ? '' : '（无代码事实）'}`, async () => {
        const { total } = await checkProject(p, { facts })
        for (const k of KINDS) expect({ kind: k, count: total[k] }).toEqual({ kind: k, count: Math.min(total[k], limits[p][k]) })
      }, 180000)
  for (const p of PROJECTS)
    it(`${p}：事实`, async () => {
      const { total } = await checkProject(p, { perspective: 'structure' })
      for (const k of KINDS) expect({ kind: k, count: total[k] }).toEqual({ kind: k, count: Math.min(total[k], FACT[p][k]) })
    }, 180000)
  for (const p of PROJECTS)
    it(`${p}：对照（线 G）`, async () => {
      const { total } = await checkProject(p, { perspective: 'contrast' })
      for (const k of KINDS) expect({ kind: k, count: total[k] }).toEqual({ kind: k, count: Math.min(total[k], CONTRAST[p][k]) })
    }, 180000)
})

/**
 * 第二十九轮 F7：第二十八轮收尾的自描述（cae63871，tests/fixtures/frozen/2026-12-02-r28，只有当前版本）——另一份 L54 夹具，
 * 上限录于 round29/flines（与上面同一把量具；cae63871 的布局代码在这份夹具上：主张 88/0/22/11/39/215、事实 3/0/3/2/0/51）
 */
const R28: Record<'claim' | 'bare' | 'fact' | 'contrast', Counts> = {
  claim: { overlap: 35, arrows: 0, crossNode: 18, labels: 8, hug: 16, onFrame: 0, crossings: 198 },
  bare: { overlap: 43, arrows: 0, crossNode: 18, labels: 8, hug: 16, onFrame: 0, crossings: 223 },
  fact: { overlap: 3, arrows: 0, crossNode: 3, labels: 0, hug: 0, onFrame: 0, crossings: 48 },
  contrast: { overlap: 1, arrows: 0, crossNode: 4, labels: 1, hug: 1, onFrame: 0, crossings: 198 },
}
describe('L54 第二十八轮收尾的自描述（cae63871，只降不升）', () => {
  const opts = { claim: { facts: true }, bare: { facts: false }, fact: { perspective: 'structure' }, contrast: { perspective: 'contrast' } } as const
  for (const k of Object.keys(R28) as (keyof typeof R28)[])
    it(
      k,
      async () => {
        const { total } = await checkR28(opts[k])
        for (const c of KINDS) expect({ kind: c, count: total[c] }).toEqual({ kind: c, count: Math.min(total[c], R28[k][c]) })
      },
      180000,
    )
})

describe('L79 例外（终审 R-21）：量具与画布同口径，选中的线的标签 rank 0', () => {
  it('根层逐条选中核心跨层边的一幅：那条线标为选中（与 withSpreadLabels 同：选中 → rank 0）', async () => {
    const project = frozenProject(SELF)
    const scenes = (await levelScenes(project, project.index.rootId, 'interaction'))!
    const core = scenes.flatMap(sc => sc.lines.filter(l => l.id.startsWith('core:')))
    expect(core.length).toBeGreaterThan(0)
    expect(core.every(l => l.selected === true)).toBe(true)
  }, 60000)
  it('spreadSceneLabels：标签位整条压着节点时，选中的线不收、占原位；没选中的收进悬停（不量）', () => {
    const pv = { view: { nodes: [], edges: [] }, nodes: new Map([['n', { x: -40, y: -40, w: 200, h: 80 }]]), edges: new Map(), coreEdges: new Map() } as never
    const mk = (id: string, selected: boolean): CheckLine =>
      line(
        id,
        [
          [0, 0],
          [120, 0],
        ],
        { label: { at: { x: 60, y: 0 }, text: '查询', w: 40 }, ends: ['p', 'q'], ...(selected ? { selected: true as const } : {}) },
      )
    const [sel] = spreadSceneLabels([mk('s', true)], pv)
    expect(sel.label?.at).toEqual({ x: 60, y: 0 })
    const [plain] = spreadSceneLabels([mk('t', false)], pv)
    expect(plain.label).toBeUndefined()
  })
})

describe('ADR-0091 验收（2-2、2-4）：根层选中 DeskState', () => {
  it('收束后的一幅（带到带的线 + DeskState 的束与单根）：线压节点 0、标签互压 0；1440×900 三栏全开的画布宽度与缺省列数两种都量', async () => {
    const p = frozenProject(SELF)
    const root = p.index.rootId
    // 新快照 2026-11-20（A 第五节）：视图状态层与接入层并列
    expect(p.index.strataRows.get(root)?.some(r => r.length === 2)).toBe(true)
    for (const cols of [undefined, bandColumnsFor(758)]) {
      const scene = await focusScene(p, root, 'state.desk', cols)
      expect(scene.lines.filter(l => l.id.startsWith('pair:state.desk') || l.id.endsWith('=>state.desk')).length).toBeGreaterThanOrEqual(5)
      const f = check(scene)
      expect(f.filter(x => x.kind === 'crossNode')).toEqual([])
      expect(f.filter(x => x.kind === 'labels')).toEqual([])
    }
  }, 60000)

  /**
   * 验收 80 号 06b（主会话 2026-11-20）：往上那一束竖直穿过视图状态层带头、压在「3 个模块」上。根层带头一行（带名、状态、待确认、模块数、层内 N）宽度随内容，
   * bandTextBoxes 的估宽在并列的窄带上不准——这里按整行量：聚焦根层任何一个带内模块时，收束线、同层线都不进任何一条带的带头一行（落在带的上边线上不算进入）
   */
  it('线不压带头文字：根层逐个聚焦带内模块，任何收束线、同层线都不穿进带头一行', async () => {
    const p = frozenProject(SELF)
    const root = p.index.rootId
    const view = projectLevel(p.index, root)
    const focusable = view.nodes.filter(n => n.role === 'core' || n.role === 'shared').map(n => n.id)
    expect(focusable).toContain('state.desk')
    const bad: string[] = []
    for (const cols of [undefined, bandColumnsFor(758)])
      for (const f of focusable) {
        const scene = await focusScene(p, root, f, cols)
        // 并列的窄带（与别的带同一行）按整行；单独一行的宽带按带名与「层内 N」两块文字区（带名一行估宽 190，宽带上够）
        const bands = scene.anchors ?? []
        const rows = bands.flatMap(b =>
          bands.some(o => o !== b && Math.abs(o.y - b.y) < 0.5) ? [{ x: b.x, y: b.y + 2, w: b.w, h: ROOT_BAND.head - 4 }] : bandTextBoxes(b, true, true),
        )
        for (const l of scene.lines.filter(x => x.id.startsWith('pair:') && (x.ends.includes(f) || x.id.includes(`=>${f}`) || x.id.includes(`${f}=>`))))
          for (let i = 1; i < l.points.length; i++) {
            const [a, b] = [l.points[i - 1], l.points[i]]
            const hit = rows.find(r => Math.max(a.x, b.x) > r.x && Math.min(a.x, b.x) < r.x + r.w && Math.max(a.y, b.y) > r.y && Math.min(a.y, b.y) < r.y + r.h)
            if (hit) bad.push(`${cols ?? '缺省'}列 聚焦 ${f}：${l.id} 第 ${i} 段`)
          }
      }
    expect(bad).toEqual([])
  }, 180000)
})

describe('L53 清晰度进治理基线：比基线变了只提醒，由人推进', () => {
  const t = (o: Partial<Counts> = {}): Counts => ({ overlap: 10, arrows: 0, crossNode: 1, labels: 0, hug: 5, onFrame: 0, crossings: 2, ...o })
  const base = { facts: t(), bare: t(), structure: t() }

  it('与基线相同：没有问题；基线没记清晰度（还没由人记过）：不比', () => {
    expect(clarityIssues(base, base)).toEqual([])
    expect(clarityIssues({ ...base, facts: t({ overlap: 99 }) }, undefined)).toEqual([])
  })

  it('变差为 clarity.grew 提醒（warning，不是错误），写明哪一组哪一类从几到几与 arch baseline', () => {
    const issues = clarityIssues({ ...base, facts: t({ hug: 7 }), bare: t({ overlap: 11 }) }, base)
    expect(issues.map(i => [i.severity, i.code])).toEqual([['warning', 'clarity.grew']])
    expect(issues[0].message).toContain('有代码事实的贴框 5 → 7')
    expect(issues[0].message).toContain('无代码事实的重合 10 → 11')
    expect(issues[0].message).toContain('arch baseline')
  })

  it('变好为 clarity.fell 信息；有升有降时两条都给', () => {
    expect(clarityIssues({ ...base, structure: t({ hug: 0 }) }, base).map(i => [i.severity, i.code])).toEqual([['info', 'clarity.fell']])
    expect(clarityIssues({ ...base, facts: t({ hug: 0, overlap: 12 }) }, base).map(i => i.code)).toEqual(['clarity.grew', 'clarity.fell'])
  })

  it('第二十九轮 F1：基线没记交叉（旧基线）时交叉不比、只列一条 clarity.unrecorded 信息；记了以后交叉变多报 clarity.grew', () => {
    const { crossings: _c, ...old } = t()
    const oldBase = { facts: old as Counts, bare: old as Counts, structure: old as Counts }
    const cur = { facts: t({ crossings: 40 }), bare: t({ crossings: 41 }), structure: t({ crossings: 5 }) }
    const issues = clarityIssues(cur, oldBase)
    expect(issues.map(i => [i.severity, i.code])).toEqual([['info', 'clarity.unrecorded']])
    expect(issues[0].message).toContain('有代码事实的交叉 40')
    expect(issues[0].message).toContain('arch baseline')
    const grew = clarityIssues({ ...base, facts: t({ crossings: 3 }) }, base)
    expect(grew.map(i => i.code)).toEqual(['clarity.grew'])
    expect(grew[0].message).toContain('有代码事实的交叉 2 → 3')
  })

  it('源码读不到时当前没有 facts / structure 两组：那两组不比，只比无代码事实', () => {
    expect(clarityIssues({ facts: null, bare: t(), structure: null }, { ...base, facts: t({ overlap: 0 }) })).toEqual([])
    expect(clarityDeltas({ facts: null, bare: t({ arrows: 1 }), structure: null }, base)).toEqual([{ group: 'bare', kind: 'arrows', from: 0, to: 1 }])
  })
})

describe('L53 lint 与命令行经进程量（接入层不引布局代码）', () => {
  // 冻结的试点项目源码不在本机时跳过（用例保留，环境配好即全量）
  it.skipIf(!pilotFrozenSourceAvailable('media-web-player'))(
    'measureClarityProcess 起量具进程，结果与量具同一份',
    async () => {
      const env = frozenEnv(['media-web-player'])
      const viaProcess = measureClarityProcess(path.resolve(import.meta.dirname, '../../..'), FROZEN_MODEL_ROOT, 'media-web-player', env)
      expect(viaProcess).toEqual(await measureClarity(frozenProject('media-web-player')))
    },
    180000,
  )
})

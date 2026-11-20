/**
 * L30（ADR-0039）：线的清晰度——几何检查器自身的单测，与冻结的三个项目所有层次的计数回归（L54，只降不升，见下方 CEILING 的说明）。
 */
import { describe, expect, it } from 'vitest'
import { check, countFindings, KINDS, type CheckLine, type Counts } from './checker'
import path from 'node:path'
import { PROJECTS, checkFrozen as checkProject, frozenProject } from './frozen'
import { focusScene, measureClarity } from './scenes'
import { SELF } from '../../fixtures/frozen'
import { bandColumnsFor } from '../../../src/layout/layout'
import { FROZEN_MODEL_ROOT, frozenEnv } from '../../fixtures/frozen'
import { measureClarityProcess } from '../../../vite/governanceStore'
import { clarityDeltas, clarityIssues } from '../../../src/model'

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
// 第二十七轮线 B（ADR-0091）：聚焦一组改量按层收束的线（selectionBundles + bundleRoutes / sameBandRoutes，与画布同一份），
// 依赖深度不画带、行按位置函数（没有代码事实时按交互推出，所以「无代码事实」的普通层次也分行了）；同时 A 的 ST-8 让冻结快照 2026-11-17 的
// 多成员层失效。这里的数是**临时重定**（量在 A 的 410b803d + B 上，旧快照），A 的新快照（Q2）到了以后再按新快照重定一次。新旧数见 52-B-canvas-report.md
const CLAIM: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 116, arrows: 8, crossNode: 71, labels: 16, hug: 28, onFrame: 0 },
  h5player: { overlap: 100, arrows: 1, crossNode: 8, labels: 43, hug: 32, onFrame: 0 },
  'media-web-player': { overlap: 100, arrows: 1, crossNode: 39, labels: 35, hug: 26, onFrame: 0 },
}
const CLAIM_BARE: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 112, arrows: 8, crossNode: 70, labels: 10, hug: 33, onFrame: 0 },
  h5player: { overlap: 82, arrows: 1, crossNode: 13, labels: 31, hug: 42, onFrame: 0 },
  'media-web-player': { overlap: 97, arrows: 1, crossNode: 34, labels: 38, hug: 38, onFrame: 0 },
}
const FACT: Record<(typeof PROJECTS)[number], Counts> = {
  'h5p-arch-desk': { overlap: 10, arrows: 0, crossNode: 2, labels: 1, hug: 1, onFrame: 0 },
  h5player: { overlap: 13, arrows: 0, crossNode: 4, labels: 11, hug: 5, onFrame: 0 },
  'media-web-player': { overlap: 1, arrows: 0, crossNode: 0, labels: 4, hug: 2, onFrame: 0 },
}

/**
 * 线 G（ADR-0087）只新增的一组：对照态静息的常显线（canvas/contrast.ts 的同一份线集合；交互线换成对照的标签文字，框外只画有新违规的，
 * 同方向没有交互的依赖差异线另行走线，标签压到别的标签或节点时沿线滑开）。录于 2026-11-19（round26/g，A 的密度合入后 0c0e314d 上重定），不改上面 A 定的数；h5player Infrastructure（最密一层）标签 0 处互压。对照态差异线照写机制字样（L35，2026-11-20）后 h5player、media 标签互压各 +1（13 → 14、2 → 3），Infrastructure 仍为 0。
 * 第二十六轮实现审核（线 A）后再重定，全部只降（24/0/1/1/29 → 21/0/0/1/17 等；见 51「实现审核」）。
 * 审核 I3（线 G，2026-11-20，在 A 的新布局 c7d90052 上）：标签再避开框标题（frameTitleBox）、横段可贴在线上下——h5p-arch-desk 标签互压 1 → 0、h5player 11 → 4，media 仍 1；剩下 h5player 的 4 处：app.plugins 两条到框外的线标签与框标题、相邻两标签，app.plugins.device 一处与框标题，infra.mus 一处压节点 buffer。
 */
const CONTRAST: Record<(typeof PROJECTS)[number], Counts> = {
  // 第二十七轮线 B 临时重定（A 的 ST-8 + 旧快照；A 新快照后再定）：21/0/0/0/17 → 1/1/4/1/5
  'h5p-arch-desk': { overlap: 1, arrows: 1, crossNode: 4, labels: 1, hug: 5, onFrame: 0 },
  h5player: { overlap: 2, arrows: 0, crossNode: 0, labels: 3, hug: 0, onFrame: 0 },
  'media-web-player': { overlap: 4, arrows: 0, crossNode: 2, labels: 1, hug: 0, onFrame: 0 },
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

describe('ADR-0091 验收（2-2、2-4）：根层选中 DeskState', () => {
  it('收束后的一幅（带到带的线 + DeskState 的束与单根）：线压节点 0、标签互压 0；1440×900 三栏全开的画布宽度与缺省列数两种都量', async () => {
    const p = frozenProject(SELF)
    const root = p.index.rootId
    // A 的新快照（Q2）之前：在旧快照上把接入层的层序改成与视图状态层相同（第五节「视图状态层、接入层并列」），其余照旧
    const st = p.index.strata.get(root)!
    const order = st.find(s => s.members.includes('state'))!.order
    if (!st.some(s => s.members.includes('access') && s.order === order))
      p.index.strata.set(
        root,
        st.map(s => (s.members.includes('access') ? { ...s, order } : s)),
      )
    for (const cols of [undefined, bandColumnsFor(758)]) {
      const scene = await focusScene(p, root, 'state.desk', cols)
      expect(scene.lines.filter(l => l.id.startsWith('pair:state.desk') || l.id.endsWith('=>state.desk')).length).toBeGreaterThanOrEqual(5)
      const f = check(scene)
      expect(f.filter(x => x.kind === 'crossNode')).toEqual([])
      expect(f.filter(x => x.kind === 'labels')).toEqual([])
    }
  }, 60000)
})

describe('L53 清晰度进治理基线：比基线变了只提醒，由人推进', () => {
  const t = (o: Partial<Counts> = {}): Counts => ({ overlap: 10, arrows: 0, crossNode: 1, labels: 0, hug: 5, onFrame: 0, ...o })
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

  it('源码读不到时当前没有 facts / structure 两组：那两组不比，只比无代码事实', () => {
    expect(clarityIssues({ facts: null, bare: t(), structure: null }, { ...base, facts: t({ overlap: 0 }) })).toEqual([])
    expect(clarityDeltas({ facts: null, bare: t({ arrows: 1 }), structure: null }, base)).toEqual([{ group: 'bare', kind: 'arrows', from: 0, to: 1 }])
  })
})

describe('L53 lint 与命令行经进程量（接入层不引布局代码）', () => {
  it('measureClarityProcess 起量具进程，结果与量具同一份', async () => {
    const env = frozenEnv(['media-web-player'])
    const viaProcess = measureClarityProcess(path.resolve(import.meta.dirname, '../../..'), FROZEN_MODEL_ROOT, 'media-web-player', env)
    expect(viaProcess).toEqual(await measureClarity(frozenProject('media-web-player')))
  }, 180000)
})

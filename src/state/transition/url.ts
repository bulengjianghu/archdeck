/**
 * URL 编解码（N6、N10、F6c、R10）：视图状态 ↔ 查询参数。解码时丢弃无效值，恢复到最接近的合法状态。
 *
 * | 参数    | 含义                                              |
 * |---------|---------------------------------------------------|
 * | `level` | 当前层次（根层省略；根层选中了第三层及更深的模块时写根 ID，N14）；没带时这样的模块定位到其父模块（N14） |
 * | `sel`   | 选中，`go:` / `pr:` / `cl:` / `ds:`（原则类，IA-86）、`m:` / `r:` / `e:` / `a:` / `f:` / `d:` / `c:` / `p:`（含伪端口）/ `y:` / `s:`（层，ADR-0052）/ `b:`（束，V18）前缀 |
 * | `sc`    | 打开的场景（有即回放）                        |
 * | `step`  | 播放头帧 ID                                       |
 * | `alt`   | 已选分支：路径上依次经过的分支点的选项，以 `.` 连接 |
 * | `lens`  | 「按原则看」透镜（IA-87）：`pr:` / `cl:` / `go:` 锚点或 `todo`；只由选中推出的不写（由 sel 推出）；选中设计时保留的照写；人关掉的写 `off`（终审 R-16） |
 * | `cmp`   | 对比基线（IA-88）：提交短号或 tag |
 * | `v`     | 三态（V17）：`c` 对照、`f` 事实，主张缺省不写；旧地址的 `v=s`（结构视角）解码为事实、不再编码；与场景可并存 |
 */
import { choiceList, choicesFromList, planScenario, resolvePath, stratumByKey, type ModelIndex, type ScenarioPlan } from '@/model'
import { lensAvailability, withLens } from './lens'
import { pairInView } from './targets'
import { defaultLensOf, LENS_OFF, selectionExists, withLevel } from './navigation'
import type { Lens, PlaybackState, Query, Selection, TransitionContext, TransitionResult, ViewState } from './types'

const SELECTION_PREFIX = {
  module: 'm',
  relation: 'r',
  edge: 'e',
  actor: 'a',
  file: 'f',
  dep: 'd',
  couple: 'c',
  port: 'p',
  cycle: 'y',
  stratum: 's',
  pair: 'b',
  goal: 'go',
  principle: 'pr',
  conclusion: 'cl',
  design: 'ds',
} as const
const SELECTION_KIND = {
  m: 'module',
  r: 'relation',
  e: 'edge',
  a: 'actor',
  f: 'file',
  d: 'dep',
  c: 'couple',
  p: 'port',
  y: 'cycle',
  s: 'stratum',
  b: 'pair',
  go: 'goal',
  pr: 'principle',
  cl: 'conclusion',
  ds: 'design',
} as const

/** V17：三态在 URL 里的写法（主张不写）；`s` 是旧地址的结构视角，只解码 */
const LENS_CODE: Record<Exclude<Lens, 'claim'>, string> = { contrast: 'c', fact: 'f' }
export function decodeLens(raw: unknown): Lens {
  return raw === 'c' ? 'contrast' : raw === 'f' || raw === 's' ? 'fact' : 'claim'
}

export function encodeSelection(s: Selection | null): string | undefined {
  if (!s) return undefined
  return `${SELECTION_PREFIX[s.kind]}:${s.id}`
}

export function decodeSelection(raw: unknown): Selection | null {
  if (typeof raw !== 'string') return null
  const m = /^(go|pr|cl|ds|[mreafdcpysb]):(.+)$/.exec(raw)
  if (!m) return null
  return { kind: SELECTION_KIND[m[1] as keyof typeof SELECTION_KIND], id: m[2] }
}

/**
 * 旧地址迁移（第二十七轮线 A，ADR-0090 ST-8；03 第六节）：多成员层的选中键 `s:<父>/<层>`——这一层在索引里是单成员层（层就是那个模块）时
 * 换成 `m:<层模块>`；仍是多成员层（只在草图与设计版本里）照旧；找不到的原样交给「不存在的选中被丢弃」
 */
export function migrateStratum(index: ModelIndex, sel: Selection | null): Selection | null {
  if (sel?.kind !== 'stratum') return sel
  const s = stratumByKey(index, sel.id)
  return s?.module ? { kind: 'module', id: s.module } : sel
}

export function encodeView(state: ViewState, index: ModelIndex, plan?: ScenarioPlan | null): Record<string, string> {
  const query: Record<string, string> = {}
  if (state.levelId && state.levelId !== index.rootId) query.level = state.levelId
  // S2（N14）：根层选中了更深的模块（如共用件架上的）时显式写根层，免得恢复时按「没带 level」定位到它的父模块
  else if (state.levelId && revealLevel(index, state.selection) !== undefined) query.level = index.rootId
  const sel = encodeSelection(state.selection)
  if (sel) query.sel = sel
  if (state.lens && state.lens !== 'claim' && !state.editing) query.v = LENS_CODE[state.lens]
  // IA-87、终审 R-16：只由选中推出的透镜不写；不同就写——选中设计时保留的透镜照写，人关掉的写 lens=off
  const fallback = defaultLensOf(state.selection)
  const plens = state.plens ?? null
  if (plens !== fallback) query.lens = plens ?? LENS_OFF
  if (state.cmp) query.cmp = state.cmp
  const pb = state.playback
  if (pb) {
    query.sc = pb.scenarioId
    if (pb.frameId) query.step = pb.frameId
    const list = plan?.scenarioId === pb.scenarioId ? choiceList(plan, pb.choices) : []
    if (list.length) query.alt = list.join('.')
  }
  return query
}

/**
 * 按查询参数恢复：不存在的层次回到根，不存在的选中被丢弃（束 `b:` 还要两端都是目标层次视图里的节点，V18）；
 * 三态（V17）：`v=c` 对照、`v=f` 事实、旧的 `v=s` 解码为事实；当前不可用的态（草图、没有代码事实）按主张恢复；
 * 场景（R12）：带有效步骤时停在该步；同一场景已打开且没带步骤时保留原播放头；否则停在开头。
 */
export function restore(state: ViewState, ctx: TransitionContext, query: Query): TransitionResult {
  const { index } = ctx
  const sel = migrateStratum(index, decodeSelection(query.sel))
  // S2（N14，契约「第三轮补充」S2.4）：没带 level、没开场景、选中的模块在根层画不出来时，按 N4 定位到它的父模块那一层（手拼的 `?sel=m:<ID>` 深链）
  const level = query.level ?? (query.sc ? undefined : revealLevel(index, sel)) ?? index.rootId
  const playback = restorePlayback(state, ctx, query)
  const placed = withLevel(state, index, level, { select: selectionExists(index, sel) && pairOk(ctx, sel, level) ? sel : null })
  const want = decodeLens(query.v)
  const lens = lensAvailability(placed, ctx.hasFacts ?? true)[want] ? 'claim' : want
  const sel2 = placed.selection
  // 终审 R-16：没写 lens 即由选中推出；lens=off 即人关掉了
  const plens = query.lens === undefined ? defaultLensOf(sel2) : query.lens === LENS_OFF ? null : query.lens
  return { state: { ...withLens(placed, lens), playback, plens: plens || null, cmp: query.cmp || null }, history: 'replace' }
}

/**
 * N14：选中的模块在根层画不出来时要去的层次（它的父模块）；否则 undefined。根层能画到根的子模块和它们的子模块（分层总览的层、单成员层的带、
 * 边界里的子模块），所以只有在第三层及更深的模块才换层——根下两层的照旧停在根层（E2E 的 `?sel=m:state.desk`、分层总览的选中）
 */
function revealLevel(index: ModelIndex, sel: Selection | null): string | undefined {
  const parent = sel?.kind === 'module' ? index.modules.get(sel.id)?.parentId : undefined
  if (!parent || parent === index.rootId || index.modules.get(parent)?.parentId === index.rootId) return undefined
  return parent
}

/** V18：束只在给了目标层次的视图时校验两端；没给（首次加载、换层次）时按模型判过即可，视图到了以后由画布与面板忽略不在的端 */
function pairOk(ctx: TransitionContext, sel: Selection | null, level: string): boolean {
  if (sel?.kind !== 'pair') return true
  const v = ctx.levelView
  return !v || v.parentId !== level || pairInView(v, sel.id, ctx.index)
}

function restorePlayback(state: ViewState, ctx: TransitionContext, query: Query): PlaybackState | null {
  const sc = query.sc
  if (!sc || !ctx.index.scenarios.has(sc)) return null
  const same = state.playback?.scenarioId === sc
  const plan = same && ctx.plan?.scenarioId === sc ? ctx.plan : planScenario(ctx.index, sc)
  const list = (query.alt ?? '').split('.').filter(Boolean).map(Number)
  const choices = choicesFromList(plan, list)
  const onPath = new Set(resolvePath(plan, choices).frames.map(f => f.id))
  if (query.step && onPath.has(query.step)) return { scenarioId: sc, frameId: query.step, choices }
  const kept = same && state.playback!.frameId && onPath.has(state.playback!.frameId) ? state.playback!.frameId : null
  return { scenarioId: sc, frameId: kept, choices }
}

/** 两组查询参数是否相同（忽略值为 undefined 的键） */
export function sameQuery(a: Query, b: Query): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) if (a[k] !== b[k]) return false
  return true
}

/**
 * 画布场景的节点（ADR-0013）：本层的模块、带与 +N 占位块、边界节点、参与者；回放叠加的步骤序号与分支预览序号。
 * 结构视角按聚焦变淡，回放按舞台显示（V5、V8、V9）；回放态与文件高亮（G14）写进类名。
 */
import {
  mayDependOnOf,
  moduleName,
  stratumByKey,
  stratumNames,
  type ModelDiff,
  type ModelIndex,
  type ModuleEntity,
  type ViewNode,
  type VisibleLanding,
} from '@/model'
import { SHELF, bandShelfTop, moreChipId, type Box, type PositionedView } from '../layout'
import type { Visibility } from '../stage'
import type { SceneContext } from './context'
import { routeMidpoint } from './edges'
import { restMarks } from './marks'
import { inImpact, type StructureScene } from './structure'
import type { CanvasInput, CanvasNode, CanvasNodeType, NodeData } from './types'

const visOf = (ctx: SceneContext, id: string): Visibility => ctx.display?.nodes.get(id) ?? 'show'
/** 回放：按舞台显示（V5、V8、V9）；结构视角：与聚焦对象无关的变淡 */
const dimmed = (ctx: SceneContext, id: string, base: boolean) => (ctx.st ? visOf(ctx, id) === 'dim' : base)
const farFromFocus = (ctx: SceneContext, id: string) => !!ctx.near && !ctx.near.has(id)

/** 回放中节点的回放态：当前消息的端点或内部活动、悬停预览 */
function playClass(ctx: SceneContext, id: string): string | undefined {
  if (!ctx.st) return undefined
  const cur = ctx.st.current?.at
  // P7：分层总览中同一层不同泳道之间的消息，带与两端的核心模块小块都标为活动
  // P18：一端是共用件的消息落在另一端，架上经过的共用件同样高亮（不画临时线）
  const touches = (at: VisibleLanding | null | undefined) =>
    !!at &&
    ((at.kind === 'internal' ? at.node === id || !!at.shared?.includes(id) : at.from === id || at.to === id) || at.lanes?.from === id || at.lanes?.to === id)
  if (touches(cur)) return cur!.kind === 'internal' && cur!.node === id ? 'play-current play-internal' : 'play-current'
  if (touches(ctx.hoverLanding)) return 'play-hover'
  return undefined
}

/** J5：热度角标——本层投影里有这个节点时给出档位与种类 */
function heatOf(ctx: SceneContext, id: string): Pick<NodeData, 'heat'> {
  const h = ctx.evo?.heat.get(id)
  return h ? { heat: { ...h, kind: ctx.evo!.kind } } : {}
}

/**
 * 浮在全部线（EDGE_Z 与悬停边 EDGE_HOVER_Z = 1003）之上的节点（单击不被线的命中区挡住）：
 * 叶子节点（模块、核心、共用件、边界、参与者）连同节点上的可点记号（▣、⌄ N、改动徽标、「内 N」）——悬停节点时与它相邻的线提到 1001，
 * 线贴着节点出发，命中区曾盖住 ▣（验收 explainer.spec:14，ADR-0087 V21⑭）；步骤徽标、分支预览、带内「+N」占位块再高。
 * 框、带、环带（容器）仍在线之下，线从它们上面穿过。
 */
export const OVER_EDGES = { node: 1004, more: 1004, step: 1005, preview: 1006 } as const

export function placeNode(ctx: SceneContext, id: string, box: Box, type: CanvasNodeType, data: NodeData, zIndex: number): CanvasNode {
  return {
    id,
    type,
    position: { x: box.x, y: box.y },
    data,
    zIndex,
    width: box.w,
    height: box.h,
    style: { width: `${box.w}px`, height: `${box.h}px` },
    selectable: false,
    draggable: false,
    connectable: false,
    class: [playClass(ctx, id), ctx.input.fileHits?.has(id) ? 'file-hit' : '', taskClass(data.task)].filter(Boolean).join(' ') || undefined,
  }
}

/** TV-8：任务标记的类名——约定（淡底色）、实际（加粗实线），偏离黄、违规红（违规压过偏离，X2 §2.3） */
export function taskClass(t: NodeData['task']): string {
  if (!t) return ''
  return [t.agreed ? 'task-agreed' : '', t.files ? 'task-actual' : '', t.tone ? `task-${t.tone}` : ''].filter(Boolean).join(' ')
}

function diffOf(marks: ModelDiff | null, moduleId: string): Pick<NodeData, 'change' | 'touched'> {
  if (!marks) return {}
  const c = marks.module.get(moduleId)
  return {
    change: c?.kind === 'added' || c?.kind === 'changed' ? c.kind : undefined,
    touched: marks.touched.get(moduleId),
  }
}

/** 本层的模块、带、边界节点与参与者 */
export function moduleNodes(ctx: SceneContext, idx: ModelIndex): CanvasNode[] {
  const { pv } = ctx
  const nodes: CanvasNode[] = []
  // A7、L4：框表示边界——根层只有系统框；下钻后只有当前父模块的框，芯片与参与者在框外（第二十六轮「密度」）。
  // 没有框外元素时不画框（内容即全部）；本层有共用件或折叠时画父模块框，承载共用件架与计数（O9、O11）
  const graded = levelCounts(pv)
  const frameData = (id: string): NodeData => ({ moduleId: id, name: moduleName(idx, id), childCount: 0, selected: false, dim: false })
  // O11：计数与架的字样挂在代表当前父模块的框上
  const ownFrame = (id: string): NodeData => ({
    ...frameData(id),
    ...(graded ? { counts: graded } : {}),
    ...(pv.shelf && pv.parentFrame ? { shelfAt: pv.shelf.y - pv.parentFrame.y + SHELF.h / 2 } : {}),
  })
  const root = pv.view.parentId === idx.rootId
  if (pv.frame) {
    // 第二十六轮「密度」（原型 1、14 号）：下钻后只画当前父模块的框，框外是芯片，不再套一圈系统框；根层只有系统框（原型 13 号）
    if (root || !pv.parentFrame)
      nodes.push(placeNode(ctx, 'frame', root ? (pv.parentFrame ?? pv.frame) : pv.frame, 'frame', root ? ownFrame(idx.rootId) : frameData(idx.rootId), -2))
    else nodes.push(placeNode(ctx, 'frame:parent', pv.parentFrame, 'frame', ownFrame(pv.view.parentId), -1))
  } else if (graded && pv.parentFrame && pv.view.mode !== 'layered')
    nodes.push(placeNode(ctx, root ? 'frame' : 'frame:parent', pv.parentFrame, 'frame', ownFrame(root ? idx.rootId : pv.view.parentId), -1))
  for (const n of pv.view.nodes) {
    const box = pv.nodes.get(n.id)
    if (!box || (ctx.st && visOf(ctx, n.id) === 'hide')) continue
    if (n.role === 'actor') nodes.push(actorNode(ctx, idx, n, box))
    else nodes.push(...moduleNode(ctx, idx, n, box))
  }
  return ctx.bundles || ctx.structure?.bundleCounts.size ? withBundleMarks(ctx, nodes) : nodes
}

/** ADR-0091（L68、L69）：收束时节点右上角的 ×n、收成一束的带里相关模块亮起（不变淡） */
function withBundleMarks(ctx: SceneContext, nodes: CanvasNode[]): CanvasNode[] {
  const b = ctx.bundles
  const sc = ctx.structure
  // 事实态（审核 F3）：×n 是模块依赖条数，亮起的是收成一束的带里的成员
  const counts = b ? b.scene.nodeCounts : (sc?.bundleCounts ?? new Map<string, number>())
  const lit = b
    ? new Set([...b.of.values()].filter(x => x.collapsed || b.spread.has(x.id)).flatMap(x => x.members.map(m => m.node)))
    : (sc?.bundleLit ?? new Set<string>())
  return nodes.map(n => {
    const c = counts.get(n.id)
    if (!c && !lit.has(n.id)) return n
    return { ...n, data: { ...n.data, ...(c ? { bundleCount: c } : {}), ...(lit.has(n.id) ? { bundleLit: true, dim: false } : {}) } }
  })
}

/** O11：普通层次的本层计数——共用件数与折叠在「+N」里的模块数；两者都为 0 时为 null（分层总览的计数在各带上） */
export function levelCounts(pv: PositionedView): { shared: number; folded: number } | null {
  if (pv.view.mode === 'layered') return null
  const shared = pv.view.shelf?.length ?? 0
  const folded = pv.view.fold && !pv.view.fold.expanded ? pv.view.fold.members.length : 0
  return shared || folded ? { shared, folded } : null
}

function actorNode(ctx: SceneContext, idx: ModelIndex, n: ViewNode, box: Box): CanvasNode {
  const sel = ctx.input.selection
  const a = idx.actors.get(n.moduleId)
  const data = { moduleId: n.moduleId, name: a?.name ?? n.moduleId, actor: a, actorKind: n.actorKind, childCount: 0, ...chipOf(n, ctx) }
  return placeNode(
    ctx,
    n.id,
    box,
    'actor',
    { ...data, selected: sel?.kind === 'actor' && sel.id === n.moduleId, dim: dimmed(ctx, n.id, farFromFocus(ctx, n.id)) },
    OVER_EDGES.node,
  )
}

/** L58：芯片的层序字样 */
export const CHIP_SIDE_TEXT = { above: '上层', same: '同层', below: '下层' } as const

/**
 * L60（ADR-0086，裁决 28、1-7b）：芯片的量感文字（以当前框为准）——「入 N」「出 M」，本体另写「+ 本体入 k」「+ 本体出 k」；
 * 只有本体时写「本体出 k」。各部分以「 · 」相接；都没有时为空串。
 */
export function chipCounts(c: NonNullable<NodeData['chip']>): string {
  const part = (dir: '入' | '出', n = 0, body = 0) => (n && body ? `${dir} ${n} + 本体${dir} ${body}` : n ? `${dir} ${n}` : body ? `本体${dir} ${body}` : '')
  return [part('入', c.inbound, c.bodyIn), part('出', c.outbound, c.bodyOut)].filter(Boolean).join(' · ')
}

/** L60（ADR-0086）：框外芯片与参与者的量感（以当前框为准）与层序；没有时不给 */
function chipOf(n: ViewNode, ctx?: SceneContext): Pick<NodeData, 'chip'> {
  const chip = {
    // 审核 I4、原型 11 号：事实态里芯片上的条数是主张的交互，不是依赖——不写条数，标「主张背景」
    ...(ctx?.structure ? { background: true as const } : {}),
    ...(n.side ? { side: n.side } : {}),
    ...(n.inbound ? { inbound: n.inbound } : {}),
    ...(n.outbound ? { outbound: n.outbound } : {}),
    ...(n.bodyIn ? { bodyIn: n.bodyIn } : {}),
    ...(n.bodyOut ? { bodyOut: n.bodyOut } : {}),
  }
  return Object.keys(chip).length ? { chip } : {}
}

/**
 * 事实 / 对照态（ADR-0031，第二十六轮 ADR-0086 修订）节点上的注记：影响面（K15）、本层的环编号（Y4）、可选的不稳定度色条（L17 修订）。
 * 「入 · 出」「表面 W」「共用 ×N」「另直连 N」「界外」「环内 N」不再写在节点上（27 1.15、1.18、1.19、P）。
 */
function structureMarks(scene: StructureScene, input: CanvasInput, n: ViewNode): Pick<NodeData, 'impact' | 'impactSelf' | 'cycle' | 'stability'> {
  const s = input.structure!
  const out: Pick<NodeData, 'impact' | 'impactSelf' | 'cycle' | 'stability'> = {}
  const m = s.stability && n.role !== 'actor' && n.role !== 'more' ? s.metrics?.get(n.moduleId) : undefined
  if (m?.band && m.ca + m.ce > 0) out.stability = { band: m.band, instability: m.instability, ca: m.ca, ce: m.ce }
  const hit = scene.impact?.get(n.id)
  if (hit) out.impact = hit
  if (scene.impactSelf === n.id) out.impactSelf = true
  const c = s.cycles?.get(n.id)
  if (c !== undefined) out.cycle = c
  return out
}

/**
 * 27 U、裁决 8③（ADR-0087，线 G）：主张、对照态节点上的影响面（方向与距离、中心）与对照态可选的不稳定度色条——与 structureMarks 同形，
 * 数据来自 input.lensMarks（事实态在 structure 里给）
 */
function lensMarks(ctx: SceneContext, n: ViewNode): Pick<NodeData, 'impact' | 'impactSelf' | 'stability'> {
  const lm = ctx.input.lensMarks
  const out: Pick<NodeData, 'impact' | 'impactSelf' | 'stability'> = {}
  if (!lm) return out
  const m = lm.stability && ctx.input.lens === 'contrast' && n.role !== 'actor' && n.role !== 'more' ? lm.metrics?.get(n.moduleId) : undefined
  if (m?.band && m.ca + m.ce > 0) out.stability = { band: m.band, instability: m.instability, ca: m.ca, ce: m.ce }
  const hit = ctx.lensImpact?.hits.get(n.id)
  if (hit) out.impact = hit
  if (ctx.lensImpact?.self === n.id) out.impactSelf = true
  return out
}

function moduleNode(ctx: SceneContext, idx: ModelIndex, n: ViewNode, box: Box): CanvasNode[] {
  const sel = ctx.input.selection
  const m = idx.modules.get(n.moduleId)
  const base: NodeData = {
    moduleId: n.moduleId,
    name: m?.name ?? moduleName(idx, n.moduleId),
    module: m,
    childCount: idx.childrenOf.get(n.moduleId)?.length ?? 0,
    // V21⑱：选中端口时它的所属模块保持选中的样子（原型 3 号②）
    selected: (sel?.kind === 'module' && sel.id === n.moduleId) || (!!ctx.linkFocus && ctx.linkFocus === n.id),
    // 分层总览中带不参与变淡，只有核心模块会
    dim: dimmed(ctx, n.id, farFromFocus(ctx, n.id) && !(ctx.layered && n.role === 'layer')),
    ...diffOf(ctx.input.diff, n.moduleId),
    ...(ctx.facts?.cycles.has(n.id) ? { cycle: ctx.facts.cycles.get(n.id) } : {}),
    ...heatOf(ctx, n.id),
    ...(n.core ? { core: true } : {}),
    ...(n.rim ? { rim: n.rim } : {}),
    ...(!ctx.structure && ctx.input.assemblyRoots?.get(n.id) ? { assemblyRoot: ctx.input.assemblyRoots.get(n.id) } : {}),
    // ADR-0031：事实 / 对照态换成影响面、常显的环与可选的不稳定度色条（K15、Y4、L17 修订）
    ...(ctx.structure ? structureMarks(ctx.structure, ctx.input, n) : lensMarks(ctx, n)),
    ...(n.role === 'boundary' ? chipOf(n, ctx) : {}),
    ...(ctx.contrast?.inner.get(n.id) ? { innerDiff: ctx.contrast.inner.get(n.id) } : {}),
    ...(ctx.input.task?.get(n.id) ? { task: ctx.input.task.get(n.id) } : {}),
  }
  // L42：所在的环组被选中
  if (base.cycle !== undefined && sel?.kind === 'cycle' && sel.id === String(base.cycle)) base.cycleSelected = true
  // K15：影响面生效时闭包外的节点变淡（带也参与）
  if (ctx.structure?.impact) base.dim = !inImpact(ctx.structure, n)
  // 27 U（ADR-0087）：主张、对照态的影响面——闭包外的节点变淡（带跟随所在的带）
  else if (ctx.lensImpact && ctx.near) base.dim = !ctx.near.has(n.id) && !(n.layerId && ctx.near.has(n.layerId))
  // L37：写字的注记静息态最多 REST_MARKS 个；悬停或选中该节点时全部出现（带有自己的标题栏，不受此限）
  const open = base.selected || ctx.hoverFocus === n.id
  if (n.role !== 'layer') Object.assign(base, restMarks(base, open))
  if (n.role === 'boundary') {
    const path = (idx.pathOf.get(n.moduleId) ?? []).slice(1, -1).map(id => idx.modules.get(id)?.name ?? id)
    return [placeNode(ctx, n.id, box, 'boundary', { ...base, path: path.length ? path.join(' / ') : idx.model.system.name }, OVER_EDGES.node)]
  }
  if (n.role === 'layer') return bandNodes(ctx, idx, n, box, base, m)
  // O8：普通层次的「+N」占位（单击临时展开；z 序在边之上，单击不被线挡住）
  if (n.role === 'more')
    return [
      placeNode(
        ctx,
        n.id,
        box,
        'more',
        {
          ...base,
          name: '',
          selected: false,
          dim: !!ctx.st || !!ctx.near,
          hiddenCount: n.hiddenCount ?? 0,
          expanded: n.expanded ?? 0,
          graphFold: true,
        },
        OVER_EDGES.more,
      ),
    ]
  // O9：共用件架上的紧凑块；回放中照常显示但淡化（P18）
  if (n.role === 'shared') return [placeNode(ctx, n.id, box, 'shared', { ...base, dim: ctx.st ? !playClass(ctx, n.id) : base.dim }, OVER_EDGES.node)]
  return [placeNode(ctx, n.id, box, n.role === 'core' ? 'core' : 'module', base, OVER_EDGES.node)]
}

/** 分层总览的带（层）与它的 +N 占位块 */
function bandNodes(ctx: SceneContext, idx: ModelIndex, n: ViewNode, box: Box, base: NodeData, m: ModuleEntity | undefined): CanvasNode[] {
  const band = ctx.pv.view.bands?.find(b => b.layerId === n.id)
  // ADR-0052：带是层——层名、回答的问题、原则与可依赖的层取自层；单成员层的带即成员，原则缺省取成员的
  const s = stratumByKey(idx, n.stratum ?? band?.stratum ?? '')
  const data: NodeData = {
    ...base,
    ...(s && !m ? { name: s.name } : {}),
    band: {
      abstraction: s?.abstraction ?? m?.abstraction,
      ...(s?.asks ? { asks: s.asks } : {}),
      ...(s?.admits ? { admits: s.admits } : {}),
      mayDependOn: s ? stratumNames(idx, s.parent, mayDependOnOf(s) ?? []) : [],
      hiddenCount: band?.hiddenCount ?? 0,
      // 第二十六轮「密度」：带头写「N 个模块」（露出的、折叠的与共用件）；根层的带换成上沿一行的写法
      ...(band ? { members: band.coreModuleIds.length + band.hiddenCount + (band.shelf?.length ?? 0) } : {}),
      ...(band && !band.stratum.includes('/') ? { root: true } : {}),
      ...(band && !band.coreModuleIds.length && !band.hiddenCount && !band.shelf?.length ? { empty: true } : {}),
      // L62（ADR-0086，Codex 第 8 条修订）：根层的「层内 N」= 矩阵对角（facts.bandInner，同一个 matrixProjection）；不计入「+N 条未画」（裁决 20）
      ...(ctx.input.bandInner?.get(n.id) ? { inner: ctx.input.bandInner.get(n.id) } : {}),
      ...(ctx.input.layerStatus?.get(n.moduleId) ? { status: ctx.input.layerStatus.get(n.moduleId) } : {}),
    },
    // O11：带右上角常驻「共用件 N · 折叠 M」
    ...(band && (band.shelf?.length || band.hiddenCount) ? { counts: { shared: band.shelf?.length ?? 0, folded: band.hiddenCount } } : {}),
    ...(band && bandShelfTop(ctx.pv.nodes, band) !== undefined ? { shelfAt: bandShelfTop(ctx.pv.nodes, band)! - box.y + SHELF.h / 2 } : {}),
  }
  const out = [placeNode(ctx, n.id, box, 'band', data, 0)]
  const more = ctx.pv.nodes.get(moreChipId(n.id))
  if (more && band)
    out.push(
      placeNode(
        ctx,
        moreChipId(n.id),
        more,
        'more',
        { ...base, selected: false, dim: !!ctx.st || !!ctx.near, hiddenCount: band.hiddenCount, expanded: band.expanded ?? 0 },
        OVER_EDGES.more,
      ),
    )
  return out
}

/** 回放叠加的节点：步骤序号（可单击指向该步）与分支预览序号（可单击选这一支） */
export function replayNodes(ctx: SceneContext): CanvasNode[] {
  const { st, sv, emphMessages } = ctx
  if (!st || !sv) return []
  const blank = { moduleId: '', name: '', childCount: 0, selected: false, dim: false }
  const nodes: CanvasNode[] = []
  const current = st.current?.index
  for (const mark of st.walked.values()) {
    // 框外边的走线在画布场景里按可见集分配了轨道：序号跟着画出来的线
    const allocated = ctx.routes.get(mark.edgeId)
    const at = allocated ? routeMidpoint(allocated) : mark.at
    if (!at) continue
    const steps = mark.steps.map(n => ({
      n,
      frameId: sv.messages[n - 1].frameIds[0],
      current: n - 1 === current,
      muted: !!emphMessages && !emphMessages.has(n - 1),
    }))
    nodes.push(placeNode(ctx, `step:${mark.edgeId}`, { ...at, w: 1, h: 1 }, 'step', { ...blank, steps }, OVER_EDGES.step))
  }
  const pointId = ctx.input.branchPointId
  for (const p of st.previews) {
    const allocated = p.at?.kind === 'edge' ? ctx.routes.get(p.at.edgeId) : undefined
    const pos = allocated ? routeMidpoint(allocated) : p.pos
    if (!pos || !pointId) continue
    const preview = { pointId, option: p.option, label: p.label }
    nodes.push(placeNode(ctx, `preview:${p.option}`, { ...pos, w: 1, h: 1 }, 'preview', { ...blank, preview }, OVER_EDGES.preview))
  }
  return nodes
}

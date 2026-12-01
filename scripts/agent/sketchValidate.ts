/**
 * 草图校验 `arch sketch validate --sketch <文件>`（SV-1–SV-4，契约 X9 §9.2，ADR-0094 C2）：智能体在写进设计（sketch write）之前自检用——
 * 草图本身对不对（与页面草图编辑器同一个 validateSketch，X7f、X14；另加新模块种类与兄弟不一致的提醒 SV-6）、相对现在的描述约定要改什么（compareSketch，按血缘表述）、
 * 结构上难撤回的（跨层的新交互、改分层、新模块、动接口），可选地附落点图（`arch slice --sketch` 同一份 SVG，约定画目标态）。
 * 对象是源码根工作树的加载结果（同 sketch-check --sketch 缺省），只读。退出码：0 草图能用（没有 error）、1 有格式错误、2 没跑成。
 */
import {
  agreedModules,
  compareSketch,
  designSketchPath,
  layerJudgement,
  moduleName,
  sketchLifetime,
  sliceAnchors,
  sliceOfSketch,
  SLICE_LEGEND,
  SliceError,
  validateSketch,
  coarserRelation,
  sketchParents,
  kindSiblingNotes,
  type HardKind,
} from '../../src/model'
import { readExternalSketch, renderSliceProcess } from './diff'
import { GateError, docHead, loadOne, type GateOptions } from './gate'

export interface ValidateOptions extends Omit<GateOptions, 'base' | 'head'> {
  sketch: string
  sketchShown?: string
  accepted?: string
  /** 要不要出落点图 */
  svg?: boolean
  title?: string
}

export interface ValidateIssue {
  severity: 'error' | 'warning' | 'hint'
  code: string
  message: string
  at: string
}

export function runSketchValidate(opts: ValidateOptions) {
  const ext = readExternalSketch(opts.sketch, opts.sketchShown)
  const { ready, side } = loadOne({ ...opts, base: '' })
  const index = side.loaded.index
  const def = ext.def
  const sketch = ext.entities[0]
  const persistent = index.model.sketches.filter(s => sketchLifetime(s) === 'persistent')
  // SV-1：与页面同一个校验；文件名按设计草图的约定给（外部文件名不受 X9 文件名规则约束）
  const v = validateSketch(def, { persistent, file: designSketchPath(def.id, def.mount), index, external: true })
  const issues: ValidateIssue[] = [
    ...ext.parseIssues.map(p => ({ severity: 'error' as const, code: 'sketch.schema', message: p.message, at: p.at })),
    // SK-5：外部草图不套用「待重连」，validateSketch 的 sketch.pending 不报
    ...v.issues
      .filter(i => i.code !== 'sketch.pending')
      .map(i => ({ severity: i.severity, code: i.code, message: i.message, at: `${ext.file}#${i.path ?? 'sketch'}` })),
    // SV-6（第三轮 S5）：新模块的 kind 与同级兄弟不一致，只提醒
    ...kindSiblingNotes(index, def).map(n => ({ severity: 'warning' as const, code: 'sketch.kind-sibling', message: n.message, at: `${ext.file}#${n.path}` })),
  ]
  // SV-2：约定要改什么（相对现在的描述；外部草图没画的不算删，只列加 / 改 / 改名 / 移动 / 拆 / 并 / 换带）
  const cmp = compareSketch(sketch, index, { mode: 'baseline', external: true })
  // A-5（联调 54）：新增的关系被描述里更粗的关系覆盖时注明是哪条
  const coverNote = (c: (typeof cmp.changes)[number]) => {
    if (c.entity !== 'relation' || c.kind !== 'added') return null
    const r = (def.relations ?? []).find(x => x.id === c.id)
    const cover = r ? coarserRelation(index, r, sketchParents(def)) : null
    return cover
      ? {
          relation: cover.relation,
          text: `描述里已有更粗的「${moduleName(index, cover.from)} → ${moduleName(index, cover.to)}」（${cover.relation}）覆盖，这条是细化`,
        }
      : null
  }
  const changes = cmp.changes
    .filter(c => c.kind !== 'removed')
    .map(c => {
      const cover = coverNote(c)
      return {
        kind: c.kind,
        entity: c.entity,
        id: c.id,
        name: c.name,
        message: cover ? `${c.message}；${cover.text}` : c.message,
        ...(cover ? { coveredBy: cover.relation } : {}),
      }
    })
  // SV-3：难撤回
  const hard: { kind: HardKind; text: string; anchor: string; allowed?: boolean }[] = []
  const relIds = new Set(changes.filter(c => c.entity === 'relation').map(c => c.id))
  for (const r of def.relations ?? []) {
    if (!relIds.has(r.id) || !index.modules.has(r.from) || !index.modules.has(r.to)) continue
    const j = layerJudgement(index, r.from, r.to)
    if (j && j.from !== j.to)
      hard.push({
        kind: 'cross-layer',
        text: `约定的交互「${moduleName(index, r.from)}」→「${moduleName(index, r.to)}」跨层（${j.from.name || j.from.id} → ${j.to.name || j.to.id}${j.allowed ? '' : '，分层不允许'}）`,
        anchor: `r:${r.id}`,
        allowed: j.allowed,
      })
  }
  for (const c of cmp.changes)
    if (c.kind === 'restratified' || (c.entity === 'module' && c.fields?.includes('strata')))
      hard.push({
        kind: 'restratify',
        text: c.kind === 'restratified' ? `约定把「${c.name}」换到另一层` : `约定改了「${c.name}」的分层`,
        anchor: `m:${c.id === 'root' ? index.rootId : c.id}`,
      })
  for (const c of cmp.changes.filter(c => c.entity === 'module' && c.kind === 'added'))
    hard.push({ kind: 'new-module', text: `约定新建模块「${c.name}」`, anchor: `m:${c.id}` })
  for (const c of cmp.changes.filter(c => c.entity === 'interface'))
    hard.push({
      kind: 'interface',
      text: `约定${c.kind === 'added' ? '新增' : '改动'}接口「${c.name}」`,
      anchor: `m:${def.interfaces?.find(x => x.id === c.id)?.owner ?? def.mount}`,
    })

  const errors = issues.filter(i => i.severity === 'error').length
  const warnings = issues.filter(i => i.severity === 'warning').length
  let slice: { title: string; svg: string; anchors: string[]; legend: typeof SLICE_LEGEND } | undefined
  if (opts.svg) {
    try {
      // 联调 54 A-1：落点图只画约定的目标态——校验不看代码（契约 X9 §9.2），开始门上代码还没改，拿代码核验的偏差去标会把要加的关系画成「和约定对不上」
      const spec = sliceOfSketch(index, def, [], opts.title)
      slice = { title: spec.title, svg: renderSliceProcess(opts.root, spec), anchors: sliceAnchors(spec), legend: SLICE_LEGEND }
    } catch (e) {
      if (e instanceof SliceError) throw new GateError('slice', e.message)
      throw e
    }
  }
  const modules = agreedModules(index, sketch).map(id => ({ id, name: moduleName(index, id) }))
  return {
    ...docHead('arch.sketch-validate', { ...opts, base: '' }, ready.project),
    sketch: { id: def.id, mount: def.mount, file: ext.file, sha1: ext.sha1 },
    against: { ref: side.ref, commit: side.commit },
    ok: errors === 0,
    ready: errors === 0 && warnings === 0,
    issues,
    modules,
    changes,
    structuralHard: hard,
    summary: [
      errors ? `草图有 ${errors} 处格式错误` : warnings ? `草图能用，${warnings} 处提醒` : '草图没有问题',
      changes.length ? `约定改 ${changes.length} 处、涉及 ${modules.length} 个模块` : '相对现在的描述没有要改的',
      hard.length ? `难撤回 ${hard.length} 处` : '没有难撤回的',
    ].join('；'),
    ...(slice ? { slice } : {}),
  }
}

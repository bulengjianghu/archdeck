/**
 * 原则类返工项（第二十九轮 TD-29–TD-31，ADR-0099 决策 4、ADR-0101）：原则类核对 → 返工清单 → desk.todo（唯一来源，R3）。
 * 一件一个根因：引用旧版本、引用已取代（待修，warning）；无人引用的原则、锚点漂移、文档落后（待确认，warning）；
 * 无落点的结论合成一行提示（info，不计件，M3）。错误级（失效引用、成环、锚点失效）是描述错误，走 lint 的 issues。
 * 另给违规件加原则标签（「声称落实却违反」，CL-7）——只加标签不另出件。
 */
import { principleFindings, principlesOfRule, type PrincipleFinding } from '../principles/check'
import { conclusionLabel } from '../contracts/principles'
import type { ModelIndex } from '../types'
import type { ReworkItem, ReworkSeverity } from './types'

/** 原则类件的规则编号（02） */
const RULES_OF: Record<string, string[]> = {
  'principle.ref-old': ['CL-7', 'TD-29'],
  'principle.ref-superseded': ['CL-7', 'TD-29'],
  'principle.orphan': ['CL-7', 'TD-29'],
  'principle.no-landing': ['CL-7', 'M3'],
  'anchor.drift': ['AN-5', 'TD-29'],
  'anchor.doc-behind': ['AN-5', 'TD-29'],
}

/** 一条发现 → 一个返工项（无落点的除外，见 principleItems） */
export function principleItemOf(f: PrincipleFinding, sev: ReworkSeverity = 'warning'): ReworkItem {
  const fix = f.kind === 'principle.ref-old' || f.kind === 'principle.ref-superseded'
  const anchor = f.kind === 'anchor.drift' || f.kind === 'anchor.doc-behind'
  return {
    id: f.key,
    category: 'principle',
    severity: sev,
    rules: RULES_OF[f.kind] ?? ['CL-7'],
    code: f.kind,
    title: f.text,
    affected: [],
    actions: fix
      ? [{ kind: 'fix-principle', text: f.kind === 'principle.ref-old' ? `核对后把引用改到现行版（${conclusionLabel(f.conclusion ?? '')} 第 ${f.current} 版），或去掉钉的版本` : '改引接替它的结论；接替者不适用时经设计另立结论（CL-9）' }]
      : anchor
        ? [{ kind: 'refresh-anchor', text: '核对来源这一段与结论现行版是否一致：一致就 anchor refresh（带人的原话），不一致就经设计修订结论（AN-8）' }]
        : [{ kind: 'fix-principle', text: '让结论基于它，或经设计删掉这条原则（议给负责人）' }],
    target: f.module ? { modules: [f.module] } : {},
    principles: f.principles,
    owner: f.owner,
  }
}

/** TD-29：原则类返工项（不含锚点；锚点件由 anchorItems 给，读文档在接入层） */
export function principleItems(index: Pick<ModelIndex, 'principles'>): ReworkItem[] {
  const all = principleFindings(index)
  const items = all.filter(f => f.kind !== 'principle.no-landing').map(f => principleItemOf(f))
  const none = all.filter(f => f.kind === 'principle.no-landing')
  if (none.length)
    items.push({
      id: 'principle.no-landing:*',
      category: 'principle',
      severity: 'info',
      rules: RULES_OF['principle.no-landing'],
      code: 'principle.no-landing',
      title: `${none.length} 条结论无落点`,
      detail: none.map(f => f.text).join('\n'),
      affected: [],
      actions: [{ kind: 'fix-principle', text: '在落实它的模块写 conclusions、不变式写 conclusion，或结论补 rules；只是理念没有落点的保留（M3，不计件）' }],
      target: {},
      principles: [...new Set(none.flatMap(f => f.principles))],
    })
  return items
}

/**
 * CL-7「声称落实却违反」：违规件（violation:<状态>:<种类>:<规则所在>:*-><被依赖方>）按规则落点加原则标签。
 * 依赖白名单 / 访问面的规则所在是模块（u:module:<模块>），次序规则是 <父>/<规则>（u:order:<父>/<规则>）。
 */
export function tagViolations(items: ReworkItem[], index: Pick<ModelIndex, 'principles'>): void {
  if (!index.principles) return
  for (const it of items) {
    if (it.category !== 'violation') continue
    const [, , kind, at] = it.id.split(':')
    const ref = kind === 'order' ? `u:order:${at}` : kind === 'deps' || kind === 'exposes' ? `u:module:${at}` : null
    if (!ref) continue
    const prs = principlesOfRule(index, ref)
    if (prs.length) it.principles = [...new Set([...(it.principles ?? []), ...prs])]
  }
}

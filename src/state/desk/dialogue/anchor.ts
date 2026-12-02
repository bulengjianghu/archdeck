/**
 * 锚点（DA-2，DL-19；设计 dialogue-layers 的「锚点」；第二十七轮审核 F4，DL-102）：这一问挂在哪——由视图区的主语、步骤与当前张推出锚点、
 * 判断两个锚点是否相同、给主语芯片生成文字。锚点跟着主语走：模块（含下钻后无选中时的父模块）、步骤、系统、关系、束、场景、其他对象；
 * 只有真的没有主语时为无。不记录会话，也不决定什么时候换锚点（那是协调者的事）。
 */
import { currentVersion, pairEndModule, type Anchor, type ModelIndex } from '@/model'
import { pairEnds, type Subject } from '../../transition'

export function sameAnchor(a: Anchor, b: Anchor): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * DA-2、F4：主语 → 锚点。模块 → 模块；步骤 → 步骤（带两端，供芯片与上下文包）；系统 → 系统；关系 → 关系；束 → 两端与所在层次；
 * 场景 → 场景；其余对象（文件、代码依赖、端口、参与者…）→ `<种类>:<ID>`。
 * 草图里（sheet 给出当前张）总有锚点：选中的框，没有选中框时是当前张的挂载点（DL-19：「没有选中对象不能发起修改」在草图里由当前张兜底）。
 */
export function anchorOf(
  sub: Subject | null,
  step: { scenario: string; frame: { id: string; from: string; to: string; label?: string } } | null,
  sheet?: string | null,
  level?: string | null,
): Anchor {
  if (sheet) return { kind: 'module', module: sub?.kind === 'module' ? sub.id : sheet, sheet }
  if (!sub) return { kind: 'none' }
  switch (sub.kind) {
    case 'module':
      return { kind: 'module', module: sub.id }
    case 'step':
      return step && step.frame.id === sub.id
        ? {
            kind: 'step',
            scenario: step.scenario,
            frame: sub.id,
            from: step.frame.from,
            to: step.frame.to,
            ...(step.frame.label ? { label: step.frame.label } : {}),
          }
        : { kind: 'none' }
    case 'system':
      return { kind: 'system' }
    // IA-86：全部原则——锚点为原则页（对话里按「原则 · 全部」说）
    case 'principles':
      return { kind: 'object', ref: 'principles:*' }
    case 'relation':
      return { kind: 'relation', relation: sub.id }
    case 'pair': {
      const ends = pairEnds(sub.id)
      return ends ? { kind: 'pair', from: ends[0], to: ends[1], level: level ?? '' } : { kind: 'object', ref: `pair:${sub.id}` }
    }
    case 'scenario':
      return { kind: 'scenario', scenario: sub.id }
    default:
      return { kind: 'object', ref: `${sub.kind}:${sub.id}` }
  }
}

/** 主语芯片的文字（草图里：「当前张 <挂载点名>」，选中了框再加「 · <框名>」）；与视图区主语条的名字同一说法 */
export function anchorText(index: ModelIndex | null, a: Anchor, nameOf?: (id: string) => string | undefined): string {
  const name = (id: string) =>
    nameOf?.(id) ??
    index?.modules.get(id)?.name ??
    index?.actors.get(id)?.name ??
    (id === index?.rootId || id === 'root' ? (index?.model.system.name ?? id) : id)
  switch (a.kind) {
    case 'module':
      return a.sheet ? `当前张 ${name(a.sheet)}${a.module !== a.sheet ? ` · ${name(a.module)}` : ''}` : name(a.module)
    case 'step':
      return `${name(a.from)} → ${name(a.to)}${a.label ? ` · ${a.label}` : ''}`
    case 'system':
      return index?.model.system.name ?? '系统'
    case 'relation': {
      const r = index?.relations.get(a.relation)
      return r ? `${name(r.from)} → ${name(r.to)}` : a.relation
    }
    case 'pair': {
      const end = (e: string) => {
        const m = index ? pairEndModule(index, e) : null
        return m ? name(m) : e
      }
      return `${end(a.from)} ⇒ ${end(a.to)}`
    }
    case 'scenario':
      return index?.scenarios.get(a.scenario)?.name ?? a.scenario
    case 'object': {
      const [kind, ...rest] = a.ref.split(':')
      const id = rest.join(':')
      if (kind === 'actor' || kind === 'module') return name(id)
      if (kind === 'file') return id.split('/').pop() ?? id
      if (kind === 'principles') return '全部原则'
      if (kind === 'dep') return id.split('->').map(name).join(' → ')
      // 第二十九轮（原则类主语，ui-principle 转来）：芯片写名字——目标、原则写名字；结论写编号（0019·1）与现行文字的开头
      const p = index?.principles
      if (kind === 'goal') return p?.goals.get(id)?.name ?? id
      if (kind === 'principle') return p?.principles.get(id)?.name ?? id
      if (kind === 'conclusion') {
        const c = p?.conclusions.get(id)
        const t = c ? ((currentVersion(c) ?? c.versions[c.versions.length - 1])?.text ?? '') : ''
        const label = id.replace(/^(\d{4})-(\d+)$/, '$1·$2')
        return t ? `${label} ${t.length > 16 ? `${t.slice(0, 16)}…` : t}` : label
      }
      return id
    }
    case 'none':
      return '没有选中（问整个系统）'
  }
}

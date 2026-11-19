/**
 * 「改动」标签的一行（LY-24，第二十四轮走查 W4–W7）：类别芯片只写类别；标题写「谁 → 去哪」，ID 放小字；展开看这一项的几步。
 * 措辞是呈现层的事（换个前端可以换说法），只读改动项的字段，名字由调用方给。
 */
import type { ChangeKind } from '@/model'
import type { NumberedItem } from '@/state/desk/edit/commands/changes'

type ChangeItem = NumberedItem

/** W5：类别芯片——只写类别，不带括号说明 */
export const CHANGE_CHIP: Readonly<Record<ChangeKind, string>> = {
  added: '新增',
  changed: '修改',
  renamed: '改 ID',
  merged: '合并',
  split: '拆分',
  moved: '移动',
  restratified: '换带',
  removed: '删除',
}

const FIELD_LABEL: Readonly<Record<string, string>> = {
  name: '名称',
  responsibility: '职责',
  summary: '一句话',
  abstraction: '原则',
  invariants: '不变式',
  includes: '包含',
  excludes: '不含',
  principle: '原则',
  codeRefs: '代码位置',
  docRefs: '文档',
  adrs: 'ADR',
  kind: '类型',
  role: '角色',
  parent: '位置',
  mayDependOn: '可依赖',
  description: '说明',
  semantics: '语义',
  signature: '签名',
  owner: '所属',
  implementedBy: '实现者',
  type: '类型',
  purpose: '目的',
}
export const fieldLabel = (f: string): string => FIELD_LABEL[f] ?? f

/** W5：标题与小字 ID */
export function changeRowTitle(
  it: Pick<ChangeItem, 'kind' | 'entity' | 'id' | 'parts' | 'fields'>,
  nameOf: (id: string) => string,
): { title: string; sub: string } {
  const c = it.parts[0]
  const name = c?.name || nameOf(it.id)
  if (it.entity !== 'module') {
    const fields = it.kind === 'changed' && it.fields?.length ? `：${it.fields.map(fieldLabel).join('、')}` : ''
    return { title: `${name}${fields}`, sub: it.id }
  }
  switch (it.kind) {
    case 'changed':
      return { title: `${name}：${(it.fields ?? []).map(fieldLabel).join('、')}`, sub: it.id }
    case 'renamed':
      return { title: name, sub: `${(c?.from ?? []).join('、')} → ${it.id}` }
    case 'moved':
      return { title: `${name} → ${c?.parent ? nameOf(c.parent) : '?'}`, sub: it.id }
    case 'merged':
      return { title: `${(c?.from ?? []).map(nameOf).join('、')} → ${name}`, sub: it.id }
    case 'split':
      return { title: `${name} → ${(c?.to ?? []).map(nameOf).join('、')}`, sub: it.id }
    case 'restratified':
      // X51：「模块名：原带 → 新带」（措辞里已有层名，去掉类别前缀；类别由芯片给）
      return { title: (c?.message ?? name).replace(/^换带 · /, ''), sub: it.id }
    default:
      return { title: name, sub: it.id }
  }
}

/** W4：展开看这一项的几步（第一条是主变更，其余是并进来的关系、接口与另一张上的改动） */
export const changeSteps = (it: Pick<ChangeItem, 'parts'>): string[] => it.parts.map(p => p.message)

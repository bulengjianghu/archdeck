/**
 * 身份卡的变更徽标（X40，ADR-0071）：本张相对当前版本的变更（新 / 改 / 合 / 拆 / 移），模块与关系同一个读法。
 * 读编辑分组已派生的对比（vsCurrent），不另算。
 */
import type { ChangeKind } from '@/model'
import type { DeskState } from '@/state/useDeskState'
import { CHANGE_BADGES } from '../../labels'

export function changeBadge(e: DeskState['edit'], entity: 'module' | 'relation', id: string): { kind: ChangeKind; text: string; title: string } | null {
  const c = (e.vsCurrent.value?.sheet?.changes ?? []).find(x => x.entity === entity && (x.id === id || (x.kind === 'split' && x.to?.includes(id))))
  return c && c.kind !== 'removed' ? { kind: c.kind, ...CHANGE_BADGES[c.kind] } : null
}

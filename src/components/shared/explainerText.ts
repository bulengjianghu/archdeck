/** 图解改动的文字（EX-7）：增 / 删 / 改，资料区与属性栏共用 */
import type { BasisChangeKind } from '@/state/useDeskState'

export const BASIS_CHANGE_TEXT: Record<BasisChangeKind, string> = { added: '增', removed: '删', changed: '改' }

/** EX-7：过期的一句话；没有记录依据时为「未记录依据」 */
export const staleText = (s: { recorded: unknown; changes: readonly unknown[] }) => (s.recorded ? `基于旧描述 · ${s.changes.length} 处改动` : '未记录依据')

/** GX-8（E-8，59 §4）：图解来历的来路——GIX 合入后检查自建的任务标「合入后自建」 */
export const ORIGIN_VIA_TEXT: Record<string, string> = { post_merge: '合入后自建' }

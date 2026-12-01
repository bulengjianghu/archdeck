/**
 * 认可前检查单已下沉到模型层 src/model/changes/checklist.ts（第二十八轮 AP-7）。旧位置只留转交（经模型入口），
 * 调用方改读模型层后删（L-UI）。用本地绑定转交，不用 `export … from`：呈现层只许依赖视图状态层，转交让它们的依赖仍落在这一层。
 */
import * as m from '@/model'

export type CheckKind = m.CheckKind
export type CheckItem = m.CheckItem
export type Checklist = m.Checklist
export type HandoffEntry = m.HandoffEntry
export type ChecklistInput = m.ChecklistInput
export type HandoffFate = m.HandoffFate

export const CHECK_KINDS = m.CHECK_KINDS
export const CHECK_KIND_LABELS = m.CHECK_KIND_LABELS
export const CHECK_REMINDERS = m.CHECK_REMINDERS
export const HANDOFF_FATE_LABELS = m.HANDOFF_FATE_LABELS
export const unassignedOf = m.unassignedOf
export const handoffKey = m.handoffKey
export const handoffFate = m.handoffFate
export const triageHandoffs = m.triageHandoffs
export const handoffOutcomeText = m.handoffOutcomeText
export const checklist = m.checklist
export const acceptGate = m.acceptGate
export const handoffEntries = m.handoffEntries

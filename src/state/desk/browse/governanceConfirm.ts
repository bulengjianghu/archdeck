/**
 * own / baseline 的认可（ADR-0098 决策 3、PO-8；规格 §10；高保真 H20）：人在界面上二次确认，显示等价命令。
 * 先预览（own：将登记的文件与当前指纹；baseline：拟写基线的计数与 token），确认时带 expect——文件在打开确认后又改过的，整次拒绝，
 * 页面写「文件在你打开确认后又改过，请重新查看再认可」并给「重新查看」。只在当前版本上（PO-20，议）。
 * 一次只开一个确认（对话框是界面的一个值，这里只持有它的数据与动作）。
 */
import { computed, shallowRef } from 'vue'
import type { BaselinePreview, ModelWriter, OwnPreview, WriteOutcome } from '../ports'

export type ConfirmKind = 'own' | 'baseline'

export interface ConfirmState {
  kind: ConfirmKind
  /** own：要登记的文件（相对项目描述目录）；空 = 全部人拥有的文件 */
  files: string[]
  preview: OwnPreview | BaselinePreview | null
  loading: boolean
  error: string | null
  /** 确认后的结果（成功或没执行的原因）；fingerprint = 打开确认后文件又改过 */
  result: { ok: true; text: string } | { ok: false; text: string; stale: boolean } | null
  busy: boolean
}

/** PO-21（议）：等价命令——人在终端自己跑也是这一条（own 只列要登记的文件） */
export function equivalentCommand(kind: ConfirmKind, files: readonly string[]): string {
  return kind === 'baseline' ? 'npm run arch -- baseline' : `npm run arch -- own${files.length ? ` --files ${files.join(' ')}` : ''}`
}

/** PO-8：own 的 expect——预览时每个文件的指纹，预览时已删的为 null */
export function ownExpect(p: OwnPreview): Record<string, string | null> {
  return Object.fromEntries(p.files.map(f => [f.path, f.sha1]))
}

const isFingerprint = (r: WriteOutcome) => !r.ok && !!r.rejected?.some(x => x.code === 'fingerprint')

export function createGovernanceConfirm(i: { writer: ModelWriter; enabled: boolean }) {
  const state = shallowRef<ConfirmState | null>(null)
  const set = (patch: Partial<ConfirmState>) => state.value && (state.value = { ...state.value, ...patch })

  async function load(): Promise<void> {
    const s = state.value
    if (!s) return
    set({ loading: true, error: null, preview: null })
    const r = s.kind === 'own' ? await i.writer.ownPreview({ files: s.files }) : await i.writer.baselinePreview()
    if (state.value !== null && state.value.kind === s.kind) set(r.ok ? { loading: false, preview: r.preview } : { loading: false, error: r.error })
  }

  async function open(kind: ConfirmKind, files: readonly string[] = []): Promise<void> {
    if (!i.enabled) return
    state.value = { kind, files: [...files], preview: null, loading: true, error: null, result: null, busy: false }
    await load()
  }

  async function confirm(reason: string): Promise<WriteOutcome | null> {
    const s = state.value
    if (!s?.preview || s.busy) return null
    set({ busy: true })
    const why = reason.trim() || undefined
    const r =
      s.kind === 'own'
        ? await i.writer.own({
            files: (s.preview as OwnPreview).files.map(f => f.path),
            expect: ownExpect(s.preview as OwnPreview),
            ...(why ? { reason: why } : {}),
          })
        : await i.writer.baseline({ expect: { token: (s.preview as BaselinePreview).token }, ...(why ? { reason: why } : {}) })
    set({
      busy: false,
      result: r.ok
        ? { ok: true, text: r.note ?? (s.kind === 'own' ? '已登记' : '已写新基线') }
        : { ok: false, stale: isFingerprint(r), text: isFingerprint(r) ? '文件在你打开确认后又改过，请重新查看再认可' : r.error },
    })
    return r
  }

  return {
    enabled: i.enabled,
    state,
    open,
    /** 「重新查看」：重新取预览、清掉结果 */
    reload: () => (set({ result: null }), load()),
    confirm,
    close: () => (state.value = null),
    command: computed(() => (state.value ? equivalentCommand(state.value.kind, state.value.files) : '')),
  }
}

export type GovernanceConfirmGroup = ReturnType<typeof createGovernanceConfirm>

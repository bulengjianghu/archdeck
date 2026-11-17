/**
 * 提前生效（X50，第二十五轮 R2.4，ADR-0074）的会话一面：任务单「人来做」一组的「提前生效」与「撤回提前生效」。
 * 人点了才写：preview 列将写的每一处与生效中的记录；apply / revert 经写入端口落到人拥有的意图文件（写端点登记指纹、ledger 记 early），写后重新加载。
 * 只在已认可的设计上有；重复点是空操作（写端点按文件原文判，幂等）。
 */
import { shallowRef } from 'vue'
import type { EarlyAction, EarlyState, ModelWriter } from '../../ports'

export interface EarlyInputs {
  design: string | null
  writer: ModelWriter
  reload: () => Promise<void>
}

export function createEarly(i: EarlyInputs) {
  const state = shallowRef<EarlyState | null>(null)
  const error = shallowRef<string | null>(null)
  const busy = shallowRef(false)
  /** 写入来源不支持（只看描述的测试）时没有这个动作 */
  const available = !!i.writer.early

  async function run(action: EarlyAction): Promise<{ ok: boolean; reason?: string }> {
    if (!i.design || !i.writer.early) return { ok: false, reason: '只在已认可的设计上能提前生效' }
    busy.value = true
    const r = await i.writer.early({ design: i.design, action })
    busy.value = false
    if (!r.ok) {
      error.value = r.error
      return { ok: false, reason: r.error }
    }
    error.value = null
    state.value = r.state
    if (action !== 'preview' && r.state.done && !r.state.done.noop) await i.reload()
    return { ok: true }
  }

  return {
    available,
    state,
    error,
    busy,
    /** 将写的每一处与生效中的记录 */
    refresh: () => run('preview'),
    /** 人点「提前生效」：写意图文件并登记 */
    apply: () => run('apply'),
    /** 人点「撤回提前生效」：按记录还原 */
    revert: () => run('revert'),
  }
}

export type EarlyGroup = ReturnType<typeof createEarly>

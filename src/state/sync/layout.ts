/**
 * 布局同步：层次视图、行（tiers，C1）或列数变化 → 调用 layoutView（异步）→ 回填定位结果；依赖线（C2）在排好的节点上另行走线，
 * 不进布局（ADR-0081：依赖线变化不重排节点，只重走依赖线）。
 * 用序号丢弃过期结果：快速切换层次时，只有最后一次的结果会被采用。
 * pending：有布局请求还没回填（画布首次适应要等它为假，WS-3）。
 * L52（第二十三轮 R8，ADR-0067）：画布如实反映状态，不留旧层——
 *   布局抛错或超时（timeoutMs，缺省 20 秒）→ 清掉旧层（positioned = null），failure 写原因，画布给错误与「重试」（retry 重新布局当前视图）；
 *   超过 slowMs（缺省约 1 秒）还没回填 → slow 为真，同样清掉旧层，画布写「正在排布…」；回填或失败后 slow 归假。
 */
import { ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import type { LevelView } from '@/model'
import { layoutView, withOverlay, type LayoutOptions, type LayoutTiers, type OverlayLinks, type PositionedView } from '@/layout/layout'

export interface LayoutTiming {
  /** 超过这么久还没回填即显示「正在排布…」并清掉旧层（ms） */
  slowMs?: number
  /** 超过这么久还没回填即按失败处理（ms） */
  timeoutMs?: number
}

export const LAYOUT_SLOW_MS = 1000
export const LAYOUT_TIMEOUT_MS = 20_000

export interface LayoutSync {
  positioned: ShallowRef<PositionedView | null>
  pending: Readonly<Ref<boolean>>
  /** 布局等得久（L52） */
  slow: Readonly<Ref<boolean>>
  /** 最近一次布局失败的原因；成功或重新开始布局时清空（L52） */
  failure: Readonly<Ref<string | null>>
  /** 重新布局当前视图（L52「重试」） */
  retry: () => void
}

/**
 * opts：布局的外部输入（按画布宽度得出的每行个数，O7）；tiers：没声明分层的层按依赖深度分行（C1）；变化时重新布局。
 * overlay：本层另行走线的依赖线（C2）——只在排好的节点上走线（过渡：并进 positioned 的 edges / coreEdges，第二波 G 移到画布场景）。
 */
export function createLayoutSync(
  view: Readonly<Ref<LevelView | null>>,
  layout: (v: LevelView, opts?: LayoutOptions, tiers?: LayoutTiers | null) => Promise<PositionedView> = layoutView,
  opts: Readonly<Ref<LayoutOptions>> = ref({}),
  tiers: Readonly<Ref<LayoutTiers | null>> = ref(null),
  timing: LayoutTiming = {},
  overlay: Readonly<Ref<OverlayLinks | null>> = ref(null),
): LayoutSync {
  const slowMs = timing.slowMs ?? LAYOUT_SLOW_MS
  const timeoutMs = timing.timeoutMs ?? LAYOUT_TIMEOUT_MS
  const positioned = shallowRef<PositionedView | null>(null)
  /** 布局结果（不含依赖线）：依赖线变化时在它上面重走 */
  let laid: PositionedView | null = null
  const pending = ref(false)
  const slow = ref(false)
  const failure = ref<string | null>(null)
  let seq = 0
  let slowTimer: ReturnType<typeof setTimeout> | undefined
  let failTimer: ReturnType<typeof setTimeout> | undefined
  const clearTimers = () => {
    clearTimeout(slowTimer)
    clearTimeout(failTimer)
  }
  const fail = (mine: number, reason: string) => {
    if (mine !== seq) return
    seq++ // 失败之后迟到的结果不再采用
    clearTimers()
    positioned.value = null
    pending.value = false
    slow.value = false
    failure.value = reason
  }

  async function run() {
    const mine = ++seq
    clearTimers()
    const v = view.value
    failure.value = null
    slow.value = false
    if (!v) {
      laid = null
      positioned.value = null
      pending.value = false
      return
    }
    pending.value = true
    slowTimer = setTimeout(() => {
      if (mine !== seq) return
      slow.value = true
      positioned.value = null
    }, slowMs)
    failTimer = setTimeout(() => fail(mine, `排布超时（超过 ${Math.round(timeoutMs / 1000)} 秒没有结果）`), timeoutMs)
    let result: PositionedView
    try {
      result = await layout(v, opts.value, tiers.value)
    } catch (e) {
      fail(mine, e instanceof Error ? e.message || e.name : String(e))
      return
    }
    if (mine !== seq) return
    clearTimers()
    laid = result
    positioned.value = withOverlay(result, overlay.value)
    pending.value = false
    slow.value = false
  }

  watch([view, opts, tiers], () => void run())
  // C2：依赖线只重走线、不重排节点（同一份节点布局）
  watch(overlay, o => {
    if (laid && laid.view === view.value && !pending.value) positioned.value = withOverlay(laid, o)
  })
  return { positioned, pending, slow, failure, retry: () => void run() }
}

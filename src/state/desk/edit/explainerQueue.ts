/**
 * 批量生成图解（EX-21，R6，ADR-0079）：认可前检查单「没有图解的新模块」的「生成」与「为全部生成」。
 * 逐个排队成对话的一轮——上一轮说完（对话空闲）才发下一个，每一轮锚到要生成的那个模块（对话自己的排队 DL-12 只排文字、锚点按发出时，不够用）；
 * 可停：还没发的全部标「已停」，正在跑的是本队列发的那一轮就一并停下。队列是一个值，只经这里的函数改变；呈现层只读 items、只发意图。
 * 一轮说完即算「做完」——图解块的判别与写盘归设计图解分组（DL-81），写成后检查单那一条自然消失。
 */
import { shallowRef, watch } from 'vue'

export type ExplainerJobStatus = 'queued' | 'running' | 'done' | 'stopped'

export interface ExplainerJob {
  target: string
  status: ExplainerJobStatus
  /** 发出后对话那一轮的编号 */
  turn?: string
}

export interface ExplainerQueuePorts {
  /** 对话里正在跑的那一轮（空闲为 null） */
  running: () => string | null
  /** 为一个模块发出「生成图解」的一轮（打开对话、锚点改到它、发出 DL-83 的那句话） */
  generate: (target: string) => void
  /** 停下正在跑的一轮 */
  stop: () => void
}

/** 纯转移：加入队列（已在队列里、正在跑的不重复加；做完 / 已停的重新排队） */
export function enqueueJobs(jobs: readonly ExplainerJob[], targets: readonly string[]): ExplainerJob[] {
  const live = new Set(jobs.filter(j => j.status === 'queued' || j.status === 'running').map(j => j.target))
  const kept = jobs.filter(j => !(targets.includes(j.target) && !live.has(j.target)))
  const added = [...new Set(targets)].filter(t => !live.has(t)).map(target => ({ target, status: 'queued' as const }))
  return [...kept, ...added]
}

/** 纯转移：停下——还没发的标「已停」；正在跑的也标「已停」 */
export const stopJobs = (jobs: readonly ExplainerJob[]): ExplainerJob[] =>
  jobs.map(j => (j.status === 'queued' || j.status === 'running' ? { ...j, status: 'stopped' } : j))

/** 纯转移：一轮说完——正在跑的那一个记「做完」 */
export const finishJob = (jobs: readonly ExplainerJob[], turn: string): ExplainerJob[] =>
  jobs.map(j => (j.status === 'running' && j.turn === turn ? { ...j, status: 'done' } : j))

export function createExplainerQueue(ports: ExplainerQueuePorts) {
  const jobs = shallowRef<ExplainerJob[]>([])
  /** 对话空闲且没有本队列正在跑的：发下一个 */
  function pump() {
    if (jobs.value.some(j => j.status === 'running') || ports.running() !== null) return
    const next = jobs.value.find(j => j.status === 'queued')
    if (!next) return
    ports.generate(next.target)
    const turn = ports.running()
    jobs.value = jobs.value.map(j => (j === next ? { ...j, status: turn ? 'running' : 'done', ...(turn ? { turn } : {}) } : j))
    // 发不出去（对话没有接上）：记做完、接着下一个，不卡住
    if (!turn) pump()
  }
  // 同步看对话的运行轮次（一轮可能在同一拍里开始又说完）；下一个延到对话这次派发做完之后再发，不在它的派发里重入
  watch(
    () => ports.running(),
    (now, before) => {
      if (before && before !== now) jobs.value = finishJob(jobs.value, before)
      if (!now) void Promise.resolve().then(pump)
    },
    { flush: 'sync' },
  )
  return {
    jobs,
    /** 「生成」/「为全部生成」：排进队列，空闲就发 */
    enqueue(targets: readonly string[]) {
      jobs.value = enqueueJobs(jobs.value, targets)
      pump()
    },
    /** 「停」：没发的不再发；正在跑的是本队列发的一轮就停下 */
    stop() {
      const mine = jobs.value.find(j => j.status === 'running')
      jobs.value = stopJobs(jobs.value)
      if (mine?.turn && ports.running() === mine.turn) ports.stop()
    },
    /** 有没有还在排或在跑的 */
    busy: () => jobs.value.some(j => j.status === 'queued' || j.status === 'running'),
    statusOf: (target: string): ExplainerJobStatus | null => [...jobs.value].reverse().find(j => j.target === target)?.status ?? null,
  }
}
export type ExplainerQueue = ReturnType<typeof createExplainerQueue>

/**
 * 路由同步：地址始终是视图状态的投影（N6、N10）。
 * - 状态 → 地址：write(history) 把 encodeView 的结果按 push / replace 写入；
 * - 地址 → 状态：后退、前进、改地址 → onRestore(query)。
 *
 * 路由导航是异步的：自己发起的导航完成前，路由变化一律视为回声、不回写状态，
 * 否则双击（两次选中 + 一次下钻）时旧地址会覆盖新层次。离开本项目或本版本的路由时也不回写。
 */
import { watch, type WatchStopHandle } from 'vue'
import type { LocationQuery, Router } from 'vue-router'
import { isCommitVersion, isIntentVersion, type VersionRef } from '@/model'
import { TASK_QUERY_KEYS, sameQuery, type Query } from '../transition'

export interface RouterSyncOptions {
  /** 所属项目；给出时只响应该项目路由（/p/<project>）上的变化 */
  project?: string
  /** 所属版本；缺省为当前版本。只响应同一版本路由上的变化 */
  version?: VersionRef
  /** TV-1：任务视角的任务号（/p/<项目>/t/<任务号>）；只响应同一任务路由上的变化 */
  task?: string
  /** TV-1：写地址时原样带上的查询参数（任务视角的 head、base…）——encodeView 只管视图状态，整体替换会冲掉它们 */
  preserve?: Readonly<Record<string, string>>
}

export interface RouterSync {
  /** 当前地址的查询参数 */
  query(): Query
  /** 把状态写进地址；与当前地址相同时不导航 */
  write(next: Query, history: 'push' | 'replace'): void
  stop(): void
}

export function toQuery(q: LocationQuery): Query {
  const out: Query = {}
  for (const [k, v] of Object.entries(q)) if (typeof v === 'string') out[k] = v
  return out
}

export function createRouterSync(router: Router, options: RouterSyncOptions, onRestore: (query: Query) => void): RouterSync {
  let internalNav = 0
  /** 最近一次发出、还没走完的导航的目标 */
  let pending: Query | null = null

  const onOwnRoute = () => {
    const params = router.currentRoute.value.params
    if (options.project !== undefined && params.project !== options.project) return false
    const v = options.version
    const same = (key: string, want?: string) => (params[key] ?? undefined) === want
    if (!same('task', options.task)) return false
    // TV-11（联调 48 A-2）：同一任务路由上任务参数变了（如改了 sketchFile）是另一个任务视角——由 App 按参数重建视图，这里不回写旧参数
    if (options.task !== undefined) {
      const q = toQuery(router.currentRoute.value.query)
      if (TASK_QUERY_KEYS.some(k => (q[k] ?? undefined) !== (options.preserve?.[k] ?? undefined))) return false
    }
    if (isCommitVersion(v)) return same('commit', v.commit) && same('base', v.base)
    if (isIntentVersion(v)) return same('intent', v.intent)
    return same('design', v?.design) && same('revision', v?.revision) && same('commit', undefined) && same('intent', undefined)
  }

  const stop: WatchStopHandle = watch(
    () => router.currentRoute.value.query,
    q => {
      if (internalNav > 0 || !onOwnRoute()) return
      onRestore(toQuery(q))
    },
  )

  return {
    query: () => toQuery(router.currentRoute.value.query),
    write(state, history) {
      const next: Query = { ...options.preserve, ...state }
      // AP-39（T6 N3）：还有没走完的导航时比对它的目标，不比对旧地址——否则与旧地址相同的这一次被跳过，没走完的那次（中间状态）反倒成了最终地址（深链的 level / sel 丢失）
      if (sameQuery(pending ?? toQuery(router.currentRoute.value.query), next)) return
      internalNav++
      pending = next
      const query = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as Record<string, string>
      void (history === 'push' ? router.push({ query }) : router.replace({ query })).finally(() => {
        if (--internalNav === 0) pending = null
      })
    },
    stop,
  }
}

/**
 * R3（SK-26，C22）冷启动：直接打开项目链接（如 `#/p/h5p-arch-desk`）时，首次编译慢、懒加载的项目视图可能没接上，路由停在项目列表。
 * 项目列表的数据到达后（或懒加载失败时）按地址栏重新解析一次：地址栏的 hash 指向项目路由、而当前路由不是它时，给出要去的路径；否则 null。
 */
export function coldStartTarget(hash: string, current: string): string | null {
  const path = hash.replace(/^#/, '')
  if (!path.startsWith('/p/')) return null
  return path === current ? null : path
}

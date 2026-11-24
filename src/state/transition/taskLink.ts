/**
 * 任务视角的深链（TV-1、TV-2，契约 X5）：`/p/<项目>/t/<任务号>?head=&base=&m=&sel=&v=&sketch=&from=gix&back=` 的解析与保留。
 * `sel`、`v` 与架构台地址同一套（交给 restore）；其余是任务视角自己的参数——进项目视图时读出、存进独立状态（不进视图状态），
 * 路由同步写地址时原样带上，不被 encodeView 的整体替换冲掉。
 *
 * | 参数         | 含义 |
 * |--------------|------|
 * | `head`       | 实际：MR 头提交（被描述项目的仓库），必填 |
 * | `base`       | 对比起点；尽量给，没给时用 head 的父提交（`<head>^`，44 号裁决、契约 X5） |
 * | `m`          | 涉及模块，逗号分隔；打开即定位到公共父层 |
 * | `sketch`     | 约定：GIX 草图引用 `<任务号>/plan/<版本>`（经 X7 取，GIX 侧未接通） |
 * | `sketchFile` | 约定：工作区根目录下的草图文件路径（X7 接通前的过渡，TV-9） |
 * | `sketchYaml` | 约定：内联的草图原文（同上） |
 * | `from`       | 来源标记，`gix` 时信息条写「从 GIX 任务进来」 |
 * | `back`       | 回到放行门的地址（http / https），信息条「回到放行门 ↗」 |
 */
import type { Query } from './types'

/** `gix` 的 `fallback`：同时带了 `sketchYaml` 时，`sketch` 取不到（X7 没接通）就退回用它（TV-9，F-1 裁 (a)） */
export type TaskSketchRef = { kind: 'gix'; ref: string; fallback?: string } | { kind: 'file'; path: string } | { kind: 'inline'; yaml: string }

export interface TaskLink {
  /** GIX 任务号 `项目#iid` */
  task: string
  head: string
  base: string
  /** 深链没带 base、按 head 的父提交（`<head>^`）比的（X5「尽量给」） */
  baseFromHead: boolean
  /** 涉及模块（不存在的由 taskLanding 丢弃） */
  modules: string[]
  sketch: TaskSketchRef | null
  fromGix: boolean
  /** 回到放行门的地址；没给或不是 http(s) 时为 null */
  back: string | null
}

/** 任务视角自己的查询参数（sel、v 归视图状态） */
export const TASK_QUERY_KEYS = ['head', 'base', 'm', 'sketch', 'sketchFile', 'sketchYaml', 'from', 'back'] as const

/** 提交引用：提交号、分支、标签、origin/main、HEAD~1…；不许以 - 开头（不会被 git 当成选项） */
const REF_RE = /^[A-Za-z0-9_.][A-Za-z0-9_./~^@{}-]{0,199}$/

export const isRef = (s: string | undefined): s is string => !!s && REF_RE.test(s) && !s.includes('..')

function httpUrl(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/**
 * TV-1：解析深链。任务号来自路径（已解码）；head 缺或不是提交引用、base 给了却不是提交引用时为 null（项目视图照常打开当前版本）；
 * base 没给时用 head 的父提交 `<head>^`（X5「尽量给」，44 号裁决），由开发服务器解析成提交号。
 * 草图三种来源按 sketch → sketchFile → sketchYaml 取第一个；sketch 带着 sketchYaml 作退路（X7 接通前 GIX 两个都拼，F-1）
 */
export function parseTaskLink(task: string | undefined, raw: Readonly<Record<string, unknown>>): TaskLink | null {
  const query = strings(raw)
  if (!task || !isRef(query.head)) return null
  const baseFromHead = query.base === undefined || query.base === ''
  const base = baseFromHead ? `${query.head}^` : query.base!
  if (!isRef(base)) return null
  // TV-9：sketch → sketchFile → sketchYaml 取第一个；X7 接通前 GIX 在 `sketch` 之外另拼 `sketchYaml`，`sketch` 取不到时退回用它（F-1 裁 (a)，契约 X5）
  const sketch: TaskSketchRef | null = query.sketch
    ? { kind: 'gix', ref: query.sketch, ...(query.sketchYaml ? { fallback: query.sketchYaml } : {}) }
    : query.sketchFile
      ? { kind: 'file', path: query.sketchFile }
      : query.sketchYaml
        ? { kind: 'inline', yaml: query.sketchYaml }
        : null
  return {
    task,
    head: query.head,
    base,
    baseFromHead,
    modules: (query.m ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
    sketch,
    fromGix: query.from === 'gix',
    back: httpUrl(query.back),
  }
}

/** TV-1：地址里要保留的任务参数（原样取自进来时的查询参数，只留任务视角自己的键） */
export function taskQuery(raw: Readonly<Record<string, unknown>>): Record<string, string> {
  const query = strings(raw)
  const out: Record<string, string> = {}
  for (const k of TASK_QUERY_KEYS) if (query[k] !== undefined) out[k] = query[k]!
  return out
}

/** 路由的查询参数（值可能是数组或 null）只留字符串值 */
function strings(raw: Readonly<Record<string, unknown>>): Query {
  const out: Query = {}
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v
  return out
}

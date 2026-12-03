/**
 * 按 HTTP 端点取被描述项目的源码（开发态由 ModelSource 插件提供，docs/architecture/source.md §2.1），注入给 DeskState 的源码同步。
 * 与 fetchModel 一样由项目视图创建：外界的地址只在呈现层出现。取不到清单时为 error（附原因）。
 */
import type { EvidenceDoc, ExportedSymbol, FactsPayload, SourceFile, SourceHistory, SourcePayload } from '@/model'
import type { TaskFetcher } from '@/state/useDeskState'
import type { BaselinePreview, DecisionRecord, ModelWriter, OwnPreview, SourceFetcher, WriteOutcome } from '@/state/useDeskState'

export function httpSourceFetcher(project: string, base = '', at?: string): SourceFetcher {
  const enc = encodeURIComponent
  // TV-1：任务视角读 head 提交上的检出——每个源码端点都带 at=<提交>
  const withAt = (url: string) => (at ? `${url}${url.includes('?') ? '&' : '?'}at=${enc(at)}` : url)
  const get = async <T>(url: string): Promise<T | null> => {
    const res = await fetch(`${base}${withAt(url)}`, { cache: 'no-store' })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json() as Promise<T>
  }
  // 静态 demo（vite build --mode demo，scripts/build-demo.ts 预渲染）：逐文件端点没有 query 参数，改为路径段 URL
  const demo = import.meta.env.MODE === 'demo'
  const perFile = (rel: string, dev: string, dir: 'files' | 'exports') =>
    demo ? `source/${enc(project)}/${dir}/${rel.split('/').map(encodeURIComponent).join('/')}.json` : `source/${enc(project)}/${dev}=${enc(rel)}`
  return {
    tree: async () => (await get<SourcePayload>(`source/${enc(project)}.json`)) ?? { status: 'error', reason: `开发服务器没有项目 ${project} 的源码端点` },
    file: path => get<SourceFile>(perFile(path, 'file.json?path', 'files')),
    exports: path => get<ExportedSymbol[]>(perFile(path, 'exports.json?path', 'exports')),
    facts: () => get<FactsPayload>(`source/${enc(project)}/facts.json`),
    history: () => get<SourceHistory>(`source/${enc(project)}/history.json`),
    commit: hash =>
      get<{ hash: string; message: string }>(demo ? `source/${enc(project)}/commit/${enc(hash)}.json` : `source/${enc(project)}/commit.json?hash=${enc(hash)}`),
  }
}

/** 撤掉的写入：入口已撤、没有页面端点（ADR-0098 决策 3、PO-3）；万一有调用一律拒绝，不发请求 */
const RETIRED = '界面不再做这项写入：由智能体经 CLI / MCP 执行（带你的原话）'
const retired = async (): Promise<{ ok: false; error: string }> => ({ ok: false, error: RETIRED })

/** 规格 §3 的写入结果（页面端点返回的形状） */
interface WriteResultBody {
  outcome?: 'applied' | 'partial' | 'rejected'
  summary?: string
  rejected?: { op: number; kind: string; code: string; message: string; target?: string }[]
  saved?: { files?: { path: string; sha1: string }[] }
  decision?: { id: string }
  error?: string
  /** 旧形状（追加写入）：落盘的文件 */
  file?: string
}

/** 把页面端点的返回读成页面一侧的结果：applied 才算落了；partial / rejected 带被拒的各项（页面的认可写入都是单项，partial 不会出现，按没落处理） */
export function readWriteResult(status: number, out: WriteResultBody): WriteOutcome {
  if (out.outcome) {
    const decision = out.decision?.id
    if (out.outcome === 'applied')
      return { ok: true, file: out.saved?.files?.[0]?.path ?? '', ...(out.summary ? { note: out.summary } : {}), ...(decision ? { decision } : {}) }
    const why = out.rejected?.map(r => r.message).join('；')
    return { ok: false, error: why || out.summary || '没写成', ...(out.rejected ? { rejected: out.rejected as never } : {}), ...(decision ? { decision } : {}) }
  }
  if (status >= 200 && status < 300 && out.file) return { ok: true, file: out.file }
  return { ok: false, error: out.error ?? `HTTP ${status}` }
}

/** 描述写入（第二十八轮，规格 §10）：页面只写认可类——POST /write/<项目>/…，返回 §3 的写入结果；其余写入撤掉 */
export function httpModelWriter(project: string, base = ''): ModelWriter {
  const enc = encodeURIComponent
  const post = async (kind: string, body: unknown): Promise<WriteOutcome> => {
    try {
      const res = await fetch(`${base}write/${enc(project)}/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return readWriteResult(res.status, (await res.json().catch(() => ({}))) as WriteResultBody)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  const get = async <T>(url: string): Promise<{ ok: true; body: T } | { ok: false; error: string }> => {
    try {
      const res = await fetch(`${base}${url}`, { cache: 'no-store' })
      const body = (await res.json().catch(() => ({}))) as T & { error?: string }
      return res.ok ? { ok: true, body } : { ok: false, error: body.error ?? `HTTP ${res.status}` }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  return {
    allow: b => post('allow', b),
    ignore: b => post('ignore', b),
    reviewed: b => post('reviewed', b),
    accept: b => post('accept', b),
    waive: ({ design, ...b }) => post(`designs/${enc(design)}/waive`, b),
    designStatus: ({ design, ...b }) => (b.action === 'accept' ? post(`designs/${enc(design)}/status`, b) : retired()),
    ownPreview: async ({ files }) => {
      const r = await get<OwnPreview>(`source/${enc(project)}/own-preview.json${files?.length ? `?files=${enc(files.join(','))}` : ''}`)
      return r.ok ? { ok: true, preview: r.body } : r
    },
    own: b => post('own', b),
    baselinePreview: async () => {
      const r = await get<BaselinePreview>(`source/${enc(project)}/baseline-preview.json`)
      return r.ok ? { ok: true, preview: r.body } : r
    },
    baseline: b => post('baseline', b),
    decisions: async ({ design }) => {
      const r = await get<{ records?: DecisionRecord[]; warnings?: string[] }>(`source/${enc(project)}/decisions.json${design ? `?design=${enc(design)}` : ''}`)
      return r.ok ? { ok: true, records: r.body.records ?? [], warnings: r.body.warnings ?? [] } : r
    },
    // IA-20（C4）：依据——与 `arch evidence` 同一个出口；错误体是 agent-interface §3 的 error
    evidence: async ({ anchor }) => {
      const r = await get<EvidenceDoc>(`source/${enc(project)}/evidence.json?anchor=${enc(anchor)}`)
      return r.ok ? { ok: true, doc: r.body } : r
    },
    // 撤掉的写入（PO-3）
    feedback: retired,
    role: retired,
    archive: retired,
    archivePreview: retired,
    early: retired,
    saveSketch: retired,
    saveDesignSketches: retired,
    saveNote: retired,
    editRecord: retired,
    setGoal: retired,
    saveExplainer: retired,
    createDesign: retired,
  }
}

/** TV-1、TV-4、TV-9：任务视角的取数——base..head 的源码载荷、约定草图（文件路径或 GIX 引用）；出错时带服务端的原因 */
export function httpTaskFetcher(project: string, base = ''): TaskFetcher {
  const enc = encodeURIComponent
  const get = async <T>(url: string): Promise<T> => {
    const res = await fetch(`${base}${url}`, { cache: 'no-store' })
    const body = (await res.json().catch(() => ({}))) as T & { error?: string }
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
    return body
  }
  return {
    // 载荷类型取自视图状态层的端口（呈现层对模型层只依赖契约，U10）
    source: ({ base: b, head }) => get<Awaited<ReturnType<TaskFetcher['source']>>>(`source/${enc(project)}/task.json?base=${enc(b)}&head=${enc(head)}`),
    sketch: async ref =>
      (await get<{ yaml: string }>(`task/${enc(project)}/sketch.json?${ref.kind === 'file' ? `path=${enc(ref.path)}` : `ref=${enc(ref.ref)}`}`)).yaml,
  }
}

/**
 * 按 HTTP 端点取被描述项目的源码（开发态由 ModelSource 插件提供，docs/architecture/source.md §2.1），注入给 DeskState 的源码同步。
 * 与 fetchModel 一样由项目视图创建：外界的地址只在呈现层出现。取不到清单时为 error（附原因）。
 */
import type { ExportedSymbol, FactsPayload, SourceFile, SourceHistory, SourcePayload } from '@/model'
import type { TaskFetcher } from '@/state/useDeskState'
import type { ArchivePreview, DesignSaveOutcome, EarlyState, ModelWriter, SketchSaveOutcome, SourceFetcher, WriteOutcome } from '@/state/useDeskState'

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
  return {
    tree: async () => (await get<SourcePayload>(`source/${enc(project)}.json`)) ?? { status: 'error', reason: `开发服务器没有项目 ${project} 的源码端点` },
    file: path => get<SourceFile>(`source/${enc(project)}/file.json?path=${enc(path)}`),
    exports: path => get<ExportedSymbol[]>(`source/${enc(project)}/exports.json?path=${enc(path)}`),
    facts: () => get<FactsPayload>(`source/${enc(project)}/facts.json`),
    history: () => get<SourceHistory>(`source/${enc(project)}/history.json`),
    commit: hash => get<{ hash: string; message: string }>(`source/${enc(project)}/commit.json?hash=${enc(hash)}`),
  }
}

/** 描述写入（B1–B5）：POST /write/<项目>/<种类>，开发服务器只追加人拥有的文件 */
export function httpModelWriter(project: string, base = ''): ModelWriter {
  const post = async (kind: string, body: unknown): Promise<WriteOutcome> => {
    try {
      const res = await fetch(`${base}write/${encodeURIComponent(project)}/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const out = (await res.json()) as {
        file?: string
        error?: string
        outcome?: string
        reviewed?: { count: number; file: string }
        promoted?: string
        explainers?: { copied: string[]; kept: string[]; skipped: string[] }
      }
      if (!res.ok || !out.file) return { ok: false, error: out.error ?? `HTTP ${res.status}` }
      // X3：归档 / 晋升的结果说明
      const note =
        out.outcome === 'promote'
          ? `已晋升：草图替换了 ${out.promoted}`
          : out.outcome === 'archive'
            ? `已归档：${out.reviewed?.count ?? 0} 条确认记录写入 ${out.reviewed?.file ?? 'reviewed.yaml'}`
            : undefined
      // EX-16：归档时图解的去向
      const e = out.outcome ? out.explainers : undefined
      const ex = e
        ? `图解：${[
            e.copied.length ? `复制 ${e.copied.length} 份到当前版本作初稿` : '',
            e.kept.length ? `当前版本已有、未覆盖 ${e.kept.join('、')}` : '',
            e.skipped.length ? `模块不在当前版本、未复制 ${e.skipped.join('、')}` : '',
          ]
            .filter(Boolean)
            .join('；')}`
        : ''
      const full = [note, ex].filter(Boolean).join('；')
      return { ok: true, file: out.file, ...(full ? { note: full } : {}) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  /** B6：草图整份写回——409 为文件已在外部改动（X7i），422 带服务端校验的问题（X7f） */
  const saveSketch: ModelWriter['saveSketch'] = async body => {
    const kind = body.target.kind === 'design' ? `designs/${encodeURIComponent(body.target.design)}/sketch` : 'sketch'
    try {
      const res = await fetch(`${base}write/${encodeURIComponent(project)}/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const out = (await res.json()) as {
        file?: string
        hash?: string
        error?: string
        issues?: NonNullable<Extract<SketchSaveOutcome, { ok: false }>['issues']>
      }
      if (res.ok && out.file && out.hash) return { ok: true, file: out.file, hash: out.hash }
      return {
        ok: false,
        error: out.error ?? `HTTP ${res.status}`,
        ...(res.status === 409 ? { conflict: true as const } : {}),
        ...(out.issues ? { issues: out.issues } : {}),
      }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  /** X20：按设计写回——POST /write/<项目>/designs/<设计>/sketches；409 为某个文件已在外部改动，422 带服务端校验的问题 */
  const saveDesignSketches: ModelWriter['saveDesignSketches'] = async ({ design, ...body }) => {
    try {
      const res = await fetch(`${base}write/${encodeURIComponent(project)}/designs/${encodeURIComponent(design)}/sketches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const out = (await res.json()) as Partial<Extract<DesignSaveOutcome, { ok: true }>> & {
        error?: string
        issues?: NonNullable<Extract<DesignSaveOutcome, { ok: false }>['issues']>
      }
      if (res.ok && out.files) return { ok: true, files: out.files, removed: out.removed ?? [], dropped: out.dropped ?? [] }
      return {
        ok: false,
        error: out.error ?? `HTTP ${res.status}`,
        ...(res.status === 409 ? { conflict: true as const } : {}),
        ...(out.issues ? { issues: out.issues } : {}),
      }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  return {
    saveSketch,
    saveDesignSketches,
    saveExplainer: async ({ design, ...body }) => {
      const r = await post(`designs/${encodeURIComponent(design)}/explainers`, body)
      return r.ok ? { ok: true, file: r.file } : r
    },
    saveNote: async ({ design, ...body }) => {
      const r = await post(`designs/${encodeURIComponent(design)}/notes`, body)
      return r.ok ? { ok: true, file: r.file } : r
    },
    editRecord: async ({ design, ...body }) => {
      try {
        const res = await fetch(`${base}write/${encodeURIComponent(project)}/designs/${encodeURIComponent(design)}/record`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const out = (await res.json()) as { text?: string; error?: string }
        return res.ok && typeof out.text === 'string' ? { ok: true, text: out.text } : { ok: false, error: out.error ?? `HTTP ${res.status}` }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    },
    setGoal: ({ design, goal }) => post(`designs/${encodeURIComponent(design)}/goal`, { goal }),
    createDesign: b => post('designs', b),
    feedback: b => post('feedback', b),
    allow: b => post('allow', b),
    ignore: b => post('ignore', b),
    reviewed: b => post('reviewed', b),
    accept: b => post('accept', b),
    role: b => post('role', b),
    archive: b => post('archive', b),
    archivePreview: async ({ design }) => {
      try {
        const res = await fetch(`${base}write/${encodeURIComponent(project)}/archive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ design, preview: true }),
        })
        const out = (await res.json()) as { preview?: ArchivePreview; error?: string }
        return res.ok && out.preview ? { ok: true, preview: out.preview } : { ok: false, error: out.error ?? `HTTP ${res.status}` }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    },
    designStatus: ({ design, ...body }) => post(`designs/${encodeURIComponent(design)}/status`, body),
    early: async ({ design, action }) => {
      try {
        const res = await fetch(`${base}write/${encodeURIComponent(project)}/designs/${encodeURIComponent(design)}/early`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        })
        const out = (await res.json()) as { state?: EarlyState; error?: string }
        return res.ok && out.state ? { ok: true, state: out.state } : { ok: false, error: out.error ?? `HTTP ${res.status}` }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    },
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

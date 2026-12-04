/**
 * ModelSource：开发服务器把模型根目录下各项目的描述与本地源码交给页面（本地架构工作台只有这一种运行形态，ADR-0007 修订）。
 * - 描述：GET /projects.json（项目摘要列表，附健康度 Q10）、GET /models/<项目>.json（该项目当前版本全部 YAML 原文）、
 *   GET /models/<项目>/designs/<设计>/<轮次>.json（设计版本某一轮，附对比基线，ADR-0002）、
 *   GET /models/<项目>/commits/<提交>.json?base=<提交|worktree>（描述在某个 git 提交时的快照，附对比基线，E5、E6）实时读取；
 *   各版本附上改动过描述的最近提交（版本切换用）；
 *   文件变化时推送 `arch-model:changed`，载荷 { project } 指明哪个项目变了；
 * - 源码（G1、G2、G17、G11，docs/architecture/source.md §2.1）：GET /source/<项目>.json（文件清单）、
 *   /source/<项目>/file.json?path=（单个文件）、/source/<项目>/exports.json?path=（导出）、/source/<项目>/facts.json（代码事实、基线与拦截记录，K8）、
 *   /source/<项目>/history.json（git 历史，J1）、/source/<项目>/commit.json?hash=（一个提交的说明）；以上都可带 at=<提交>，读那个提交上的检出（任务视角 TV-1，I1）。
 * - 任务视角（TV-1、TV-4、TV-9，契约 X5）：GET /source/<项目>/task.json?base=&head=（base 的清单与代码事实、改到的文件），
 *   GET /task/<项目>/sketch.json?path=（工作区根目录下的草图文件）| ?ref=（GIX 草图引用，经 GIX 的 /api/arch/sketch 取，X7 §7.5；没设 GIX_URL 回 501）。
 * 写入（第二十八轮，规格 §10、ADR-0098 决策 3）：页面只写认可类，全部调写入层 vite/write/（与 CLI / MCP 同一组函数），返回规格 §3 的写入结果并写决定记录——
 *   设计认可 POST /write/<项目>/designs/<设计>/status `{ action: 'accept', sketches, estimate, reason? }`、写理由放行 …/designs/<设计>/waive `{ module, reason }`、
 *   认可偏差 POST /write/<项目>/accept `{ design, deviation, reason }`、确认 /reviewed、例外 /allow 与忽略 /ignore（reason 必填）、
 *   own /own `{ files, expect }` 与 baseline /baseline `{ expect: { token } }`（先 GET /source/<项目>/own-preview.json?files=、/baseline-preview.json 预览，PO-8）；
 *   决定记录 GET /source/<项目>/decisions.json?design=。其余 POST /write/…（草图、设计、记录、目标、图解、提前生效、归档、评审意见、角色）撤掉（404，PO-3）。
 *   持久草图版本 GET /models/<项目>/intent/<草图 ID>.json；写后照常推送变化（决定记录 decisions.jsonl 也推送）。
 * 对话（DA-11，ADR-0063；PO-10）：POST /agent/<项目>/turn 起一轮——只有问与重讲（重讲经写入层 writeExplainer），POST /agent/<项目>/stop 停止；
 *   输出推送 `arch-agent:event`，载荷 { project, turn, type, … }。
 * GIX（W4，契约 §0.4）：/api/gix/* 由 gixPlugin.ts（vite.config 里另挂）带上 GIX_URL 转给 GIX——页面不再调用，留给 GIX 拆分线删。
 * 项目内容只搬运原始文本，解析与校验都在页面侧的模型层完成，与命令行同一套报错。
 */
import path from 'node:path'
import type { Plugin } from 'vite'
import { GIX_UNCONNECTED_TEXT, GixError, gixClientFromEnv } from '../src/model'
import { projectDirs, resolveProjectDir } from './modelProjects'
import {
  isModelFile,
  listProjects,
  readDesignRevision,
  readIntentVersion,
  readProject,
  summarizeProject,
  type ModelPayload,
} from './readModelDir'
import { readExports, readSourceFile, readSourceTree } from './readSource'
import { readCodeDeps } from './readDeps'
import { CheckoutError, readSketchFile, readSourceTreeAt, readTaskSource } from './readTask'
import { readHealth } from './readHealth'
import { withLocal } from './readLocal'
import { principlesRoutes } from './principlesRoutes'
import { listModelCommits, readCommitVersion, readFileAtHead, readModelAt } from './readGit'
import { historyOptions, readCommitMessage, readSourceHistory } from './readHistory'
import { loadModel } from '../src/model'
import { LEDGER_PAGE_LIMIT, governanceDir, measureClarityProcess, ownedIssues as projectOwnedIssues, readBaseline, readLedger } from './governanceStore'
import type { CodeFactsSummary, FactsPayload, ProjectSummary, SourcePayload } from '../src/model'
import { agentConfigFromEnv, agentSettings, createAgentRunner } from './agentProcess'
import { AGENT_EVENT, startTurn } from './agentTurn'
import { sayRoutes } from './sayRoutes'
import {
  WriteFailure,
  acceptDeviation,
  appendAllow,
  appendIgnore,
  appendReviewed,
  baseline,
  baselinePreview,
  own,
  ownPreview,
  readDecisions,
  setStatus,
  sourceCommit,
  waiveInbound,
  type WriteCtx,
} from './write'
import { makeBaseline, type Baseline } from '../src/model'
import type { WriteResult } from '../src/model'

/** 页面上的认可都是人在界面上做的（决定记录的 actor） */
const PAGE_ACTOR: WriteCtx['actor'] = { kind: 'human', via: 'ui' }

export const MODEL_CHANGED_EVENT = 'arch-model:changed'
export const PROJECTS_FILE = 'projects.json'

export interface ModelChangedPayload {
  project: string
}

/** Z6：确认记录的正文——一条、数组，或 { entries: [...] } */
function reviewedBatch(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed
  const entries = (parsed as { entries?: unknown } | null)?.entries
  return Array.isArray(entries) ? entries : [parsed]
}

export function archModelPlugin(options: { modelRoot: string; root: string }): Plugin {
  const { modelRoot, root } = options
  /**
   * PO-8：拟写的治理基线（违规、环度、清晰度）——预览与确认用同一个做法，token 才对得上；与 arch baseline 同一份量法（makeBaseline + measureClarityProcess），
   * 每次按当前工作区重算（源码或描述改了没提交也算）
   */
  let service: Promise<import('../scripts/agent/service').ArchService> | null = null
  const svc = () => (service ??= import('../scripts/agent/service').then(m => m.createService({ root, client: 'mcp' })))
  const baselineMaker = (project: string) => async (): Promise<Baseline> => {
    const w = (await svc()).writeContext(project)
    w.invalidate()
    const l = w.facts()
    return makeBaseline(l.report, new Date().toISOString(), sourceCommit(l.tree.root), measureClarityProcess(root, modelRoot, project))
  }
  /** 变化的文件属于哪个项目（主模型根与工作区扫描到的描述目录，按前缀匹配）；都不在时返回 null */
  const projectOf = (file: string): string | null => {
    // DR 组：决定记录（governance/decisions.jsonl）变了也通知页面，设计记录随之重读
    if (!(isModelFile(file) || /[\\/]explainers[\\/][^\\/]+\.html$/i.test(file) || /[\\/]decisions\.jsonl$/.test(file))) return null
    for (const [id, dir] of projectDirs(modelRoot)) {
      const rel = path.relative(dir, file)
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return id
    }
    return null
  }
  const json = (res: import('node:http').ServerResponse, body: unknown, status = 200) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }
  return {
    name: 'archdeck:model-source',
    configureServer(server) {
      server.watcher.add(modelRoot)
      // 描述随被描述仓库存放（ADR-0106）：工作区扫描到的各项目描述目录也要监听（主根已含本地项目）
      for (const dir of projectDirs(modelRoot).values()) server.watcher.add(dir)
      // 第二十二轮 T3.6：Node 的 keep-alive 空闲超时缺省 5s——页面隔几秒再发写入（如归档前先跑完一轮），可能正好复用服务器刚关掉的连接，
      // 客户端得到 ECONNRESET。把空闲超时放宽到 65s（headersTimeout 须更大），连接由客户端先关
      if (server.httpServer && 'keepAliveTimeout' in server.httpServer) {
        server.httpServer.keepAliveTimeout = 65_000
        server.httpServer.headersTimeout = 66_000
      }
      // AI 重新生成时会连续写多个文件，按项目合并成一次通知
      const timers = new Map<string, ReturnType<typeof setTimeout>>()
      server.watcher.on('all', (_event, file) => {
        const project = projectOf(file)
        if (!project) return
        clearTimeout(timers.get(project))
        timers.set(
          project,
          setTimeout(() => server.ws.send({ type: 'custom', event: MODEL_CHANGED_EVENT, data: { project } satisfies ModelChangedPayload }), 150),
        )
      })
      // 源码清单短暂缓存：取文件、取导出时都要先确认路径在清单中，不必每次重新列出
      const trees = new Map<string, { at: number; tree: SourcePayload | null }>()
      // TV-1：带 at=<提交> 时读那个提交上的检出（I1，按提交缓存；提交定了内容就定了，清单不过期）
      const treeOf = (project: string, fresh = false, at?: string) => {
        const key = at ? `${project}@${at}` : project
        const hit = trees.get(key)
        if (hit && (at || (!fresh && Date.now() - hit.at < 5000))) return hit.tree
        const tree = at ? readSourceTreeAt(modelRoot, project, root, at) : readSourceTree(modelRoot, project, root)
        trees.set(key, { at: Date.now(), tree })
        return tree
      }
      // DA-11：对话的子进程（命令、超时由环境变量配，缺省 GLM 包装进程 glm-agent.mjs，ADR-0105）；输出经推送通道流到页面
      const agentConfig = agentConfigFromEnv(process.env, root)
      const runner = createAgentRunner(agentConfig, (project, e) => server.ws.send({ type: 'custom', event: AGENT_EVENT, data: { project, ...e } }))
      server.httpServer?.on('close', () => runner.stopAll())
      // 代码事实摘要（上下文包，DL-14）：架构治理的查询核心按需加载、按项目缓存（与基线的做法共用一个）
      const facts = async (project: string, module: string): Promise<CodeFactsSummary | null> => {
        const imp = (await svc()).impact(module, project)
        const row = imp.metrics as { ca?: number; ce?: number; instability?: number }
        return { ca: row.ca, ce: row.ce, instability: row.instability, impactIn: imp.incoming?.modules, cycles: imp.inCycle ? 1 : 0 }
      }
      // O17（第二十九轮）：别的请求（进项目时的页面模块、描述、源码、代码事实、历史…）优先——列表第二段按项目分步算，每步之前等别的请求走完、安静 300 ms（最多等 3 s）；
      // 开发服务器是单线程，同步算的一步还是会占住它，所以步子切小（健康度、加载、本地状态各一步）
      let inflight = 0
      let lastRequest = 0
      server.middlewares.use((req, res, next) => {
        const [url, search = ''] = (req.url ?? '').split('?')
        // 页面模块（进项目时按需加载的组件）、描述与源码的请求都算：只有列表第二段自己与健康检查不算
        if (
          typeof res.once === 'function' &&
          !url.startsWith('/__arch/') &&
          !(url === `/${PROJECTS_FILE}` && new URLSearchParams(search).get('local') === '1')
        ) {
          inflight++
          lastRequest = Date.now()
          res.once('close', () => {
            inflight--
            lastRequest = Date.now()
          })
        }
        next()
      })
      // O14（第二十九轮）：健康检查——守护脚本（scripts/serve/）据此判断服务活着、是不是这个包目录起的；不读描述、不算事实，事件循环一空就回
      const startedAt = new Date().toISOString()
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== '/__arch/health') return next()
        json(res, { ok: true, pid: process.pid, root, modelRoot, startedAt, uptimeSec: Math.round(process.uptime()), busy: inflight })
      })
      // 最多等 3 s：长连着的请求（对话一轮、GIX 转发）不让第二段饿死
      const idle = async () => {
        await new Promise(r => setImmediate(r))
        const until = Date.now() + 3000
        while ((inflight > 0 || Date.now() - lastRequest < 300) && Date.now() < until) await new Promise(r => setTimeout(r, 50))
      }
      /** 列表第二段：健康度（Q10）+ 本地状态与「待你认可 N」（IA-26–IA-28）；同一时刻只算一份，后来的请求共用 */
      let localRun: Promise<ProjectSummary[]> | null = null
      const localList = () =>
        (localRun ??= (async () => {
          const s = await svc()
          const out: ProjectSummary[] = []
          for (const id of projectDirs(modelRoot).keys()) {
            await idle()
            const payload = readProject(modelRoot, id, root)
            if (!payload) continue
            const health = readHealth(modelRoot, id, payload.files, root)
            await idle()
            const summary = summarizeProject(payload, health, { modelRoot, projectRoot: root })
            await idle()
            out.push(withLocal(s, summary))
          }
          return out
        })().finally(() => (localRun = null)))
      server.middlewares.use((req, res, next) => {
        const [url] = (req.url ?? '').split('?')
        // DL-59：对话的模型与推理强度（各模式的配置与本机缺省），对话标签显示
        if (url === '/agent/config' && req.method === 'GET') return json(res, agentSettings(agentConfig))
        const a = /^\/agent\/([^/]+)\/(turn|stop)$/.exec(url)
        if (!a) return next()
        if (req.method !== 'POST') return json(res, { error: '只接受 POST' }, 405)
        const origin = req.headers.origin
        if (origin && new URL(origin).host !== req.headers.host) return json(res, { error: '只接受同源请求' }, 403)
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, { error: '只接受 JSON' }, 415)
        let raw = ''
        req.on('data', (c: Buffer) => {
          raw += c.toString('utf8')
          // 贴图走 data URL：4 张 × 5 MB 的 base64 再留余量
          if (raw.length > 28 * 1024 * 1024) req.destroy()
        })
        req.on('end', () => {
          const project = decodeURIComponent(a[1])
          let body: unknown
          try {
            body = JSON.parse(raw || '{}')
          } catch {
            return json(res, { error: '正文不是 JSON' }, 400)
          }
          if (a[2] === 'stop') return json(res, { stopped: runner.stop(project, (body as { turn?: string }).turn) })
          startTurn(
            {
              modelRoot,
              root,
              runner,
              facts,
              // AP-75（第二十九轮）：说一说的材料与 arch say-context --json 同一份；读不到时上下文包里为 null
              sayContext: async (p, design) => {
                const [service, m] = await Promise.all([svc(), import('../scripts/agent/principles')])
                const o = m.sayContextOut(service, { project: p, design })
                return o.exit === 0 ? o.doc : null
              },
            },
            project,
            body,
          ).then(
            r => (r.ok ? json(res, r) : json(res, { error: r.error }, r.status)),
            e => json(res, { error: e instanceof Error ? e.message : String(e) }, 500),
          )
        })
      })
      // SY-9（第二十九轮）：个人记录 /me/<项目>/*（只本机）
      server.middlewares.use(sayRoutes())
      // 第二十九轮（15 §3.4）：原则与结论的只读端点，与命令 --json 同一份
      server.middlewares.use(principlesRoutes(svc))
      // 第二十八轮（规格 §10，ADR-0098 决策 3，PO-3）：页面写端点只留认可类，都调写入层（vite/write/，与 CLI / MCP 同一组函数），返回 §3 的写入结果。
      // HTTP 状态：applied / partial / rejected 都是 200（看 outcome）；缺理由 400；跨站 403；其余 POST /write/… 撤掉（404）
      server.middlewares.use((req, res, next) => {
        const [url] = (req.url ?? '').split('?')
        const d = /^\/write\/([^/]+)\/designs\/([^/]+)\/(status|waive)$/.exec(url)
        const p = /^\/write\/([^/]+)\/(accept|reviewed|allow|ignore|own|baseline)$/.exec(url)
        if (!d && !p) return url.startsWith('/write/') ? json(res, { error: '界面不再做这项写入：由智能体经 CLI / MCP 执行（PO-3）' }, 404) : next()
        if (req.method !== 'POST') return json(res, { error: '只接受 POST' }, 405)
        const origin = req.headers.origin
        if (origin && new URL(origin).host !== req.headers.host) return json(res, { error: '只接受同源请求' }, 403)
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, { error: '只接受 JSON' }, 415)
        let raw = ''
        req.on('data', (c: Buffer) => {
          raw += c.toString('utf8')
          // B5：正文上限 64 KB
          if (raw.length > 64 * 1024) req.destroy()
        })
        req.on('end', () => {
          let parsed: unknown
          try {
            parsed = JSON.parse(raw || '{}')
          } catch {
            return json(res, { error: '正文不是 JSON' }, 400)
          }
          const body = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>
          const project = decodeURIComponent((d ?? p)![1])
          const kind = d ? d[3] : p![2]
          const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
          const ctx: WriteCtx = { modelRoot, project, root, actor: PAGE_ACTOR, ...(reason ? { reason } : {}) }
          const need = (ok: boolean, what: string) => (ok ? null : what)
          // 必须写理由的（W7、W4-2、X4）缺理由 400；own / baseline 页面必带 expect（PO-8）
          const missing =
            kind === 'accept' || kind === 'waive' || kind === 'allow' || kind === 'ignore'
              ? need(!!reason, '必须写理由')
              : kind === 'own'
                ? need(!!body.expect && typeof body.expect === 'object', '页面认可 own 要带预览时的 expect')
                : kind === 'baseline'
                  ? need(typeof (body.expect as { token?: unknown } | undefined)?.token === 'string', '页面认可 baseline 要带预览时的 expect.token')
                  : kind === 'status'
                    ? need(body.action === 'accept', '页面只能认可设计（回到起草、放弃由智能体带你的原话执行）')
                    : null
          if (missing) return json(res, { error: missing }, 400)
          const str = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '')
          const run = (): Promise<WriteResult> => {
            switch (kind) {
              case 'status':
                return setStatus(ctx, decodeURIComponent(d![2]), {
                  action: 'accept',
                  sketches: body.sketches as Record<string, string> | undefined,
                  estimate: body.estimate as { modules?: unknown; fresh?: unknown } | undefined,
                  say: body.say,
                })
              case 'waive':
                return waiveInbound(ctx, decodeURIComponent(d![2]), { module: str('module'), reason })
              case 'accept':
                return acceptDeviation(ctx, str('design'), { deviation: str('deviation'), reason })
              case 'reviewed':
                return appendReviewed(ctx, reviewedBatch(parsed))
              case 'allow':
                return appendAllow(ctx, { from: str('from'), to: str('to'), ...(str('rule') ? { rule: str('rule') } : {}), reason })
              case 'ignore':
                return appendIgnore(ctx, { pattern: str('pattern'), reason })
              case 'own':
                return own(ctx, {
                  ...(Array.isArray(body.files) ? { files: (body.files as unknown[]).filter((x): x is string => typeof x === 'string') } : {}),
                  expect: body.expect as Record<string, string | null>,
                })
              default:
                return baseline(ctx, { expect: { token: (body.expect as { token: string }).token } }, baselineMaker(project))
            }
          }
          run().then(
            out => json(res, out),
            (e: unknown) => json(res, { error: e instanceof Error ? e.message : String(e) }, e instanceof WriteFailure ? 400 : 500),
          )
        })
      })
      // 规格 §10：own / baseline 的预览与决定记录（只读），与 CLI 同源
      server.middlewares.use((req, res, next) => {
        const [url, search = ''] = (req.url ?? '').split('?')
        const g = /^\/source\/([^/]+)\/(own-preview|baseline-preview|decisions|evidence)\.json$/.exec(url)
        if (!g) return next()
        const project = decodeURIComponent(g[1])
        const q = new URLSearchParams(search)
        // IA-20、EV-1（C4）：「依据 ›」与 `arch evidence` 同一个出口（evidenceOut），界面不加工；锚点解析不了回 400
        if (g[2] === 'evidence')
          return void Promise.all([svc(), import('../scripts/agent/evidence')]).then(
            ([s, m]) => {
              const out = m.evidenceOut(s, { anchor: q.get('anchor') ?? '', project })
              if (out.exit === 0) return json(res, out.doc)
              json(res, { error: (out.doc as { error?: { message?: string } }).error?.message ?? out.text }, 400)
            },
            (e: unknown) => json(res, { error: e instanceof Error ? e.message : String(e) }, 500),
          )
        if (g[2] === 'decisions') {
          const design = q.get('design') ?? undefined
          return json(res, readDecisions(modelRoot, project, design ? { design } : {}))
        }
        if (g[2] === 'own-preview') {
          const files = (q.get('files') ?? '').split(',').filter(Boolean)
          const pre = ownPreview(modelRoot, project, files.length ? files : undefined)
          return json(res, { files: Object.entries(pre.files).map(([p, sha1]) => ({ path: p, sha1 })) })
        }
        baselinePreview(baselineMaker(project)).then(
          out => json(res, out),
          (e: unknown) => json(res, { error: e instanceof Error ? e.message : String(e) }, 500),
        )
      })
      server.middlewares.use((req, res, next) => {
        const [url, search = ''] = (req.url ?? '').split('?')
        // IA-26–IA-28（第二十八轮波 3 F）：?local=1 时每个项目附本地状态与「待你认可 N」（经 agent 服务，与 arch issues / design status 同源）；
        // 页面先取不带的（快），再取带的——冷启动时本地检查要读全部代码事实与演化，不让列表等它
        // O17（第二十九轮）：健康度（Q10）也要读代码事实，随第二段给——第一段只读描述，冷启动也在一秒内出列表
        if (url === `/${PROJECTS_FILE}`) {
          if (new URLSearchParams(search).get('local') !== '1') return json(res, listProjects(modelRoot, root))
          void localList().then(
            list => json(res, list),
            () => json(res, listProjects(modelRoot, root)),
          )
          return
        }
        // TV-9：任务视角的约定草图——深链带的文件路径（工作区根目录下）或 GIX 草图引用（X7 §7.5，经 GIX 取）
        const ts = /^\/task\/([^/]+)\/sketch\.json$/.exec(url)
        if (ts) {
          const q = new URLSearchParams(search)
          const ref = q.get('ref')
          // X7 §7.5（W4）：经 GIX 的 /api/arch/sketch 取；没设 GIX_URL 回 501、取不到 404、不可达 502——页面都退回深链里的 sketchYaml（F-1）
          if (ref) {
            const gix = gixClientFromEnv(process.env)
            if (!gix) return json(res, { error: `${GIX_UNCONNECTED_TEXT}（没设 GIX_URL），取不到约定草图「${ref}」` }, 501)
            gix.sketch(ref).then(
              d => json(res, { ref, yaml: d.yaml }),
              (e: unknown) =>
                json(
                  res,
                  { error: `GIX 取不到约定草图「${ref}」：${e instanceof Error ? e.message : String(e)}` },
                  e instanceof GixError && e.code === 'not-found' ? 404 : 502,
                ),
            )
            return
          }
          try {
            return json(res, readSketchFile(root, q.get('path') ?? ''))
          } catch (e) {
            return json(res, { error: e instanceof Error ? e.message : String(e) }, 404)
          }
        }
        const src = /^\/source\/([^/]+?)(?:\/(file|exports|facts|history|commit|task))?\.json$/.exec(url)
        if (src) {
          const project = decodeURIComponent(src[1])
          const params = new URLSearchParams(search)
          // TV-1、TV-4：base..head 的改动与 base 上的事实
          if (src[2] === 'task') {
            try {
              const out = readTaskSource(modelRoot, project, root, { base: params.get('base') ?? '', head: params.get('head') ?? '' }, readCodeDeps)
              return out ? json(res, out) : json(res, { error: `项目不存在：${project}` }, 404)
            } catch (e) {
              return json(res, { error: e instanceof Error ? e.message : String(e) }, e instanceof CheckoutError ? 422 : 500)
            }
          }
          let tree: SourcePayload | null
          try {
            tree = treeOf(project, !src[2], params.get('at') ?? undefined)
          } catch (e) {
            return json(res, { error: e instanceof Error ? e.message : String(e) }, e instanceof CheckoutError ? 422 : 500)
          }
          if (!tree) return json(res, { error: `项目不存在：${project}` }, 404)
          if (!src[2]) return json(res, tree)
          const file = new URLSearchParams(search).get('path') ?? ''
          if (tree.status !== 'local') return json(res, { error: tree.reason }, 404)
          if (src[2] === 'facts') {
            const dir = governanceDir(modelRoot, project)
            try {
              const facts: FactsPayload = {
                deps: readCodeDeps(tree.root, tree.files, tree.packages),
                baseline: readBaseline(dir),
                ledger: readLedger(dir, LEDGER_PAGE_LIMIT),
              }
              return json(res, facts)
            } catch (e) {
              return json(res, { error: `提取失败：${e instanceof Error ? e.message : String(e)}` }, 500)
            }
          }
          // J1：git 历史，窗口与缺陷匹配取自描述的 system.source.history
          if (src[2] === 'history') {
            const payload = readProject(modelRoot, project, root)
            const system = payload ? loadModel(payload.files).index.model.system : undefined
            return json(res, readSourceHistory(tree.root, tree.files, historyOptions(system)))
          }
          if (src[2] === 'commit') {
            const hash = new URLSearchParams(search).get('hash') ?? ''
            const message = readCommitMessage(tree.root, hash)
            return message === null ? json(res, { error: `提交不存在：${hash}` }, 404) : json(res, { hash, message })
          }
          let out: unknown
          try {
            out = src[2] === 'file' ? readSourceFile(tree.root, tree.files, file) : readExports(tree.root, tree.files, file)
          } catch (e) {
            return json(res, { error: `读取失败：${e instanceof Error ? e.message : String(e)}` }, 500)
          }
          return out ? json(res, out) : json(res, { error: `文件不在源码清单中：${file}` }, 404)
        }
        // E5：版本切换要列出改动过描述的提交，各版本都附上
        const withCommits = (project: string, payload: ModelPayload) => {
          const dir = resolveProjectDir(modelRoot, project)
          return { ...payload, commits: payload.commits ?? (dir ? listModelCommits(dir) : []) }
        }
        const c = /^\/models\/([^/]+)\/commits\/([^/]+)\.json$/.exec(url)
        if (c) {
          const [project, rev] = c.slice(1).map(decodeURIComponent)
          const base = new URLSearchParams(search).get('base') ?? undefined
          const payload = readCommitVersion(modelRoot, project, rev, base, root)
          return payload ? json(res, payload) : json(res, { error: `提交不存在或当时没有该项目的描述：${project} @ ${rev}` }, 404)
        }
        const d = /^\/models\/([^/]+)\/designs\/([^/]+)\/([^/]+)\.json$/.exec(url)
        if (d) {
          const [project, design, revision] = d.slice(1).map(decodeURIComponent)
          const payload = readDesignRevision(modelRoot, project, design, revision, root, { committed: readFileAtHead, baseline: readModelAt })
          return payload ? json(res, withCommits(project, payload)) : json(res, { error: `设计版本不存在：${project} / ${design} / ${revision}` }, 404)
        }
        const i = /^\/models\/([^/]+)\/intent\/([^/]+)\.json$/.exec(url)
        if (i) {
          const [project, sketch] = i.slice(1).map(decodeURIComponent)
          const payload = readIntentVersion(modelRoot, project, sketch, root)
          return payload ? json(res, withCommits(project, payload)) : json(res, { error: `持久草图不存在：${project} / ${sketch}` }, 404)
        }
        const m = /^\/models\/([^/]+)\.json$/.exec(url)
        if (!m) return next()
        const project = decodeURIComponent(m[1])
        const payload = readProject(modelRoot, project, root)
        if (!payload) return json(res, { error: `项目不存在：${m[1]}` }, 404)
        // X6（联调 64 A-2）：当前版本附上人拥有文件的指纹比对，页面与 lint:model 同口径
        const ownedIssues = projectOwnedIssues(modelRoot, project)
        return json(res, withCommits(project, ownedIssues.length ? { ...payload, ownedIssues } : payload))
      })
    },
  }
}

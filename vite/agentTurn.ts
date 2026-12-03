/**
 * 对话一轮的接入（DA-11，T1.1 / T1.2）：POST /agent/<项目>/turn 与 /agent/<项目>/stop 的处理。
 * 一轮 = 读描述 → 模型层构造上下文包（锚点、题解、骨架字段、代码事实摘要、可用查询、讲法要求）→ 贴图落到临时目录 → 起子进程；
 * 输出经推送通道（`arch-agent:event`）流到页面。设计里的对话按设计落盘（designs/<设计>/dialogue/，AI 拥有、不登记指纹），
 * 当前版本上的对话不落盘（DA-1）。重讲的收尾交给 writeExplainer（DL-8）。
 * 第二十八轮（PO-10，ADR-0098；规格 §10）：页面对话只有两种——问（只读问答）与重讲（单个模块的图解，唯一的写入例外，W5）；
 * 「改」（AI 改草图、记录操作、补记提议卡结果）撤掉，写草图归智能体（sketch write）。
 * 第二十九轮（AP-74，ADR-0100；规格 §15.2）：多一种「说一说」say——上下文只有 say-context 的材料、这一轮的复述与上一轮的回应；
 * 说一说的回合**不落盘**（前几轮只给本人，存本机个人记录 /me，SY-9），设计里也不写进设计的对话转录。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  ANCHOR_KINDS,
  buildContextPack,
  loadModel,
  packPrompt,
  type AgentBlock,
  type Anchor,
  type CodeFactsSummary,
  type DialogueMode,
  MEMORY_LIMITS,
  type RecentRound,
  type RenarrateBlock,
  type SketchContext,
  type SayPurpose,
  type SayResponse,
  SAY_PURPOSES,
  SAY_TEXT_LIMIT,
  ROOT_MOUNT,
  parseSayResponse,
} from '../src/model'
import { readDesignRecord } from './designNotes'
import type { AgentRunner, DialogueEvent } from './agentProcess'
import { readProject } from './readModelDir'
import { readSourceTree } from './readSource'
import { readNotes } from './writeExplainer'
import { writeExplainer } from './write'
import { readExplainContext } from './designNotes'

export const AGENT_EVENT = 'arch-agent:event'

export interface TurnBody {
  /** 对话会话（页面）的编号 */
  session: string
  turn: string
  mode: DialogueMode
  anchor: Anchor
  text: string
  images?: { name: string; type: string; dataUrl: string }[]
  design?: string
  /** 草图里的上下文（问的时候带当前张，DL-14），页面从编辑会话构造 */
  sketch?: SketchContext
  /** DL-69：最近几轮的摘要（页面从转录取；只在设计里） */
  recent?: RecentRound[]
  /** AP-74：说一说（mode 为 say 时必有）：用途、第几轮、上一轮的回应 */
  say?: { purpose: SayPurpose; round: number; previous?: SayResponse | null }
}

/** DL-69：只收形状合格的至多 3 条，每句截到上限 */
export function recentOf(raw: unknown): RecentRound[] {
  if (!Array.isArray(raw)) return []
  const cut = (x: string) => (x.length > MEMORY_LIMITS.chars ? `${x.slice(0, MEMORY_LIMITS.chars)}…` : x)
  return raw
    .filter((r): r is RecentRound => !!r && typeof r === 'object' && typeof r.question === 'string' && typeof r.conclusion === 'string')
    .slice(-MEMORY_LIMITS.rounds)
    .map(r => {
      // O4：没落的原因与改法原样带上（至多 10 条，每条截到 300 字）
      const gaps = Array.isArray(r.notLanded)
        ? r.notLanded
            .filter((x): x is string => typeof x === 'string')
            .slice(0, 10)
            .map(x => x.slice(0, 300))
        : []
      return { question: cut(r.question.trim()), conclusion: cut(r.conclusion.trim()), ...(gaps.length ? { notLanded: gaps } : {}) }
    })
}

export class TurnInvalid extends Error {}

/** 贴图上限：每张 5 MB，一轮至多 4 张（只收图片） */
export const IMAGE_LIMIT = { bytes: 5 * 1024 * 1024, count: 4 }
const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

function validBody(b: Partial<TurnBody>): TurnBody {
  if (!b || typeof b.turn !== 'string' || !/^[\w-]{1,60}$/.test(b.turn)) throw new TurnInvalid('缺轮次编号')
  if (typeof b.session !== 'string' || !/^[\w-]{1,40}$/.test(b.session)) throw new TurnInvalid('缺对话会话编号')
  // PO-10：页面的对话只问；重讲是唯一的写入例外（W5）
  if (b.mode !== 'ask' && b.mode !== 'renarrate' && b.mode !== 'say')
    throw new TurnInvalid('mode 只能是 ask / renarrate / say（改草图由智能体经 CLI / MCP 写）')
  if (b.mode === 'say') {
    const s = b.say
    if (!s || !(SAY_PURPOSES as readonly unknown[]).includes(s.purpose) || !Number.isInteger(s.round) || s.round < 1)
      throw new TurnInvalid('说一说要有 say.purpose 与 say.round')
    if (s.purpose !== 'any' && !b.design) throw new TurnInvalid('认可前说一说要带设计')
    if (typeof b.text === 'string' && b.text.length > SAY_TEXT_LIMIT) throw new TurnInvalid(`一轮说一说至多 ${SAY_TEXT_LIMIT} 字`)
    if (b.images?.length) throw new TurnInvalid('说一说不收图片')
  }
  if (typeof b.text !== 'string') throw new TurnInvalid('缺 text')
  const a = b.anchor as Anchor | undefined
  if (!a || !(ANCHOR_KINDS as readonly string[]).includes(a.kind)) throw new TurnInvalid('缺锚点')
  if (b.mode === 'renarrate' && a.kind !== 'module') throw new TurnInvalid('重讲要锚在一个模块上')
  if ((b.images?.length ?? 0) > IMAGE_LIMIT.count) throw new TurnInvalid(`一轮至多 ${IMAGE_LIMIT.count} 张图`)
  if (b.design !== undefined && !/^[\w.-]+$/.test(b.design)) throw new TurnInvalid('设计名不合法')
  return b as TurnBody
}

/** 贴图：data URL → 文件（设计里落到设计目录随设计归档，否则临时目录）；返回包里的图片清单与要额外放行的目录 */
function saveImages(images: TurnBody['images'], dir: string) {
  const out: { name: string; path: string; mediaType: string }[] = []
  for (const [i, img] of (images ?? []).entries()) {
    const m = /^data:([\w/+.-]+);base64,(.*)$/s.exec(img.dataUrl)
    const ext = m ? IMAGE_EXT[m[1]] : undefined
    if (!m || !ext) throw new TurnInvalid(`第 ${i + 1} 张不是图片`)
    const bytes = Buffer.from(m[2], 'base64')
    if (bytes.length > IMAGE_LIMIT.bytes) throw new TurnInvalid(`第 ${i + 1} 张超过 5 MB`)
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${String(i + 1).padStart(2, '0')}.${ext}`)
    fs.writeFileSync(file, bytes)
    out.push({ name: img.name || path.basename(file), path: file, mediaType: m[1] })
  }
  return out
}

/**
 * 锚点是不是认得的模块：当前版本里有的、系统根。
 * 草图里（DA-2）：问一问带草图上下文时不按当前版本查；说一说（验收 B1）锚到本设计时，草图根 root 与草图里的模块
 * （请求带的同设计草图上下文，当前张与其他张）也放行。
 */
export function anchorKnown(index: { rootId: string; modules: { has(id: string): boolean } }, body: TurnBody): boolean {
  const a = body.anchor
  if (a.kind !== 'module' || a.module === index.rootId || index.modules.has(a.module)) return true
  if (body.mode !== 'say') return !!body.sketch
  if (!body.design) return false
  if (a.module === ROOT_MOUNT) return true
  const sk = body.sketch
  if (!sk || typeof sk !== 'object' || sk.design !== body.design) return false
  const ids = [
    sk.mount,
    ...(sk.current?.modules ?? []).map(m => m.id),
    ...(sk.others ?? []).flatMap(o => [o.mount, ...(o.modules ?? []).map(m => m.id), ...(o.sketch?.modules ?? []).map(m => m.id)]),
  ]
  return ids.includes(a.module)
}

export interface TurnContext {
  modelRoot: string
  root: string
  runner: AgentRunner
  /** 代码事实摘要（架构治理；读不到为 null） */
  facts?: (project: string, module: string) => Promise<CodeFactsSummary | null>
  /** AP-75：说一说的对照材料（与 `arch say-context --json` 同一份，data 线的模型函数）；没有时为 null */
  sayContext?: (project: string, design: string) => Promise<unknown>
}

export async function startTurn(
  ctx: TurnContext,
  project: string,
  raw: unknown,
): Promise<{ ok: true; turn: string } | { ok: false; error: string; status: number }> {
  let body: TurnBody
  try {
    body = validBody(raw as Partial<TurnBody>)
  } catch (e) {
    return { ok: false, error: (e as Error).message, status: 400 }
  }
  const payload = readProject(ctx.modelRoot, project, ctx.root)
  if (!payload) return { ok: false, error: `项目不存在：${project}`, status: 404 }
  const designDir = body.design ? path.join(ctx.modelRoot, project, 'designs', body.design) : null
  if (designDir && !fs.existsSync(designDir)) return { ok: false, error: `设计不存在：${body.design}`, status: 404 }
  const { index } = loadModel(payload.files)
  const a = body.anchor
  if (!anchorKnown(index, body)) return { ok: false, error: `模块不存在：${(a as { module: string }).module}`, status: 400 }

  const imgDir = designDir
    ? path.join(designDir, 'dialogue', 'photos', body.turn)
    : path.join(os.tmpdir(), 'arch-agent', `${project}-${body.turn}-${process.pid}`)
  let images: ReturnType<typeof saveImages>
  try {
    images = saveImages(body.images, imgDir)
  } catch (e) {
    return { ok: false, error: (e as Error).message, status: 400 }
  }
  const facts = a.kind === 'module' && ctx.facts && body.mode !== 'say' ? await ctx.facts(project, a.module).catch(() => null) : null
  // 规格 §15.2：说一说只带 say-context、这一轮与上一轮的回应
  const sayCtx = body.mode === 'say' && body.design && ctx.sayContext ? await ctx.sayContext(project, body.design).catch(() => null) : null
  const previous = body.mode === 'say' && body.say?.previous ? parseSayResponse({ kind: 'say', ...body.say.previous }) : null
  const pack = buildContextPack(index, {
    project,
    anchor: a,
    mode: body.mode,
    text: body.text,
    images,
    facts,
    ...(body.mode === 'renarrate' && a.kind === 'module' ? { notes: readNotes(ctx.modelRoot, project, a.module) } : {}),
    ...(body.mode === 'ask' && body.sketch && typeof body.sketch === 'object' ? { sketch: body.sketch } : {}),
    ...(body.mode === 'say' && body.say
      ? {
          say: {
            purpose: body.say.purpose,
            round: body.say.round,
            ...(body.design ? { design: body.design } : {}),
            context: sayCtx,
            previous: previous?.ok ? previous.value : null,
          },
        }
      : {}),
    // DL-69：设计里每轮带设计记录全文（读盘）与页面给的最近几轮摘要
    ...(body.design && body.mode !== 'renarrate' && body.mode !== 'say'
      ? { memory: { record: readDesignRecord(ctx.modelRoot, project, body.design), recent: recentOf(body.recent) } }
      : {}),
    // DL-82（R1）：设计里每轮带图解段（要图解时出图解块）
    ...(designDir && body.design && body.mode !== 'say' ? { explain: readExplainContext(designDir, body.design, a, index.rootId) } : {}),
  })
  const tree = readSourceTree(ctx.modelRoot, project, ctx.root)
  const cwd = tree?.status === 'local' ? tree.root : ctx.root
  // SY-9：说一说的回合不落设计转录（前几轮只给本人）
  const transcript = designDir && body.mode !== 'say' ? path.join(designDir, 'dialogue', 'transcript.jsonl') : null
  const started = ctx.runner.start({
    project,
    session: body.session,
    turn: body.turn,
    mode: body.mode,
    pack,
    promptText: packPrompt(pack),
    cwd,
    addDirs: images.length ? [imgDir] : [],
    finish:
      body.mode === 'renarrate' && a.kind === 'module'
        ? async (blocks: AgentBlock[]) => {
            const b = blocks.find(x => x.kind === 'renarrate')
            if (!b || b.kind !== 'renarrate') {
              // DA-12：重讲块形状不合法时只是一块 invalid，原因带进结果
              const bad = blocks.find(x => x.kind === 'invalid' && x.of === 'renarrate')
              return { applied: false, reasons: [bad?.kind === 'invalid' ? `重讲块不合法：${bad.error}` : '没有产出重讲块'] }
            }
            // W5、规格 §10：页面重讲经写入层的 writeExplainer（与智能体 explainer write 同一个函数；人在界面，记 explainer.renarrate 决定记录）
            if (b.module !== a.module) return { applied: false, reasons: [`重讲的是「${a.module}」，产出却指向「${b.module}」`] }
            // DL-8、W5：判别只在写入层做一次（当前版本与设计里同一个 judgeRenarrate）：把重讲块整块交过去，AI 多写的事实字段也在里面，
            // 含事实改动的产出整轮拒绝；设计里的模块按设计的索引判（EX-24）
            const { kind: _kind, module: _module, html, notes, ...fields } = b as RenarrateBlock & Record<string, unknown>
            const r = await writeExplainer(
              { modelRoot: ctx.modelRoot, project, root: ctx.root, actor: { kind: 'human', via: 'ui' } },
              { ...(body.design ? { design: body.design } : {}), module: a.module, html, notes: notes.join('\n'), fields },
            )
            return r.outcome === 'applied'
              ? {
                  applied: true,
                  path: r.saved.files.find(f => /explainers\//.test(f.path))?.path ?? '',
                  // 讲法要求是累积的（DL-8）：当前版本上读回合并后的全部；设计里的图解没有讲法文件，就是这一次的
                  notes: body.design ? b.notes : readNotes(ctx.modelRoot, project, a.module),
                }
              : { applied: false, reasons: r.rejected.map(x => x.message) }
          }
        : undefined,
    // 设计里的对话随设计落盘（一轮一行）；当前版本上的不落
    settled: transcript
      ? (e: DialogueEvent) => {
          fs.mkdirSync(path.dirname(transcript), { recursive: true })
          const request = { mode: body.mode, anchor: a, text: body.text, images: images.map(i => path.relative(designDir!, i.path)) }
          fs.appendFileSync(transcript, `${JSON.stringify({ at: new Date().toISOString(), turn: body.turn, request, result: e })}\n`)
        }
      : undefined,
  })
  return started.ok ? { ok: true, turn: body.turn } : { ok: false, error: started.error, status: 409 }
}

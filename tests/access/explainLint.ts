/**
 * GIX 的图解核对（照抄 gix3 packages/core/src/modules/explain/lint.ts 与 glossary.ts 的 compileGlossary、默认词表 @ 61a88e8，去掉 zod 与数据库）：
 * 契约 X2 §2.2 的对接测试用，验证 arch slice 的 SVG 片段内联进图解后在 GIX 那边核对通过。只用于测试；GIX 改了核对时同步这份。
 */
export interface GlossaryEntry {
  word: string
  use?: string
}
const T = (words: string, use: string): GlossaryEntry[] => words.split('、').map(word => ({ word, use }))

/** 默认表（TEMPLATE.md 第 5 节，同 check.js TERMS） */
export const DEFAULT_GLOSSARY: readonly GlossaryEntry[] = [
  ...T('写死', '固定只取… / 定死了'),
  ...T('解码器、解码', '把画面解出来的那部分 / 播放器'),
  ...T('缓冲区、缓冲', '攒着的画面（存货）'),
  ...T('回调', '不写，直接说「到时候播放器会…」'),
  ...T('时间戳', '画面的时间 / 第几秒的画面'),
  ...T('轨道', '画面那一路 / 声音那一路'),
  ...T('状态机', '播放器记的状态'),
  ...T('码率', '清晰度 / 要多快的网'),
  ...T('分片、切片', '一段（视频）'),
  ...T('解复用、封装格式', '读文件 / 文件格式'),
  ...T('关键帧', '能单独显示的那一帧'),
  ...T('线程、进程、异步', '不写实现方式，说先后'),
  ...T('函数、变量、字段、枚举、布尔、实例、句柄', '用「…的地方」指代，并写成可点引用'),
  ...T('接口', '对外提供的功能 / 设置项'),
  ...T('参数', '设置项 / 数值'),
  ...T('监听', '留意 / 等着'),
  ...T('渲染', '画到屏幕上'),
  ...T('组件', '界面上的一块'),
  ...T('正则、哈希、内存、堆栈', '换成大白话'),
  ...T('断言', '判断条件'),
  ...T('指纹', '验的是哪一版'),
  ...T('API、SDK、MSE、SourceBuffer、buffer、Buffer、callback、Callback、timestamp、Timestamp、decoder、Decoder、demux、demuxer', '换成大白话'),
  ...T('moov、trak、avcC、box、Box、HLS、FLV、fMP4、ABR、PTS、DTS、GOP', '文件内部名称不写，说「文件头」「画面信息」'),
  ...T('null、undefined、JSON、HTTP', '换成大白话'),
  ...T('MR', '合入请求'),
  ...T('L2、L3', '本机冒烟'),
  ...T('档位、确认强度', '不再分档，只分图解篇幅'),
  ...T('方案图解、验证图解', '图解'),
  ...T('待确认', '等你'),
  ...T('关口', '门'),
  ...T('轮次', '阶段 / 过程'),
  ...T('剧本', '不出现'),
]
export const GIX_GLOSSARY: readonly GlossaryEntry[] = [
  { word: '离线队列', use: 'GIX 连不上时，命令行先把调用存在本机、等连上再发出去的那份清单' },
  { word: '入队', use: '先存进离线清单，等连上再发' },
  { word: '补发', use: '连上以后把存着的调用再发一遍' },
  { word: '只读标记', use: '标明这个调用只看不改；断线时不用存起来补发' },
  { word: '标只读', use: '标明这个调用只看不改；断线时不用存起来补发' },
  { word: '路径转义', use: 'git 把中文文件名输出成一串带引号的编码' },
  { word: '八进制编码', use: '像 \\345\\206\\263 这样一串数字，是中文文件名被 git 改写后的样子' },
  { word: '幂等', use: '同一个请求重复做几次，结果和做一次一样' },
  { word: '事务', use: '一组改动要么全成、要么全不成' },
  { word: '加锁', use: '同一时刻只让一个人改，其他人排队' },
  { word: '竞态', use: '两件事同时发生、先后不定，结果就可能错' },
  { word: '迁移', use: '改数据库表结构的脚本，升级时自动跑' },
  { word: '回填', use: '给旧数据补上新加的那一项' },
  { word: '降级', use: '出问题时退一步、用简单的办法先顶上' },
  { word: '兜底', use: '前面都不行时最后的那个做法' },
  { word: '缓存', use: '存一份副本，下次直接用，不再重新取' },
  { word: '轮询', use: '隔一会儿问一次' },
  { word: '鉴权', use: '核对是谁、能不能做这件事' },
  { word: '序列化', use: '把数据写成一段文字（如 JSON）存起来或发出去' },
  { word: '正则', use: '按模式匹配文字的写法' },
  { word: '回调', use: '事情做完后自动通知的那一步' },
  { word: 'MR', use: '合入请求' },
]
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 编译成匹配器：长词优先（「解码器」先于「解码」，同一处只报一次）；纯字母数字的词按整词匹配 */
export function compileGlossary(entries: readonly GlossaryEntry[]): Array<GlossaryEntry & { re: RegExp }> {
  return [...entries]
    .sort((a, b) => b.word.length - a.word.length)
    .map(e => ({ ...e, re: new RegExp(/^[\w-]+$/.test(e.word) ? `(?<![A-Za-z0-9_])${esc(e.word)}(?![A-Za-z0-9_])` : esc(e.word), 'g') }))
}
export type ExplainSize = 'one_screen' | 'standard' | 'large'
export type LintProblemKind = 'ref' | 'template' | 'term'

export interface LintProblem {
  kind: LintProblemKind
  detail: string
  /** term 命中时：命中的词与「改用」 */
  word?: string
  use?: string
  /** 只是建议，不影响 ok（term 恒为 true） */
  advice?: boolean
}

export interface LintResult {
  /** 只由 ref / template 决定；term 建议不影响 */
  ok: boolean
  /** 数据块里自报的篇幅（只作展示；没有数据块或没写为 null） */
  size: ExplainSize | null
  size_label: string | null
  /** 正文字数（只作展示，不设上限） */
  words: number
  /** S5 起不设字数上限，恒为 null（保留字段，向后兼容） */
  limit: null
  by_part: Record<string, number>
  problems: LintProblem[]
  /** 调用方给的改动规模（只回显，不再核篇幅下限） */
  changes: { files: number; lines: number | null } | null
  tool: string
}

export interface LintContext {
  /** 任务现有的检查项编号（C1..）；给了就要求引用的检查项都存在 */
  checks?: string[]
  /** 改动规模（只回显） */
  changes?: { files: number; lines?: number | null } | null
  glossary: readonly GlossaryEntry[]
}

export const LINT_TOOL = 'gix explain_lint v2（只核引用与技术完整性）'

const SIZE_OF: Record<string, ExplainSize> = {
  一屏版: 'one_screen',
  标准版: 'standard',
  大版: 'large',
  one_screen: 'one_screen',
  standard: 'standard',
  large: 'large',
}
export const SIZE_LABEL: Record<ExplainSize, string> = { one_screen: '一屏版', standard: '标准版', large: '大版' }

const PATH_RE = /[\w.-]+\/[\w./-]*\w\.(?:ts|tsx|js|jsx|json|md|css|html|py|go|swift|kt|java)\b|\b\w+\.(?:ts|tsx|js|jsx)\b/g
export const CODE_REF_RE = /^code:[\w./-]+\.\w+:\d+(?:-\d+)?$/
export const CHECK_REF_RE = /^check:C\d+$/
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
const EXTERNAL_URL = /^(https?:)?\/\//i
/** 样式里引外部资源：url(http…) / url(//…) / @import */
const CSS_EXTERNAL = /url\(\s*['"]?\s*((?:https?:)?\/\/[^'")\s]+)|@import\s+(?:url\()?\s*['"]?([^'")\s;]+)/gi

const hasClass = (a: Record<string, string>, c: string) => !!a.class && a.class.split(/\s+/).includes(c)

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|#39);/gi, (_m, e: string) => {
    e = e.toLowerCase()
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[e] ?? ''
  })
}
function attrs(s: string): Record<string, string> {
  const o: Record<string, string> = {}
  const re = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) o[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '')
  return o
}

/** 字数（只作展示）：每个汉字 1；连写的字母数字 1 串算 1；标点空格不算 */
export function countWords(s: string): number {
  const cjk = (s.match(/[㐀-䶿一-鿿豈-﫿]/g) || []).length
  const lat = (s.match(/[A-Za-z0-9]+(?:[.\-+'%][A-Za-z0-9]+)*%?/g) || []).length
  return cjk + lat
}

interface Frame {
  tag: string
  a: Record<string, string>
  ref?: RefEl
}
interface RefEl {
  ref: string
  text: string
}

interface Parsed {
  partText: Record<string, string>
  counted: string
  visible: Array<{ text: string; inSvg: boolean }>
  refs: RefEl[]
  external: string[]
  scripts: string[]
  dataBlock: string | null
  hasWrap: boolean
  /** 有没有能看的东西（正文文字、图或图片） */
  hasContent: boolean
}

function cssExternal(css: string, out: string[]): void {
  CSS_EXTERNAL.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = CSS_EXTERNAL.exec(css))) {
    if (m[1]) out.push('样式 url(' + m[1] + ')')
    else if (m[2]) out.push('样式 @import ' + m[2])
  }
}

function parse(html: string): Parsed {
  const tokRe =
    /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>|<style\b[^>]*>([\s\S]*?)<\/style\s*>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^>]*?)?)\s*(\/?)>|([^<]+)/g
  const stack: Frame[] = []
  const R: Parsed = { partText: {}, counted: '', visible: [], refs: [], external: [], scripts: [], dataBlock: null, hasWrap: false, hasContent: false }
  const has = (pred: (f: Frame) => boolean) => stack.some(pred)
  const isWrap = (f: Frame) => hasClass(f.a, 'wrap')
  let m: RegExpExecArray | null
  while ((m = tokRe.exec(html))) {
    if (m[0].startsWith('<!--')) continue
    if (m[0].startsWith('<style')) {
      cssExternal(m[3] ?? '', R.external)
      continue
    }
    if (m[0].startsWith('<script')) {
      const a = attrs(m[1] || '')
      if (a.id === 'gix-explain') R.dataBlock = m[2] ?? null
      else R.scripts.push(m[2] ?? '')
      if (a.src) R.external.push('script src=' + a.src)
      continue
    }
    if (m[8] !== undefined) {
      const raw = decode(m[8])
      if (!raw.trim()) continue
      const inHead = has(f => f.tag === 'head' || f.tag === 'title')
      if (!inHead) {
        R.hasContent = true
        R.visible.push({ text: raw, inSvg: has(f => f.tag === 'svg') })
      }
      for (const f of stack) if (f.ref) f.ref.text += raw
      // 字数只作展示：有 .wrap 时只数 .wrap 里的；图里的字、标题、代码、可点引用不计
      const inBody = R.hasWrap ? has(isWrap) : !inHead
      const nocount = has(f => f.tag === 'svg' || f.tag === 'h2' || f.tag === 'code' || f.tag === 'pre' || 'data-nocount' in f.a || 'data-ref' in f.a)
      if (inBody && !nocount) {
        R.counted += raw + '\n'
        const partF = stack.find(f => f.a['data-part'])
        if (partF) R.partText[partF.a['data-part']!] = (R.partText[partF.a['data-part']!] || '') + raw + '\n'
      }
      continue
    }
    const close = m[4] === '/'
    const tag = m[5]!.toLowerCase()
    if (close) {
      let i = stack.length - 1
      while (i >= 0 && stack[i]!.tag !== tag) i--
      if (i >= 0) stack.length = i
      continue
    }
    const a = attrs(m[6] || '')
    for (const k of ['src', 'href', 'srcset', 'poster', 'data', 'action', 'xlink:href'])
      if (a[k] && EXTERNAL_URL.test(a[k]!.trim())) R.external.push(`${tag} ${k}=${a[k]}`)
    if (tag === 'link' && a.rel && /stylesheet/i.test(a.rel) && !R.external.some(x => x.startsWith('link '))) R.external.push('link stylesheet')
    if (a.style) cssExternal(a.style, R.external)
    if (tag === 'svg' || tag === 'img' || tag === 'canvas') R.hasContent = true
    const frame: Frame = { tag, a }
    if (isWrap(frame)) R.hasWrap = true
    if ('data-ref' in a) {
      frame.ref = { ref: a['data-ref']!, text: '' }
      R.refs.push(frame.ref)
    }
    if (!VOID.has(tag) && m[7] !== '/') stack.push(frame)
  }
  return R
}

interface DataBlock {
  size?: string
  type?: string
  attention?: unknown[]
  checks?: Array<{ id: string }>
  gaps?: Array<{ id: string; name: string }>
  refs?: Array<{ ref: string; label: string }>
  scope_files?: string[]
}

/** 数据块（没有或解析不了返回 null） */
/**
 * 「列宽塌掉」（gix#10011 plan-v5 的「动了哪里」）：ul.checks 的每行按三列排（编号 44px / 类别 104px / 说明），
 * 一行不以检查项编号（data-ref="check:" 或 class="no"）开头，内容就落进窄列。返回这样的行数。
 */
export function squeezedChecks(html: string): number {
  let n = 0
  for (const ul of html.matchAll(/<ul\b[^>]*class\s*=\s*["'][^"']*\bchecks\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/gi))
    for (const li of ul[1]!.matchAll(/<li\b[^>]*>\s*(<[^>]+>)?/gi)) {
      const first = li[1] ?? ''
      if (!/data-ref\s*=\s*["']check:/i.test(first) && !/class\s*=\s*["'][^"']*\bno\b/i.test(first)) n++
    }
  return n
}

export function explainDataBlock(html: string): DataBlock | null {
  const d = parse(html).dataBlock
  if (!d) return null
  try {
    return JSON.parse(d) as DataBlock
  } catch {
    return null
  }
}

/** 核对一份图解 */
export function lintExplain(html: string, ctx: LintContext): LintResult {
  const R = parse(html)
  const problems: LintProblem[] = []
  const P = (kind: LintProblemKind, detail: string, extra: Partial<LintProblem> = {}) => problems.push({ kind, detail, ...extra })

  /* 数据块可选：有就用来核引用；写坏了（不是 JSON）算模板问题，免得引用核对悄悄失效 */
  let D: DataBlock | null = null
  if (R.dataBlock !== null && R.dataBlock.trim())
    try {
      const v = JSON.parse(R.dataBlock) as unknown
      if (v && typeof v === 'object' && !Array.isArray(v)) D = v as DataBlock
      else P('template', '数据块 #gix-explain 不是 JSON 对象（数据块可以不写；写了就要是合法 JSON 对象）')
    } catch {
      P('template', '数据块 #gix-explain 不是合法 JSON（数据块可以不写；写了就要能解析）')
    }
  const size: ExplainSize | null = D && typeof D.size === 'string' ? (SIZE_OF[D.size] ?? null) : null

  /* 1 引用（真不真）：格式对、检查项在任务里存在（没有任务上下文时对数据块 checks） */
  const taskChecks = ctx.checks ? new Set(ctx.checks) : null
  const declared = D && Array.isArray(D.checks) ? new Set(D.checks.map(c => c?.id).filter((x): x is string => typeof x === 'string')) : null
  const reported = new Set<string>()
  for (const ref of R.refs) {
    if (!CODE_REF_RE.test(ref.ref) && !CHECK_REF_RE.test(ref.ref)) {
      P('ref', `引用格式不对：data-ref="${ref.ref}"（只认 code:路径:行 / code:路径:起-止 / check:C1）`)
      continue
    }
    if (!ref.ref.startsWith('check:')) continue
    const id = ref.ref.slice(6)
    if (reported.has(id)) continue
    if (taskChecks && !taskChecks.has(id)) {
      reported.add(id)
      P('ref', `引用了任务里不存在的检查项 ${id}（先 checks_upsert 加上，或改引用）`)
    } else if (!taskChecks && declared && !declared.has(id)) {
      reported.add(id)
      P('ref', `引用了数据块 checks 里没有的检查项 ${id}`)
    }
  }
  if (taskChecks && declared) for (const id of declared) if (!taskChecks.has(id) && !reported.has(id)) P('ref', `数据块 checks 里的 ${id} 在任务里不存在`)

  /* 2 技术完整性（能不能看）：图解托管在 GIX 上给人看，要有内容、不引外部资源、留高度回报 */
  if (!R.hasContent) P('template', '页面上没有能看的内容（没有文字、图或图片）')
  if (R.external.length) P('template', '引了外部资源（审阅页离线也要能看，样式、图、脚本都内联）：' + [...new Set(R.external)].join('；'))
  if (!/gix-height/.test(R.scripts.join('\n'))) P('template', '没有高度回报脚本（postMessage gix-height）：审阅页靠它把图解撑开，从参考示例拷头脚本')
  const squeezed = squeezedChecks(html)
  if (squeezed)
    P(
      'template',
      `${squeezed} 行套用了「怎么证明」的检查项列表（ul.checks：编号 / 类别 / 说明三列，第一列只有 44px），却不以检查项编号开头，文字会挤进窄列（每行五六个字）：「动了哪里」改用 ul.areas（见 TEMPLATE.md）`,
    )

  /* 3 技术名词（只作建议）：正文和图里的字都查；长词优先，同一处只报一次 */
  const terms = compileGlossary(ctx.glossary)
  const seen = new Set<string>()
  for (const v of R.visible) {
    let s = v.text
    for (const t of terms) {
      t.re.lastIndex = 0
      s = s.replace(t.re, hit => {
        const key = hit + (v.inSvg ? '@svg' : '')
        if (!seen.has(key)) {
          seen.add(key)
          P('term', `用了技术名词「${hit}」${v.inSvg ? '（图里）' : ''}${t.use ? `，可以改用：${t.use}` : ''}`, {
            word: t.word,
            ...(t.use ? { use: t.use } : {}),
            advice: true,
          })
        }
        return '\u0000'.repeat(hit.length)
      })
    }
    PATH_RE.lastIndex = 0
    let pm: RegExpExecArray | null
    while ((pm = PATH_RE.exec(v.text))) {
      const key = 'path:' + pm[0]
      if (!seen.has(key)) {
        seen.add(key)
        P('term', `正文里出现代码路径「${pm[0]}」：路径可以放进 data-ref，正文写大白话名称`, { advice: true })
      }
    }
  }

  const words = countWords(R.counted)
  const byPart: Record<string, number> = {}
  for (const k of Object.keys(R.partText)) byPart[k] = countWords(R.partText[k]!)
  const ch = ctx.changes ? { files: ctx.changes.files, lines: ctx.changes.lines ?? null } : null
  return {
    ok: !problems.some(blocking),
    size,
    size_label: size ? SIZE_LABEL[size] : null,
    words,
    limit: null,
    by_part: byPart,
    problems,
    changes: ch,
    tool: LINT_TOOL,
  }
}

/** 影响 ok 的问题（ref / template）；term 建议不算 */
export const blocking = (p: { kind: string; advice?: boolean }): boolean => !p.advice && p.kind !== 'term'

/** 一行摘要（给 next.text / attention） */
export function lintSummary(r: Pick<LintResult, 'ok' | 'size_label' | 'words' | 'problems'>): string {
  const head = `${r.size_label ? `${r.size_label} · ` : ''}${r.words} 字`
  const advice = r.problems.filter(p => !blocking(p)).length
  const tip = advice ? `，${advice} 条用词建议` : ''
  if (r.ok) return `${head} · 核对通过${tip}`
  const bad = r.problems.filter(blocking)
  const kinds = [...new Set(bad.map(p => KIND_LABEL[p.kind] ?? p.kind))].join('、')
  return `${head} · 核对没过（${bad.length} 处：${kinds}${tip}）`
}

/** 问题类别名；旧结果里可能还有 structure / words / size_floor，查不到时调用方退回 kind 本身 */
export const KIND_LABEL: Record<string, string> = { ref: '引用', template: '页面', term: '用词建议', structure: '结构', words: '字数', size_floor: '篇幅太小' }

#!/usr/bin/env node
/**
 * GLM 对话后端（ADR-0105）：薄协议的 GLM 包装进程——stdin 收上下文包（JSON），调 BigModel 的 Anthropic 兼容端点
 * （POST {ARCH_GLM_BASE_URL}/v1/messages，SSE 流式），把模型输出翻译成薄协议行写 stdout。与 fake-agent.mjs 同一契约：
 * 一行一个 JSON；模型文本里「{」开头的行原样透传（模型按包里 output 的协议直接输出 JSON 行），散文行包成 {"type":"text"}；
 * thinking 增量跳过；流结束输出 {"type":"done"}。
 *
 * 配置（环境变量，与 ARCH_AGENT_* 同一处）：
 *   ARCH_GLM_BASE_URL          缺省 https://open.bigmodel.cn/api/anthropic
 *   ARCH_GLM_KEY_FILE          密钥文件；缺省 ~/.archdeck/glm-api-key；读不到时兜底解析 ~/.zcode/v2/provider_config.json 的 bigmodel-api key
 *   ARCH_AGENT_MODEL[_<模式>]   缺省 glm-5.3-flash（模式取包里的 request.mode：ASK / EDIT / RENARRATE / SAY）
 *   ARCH_AGENT_EFFORT[_<模式>]  缺省 high；映射到 GLM 档位 low/medium→low、high→high、xhigh/max→max，经 thinking.budget_tokens 传
 *   ARCH_GLM_MAX_TOKENS        缺省 32768
 * 密钥只从文件读（服务端 safeEnv 会剥掉名字像密钥的环境变量），不回显、不进日志。出错写 stderr、退出码 1。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE_URL = process.env.ARCH_GLM_BASE_URL?.trim() || 'https://open.bigmodel.cn/api/anthropic'
const DEFAULT_MODEL = 'glm-5.3-flash'
const DEFAULT_EFFORT = 'high'
const MAX_TOKENS = Number(process.env.ARCH_GLM_MAX_TOKENS) > 0 ? Number(process.env.ARCH_GLM_MAX_TOKENS) : 32768
/** archdeck 的强度档位（AGENT_EFFORTS）→ thinking 预算（GLM 档位 low/high/max 以预算大小体现） */
const EFFORT_BUDGET = { low: ['low', 4096], medium: ['low', 4096], high: ['high', 16384], xhigh: ['max', 32768], max: ['max', 32768] }

const die = (message) => {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}
const line = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`)

const readStdin = () =>
  new Promise(resolve => {
    let buf = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', c => (buf += c))
    process.stdin.on('end', () => resolve(buf))
  })

/** 密钥：显式文件 → ~/.archdeck/glm-api-key → ZCode 的提供者配置（都在本机，不进仓库） */
function readKey(env) {
  const file = env.ARCH_GLM_KEY_FILE?.trim() || path.join(os.homedir(), '.archdeck', 'glm-api-key')
  try {
    const key = fs.readFileSync(file, 'utf8').trim()
    if (key) return key
  } catch {
    /* 落到 ZCode 配置兜底 */
  }
  try {
    const findKey = o => {
      if (!o || typeof o !== 'object') return null
      if (typeof o.apiKey === 'string' && o.apiKey.trim()) return o.apiKey.trim()
      for (const v of Object.values(o)) {
        const hit = findKey(v)
        if (hit) return hit
      }
      return null
    }
    const raw = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.zcode', 'v2', 'provider_config.json'), 'utf8'))
    return findKey(raw.providers?.['bigmodel-api'] ?? raw) ?? null
  } catch {
    return null
  }
}

/** 文本增量按行翻译成薄协议（``` 围栏丢掉、{ 开头原样透传）；返回没成行的余量。state.doneSeen 记模型自己说了 done */
function emitText(buf, flush, state) {
  let s = buf
  if (!flush) {
    const nl = s.lastIndexOf('\n')
    if (nl < 0) return buf
    s = s.slice(0, nl + 1)
  }
  for (const l of s.split('\n')) {
    const t = l.trim()
    if (!t || t.startsWith('```')) continue
    // 「{」开头的行原样透传——它就是薄协议行；坏 JSON 由服务端的逐行读法记成 invalid 块，包装进程不判
    if (t.startsWith('{')) {
      try {
        if (JSON.parse(t)?.type === 'done') state.doneSeen = true
      } catch {
        /* 坏 JSON 不判 */
      }
      process.stdout.write(`${t}\n`)
    } else line({ type: 'text', text: `${l}\n` })
  }
  return flush ? '' : buf.slice(s.length)
}

async function turn(pack, env) {
  const mode = String(pack?.request?.mode ?? 'ask').toUpperCase()
  const model = env[`ARCH_AGENT_MODEL_${mode}`]?.trim() || env.ARCH_AGENT_MODEL?.trim() || DEFAULT_MODEL
  const effort = [env[`ARCH_AGENT_EFFORT_${mode}`]?.trim(), env.ARCH_AGENT_EFFORT?.trim()].find(v => v && v in EFFORT_BUDGET) ?? DEFAULT_EFFORT
  const [, budget] = EFFORT_BUDGET[effort]

  const system = [...(pack?.boundaries ?? []), ...(pack?.output ?? [])].join('\n')
  const images = (pack?.images ?? []).flatMap(im => {
    try {
      return [{ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: fs.readFileSync(im.path).toString('base64') } }]
    } catch {
      return []
    }
  })
  const text =
    [
      '你是架构台（archdeck）里的对话助手。下面是这一轮的上下文包（JSON）。',
      '按 output 里的薄协议作答：只输出 JSON 行，一行一个，不要输出别的文字、不要用代码围栏。',
      '',
      JSON.stringify(pack, null, 2),
    ].join('\n') + '\n'

  const body = drop => ({
    model,
    max_tokens: MAX_TOKENS,
    stream: true,
    ...(drop !== 'thinking' ? { thinking: { type: 'enabled', budget_tokens: budget } } : {}),
    ...(system ? { system } : {}),
    messages: [
      {
        role: 'user',
        content: [...(drop === 'images' ? [] : images), { type: 'text', text }],
      },
    ],
  })

  const key = readKey(env)
  if (!key) die('读不到 GLM 密钥：把密钥写进 ~/.archdeck/glm-api-key（或用 ARCH_GLM_KEY_FILE 指定文件）')
  const call = async b => {
    const res = await fetch(`${BASE_URL}/v1/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(b),
    })
    return res
  }

  let res = await call(body())
  if (res.status === 400) {
    // 端点不认的字段就退一步：thinking 不认去 thinking、图片不收去图片（各重试一次）
    const err = await res.text().catch(() => '')
    if (/thinking/i.test(err)) res = await call(body('thinking'))
    else if (images.length && /image|media/i.test(err)) {
      line({ type: 'text', text: '（这一轮的图片模型不收，已忽略图片）\n' })
      res = await call(body('images'))
    }
  }
  if (!res.ok || !res.body) {
    const detail = (await res.text().catch(() => '')).slice(0, 400) || `HTTP ${res.status}`
    die(`GLM 请求失败（HTTP ${res.status}）：${detail}`)
  }

  // SSE：event/data 两行一组；text_delta 按行拆给薄协议，thinking_delta 跳过，message_stop 收尾
  let buf = ''
  let sse = ''
  const state = { doneSeen: false }
  const decode = new TextDecoder('utf8')
  const handle = data => {
    let m
    try {
      m = JSON.parse(data)
    } catch {
      return
    }
    if (m.type === 'content_block_delta' && m.delta?.type === 'text_delta' && typeof m.delta.text === 'string') {
      buf = emitText((buf += m.delta.text), false, state)
    } else if (m.type === 'error') {
      die(`GLM 流里报错：${typeof m.error?.message === 'string' ? m.error.message : JSON.stringify(m.error)}`)
    }
  }
  for await (const chunk of res.body) {
    sse += decode.decode(chunk, { stream: true })
    let nl
    while ((nl = sse.indexOf('\n')) >= 0) {
      const raw = sse.slice(0, nl).trim()
      sse = sse.slice(nl + 1)
      if (raw.startsWith('data:')) handle(raw.slice(5).trim())
    }
  }
  emitText(buf, true, state)
  // 模型自己说了 done 就不补；没说（或只有散文）补一个收尾
  if (!state.doneSeen) line({ type: 'done' })
}

const input = await readStdin()
let pack = {}
try {
  pack = JSON.parse(input)
} catch {
  die('上下文包不是 JSON（期待服务端从 stdin 喂 arch-agent/1 的包）')
}
await turn(pack, process.env).catch(e => die(e instanceof Error ? e.message : String(e)))

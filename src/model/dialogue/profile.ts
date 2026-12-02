/**
 * 对话的模型与推理强度（DA-15、DL-59，ADR-0065）：按模式（问 / 改 / 重讲）各配一份，缺省继承本机 Claude Code 的设置。
 * 配置从环境变量读（与 ARCH_AGENT_COMMAND、ARCH_AGENT_TIMEOUT_MS 同一处）：ARCH_AGENT_MODEL / ARCH_AGENT_EFFORT 给全部模式，
 * ARCH_AGENT_MODEL_ASK|EDIT|RENARRATE、ARCH_AGENT_EFFORT_ASK|EDIT|RENARRATE 覆盖单个模式；强度不在表里的忽略（继承）。
 * 纯函数：解析配置与给显示用的一行字；起子进程时怎么传给 claude 在接入层。
 */
import type { DialogueMode } from './contextPack'

/** claude 命令行 --effort 认的几档 */
export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type AgentEffort = (typeof AGENT_EFFORTS)[number]

/** 一个模式用的模型与推理强度；没写的继承本机设置 */
export interface AgentProfile {
  model?: string
  effort?: AgentEffort
}

/** 页面要显示的：各模式的配置，与本机 Claude Code 设置里的缺省（读不到的为空） */
export interface AgentSettings {
  modes: Record<DialogueMode, AgentProfile>
  local: AgentProfile
}

const MODES: readonly DialogueMode[] = ['ask', 'edit', 'renarrate', 'say']
const isEffort = (x: unknown): x is AgentEffort => typeof x === 'string' && (AGENT_EFFORTS as readonly string[]).includes(x)
const clean = (x: string | undefined) => (x?.trim() ? x.trim() : undefined)

/** DL-59：从环境变量读各模式的配置（单个模式的覆盖全部的） */
export function agentProfiles(env: Readonly<Record<string, string | undefined>>): Record<DialogueMode, AgentProfile> {
  const out = {} as Record<DialogueMode, AgentProfile>
  for (const m of MODES) {
    const key = m.toUpperCase()
    const model = clean(env[`ARCH_AGENT_MODEL_${key}`]) ?? clean(env.ARCH_AGENT_MODEL)
    const effort = [clean(env[`ARCH_AGENT_EFFORT_${key}`]), clean(env.ARCH_AGENT_EFFORT)].find(isEffort)
    out[m] = { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
  }
  return out
}

/** 本机 Claude Code 设置（settings.json）里的模型与强度——只取这两项 */
export function localProfile(settings: unknown): AgentProfile {
  const o = settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {}
  const model = typeof o.model === 'string' ? clean(o.model) : undefined
  return { ...(model ? { model } : {}), ...(isEffort(o.effortLevel) ? { effort: o.effortLevel } : {}) }
}

/** 模型名的短写：去掉 claude- 前缀 */
const short = (model: string) => model.replace(/^claude-/, '')

/**
 * DL-59：对话标签上的一行——「模型 · 强度」；继承的标「本机」，本机设置里也没有的写「本机缺省」。
 * title 写全：哪个模式、模型与强度各从哪里来、怎么配
 */
export function profileLabel(mode: DialogueMode, settings: AgentSettings): { text: string; title: string } {
  const p = settings.modes[mode]
  const model = p.model ? short(p.model) : settings.local.model ? `${short(settings.local.model)}（本机）` : '本机缺省模型'
  const effort = p.effort ?? (settings.local.effort ? `${settings.local.effort}（本机）` : '本机缺省强度')
  const NAME: Record<DialogueMode, string> = { ask: '问', edit: '改', renarrate: '重讲', say: '说' }
  return {
    text: `${model} · ${effort}`,
    title: `「${NAME[mode]}」用的模型 ${p.model ?? '继承本机设置'}、推理强度 ${p.effort ?? '继承本机设置'}；按模式配置见 ARCH_AGENT_MODEL_${mode.toUpperCase()} / ARCH_AGENT_EFFORT_${mode.toUpperCase()}`,
  }
}

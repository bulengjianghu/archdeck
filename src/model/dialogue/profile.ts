/**
 * 对话的模型与推理强度（DA-15、DL-59，ADR-0065；ADR-0105 后端改 GLM）：按模式（问 / 改 / 重讲 / 说）各配一份，
 * 缺省继承本机 GLM 缺省档（glm-5.3-flash · high，包装进程 scripts/agent/glm-agent.mjs 同一缺省）。
 * 配置从环境变量读（与 ARCH_AGENT_COMMAND、ARCH_AGENT_TIMEOUT_MS 同一处）：ARCH_AGENT_MODEL / ARCH_AGENT_EFFORT 给全部模式，
 * ARCH_AGENT_MODEL_ASK|EDIT|RENARRATE、ARCH_AGENT_EFFORT_ASK|EDIT|RENARRATE 覆盖单个模式；强度不在表里的忽略（继承）。
 * 纯函数：解析配置与给显示用的一行字；环境变量怎么传给包装进程在接入层。
 */
import type { DialogueMode } from './contextPack'

/** 推理强度认的几档 */
export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type AgentEffort = (typeof AGENT_EFFORTS)[number]

/** 本机 GLM 缺省档（与 scripts/agent/glm-agent.mjs 的缺省一致，改要两处一起改） */
export const GLM_DEFAULT_PROFILE: AgentProfile = { model: 'glm-5.3-flash', effort: 'high' }

/** 一个模式用的模型与推理强度；没写的继承本机 GLM 缺省档 */
export interface AgentProfile {
  model?: string
  effort?: AgentEffort
}

/** 页面要显示的：各模式的配置，与本机 GLM 缺省档 */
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

/** 本机 GLM 缺省档：全局环境变量配了用配置的，没配用缺省（glm-5.3-flash · high） */
export function localGlmProfile(env: Readonly<Record<string, string | undefined>>): AgentProfile {
  const model = clean(env.ARCH_AGENT_MODEL) ?? GLM_DEFAULT_PROFILE.model
  const effort = [clean(env.ARCH_AGENT_EFFORT)].find(isEffort) ?? GLM_DEFAULT_PROFILE.effort
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
}

/**
 * DL-59：对话标签上的一行——「模型 · 强度」；继承的标「本机缺省」。
 * title 写全：哪个模式、模型与强度各从哪里来、怎么配
 */
export function profileLabel(mode: DialogueMode, settings: AgentSettings): { text: string; title: string } {
  const p = settings.modes[mode]
  const model = p.model ?? settings.local.model ?? GLM_DEFAULT_PROFILE.model!
  const effort = p.effort ?? settings.local.effort ?? GLM_DEFAULT_PROFILE.effort!
  const NAME: Record<DialogueMode, string> = { ask: '问', edit: '改', renarrate: '重讲', say: '说' }
  return {
    text: `${model} · ${effort}`,
    title: `「${NAME[mode]}」用的模型 ${p.model ?? `本机缺省（${settings.local.model ?? GLM_DEFAULT_PROFILE.model}）`}、推理强度 ${p.effort ?? `本机缺省（${settings.local.effort ?? GLM_DEFAULT_PROFILE.effort}）`}；按模式配置见 ARCH_AGENT_MODEL_${mode.toUpperCase()} / ARCH_AGENT_EFFORT_${mode.toUpperCase()}，全局见 ARCH_AGENT_MODEL / ARCH_AGENT_EFFORT`,
  }
}

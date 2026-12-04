/**
 * 对话的模型与推理强度（第二十三轮 R9，DA-15、DL-59，ADR-0065；ADR-0105 缺省档改 GLM）：按模式读配置、本机缺省档、对话标签上的一行；
 * 一轮实际用的随回答留下、随设计的转录读回。
 */
import { describe, expect, it } from 'vitest'
import { agentProfiles, GLM_DEFAULT_PROFILE, localGlmProfile, profileLabel, type AgentSettings, type TranscriptRecord } from '../../src/model'
import { dialogueTransition, EMPTY_DIALOGUE, transcriptEntries } from '../../src/state/desk/dialogue'

describe('DL-59 模型与推理强度', () => {
  it('按模式读：单个模式的覆盖全部的；强度只认 low / medium / high / xhigh / max；空白当没写', () => {
    expect(agentProfiles({ ARCH_AGENT_MODEL: ' sonnet ', ARCH_AGENT_MODEL_ASK: '  ', ARCH_AGENT_EFFORT_EDIT: 'xhigh', ARCH_AGENT_EFFORT: 'max' })).toEqual({
      ask: { model: 'sonnet', effort: 'max' },
      edit: { model: 'sonnet', effort: 'xhigh' },
      renarrate: { model: 'sonnet', effort: 'max' },
      say: { model: 'sonnet', effort: 'max' },
    })
    expect(agentProfiles({ ARCH_AGENT_EFFORT: 'fast' })).toEqual({ ask: {}, edit: {}, renarrate: {}, say: {} })
  })

  it('本机 GLM 缺省档：全局环境变量配了用配置的，没配用 glm-5.3-flash · high', () => {
    expect(localGlmProfile({})).toEqual(GLM_DEFAULT_PROFILE)
    expect(localGlmProfile({ ARCH_AGENT_MODEL: 'glm-5.3', ARCH_AGENT_EFFORT: 'max' })).toEqual({ model: 'glm-5.3', effort: 'max' })
    expect(localGlmProfile({ ARCH_AGENT_MODEL: '  ', ARCH_AGENT_EFFORT: 'turbo' })).toEqual(GLM_DEFAULT_PROFILE)
  })

  it('对话标签上的一行：配置的照写；没配的落到本机缺省档，没有缺省档时落到 GLM 缺省', () => {
    const s: AgentSettings = {
      modes: { ask: {}, edit: { model: 'glm-5.3', effort: 'high' }, renarrate: { effort: 'low' }, say: {} },
      local: { model: 'glm-5.3-flash', effort: 'high' },
    }
    expect(profileLabel('edit', s).text).toBe('glm-5.3 · high')
    expect(profileLabel('ask', s).text).toBe('glm-5.3-flash · high')
    expect(profileLabel('renarrate', { ...s, local: { model: 'glm-5.3-flash', effort: 'max' } }).text).toBe('glm-5.3-flash · low')
    expect(profileLabel('ask', s).title).toContain('ARCH_AGENT_MODEL_ASK')
  })

  it('一轮实际用的模型与强度随回答留下；设计里落盘的读回时也带着', () => {
    const sent = dialogueTransition({ ...EMPTY_DIALOGUE }, { type: 'send', input: { text: 'x', mode: 'ask', images: [] } })
    const done = dialogueTransition(sent, { type: 'event', event: { turn: 's-t1', type: 'done', blocks: [], agent: { model: 'glm-5.3-flash', effort: 'high' } } })
    expect(done.transcript.at(-1)).toMatchObject({ role: 'agent', agent: { model: 'glm-5.3-flash', effort: 'high' } })
    const rec: TranscriptRecord = {
      turn: 't1',
      request: { mode: 'ask', anchor: { kind: 'none' }, text: 'x', images: [] },
      result: { type: 'done', blocks: [], agent: { model: 'glm-5.3-flash' } },
    }
    expect(transcriptEntries([rec])[1]).toMatchObject({ role: 'agent', agent: { model: 'glm-5.3-flash' } })
  })
})

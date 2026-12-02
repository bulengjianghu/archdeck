/**
 * 对话的模型与推理强度（第二十三轮 R9，DA-15、DL-59，ADR-0065）：按模式读配置、本机设置只取两项、对话标签上的一行；
 * 一轮实际用的随回答留下、随设计的转录读回。
 */
import { describe, expect, it } from 'vitest'
import { agentProfiles, localProfile, profileLabel, type AgentSettings, type TranscriptRecord } from '../../src/model'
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

  it('本机设置只取 model 与 effortLevel', () => {
    expect(localProfile({ model: 'opus', effortLevel: 'high', env: { X: 1 } })).toEqual({ model: 'opus', effort: 'high' })
    expect(localProfile({ effortLevel: 'turbo' })).toEqual({})
    expect(localProfile(null)).toEqual({})
  })

  it('对话标签上的一行：配置的照写（模型去掉 claude- 前缀）；继承的标「本机」；本机也没有的写「本机缺省」', () => {
    const s: AgentSettings = { modes: { ask: {}, edit: { model: 'claude-fable-5-2', effort: 'high' }, renarrate: { effort: 'low' }, say: {} }, local: { effort: 'medium' } }
    expect(profileLabel('edit', s).text).toBe('fable-5-2 · high')
    expect(profileLabel('ask', s).text).toBe('本机缺省模型 · medium（本机）')
    expect(profileLabel('renarrate', { ...s, local: { model: 'opus' } }).text).toBe('opus（本机） · low')
    expect(profileLabel('ask', s).title).toContain('ARCH_AGENT_MODEL_ASK')
  })

  it('一轮实际用的模型与强度随回答留下；设计里落盘的读回时也带着', () => {
    const sent = dialogueTransition({ ...EMPTY_DIALOGUE }, { type: 'send', input: { text: 'x', mode: 'ask', images: [] } })
    const done = dialogueTransition(sent, { type: 'event', event: { turn: 's-t1', type: 'done', blocks: [], agent: { model: 'claude-opus-5-5', effort: 'high' } } })
    expect(done.transcript.at(-1)).toMatchObject({ role: 'agent', agent: { model: 'claude-opus-5-5', effort: 'high' } })
    const rec: TranscriptRecord = {
      turn: 't1',
      request: { mode: 'ask', anchor: { kind: 'none' }, text: 'x', images: [] },
      result: { type: 'done', blocks: [], agent: { model: 'claude-opus-5-5' } },
    }
    expect(transcriptEntries([rec])[1]).toMatchObject({ role: 'agent', agent: { model: 'claude-opus-5-5' } })
  })
})

/**
 * 答案一键变设计稿（DA-14、DL-58，ADR-0065）：问答卡上「画成设计稿」的那一轮输入——「按方案 X 画」加上原问答。
 * 对话不记前几轮（每轮的上下文包只有这一问），所以原问答随输入带上：问题原文、回答的段落（超出截断）、这个方案的 plan。纯函数。
 */
import type { AnswerOption, AnswerPart } from './protocol'

/** 原问答里回答的段落最多带多少字（超出截断） */
export const DRAW_ANSWER_LIMIT = 1500

export function drawRequest(option: AnswerOption, question: string, parts: readonly AnswerPart[]): string {
  const answer = parts.map(p => `${p.inferred ? '（推断）' : ''}${p.text.trim()}`).join('\n\n')
  const cut = answer.length > DRAW_ANSWER_LIMIT ? `${answer.slice(0, DRAW_ANSWER_LIMIT)}…（截断）` : answer
  return [
    `按「${option.label}」画成设计稿：${option.plan}`,
    '',
    '——原问答（供参考，按上面的方案画；草图里已有的改动不要重复）——',
    `问：${question.trim()}`,
    `答：${cut}`,
  ].join('\n')
}

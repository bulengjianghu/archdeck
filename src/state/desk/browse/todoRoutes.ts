/**
 * 核对条目的去向（A5，底稿 §14.4；W4 接口约定 55 §1、§4）：核对标签只读，要人决定的和要派的活都经 GIX。
 *   待确认（需复核 / 确认过期）→ R1 说明书决定请求（X6 `confirm_owned`，`after: [review]` + `modules`，同意后执行机跑 arch review）；
 *   人拥有文件的改动（owned.*）→ R1（`after: [own]`，执行机跑 arch own --files）；
 *   其余待修 → R4 线索（X11 `type: fix`）；
 *   提示 → 不出架构台（null）。
 * 纯函数：同一条目算出同一个 request_id（键 + 内容），重复发 GIX 返回原来那份回执，页面据此查「在 GIX：K-n / L-n / 任务号」。
 * 另有 A9 设计信息条的「拆成任务」（R3，X11 `type: design`）：设计按「设计 ID + 认可时刻」、持久草图按「草图 + 指令全文」定 request_id。
 */
import { moduleName, requestId, type DecisionRequest, type LeadRequest, type ModelIndex } from '@/model'
import type { TodoItem } from './todo'

/** 页面发给开发服务器的主体：project / repo / schemaVersion / kind 由开发服务器补（vite/gixPlugin.ts） */
export type DecisionBody = Omit<DecisionRequest, 'schemaVersion' | 'kind' | 'project' | 'repo'>
export type LeadBody = Omit<LeadRequest, 'schemaVersion' | 'kind' | 'project' | 'source'> & { source: Omit<LeadRequest['source'], 'archProject'> }

export type TodoRoute = { via: 'decision'; request_id: string; body: DecisionBody } | { via: 'lead'; request_id: string; body: LeadBody }

/** 人拥有文件的返工项 id：`owned:<code>:<文件>:<路径>:<说明>`（rework/list.ts） */
const ownedFile = (item: TodoItem): string | null => {
  const id = item.reworkId ?? item.key
  if (!id.startsWith('owned:')) return null
  return id.split(':')[2] || null
}

/** X11 source.ref（C-7）：描述的 system.source.commit；没写为 current */
export const describedAt = (index: Pick<ModelIndex, 'model'> | null | undefined): string => index?.model.system.source?.commit || 'current'

/** 去向；提示没有去向 */
export function todoRoute(project: string, index: ModelIndex, item: TodoItem): TodoRoute | null {
  if (item.group === 'hint') return null
  const anchors = item.module && item.module !== index.rootId ? [`m:${item.module}`] : []
  const where = item.module ? (item.module === index.rootId ? index.model.system.name : moduleName(index, item.module)) : index.model.system.name
  const content = `${item.key}\n${item.text}\n${item.detail ?? ''}`
  const owned = ownedFile(item)
  if (item.group === 'confirm' || owned) {
    const request_id = requestId(project, 'confirm_owned', content)
    const file = owned ?? (item.module ? index.modules.get(item.module)?.src.file : undefined)
    const body: DecisionBody = {
      request_id,
      type: 'confirm_owned',
      title: owned ? `确认人拥有的文件「${owned}」的改动` : `确认「${where}」的描述改动`,
      situation: [item.text, item.detail].filter(Boolean).join('\n\n'),
      // 人拥有文件：带文件、diff 留空由执行机在描述仓库里算（57 C-2）。描述复核只带 modules：复核的对象是模块描述，
      // 核对条目的 detail 是给人看的「职责：−…+…」，不是补丁，放进 files[].diff 执行机会当补丁去打而落盘失败（联调 64 A-3）
      ...(owned && file ? { files: [{ path: file, change: 'modified' as const, diff: '' }] } : {}),
      // 人拥有文件 → 同意后执行机跑 arch own --files；描述复核 → arch review --modules（X6 after: review，59 §3 C-1）
      after: owned ? ['own'] : ['review'],
      ...(owned ? {} : { modules: [item.module ?? index.rootId] }),
      anchors,
      source: { arch_item: item.key, ...(file ? { at: `model/${project}/${file}` } : {}) },
    }
    return { via: 'decision', request_id, body }
  }
  const request_id = requestId(project, 'fix', content)
  return {
    via: 'lead',
    request_id,
    body: {
      request_id,
      type: 'fix',
      title: `说明书待修：${item.text}`,
      text: [`「${where}」${item.text}`, item.detail].filter(Boolean).join('\n\n'),
      // X11 source.ref（C-7，59 §3）：描述的 source.commit；描述没写时写 current
      source: { ref: describedAt(index), anchors, check: item.key },
    },
  }
}

/** A9：设计（已认可）或持久草图 → R3 线索。text 是任务单 / 展开指令全文（原话，GIX 只录成线索，立项照 GIX 流程） */
export function designLead(
  project: string,
  input: {
    target: { kind: 'design'; design: string; approvedAt: string | null } | { kind: 'persistent'; id: string }
    name: string
    text: string
    anchors?: readonly string[]
    /** X11 source.ref（C-7）：描述的 source.commit（describedAt）；缺省 current */
    ref?: string
  },
): { request_id: string; body: LeadBody } {
  const t = input.target
  // X11 source.design 写「<设计 ID>@<版本>」：设计的草图版本写 sketch，持久草图写 intent:<草图>
  const ref = t.kind === 'design' ? `${t.design}@sketch` : `intent:${t.id}`
  const request_id = requestId(project, 'design', t.kind === 'design' ? `${ref}\n${t.approvedAt ?? ''}` : `${ref}\n${input.text}`)
  return {
    request_id,
    body: {
      request_id,
      type: 'design',
      title: t.kind === 'design' ? `按设计「${input.name}」拆任务` : `按持久草图「${input.name}」拆任务`,
      text: input.text,
      source: { ref: input.ref ?? 'current', anchors: [...(input.anchors ?? [])], design: ref },
    },
  }
}

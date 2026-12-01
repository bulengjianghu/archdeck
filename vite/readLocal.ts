/**
 * 项目列表的本地状态与「待你认可 N」（IA-26–IA-28，ADR-0095 决策 6；第二十八轮波 3 F）。
 * 件数取返工清单 error + warning——与页面 desk.todo.project.count、`arch issues` 同一份 reworkList 输入（经 agent 服务，同一缓存）；
 * 待你认可取设计的认可前检查单（designCanAccept，与 design status 同一个 checklistOf）。读不出时写原因，不写 0。
 */
import { awaitsApproval, isArchived, localCheckOf, type ProjectSummary } from '../src/model'
import type { ArchService } from '../scripts/agent/service'
import { designCanAccept } from '../scripts/agent/design'

/** 服务的「项目 X 读不到源码：<原因>」写成「读不到源码：<原因>」；其余写「代码事实读取失败：<原因>」 */
const reasonOf = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  const src = /读不到源码：(.+)$/.exec(m)?.[1]
  return src ? `读不到源码：${src}` : `代码事实读取失败：${m.split('\n')[0]}`
}

export function withLocal(svc: ArchService, p: ProjectSummary): ProjectSummary {
  let local: ProjectSummary['local']
  try {
    const { list } = svc.issues(p.id)
    const report = svc.load(p.id).report
    local = localCheckOf({ baseline: !!report.baseline, count: list.counts.error + list.counts.warning, added: report.gate.newViolations })
  } catch (e) {
    local = localCheckOf({ reason: reasonOf(e), baseline: false, count: 0, added: 0 })
  }
  const designs = p.designs.map(d => {
    if (isArchived(d.status) || d.status === 'accepted' || !d.sketch) return d
    try {
      return awaitsApproval(d.status, designCanAccept(svc, p.id, d.id)) ? { ...d, awaiting: true } : d
    } catch {
      return d
    }
  })
  return { ...p, local, designs, awaiting: designs.filter(d => d.awaiting).length }
}

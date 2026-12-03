<script setup lang="ts">
/**
 * 侧栏「设计」页（第二十八轮 IA-30、IA-31、IA-36、IA-41，ADR-0095；高保真 H11、H12）：只读——新建和修改由智能体执行（CLI / MCP）。
 * - 浏览（当前版本等）：长期约束（人拥有的持久草图，单击打开看）；推进中的设计（名称、状态胶囊、「挂在 X · N 张草图」，第二十八轮波 3 G），单击进入那份设计；
 *   已归档、已放弃折成一行（没有草图的旧设计打开最新一轮——版本下拉取消后它的入口在这里）。
 *   不放计数、不新建（IA-36）。
 * - 设计里：「‹ 全部设计」、设计名与状态、进度一行（第 k / 5 步 · 下一步，IA-41）、草图列表（当前张下面一句元信息人话摘要，IA-30）、
 *   设计记录（DesignRecord：决定 / 血缘 / 待定与决定记录两组）、设计说明、图解（缺图解的新模块交给智能体：复制指令；单个模块在图解标签里「重新讲 ›」，W5）。
 * 只读设计状态与编辑分组的只读派生、只发导航意图。
 */
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ROOT_MOUNT, isArchived, type DesignStatus } from '@/model'
import { useDesk } from '@/state/inject'
import { DESIGN_STATUS_LABELS, intentName } from '../shared/labels'
import { openSidePage, requestSidePage, useSideNav } from '../shared/navTab'
import DesignRecord from '../panel/DesignRecord.vue'
import CopyRef from '../shared/CopyRef.vue'

const desk = useDesk()
const router = useRouter()
const sideNav = useSideNav()
const e = desk.edit
const inDesign = computed(() => e.active.value && e.target?.kind === 'design')

// ── 浏览：全部设计 ──
const designs = computed(() => desk.versions.designs.value)
const active = computed(() => designs.value.filter(d => !isArchived(d.status)))
const implemented = computed(() => designs.value.filter(d => d.status === 'implemented'))
const abandoned = computed(() => designs.value.filter(d => d.status === 'abandoned'))
const doneOpen = ref(false)
const persistents = computed(() => e.lookup.intentIds.value)
const sheetCount = (d: { sketches?: unknown[] }) => d.sketches?.length ?? 0
/** 波 3 G：设计的挂载点写成人话——根写「根（改骨架）」，模块写名字（当前版本里没有时写 ID）；推不出时为空 */
const mountName = (mount: string | undefined) =>
  !mount ? '' : mount === ROOT_MOUNT ? '根（改骨架）' : (desk.index.value?.modules.get(mount)?.name ?? (e.active.value ? e.nameOf(mount) : mount))
const placeLine = (d: { mount?: string; sketches?: unknown[] }) => {
  const n = sheetCount(d)
  return d.mount ? `挂在${mountName(d.mount)} · ${n} 张草图` : `${n} 张草图`
}
function openDesign(id: string) {
  requestSidePage('design')
  const d = designs.value.find(x => x.id === id)
  const revision = d && !d.sketch && d.revisions.length ? d.revisions[d.revisions.length - 1].id : 'sketch'
  void router.push({ name: 'design', params: { project: desk.project!, design: id, revision } })
}
function openIntent(id: string) {
  void router.push({ name: 'intent', params: { project: desk.project!, intent: id } })
}
function allDesigns() {
  requestSidePage('design')
  void router.push({ name: 'project', params: { project: desk.project! } })
}

// ── 设计里：这份设计 ──
const info = computed(() => desk.versions.design.value)
const status = computed<DesignStatus | undefined>(() => e.approval.status.value ?? info.value?.status)
const sheets = computed(() => e.sheets.value.filter(s => !s.blank))
function go(mount: string) {
  const r = e.openMount(mount)
  if (!r.ok) e.notice.value = r.reason
}
/** IA-30：当前张的元信息人话摘要——有效到何时、替换哪份长期约束（候选按挂载点动态列出；无候选写原因） */
const metaLine = computed(() => {
  const s = e.session.value
  const def = e.sketch.value
  if (!s || !def) return ''
  const life = def.lifetime === 'persistent' ? '长期有效' : '实现前有效'
  const candidates = (e.ctx.value?.persistent ?? []).filter(p => p.def.mount === def.mount).map(p => intentName(p.def.id))
  const sup = def.supersedes
    ? `替换「${intentName(def.supersedes)}」`
    : candidates.length
      ? '不替换'
      : `不替换（${def.mount === ROOT_MOUNT ? '根上没有骨架' : '这个挂载点没有长期约束'}）`
  return `${life} · ${sup}`
})
/** IA-41（O16）：进度一行——起草 → 认可 → 任务单 → 实现 → 归档；当前步写一句下一步 */
const steps = computed(() => {
  const st = status.value
  const counts = e.approval.tasks.value?.counts
  if (st === 'implemented') return { k: 5, name: '已归档', next: '' }
  if (st === 'abandoned') return { k: 0, name: '已放弃', next: '' }
  if (st !== 'accepted') return { k: 1, name: '起草', next: '认可前检查', page: 'changes' as const }
  if (!counts || counts.done === 0) return { k: 3, name: '任务单', next: '把任务单交给智能体实现', page: 'changes' as const }
  if (counts.todo > 0) return { k: 4, name: '实现', next: `还有 ${counts.todo} 项待做`, page: 'changes' as const }
  return { k: 5, name: '归档', next: '任务单全 ✓：请智能体归档（带你的原话）' }
})
const recordCounts = computed(() => {
  const n = desk.record.notes.value
  return `决定 ${n.decisions.length} · 血缘 ${n.lineage.length} · 待定 ${n.open.filter(x => !x.closed).length}`
})
const recordOpen = ref(false)
/** W5：缺图解的新模块（检查单同一份）——批量交给智能体，单个在图解标签里「重新讲 ›」 */
const missing = computed(() => (e.checklist.value?.items ?? []).filter(x => x.kind === 'explainer' && x.module).map(x => x.module!))
const explainerRef = computed(
  () =>
    `请为设计「${info.value?.name ?? ''}」（${info.value?.id ?? ''}）里还没有图解的 ${missing.value.length} 个新模块写图解：${missing.value.join('、')}。` +
    `每个用 npm run arch -- explainer write --design ${info.value?.id ?? ''} --module <模块> 写入。`,
)
</script>

<template>
  <div class="design-page" data-testid="design-page">
    <!-- 设计里（H12） -->
    <template v-if="inDesign && info">
      <button class="back" data-testid="all-designs" @click="allDesigns">‹ 全部设计</button>
      <div class="who">
        <strong class="nm">{{ info.name }}</strong>
        <span v-if="status" class="chip" :class="status" data-testid="design-status">{{ DESIGN_STATUS_LABELS[status] }}</span>
      </div>
      <p class="sub muted">
        <code>{{ info.id }}</code
        ><template v-if="info.mount"> · 挂在{{ mountName(info.mount) }}</template> · {{ sheets.length }} 张草图
      </p>
      <p v-if="steps.k" class="steps" data-testid="design-steps">
        第 {{ steps.k }} / 5 步 <b>{{ steps.name }}</b
        ><template v-if="steps.next">
          · 下一步：<button v-if="steps.page" class="link" @click="openSidePage(sideNav, desk, steps.page)">{{ steps.next }} ›</button
          ><span v-else>{{ steps.next }}</span></template
        >
      </p>

      <section class="sec" data-testid="design-sheets">
        <h4>草图 · {{ sheets.length }}</h4>
        <ul class="rows">
          <li v-for="s in sheets" :key="s.mount" :class="{ on: s.current }">
            <button class="row" :data-mount="s.mount" :title="s.mount" @click="go(s.mount)">
              <span class="nm">{{ s.name }}</span>
              <span class="n muted">{{ s.modules }} 个</span>
            </button>
            <p v-if="s.current && metaLine" class="meta" data-testid="sheet-meta">{{ metaLine }}</p>
          </li>
        </ul>
      </section>

      <section class="sec" data-testid="design-record-sec">
        <h4>
          <button class="fold" :aria-expanded="recordOpen" @click="recordOpen = !recordOpen">{{ recordOpen ? '▾' : '▸' }} 设计记录</button>
        </h4>
        <p class="muted line">{{ recordCounts }}</p>
        <DesignRecord v-if="recordOpen" />
      </section>

      <section v-if="desk.notes.list.value.length" class="sec">
        <h4>设计说明 · {{ desk.notes.list.value.length }} <span class="tgt">目标态 · 未实现</span></h4>
        <ul class="rows" data-testid="design-notes">
          <li v-for="n in desk.notes.list.value" :key="n.file">
            <button class="row" :data-note="n.file" @click="desk.notes.open(n.file)">
              <span class="nm">{{ n.title }}</span>
            </button>
          </li>
        </ul>
      </section>

      <section class="sec" data-testid="design-explainers">
        <h4>图解</h4>
        <p v-if="missing.length" class="line">{{ missing.length }} 个新模块还没有图解 · <CopyRef :text="explainerRef" label="复制给智能体的指令" /></p>
        <p class="muted line">单个模块在图解标签里「重新讲 ›」</p>
      </section>
    </template>

    <!-- 浏览（H11） -->
    <template v-else>
      <p class="ro muted" data-testid="design-readonly">只读 · 新建和修改由智能体执行</p>
      <p v-if="persistents.length" class="line" data-testid="persistent-list">
        长期约束：<template v-for="(id, k) in persistents" :key="id"
          >{{ k ? '、' : '' }}<button class="link" :data-intent="id" @click="openIntent(id)">{{ intentName(id) }}</button></template
        ><span class="muted">（人拥有）</span>
      </p>
      <section class="sec">
        <h4>推进中</h4>
        <p v-if="!active.length" class="muted line">没有推进中的设计：让你的智能体新建一个（npm run arch -- design new）。</p>
        <ul class="rows">
          <li v-for="d in active" :key="d.id">
            <button class="row design" :data-design="d.id" data-testid="design-row" @click="openDesign(d.id)">
              <span class="nm">{{ d.name }}</span>
              <span class="chip" :class="d.status">{{ DESIGN_STATUS_LABELS[d.status] }}</span>
              <span class="n muted" data-testid="design-place">{{ placeLine(d) }}</span>
            </button>
          </li>
        </ul>
      </section>
      <section v-if="implemented.length || abandoned.length" class="sec">
        <h4>
          <button class="fold" :aria-expanded="doneOpen" @click="doneOpen = !doneOpen">
            {{ doneOpen ? '▾' : '▸' }} 已归档 · {{ implemented.length }}<template v-if="abandoned.length"> · 已放弃 · {{ abandoned.length }}</template>
          </button>
        </h4>
        <ul v-if="doneOpen" class="rows">
          <li v-for="d in [...implemented, ...abandoned]" :key="d.id">
            <button class="row design" :data-design="d.id" @click="openDesign(d.id)">
              <span class="nm">{{ d.name }}</span>
              <span class="chip" :class="d.status">{{ DESIGN_STATUS_LABELS[d.status] }}</span>
            </button>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.design-page {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px 16px;
  font-size: 13px;
}
.back,
.fold,
.link {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  cursor: pointer;
}
.back {
  align-self: flex-start;
  color: var(--text-2);
  font-size: 12px;
}
.link {
  color: var(--accent);
}
.who {
  display: flex;
  align-items: center;
  gap: 8px;
}
.who .nm {
  font-size: 14px;
}
.sub,
.line,
.ro {
  margin: 0;
  font-size: 12px;
}
.muted {
  color: var(--text-2);
}
.steps {
  margin: 0;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 12px;
}
.sec h4 {
  margin: 6px 0 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 4px 6px;
  border: none;
  border-radius: 6px;
  background: none;
  text-align: left;
  font-size: 12.5px;
  cursor: pointer;
}
.row:hover {
  background: var(--surface-2);
}
.on > .row {
  background: var(--accent-soft);
  color: var(--accent);
}
.row .nm {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.n {
  font-size: 11px;
}
.meta {
  margin: 2px 0 4px 12px;
  font-size: 11.5px;
  color: var(--text-2);
}
.chip {
  flex: none;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11px;
  line-height: 18px;
}
.chip.accepted {
  background: #ddf3e6;
  color: #17663a;
}
.chip.draft {
  background: #fdf3e1;
  color: #8a5608;
}
.tgt {
  margin-left: 4px;
  font-size: 11px;
  font-weight: 400;
  color: #8a5608;
}
</style>

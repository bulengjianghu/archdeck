<script setup lang="ts">
/**
 * 项目列表主页（IA-26–IA-28，ADR-0095 决策 6；第二十八轮波 3 F，高保真 H21）：一行一个项目——
 * 项目名 · 本地状态（未检查：原因 / 无待办 / 有待办 · 新增 k）· 「核对 N 件」（未检查写「—」不写 0）· 推进中的设计（含「待你认可 N」）· 打开 →。
 * 「待你认可」只计停在认可前、检查单无阻塞的设计，不与核对件数相加（IA-28）；健康度明细（违规、模块环、核心确认等，Q10、Q13、Z5）在状态的悬停或点开里。
 * 已归档的设计不列（DV-6），在项目里「设计」页查看。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { coldStartTarget } from '@/state/sync/router'
import { isArchived, type LocalCheck, type ProjectSummary } from '@/model'
import { DESIGN_STATUS_LABELS } from './shared/labels'

const projects = ref<ProjectSummary[]>([])
const status = ref<'loading' | 'ready' | 'error'>('loading')
const error = ref('')
const router = useRouter()
const route = useRoute()

async function load() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}projects.json`, { cache: 'no-store' })
    if (!res.ok) throw new Error(`读取项目列表失败：HTTP ${res.status}`)
    projects.value = await res.json()
    status.value = 'ready'
    void loadLocal()
    // R3（SK-26）冷启动：地址栏已是项目链接、路由却停在列表——数据到了按地址栏重新解析一次
    const to = coldStartTarget(window.location.hash, route.fullPath)
    if (to) void router.replace(to)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    status.value = 'error'
  }
}

/** IA-27：本地状态另取（要读全部代码事实与演化，冷启动慢）——到之前状态写「检查中…」 */
const checking = ref(false)
async function loadLocal() {
  checking.value = true
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}projects.json?local=1`, { cache: 'no-store' })
    if (res.ok) {
      const withLocal = (await res.json()) as ProjectSummary[]
      if (Array.isArray(withLocal)) projects.value = withLocal
    }
  } catch {
    // 取不到时按「未检查」写（localOf 的回退）
  } finally {
    checking.value = false
  }
}

// 开发态：任一项目的描述变化后刷新摘要
const onChanged = () => void load()
onMounted(() => {
  void load()
  import.meta.hot?.on('arch-model:changed', onChanged)
  document.addEventListener('mousedown', onDoc)
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  import.meta.hot?.off('arch-model:changed', onChanged)
  document.removeEventListener('mousedown', onDoc)
  window.removeEventListener('keydown', onKey, true)
})

const activeDesigns = (p: ProjectSummary) => (p.designs ?? []).filter(d => !isArchived(d.status))
const archivedCount = (p: ProjectSummary) => (p.designs ?? []).filter(d => isArchived(d.status)).length
const designLink = (p: ProjectSummary, d: ProjectSummary['designs'][number]) =>
  `/p/${encodeURIComponent(p.id)}/d/${encodeURIComponent(d.id)}/${d.sketch ? 'sketch' : encodeURIComponent(d.revisions[d.revisions.length - 1]?.id ?? 'sketch')}`

// ── IA-27：本地状态三态 ──
/** 开发服务器没附本地状态（静态构建等）时按「未检查」写原因 */
const localOf = (p: ProjectSummary): LocalCheck | null =>
  p.local ?? (checking.value ? null : { state: 'unchecked', reason: p.health?.note ?? '没有本地检查结果' })
const stateText = (l: LocalCheck | null) =>
  !l ? '检查中…' : l.state === 'unchecked' ? `未检查：${l.reason}` : l.state === 'clear' ? '无待办' : `有待办${l.added ? ` · 新增 ${l.added}` : ''}`
const stateClass = (l: LocalCheck | null) => (!l ? 'wait' : l.state === 'unchecked' ? 'no' : l.state === 'clear' ? 'ok' : 'todo')
/** 「核对 N 件」：未检查写「—」，不写 0 */
const countText = (l: LocalCheck | null) => (!l || l.state === 'unchecked' ? '—' : `${l.state === 'clear' ? 0 : l.count} 件`)

// ── 健康度明细（悬停或点开）：Q10 违规与环、Z5 核心确认、K6 未证实、G6/G7 归属、Q13 共用件、描述错误与提醒 ──
type Health = NonNullable<ProjectSummary['health']>
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`)
const violationText = (h: Health) => {
  const v = h.violations!
  return v.delta === null ? `${v.count}（无基线）` : `新增 ${v.new} · 存量 ${v.count}`
}
const violationTitle = (h: Health) => {
  const v = h.violations!
  const parts = [`计入门禁 ${v.count} 条`]
  if (v.delta !== null) parts.push(`新增 ${v.new}`, `已消除 ${v.resolved}`)
  else parts.push('没有基线：运行 npm run arch -- baseline 封存存量')
  if (v.allowed) parts.push(`已豁免 ${v.allowed}`)
  return parts.join('，')
}
const cycleTrend = (h: Health) => {
  const c = h.cycles!
  return c.baseline === null || c.cyclicity === c.baseline ? '' : c.cyclicity > c.baseline ? ' ↑' : ' ↓'
}
const cycleText = (h: Health) => `${h.cycles!.count}${h.cycles!.count ? ` · 最大 ${h.cycles!.maxSize}` : ''}${cycleTrend(h)}`
const cycleTitle = (h: Health) =>
  `模块环 ${h.cycles!.count} 个（不含容忍的环），最大 ${h.cycles!.maxSize} 个模块；环度 ${h.cycles!.cyclicity}${h.cycles!.baseline !== null ? `（基线 ${h.cycles!.baseline}）` : '（无基线）'}`
const sharedText = (s: NonNullable<Health['shared']>) =>
  `反向 ${s.reverse} · 体量 ${pct(s.lineRatio)}${s.over ? ' 超' : ''}${s.topFanIn ? ` · 入度 ${s.topFanIn.ca}` : ''}`
const sharedTitle = (s: NonNullable<Health['shared']>) =>
  `共用件 ${s.modules} 个：反向依赖 ${s.reverse} 条；行数占比 ${pct(s.lineRatio)}（阈值 ${pct(s.limits.lines)}）、修改占比 ${pct(s.changeRatio)}（阈值 ${pct(s.limits.changes)}）（Q13）${s.topFanIn ? `；入度最高的共用件 ${s.topFanIn.module}：扇入 ${s.topFanIn.ca}，占系统模块 ${pct(s.topFanIn.ratio)}（Q15）` : ''}`
const shortCommit = (c?: string) => (c && /^[0-9a-f]{12,}$/i.test(c) ? c.slice(0, 8) : c)

/** 明细浮层：悬停显示，单击钉住（再点或点外面 / Esc 收起） */
const hovered = ref<string | null>(null)
const pinned = ref<string | null>(null)
const tipOf = (id: string) => pinned.value === id || (!pinned.value && hovered.value === id)
const togglePin = (id: string) => (pinned.value = pinned.value === id ? null : id)
const tableRoot = ref<HTMLElement>()
function onDoc(e: MouseEvent) {
  if (pinned.value && !(e.target as HTMLElement | null)?.closest?.('.state-cell')) pinned.value = null
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && (pinned.value || hovered.value)) {
    pinned.value = hovered.value = null
  }
}
</script>

<template>
  <div class="home">
    <header class="hero">
      <h1>架构台</h1>
    </header>

    <p v-if="status === 'loading'" class="muted center">正在读取项目列表…</p>
    <div v-else-if="status === 'error'" class="center">
      <p class="err">{{ error }}</p>
      <button @click="load">重试</button>
    </div>
    <p v-else-if="projects.length === 0" class="muted center">
      还没有项目。在 <code>model/&lt;项目&gt;/system.yaml</code> 或被描述仓库的 <code>archdeck/system.yaml</code> 声明一个项目即可出现在这里。
    </p>

    <div v-else ref="tableRoot" class="card" role="table" aria-label="项目">
      <div class="tr th" role="row">
        <span role="columnheader">项目</span>
        <span role="columnheader">状态</span>
        <span role="columnheader">核对</span>
        <span role="columnheader">推进中的设计</span>
        <span role="columnheader"><span class="sr">打开</span></span>
      </div>
      <div v-for="p in projects" :key="p.id" class="tr project-row" role="row" :data-project="p.id">
        <span role="cell" class="name-cell">
          <RouterLink class="pname" :to="`/p/${encodeURIComponent(p.id)}`" :title="`${p.name}（${p.id}）${p.description ? `\n${p.description}` : ''}`">{{
            p.name
          }}</RouterLink>
        </span>
        <span role="cell" class="state-cell" @mouseenter="hovered = p.id" @mouseleave="hovered === p.id && (hovered = null)">
          <button
            class="st"
            :class="stateClass(localOf(p))"
            data-testid="project-state"
            :aria-expanded="tipOf(p.id)"
            aria-haspopup="dialog"
            :title="localOf(p)?.state === 'unchecked' ? stateText(localOf(p)) : undefined"
            @click="togglePin(p.id)"
            @focus="hovered = p.id"
            @blur="hovered === p.id && (hovered = null)"
          >
            {{ stateText(localOf(p)) }}
          </button>
          <div v-if="tipOf(p.id)" class="tip" role="dialog" :aria-label="`${p.name} 明细`" data-testid="project-health">
            <template v-if="p.health?.violations">
              <div class="r violations" :title="violationTitle(p.health)">
                <span class="k">违规</span><span>{{ violationText(p.health) }}</span>
              </div>
              <div class="r cycles" :title="cycleTitle(p.health)">
                <span class="k">模块环</span><span>{{ cycleText(p.health) }}</span>
              </div>
            </template>
            <div
              v-if="p.health?.reviewed"
              class="r"
              :title="`核心模块与第二级模块（Z4）：已确认 ${p.health.reviewed.reviewed} / ${p.health.reviewed.scope}，需复核 ${p.health.reviewed.stale}`"
            >
              <span class="k">核心确认</span
              ><span
                >{{ p.health.reviewed.reviewed }} / {{ p.health.reviewed.scope
                }}<template v-if="p.health.reviewed.stale"> · 需复核 {{ p.health.reviewed.stale }}</template></span
              >
            </div>
            <template v-if="p.health?.violations">
              <div class="r" title="在代码中没有对应依赖的 implements，以及两端之间没有任何依赖的运行时关系（K6）">
                <span class="k">未证实</span><span>{{ p.health.unconfirmed }}</span>
              </div>
              <div class="r" :title="`未归属 ${p.health.unowned} 个文件，归属冲突 ${p.health.conflicts} 个文件`">
                <span class="k">未归属</span
                ><span
                  >{{ p.health.unowned }}<template v-if="p.health.conflicts"> · 冲突 {{ p.health.conflicts }}</template></span
                >
              </div>
              <div v-if="p.health.shared" class="r shared" :title="sharedTitle(p.health.shared)">
                <span class="k">共用件</span><span>{{ sharedText(p.health.shared) }}</span>
              </div>
            </template>
            <div class="r">
              <span class="k">描述</span><span>错误 {{ p.errors }} · 提醒 {{ p.warnings }}</span>
            </div>
            <p v-if="p.health?.note" class="note">{{ p.health.note }}</p>
            <p class="scale">
              模块 {{ p.counts.modules }} · 关系 {{ p.counts.relations }}<template v-if="p.counts.scenarios"> · 场景 {{ p.counts.scenarios }}</template
              ><template v-if="p.source?.commit">
                · 基于 <code>{{ shortCommit(p.source.commit) }}</code></template
              >
            </p>
          </div>
        </span>
        <span role="cell" class="num" :class="{ mut: localOf(p)?.state !== 'clear' && localOf(p)?.state !== 'todo' }" data-testid="project-count">{{
          countText(localOf(p))
        }}</span>
        <span
          role="cell"
          class="designs-cell"
          :title="archivedCount(p) ? `另有已归档 ${archivedCount(p)} 个设计（已实现或已放弃），在项目里「设计」页查看` : undefined"
        >
          <template v-if="activeDesigns(p).length">
            <span v-if="p.awaiting" class="cap await" data-testid="project-awaiting" title="停在认可前、检查单没有阻塞项的设计；不与核对件数相加"
              >待你认可 {{ p.awaiting }}</span
            >
            <RouterLink v-for="d in activeDesigns(p)" :key="d.id" class="dsg" :to="designLink(p, d)" :data-design="d.id">
              <span class="dname">{{ d.name }}</span>
              <span class="cap" :class="d.status">{{ DESIGN_STATUS_LABELS[d.status] }}</span>
            </RouterLink>
          </template>
          <span v-else class="mut">无</span>
        </span>
        <span role="cell"><RouterLink class="go" :to="`/p/${encodeURIComponent(p.id)}`">打开 →</RouterLink></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.home {
  max-width: 1200px;
  margin: 0 auto;
  padding: 48px 24px 64px;
}

.hero h1 {
  margin: 0 0 20px;
  font-size: 20px;
  font-weight: 600;
}

.center {
  text-align: center;
  margin-top: 64px;
}

.err {
  color: var(--danger);
}

.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow:
    0 1px 2px rgb(15 23 42 / 5%),
    0 4px 14px rgb(15 23 42 / 7%);
}

.tr {
  display: grid;
  grid-template-columns: minmax(0, 2.2fr) minmax(0, 2fr) minmax(0, 0.9fr) minmax(0, 2.2fr) 88px;
}

.tr > span {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 56px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
}

.tr:last-child > span {
  border-bottom: 0;
}

.tr.th > span {
  min-height: 40px;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
}

.project-row:hover > span {
  background: var(--surface-2);
}

.pname {
  font-weight: 600;
  font-size: 14px;
  color: inherit;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pname:hover {
  color: var(--accent);
}

.st {
  display: inline-flex;
  align-items: center;
  height: 24px;
  max-width: 100%;
  padding: 0 10px;
  border: none;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}

.st.todo {
  background: #fdf3e1;
  color: #8a5608;
}

.st.ok {
  background: #ddf3e6;
  color: #17663a;
}

.st.wait {
  background: var(--surface-2);
  color: var(--text-3);
}

.st.no {
  background: #fbeaea;
  color: #a32e2e;
}

.num {
  font-variant-numeric: tabular-nums;
}

.mut {
  color: var(--text-3);
}

.designs-cell {
  flex-wrap: wrap;
}

.dsg {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: inherit;
  text-decoration: none;
}

.dsg:hover .dname {
  color: var(--accent);
}

.cap {
  font-size: 11px;
  font-weight: 500;
  border-radius: 999px;
  padding: 1px 8px;
  background: #e6eefc;
  color: #1e4fb0;
  white-space: nowrap;
}

.cap.await {
  background: #fdf3e1;
  color: #8a5608;
}

.go {
  color: var(--accent);
  text-decoration: none;
  white-space: nowrap;
}

.tip {
  position: absolute;
  top: calc(100% - 6px);
  left: 12px;
  z-index: 5;
  width: 280px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow:
    0 1px 2px rgb(15 23 42 / 5%),
    0 4px 14px rgb(15 23 42 / 7%);
  font-size: 12.5px;
}

.tip .r {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.tip .k {
  color: var(--text-2);
}

.tip .note,
.tip .scale {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
}

.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>

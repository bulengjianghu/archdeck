<script setup lang="ts">
/**
 * 视图区「支撑」（IA-89，高保真 ① ② ③ ⑥；L1-3、R11、M4）：原则类主语的支撑链——竖排三层（目标 → 原则 → 结论），写成逐条路径。
 * - 全部原则：每条原则为了哪个目标、各撑起几条结论（各行不相加）；
 * - 目标：原文与「为了它的原则」；
 * - 原则：原文、为了（逐条路径）、基于它的结论（现行与目标；已取代另列）——悬停一条，地图上它的落点亮光晕；
 * - 结论：支撑路径（本条 → 基于 → 为了）、版本（修订 = 同一条出新版本）、落到、还按旧版写的、出处。
 * 对比基线开着时（⑥），结论列表先列变了的（现在 / 原来两行），其余折成「+N 条没变」，末尾是这段时间里的设计。
 * 内容是 `arch principles / conclusion / trace` 的同一份，界面只排版。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { compareSummary, conclusionLabel, eventSummary, landingText, shortDate, type ConclusionRow } from '@/state/desk/browse/principles'
import { principleSubject } from './subject'
import './principle.css'

const desk = useDesk()
const P = desk.principles
const subject = computed(() => desk.subject.value)
const sub = computed(() => principleSubject(P, subject.value, desk.project)?.sub ?? '')
const doc = computed(() => P.doc.value)
const cmp = computed(() => desk.state.value.cmp ?? null)

// ── 全部原则 ──
const SHOW = 7
const totalOf = (id: string) => {
  const b = P.principleById.value.get(id)?.basedOnBy
  return b ? b.current + b.target : (doc.value?.conclusions.filter(c => c.basedOn.includes(id) && c.status !== 'superseded').length ?? 0)
}
const latestEvent = computed(() => {
  const h = P.history()
  return h.status === 'ok' ? (h.value.events.find(e => e.kind === 'design') ?? h.value.events[0] ?? null) : null
})

// ── 原则 / 目标 ──
const sid = computed(() => (subject.value && 'id' in subject.value ? subject.value.id : ''))
const principle = computed(() => (subject.value?.kind === 'principle' ? (P.principleById.value.get(sid.value) ?? null) : null))
const goal = computed(() => (subject.value?.kind === 'goal' ? (P.goalById.value.get(sid.value) ?? null) : null))
const goalPrinciples = computed(() => (goal.value ? (doc.value?.principles ?? []).filter(p => p.for.includes(goal.value!.id)) : []))
const basedOn = computed<ConclusionRow[]>(() => (doc.value?.conclusions ?? []).filter(c => c.basedOn.includes(sid.value)))
const live = computed(() => basedOn.value.filter(c => c.status !== 'superseded'))
const superseded = computed(() => basedOn.value.filter(c => c.status === 'superseded'))
const showAll = ref(false)
const showSuperseded = ref(false)

/** 对比（⑥）：变了的结论（新增、修订、取代）先列 */
const diff = computed(() => P.diffDoc.value)
const revisedFrom = (id: string) => diff.value?.conclusions.revised.find(r => r.id === id)?.from
const changeOf = (c: ConclusionRow): 'add' | 'mod' | 'del' | null =>
  !diff.value
    ? null
    : diff.value.conclusions.added.includes(c.id)
      ? 'add'
      : revisedFrom(c.id) !== undefined
        ? 'mod'
        : diff.value.conclusions.superseded.includes(c.id)
          ? 'del'
          : null
const changed = computed(() => (cmp.value ? basedOn.value.filter(c => changeOf(c)) : []))
const unchanged = computed(() => (cmp.value ? live.value.filter(c => !changeOf(c)) : []))
const listed = computed(() => {
  if (cmp.value) return [...changed.value, ...unchanged.value.slice(0, Math.max(0, SHOW - 2 - changed.value.length) + 2)]
  return showAll.value ? live.value : live.value.slice(0, SHOW)
})
const rest = computed(() => (cmp.value ? unchanged.value.length - (listed.value.length - changed.value.length) : live.value.length - listed.value.length))
const oldText = (c: ConclusionRow) => {
  const from = revisedFrom(c.id)
  const d = from !== undefined ? P.conclusion(c.id) : null
  return d?.status === 'ok' ? (d.value.versions.find(v => v.v === from)?.text ?? '') : ''
}
const changeCounts = computed(() => {
  const n = { add: 0, mod: 0, del: 0 }
  for (const c of changed.value) n[changeOf(c)!]++
  return compareSummary(P.diffStatus.value, n)
})
const eventsInRange = computed(() => (cmp.value ? P.eventsSince(cmp.value).filter(e => e.kind === 'design') : []))

const tagOf = (c: ConclusionRow): { text: string; cls: string } | null => {
  if (c.status === 'target') return { text: '目标', cls: 'blue' }
  if (c.version > 1) return { text: `第 ${c.version} 版`, cls: '' }
  return null
}
/** 悬停一条结论：地图上它的落点亮光晕（不改主语） */
function hoverConclusion(id: string | null) {
  if (!id) return P.setHover(null)
  const t = P.traceDown(`cl:${id}`)
  P.setHover(t.status === 'ok' ? { modules: t.value.modules.map(m => m.id) } : null)
}

// ── 结论 ──
const conclusion = computed(() => (subject.value?.kind === 'conclusion' ? P.conclusion(sid.value) : null))
const cdoc = computed(() => (conclusion.value?.status === 'ok' ? conclusion.value.value : null))
const traceUp = computed(() => (subject.value?.kind === 'conclusion' ? P.traceUp(`cl:${sid.value}`) : null))
const paths = computed(() => (traceUp.value?.status === 'ok' ? traceUp.value.value.paths : []))
const currentV = computed(() => cdoc.value?.versions.find(v => v.state === 'current') ?? cdoc.value?.versions[cdoc.value.versions.length - 1] ?? null)
const versionsDesc = computed(() => [...(cdoc.value?.versions ?? [])].reverse())
const landings = computed(() => cdoc.value?.landings ?? [])
const oldLandings = computed(() => landings.value.filter(l => l.version !== undefined && currentV.value && l.version < currentV.value.v))
const verText = (v: { v: number; state: string; at: string }) =>
  `第 ${v.v} 版 · ${shortDate(v.at)} 起${v.state === 'current' ? '现行' : v.state === 'target' ? '（目标，已认可未实现）' : '，已修订'}`
/** 路径上的一步写「基于 / 为了」（L1-3、R11） */
const stepOf = (id: string) => ({ word: P.kindOf(id) === 'goal' ? '为了' : '基于', name: P.nameOf(id) })
const landingRows = computed(() => landings.value.map(l => ({ ref: l.ref, ...landingText(l, id => desk.index.value?.modules.get(id)?.name) })))
const landingName = (l: { ref: string; name?: string; kind: string }) =>
  l.name ??
  (l.ref.startsWith('m:') ? (desk.index.value?.modules.get(l.ref.slice(2).replace(/#.*$/, ''))?.name ?? l.ref) : l.ref.replace(/^sd:.*#rule:/, '规则 '))
const sourceDocs = computed(() => [...new Set((cdoc.value?.source ?? []).map(s => s.doc.split('/').pop()!.replace(/\.md$/, '')))])

const show = (v: 'check' | 'evolution') => desk.workspace.showView(v)
const evidence = (anchor: string) => desk.basis.open(anchor)
</script>

<template>
  <div class="pp body support-doc" data-testid="support-doc" :data-subject="subject?.kind">
    <p v-if="P.status.value === 'loading'" class="empty">正在读原则…</p>
    <p v-else-if="P.status.value === 'error'" class="empty" data-testid="support-error">取不到原则：{{ P.error.value }}</p>
    <p v-else-if="P.status.value === 'empty'" class="empty" data-testid="support-empty">原则还没有连成链：还没有目标与结论，支撑无从说起</p>

    <!-- ① 全部原则 -->
    <template v-else-if="subject?.kind === 'principles' && doc">
      <p class="lead" data-testid="support-lead">
        {{ doc.goals.length }} 个目标、{{ doc.principles.length }} 条系统原则，撑起
        {{ doc.conclusions.filter(c => c.status !== 'superseded').length }} 条决策结论。
      </p>
      <div class="sec">
        <h4>每条原则为了哪个目标</h4>
        <div class="col">
          <button
            v-for="p in doc.principles.slice(0, SHOW)"
            :key="p.id"
            class="cl"
            :data-principle="p.id"
            @click="desk.select({ kind: 'principle', id: p.id })"
          >
            <span class="x"
              >{{ p.name }} →
              <template v-for="(g, i) in p.for" :key="g"
                ><template v-if="i">、</template><b>{{ P.nameOf(g) }}</b></template
              ></span
            >
            <span class="mut">{{ totalOf(p.id) }} 条</span>
          </button>
        </div>
        <p class="mut" style="margin-top: 6px">
          <template v-if="doc.principles.length > SHOW">+{{ doc.principles.length - SHOW }} 条 · </template>一条结论可以基于多条原则，各行不相加
        </p>
      </div>
      <div class="sec">
        <p class="mut">
          落点缺口见 <button class="link" @click="show('check')">核对 ›</button>
          <template v-if="latestEvent">
            · 最近一次演化：{{ shortDate(latestEvent.at) }} {{ eventSummary(latestEvent).text }} ·
            <button class="link" @click="show('evolution')">履历 ›</button></template
          >
        </p>
      </div>
    </template>

    <!-- 目标 -->
    <template v-else-if="subject?.kind === 'goal'">
      <p class="subt">{{ sub }}</p>
      <template v-if="goal">
        <p class="lead">{{ goal.text }}</p>
        <p v-if="goal.notGoal" class="mut">不是：{{ goal.notGoal }}</p>
        <div class="sec">
          <h4>为了它的原则（{{ goalPrinciples.length }}）</h4>
          <div class="col">
            <button v-for="p in goalPrinciples" :key="p.id" class="cl" @click="desk.select({ kind: 'principle', id: p.id })">
              <span class="x">{{ p.name }}</span
              ><span class="mut">{{ totalOf(p.id) }} 条</span>
            </button>
          </div>
        </div>
      </template>
    </template>

    <!-- ② 原则（⑥ 对比时同一处换写法） -->
    <template v-else-if="subject?.kind === 'principle'">
      <p class="subt">{{ sub }}</p>
      <template v-if="principle">
        <p v-if="!cmp" class="lead" data-testid="principle-text">{{ principle.text }}</p>
        <div class="sec">
          <h4>为了（{{ principle.for.length }} 条路径）</h4>
          <div class="col">
            <div v-for="g in principle.for" :key="g" class="path" data-path>
              本条<span class="ar">→</span><b>{{ P.nameOf(g) }}</b>
            </div>
          </div>
        </div>
        <div class="sec">
          <h4 v-if="cmp">基于它的结论：{{ changeCounts }}</h4>
          <h4 v-else>基于它的结论 {{ live.length }} <span>· 悬停一条看它的落点</span></h4>
          <div class="col tight" @mouseleave="hoverConclusion(null)">
            <button
              v-for="c in listed"
              :key="c.id"
              class="cl"
              :class="changeOf(c) ?? ''"
              :style="changeOf(c) === 'mod' ? 'align-items: flex-start' : ''"
              :data-conclusion="c.id"
              :title="`${conclusionLabel(c.id, c.label)} · ${c.text}`"
              @mouseenter="hoverConclusion(c.id)"
              @click="desk.select({ kind: 'conclusion', id: c.id })"
            >
              <span v-if="changeOf(c) === 'mod'" class="x"
                >现在：{{ c.text }}<br /><span class="mut">原来：{{ oldText(c) }}</span></span
              >
              <span v-else class="x">{{ c.name }}</span>
              <span v-if="changeOf(c) === 'mod'" class="tg w">修订</span>
              <span v-else-if="changeOf(c) === 'add'" class="tg g">新增</span>
              <span v-else-if="changeOf(c) === 'del'" class="tg">被取代</span>
              <span v-else-if="!cmp && tagOf(c)" class="tg" :class="tagOf(c)!.cls">{{ tagOf(c)!.text }}</span>
              <span v-else-if="!cmp && c.landings" class="mut">{{ c.landings }} 个落点</span>
            </button>
          </div>
          <p class="mut" style="margin-top: 6px">
            <template v-if="cmp">+{{ rest }} 条没变</template>
            <template v-else>
              <button v-if="rest > 0" class="link" @click="showAll = true">+{{ rest }} 条</button>
              <template v-if="rest > 0 && superseded.length"> · </template>
              <button v-if="superseded.length" class="link" data-testid="show-superseded" @click="showSuperseded = !showSuperseded">
                另有已取代 {{ superseded.length }} 条 {{ showSuperseded ? '‹' : '›' }}
              </button>
            </template>
          </p>
          <div v-if="showSuperseded && !cmp" class="col tight" style="margin-top: 6px">
            <button v-for="c in superseded" :key="c.id" class="cl del" @click="desk.select({ kind: 'conclusion', id: c.id })">
              <span class="x">{{ c.name }}</span
              ><span class="tg">已取代</span>
            </button>
          </div>
        </div>
        <div v-if="cmp && eventsInRange.length" class="card">
          <b style="font-size: 12px">这段时间里的设计</b>
          <div v-for="e in eventsInRange" :key="e.design" class="row" style="gap: 10px; font-size: 12px">
            <span class="mut">{{ shortDate(e.at) }}</span
            ><button class="link" @click="desk.select({ kind: 'design', id: e.design! })">{{ e.title.split('：')[0] }}</button>
          </div>
        </div>
      </template>
    </template>

    <!-- ③ 结论 -->
    <template v-else-if="subject?.kind === 'conclusion'">
      <p class="subt" data-testid="conclusion-sub">{{ sub }}</p>
      <p v-if="conclusion?.status === 'loading'" class="mut">正在读这条结论…</p>
      <p v-else-if="conclusion?.status === 'absent' || conclusion?.status === 'error'" class="mut">找不到这条结论</p>
      <template v-if="cdoc">
        <div class="sec">
          <h4>支撑路径（{{ paths.length }} 条）</h4>
          <div class="col">
            <div v-for="(p, i) in paths" :key="i" class="path" data-path>
              本条<template v-for="id in p.via.slice(1)" :key="id"
                ><span class="ar">→</span>{{ stepOf(id).word }} <b>{{ stepOf(id).name }}</b></template
              >
            </div>
            <p v-if="traceUp?.status === 'ok' && !paths.length" class="mut">没有往上的路径（无根）</p>
          </div>
        </div>
        <div class="ver" data-testid="conclusion-versions">
          <b>版本 <span class="mut" style="font-weight: 400">修订 = 同一条结论出新版本，编号不变</span></b>
          <div v-for="v in versionsDesc" :key="v.v" :class="{ mut: v.state === 'old' }">{{ verText(v) }}：{{ v.text }}</div>
          <div v-if="cdoc.supersededBy" class="mut">已被「{{ P.nameOf(cdoc.supersededBy) }}」取代</div>
        </div>
        <div class="sec">
          <h4>落到</h4>
          <p v-if="landings.length">
            <template v-for="(l, i) in landingRows" :key="l.ref"
              ><template v-if="i"> · </template
              ><button v-if="l.module" class="link" data-testid="landing" :title="l.ref" @click="desk.revealModule(l.module)">{{ l.text }}</button
              ><span v-else :title="l.ref">{{ l.text }}</span></template
            >
            · <button class="link" @click="evidence(`cl:${cdoc.id}`)">依据 › 检查结果</button>
          </p>
          <p v-else class="mut">还没有落到任何模块或规则，暂时没法核验</p>
        </div>
        <div v-if="oldLandings.length" class="sec">
          <h4>还按第 {{ oldLandings[0].version }} 版写的</h4>
          <p>
            <template v-for="(l, i) in oldLandings" :key="l.ref"><template v-if="i"> · </template>「{{ landingName(l) }}」</template>
            · 都在 <button class="link" @click="show('check')">核对 ›</button>
          </p>
        </div>
        <div v-if="sourceDocs.length" class="sec">
          <h4>出处</h4>
          <p>{{ sourceDocs.join('、') }} · <button class="link" @click="evidence(`cl:${cdoc.id}`)">依据 › 结论原文</button></p>
        </div>
      </template>
    </template>
  </div>
</template>

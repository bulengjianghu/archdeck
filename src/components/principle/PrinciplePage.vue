<script setup lang="ts">
/**
 * 侧栏「原则」页（IA-86，高保真 ① ② ③ ④ ⑥ ⑦；方向 V6）：目标列表 + 原则树（系统级 · 层级 · 模块级）。
 * 只换侧栏，画布始终是模块地图（ADR-0080）；单击行 = 选中（主语 go: / pr: / cl:，视图区换成「支撑 · 履历 · 核对」，地图开透镜）。
 * 行尾 ⚠N / ✕N 是核对里原则类件按原则筛的同一批（R3，唯一来源 desk.todo）；对比基线开着时改写「变 N」（⑥）。
 * 「筛选 ▾ › 只看有核对的」= 地图透镜「有核对的」（④），树只留有件的原则。层级、模块级是派生原则：点它选中那个模块。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { UNREADABLE_DIFF, type TreeRow } from '@/state/desk/browse/principles'
import './principle.css'

const desk = useDesk()
const P = desk.principles
const sel = computed(() => desk.selection.value)
const selId = (k: string) => (sel.value?.kind === k ? sel.value.id : null)
const onlyTodo = computed(() => desk.state.value.plens === 'todo')
const cmp = computed(() => desk.state.value.cmp ?? null)

const goals = computed(() => P.doc.value?.goals ?? [])
/** 目标在「只看有核对的」时：它的原则里有件的才亮（④ 感知变淡） */
const goalHasTodo = (id: string) => P.systemRows.value.some(r => r.todo && P.principleById.value.get(r.id)?.for.includes(id))

/** 对比基线（⑥）：基于这条原则的结论里变了几条（新增、修订、取代） */
const changedBy = computed(() => {
  const d = P.diffDoc.value
  const out = new Map<string, number>()
  if (!d) return out
  const ids = [...d.conclusions.added, ...d.conclusions.revised.map(r => r.id), ...d.conclusions.superseded]
  for (const id of ids) for (const p of P.conclusionById.value.get(id)?.basedOn ?? []) out.set(p, (out.get(p) ?? 0) + 1)
  return out
})

const SHOW = 7
const openSys = ref(true)
const allSys = ref(false)
const openLayer = ref(false)
const openModule = ref(false)
const sysRows = computed<TreeRow[]>(() => {
  const rows = P.systemRows.value
  return onlyTodo.value ? rows.filter(r => r.todo) : rows
})
const shownSys = computed(() => (allSys.value || onlyTodo.value ? sysRows.value : sysRows.value.slice(0, SHOW)))
/** 选中的结论挂在它基于的第一条系统原则下（③） */
const selConclusion = computed(() => {
  const id = selId('conclusion')
  return id ? (P.conclusionById.value.get(id) ?? { id, name: id, basedOn: [] as string[] }) : null
})
const parentOfSel = computed(() => selConclusion.value?.basedOn.find(p => P.principleById.value.has(p)) ?? null)

const pick = (kind: 'goal' | 'principle' | 'conclusion', id: string) => desk.select({ kind, id })

/** 验收 #12（00 §3.4 L1-1）：行尾「先猜 ›」进入猜一猜——先收起主语（支撑与透镜会露答案），这次浏览里看过这条链的算复习 */
const seen = reactive(new Set<string>())
watch(
  () => selId('principle'),
  id => void (id && seen.add(id)),
  { immediate: true },
)
function guess(r: TreeRow) {
  const review = seen.has(r.id)
  desk.select(null)
  desk.say.startPredict({ principle: r.id, name: r.name, text: r.text ?? '', review })
}
const pickModule = (id: string) => desk.revealModule(id)

const popOpen = ref(false)
const popEl = ref<HTMLElement>()
const onDoc = (e: MouseEvent) => {
  if (popEl.value && !popEl.value.contains(e.target as Node)) popOpen.value = false
}
onMounted(() => document.addEventListener('mousedown', onDoc))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
const setOnlyTodo = (on: boolean) => {
  desk.setPrincipleLens(on ? 'todo' : null)
  popOpen.value = false
}
const empty = computed(() => P.status.value === 'empty')
</script>

<template>
  <div class="pp principle-page" data-testid="principle-page">
    <p v-if="P.status.value === 'loading'" class="empty">正在读原则…</p>
    <p v-else-if="P.status.value === 'error'" class="empty" data-testid="principle-error">取不到原则：{{ P.error.value }}</p>
    <template v-else>
      <div class="pg">
        <b>目标</b><span data-testid="goal-count">{{ empty || !goals.length ? '未写' : goals.length }}</span>
      </div>
      <div v-if="goals.length" class="tree" role="list" aria-label="目标">
        <button
          v-for="g in goals"
          :key="g.id"
          class="ti"
          :class="{ sel: selId('goal') === g.id, dim: onlyTodo && !goalHasTodo(g.id) }"
          :title="g.text"
          :data-goal="g.id"
          @click="pick('goal', g.id)"
        >
          <span class="nm">{{ g.name }}</span>
        </button>
      </div>

      <div ref="popEl" class="pg pop-anchor">
        <b>原则</b>
        <span v-if="empty">按级 · 未连线</span>
        <button v-else-if="onlyTodo" class="ghost on" data-testid="only-todo-off" title="关掉「只看有核对的」" @click="setOnlyTodo(false)">
          只看有核对的 ✕
        </button>
        <button v-else class="ghost" :aria-expanded="popOpen" data-testid="principle-filter" @click="popOpen = !popOpen">筛选</button>
        <div v-if="popOpen" class="fpop" role="dialog" aria-label="筛选">
          <label class="chk"
            ><input type="checkbox" data-testid="only-todo" :checked="onlyTodo" @change="setOnlyTodo(($event.target as HTMLInputElement).checked)" />
            只看有核对的</label
          >
        </div>
      </div>
      <p v-if="cmp && P.diffStatus.value === 'error'" class="mut" data-testid="diff-unreadable" style="margin: 0 10px 4px; font-size: 12px">
        {{ UNREADABLE_DIFF }}（地图上的增改按履历画）
      </p>
      <div class="tree" role="tree" aria-label="原则">
        <!-- 系统级 -->
        <template v-if="!empty">
          <button class="ti" :aria-expanded="openSys" data-level="system" @click="openSys = !openSys">
            <span class="nm">{{ openSys ? '▾' : '›' }} 系统级</span
            ><span class="cnt mut">{{ onlyTodo ? `${sysRows.length} / ${P.systemRows.value.length}` : P.systemRows.value.length }}</span>
          </button>
          <template v-if="openSys">
            <template v-for="r in shownSys" :key="r.id">
              <button class="ti i1" :class="{ sel: selId('principle') === r.id }" :title="r.text" :data-principle="r.id" @click="pick('principle', r.id)">
                <span class="nm">{{ parentOfSel === r.id ? '▾ ' : '' }}{{ r.name }}</span>
                <span v-if="cmp" class="cnt mut">{{ changedBy.get(r.id) ? `变 ${changedBy.get(r.id)}` : '' }}</span>
                <span v-else-if="r.todo" class="cnt" :class="{ bad: r.bad }" data-principle-todo>{{ r.bad ? '✕' : '⚠' }} {{ r.todo }}</span>
                <span
                  v-if="!cmp"
                  class="guess"
                  role="button"
                  tabindex="0"
                  data-testid="predict-start"
                  :title="seen.has(r.id) ? '看过这条链了：这次算复习，不计入校准' : '先猜它落到哪些模块，再看答案'"
                  @click.stop="guess(r)"
                  @keydown.enter.stop.prevent="guess(r)"
                  >先猜 ›</span
                >
              </button>
              <button
                v-if="parentOfSel === r.id && selConclusion"
                class="ti i2 sel"
                :data-conclusion="selConclusion.id"
                @click="pick('conclusion', selConclusion.id)"
              >
                <span class="nm">{{ selConclusion.name }}</span>
              </button>
            </template>
            <button v-if="!allSys && !onlyTodo && sysRows.length > SHOW" class="ti i1" data-testid="more-principles" @click="allSys = true">
              <span class="nm" style="color: var(--text-2)">+{{ sysRows.length - SHOW }} 条</span>
            </button>
          </template>
        </template>
        <button v-else class="ti" data-level="system" disabled>
          <span class="nm">› 系统级</span><span class="cnt mut">{{ P.systemRows.value.length || '—' }}</span>
        </button>
        <!-- 层级、模块级：派生原则（模块的对内原则与一句话原则） -->
        <template v-if="!onlyTodo">
          <button class="ti" :aria-expanded="openLayer" data-level="layer" @click="openLayer = !openLayer">
            <span class="nm">{{ openLayer ? '▾' : '›' }} 层级</span><span class="cnt mut">{{ P.derived.value.layer.length }}</span>
          </button>
          <template v-if="openLayer">
            <button v-for="r in P.derived.value.layer" :key="r.id" class="ti i1" :title="r.text" @click="pickModule(r.id)">
              <span class="nm">{{ r.name }}：{{ r.text }}</span>
            </button>
          </template>
          <button class="ti" :aria-expanded="openModule" data-level="module" @click="openModule = !openModule">
            <span class="nm">{{ openModule ? '▾' : '›' }} 模块级</span><span class="cnt mut">{{ P.derived.value.module.length }}</span>
          </button>
          <template v-if="openModule">
            <button v-for="r in P.derived.value.module" :key="r.id" class="ti i1" :title="r.text" @click="pickModule(r.id)">
              <span class="nm">{{ r.name }}：{{ r.text }}</span>
            </button>
          </template>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.principle-page {
  padding-bottom: 12px;
}
.pop-anchor {
  position: relative;
}
.fpop {
  position: absolute;
  top: 34px;
  right: 8px;
  z-index: 30;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 9px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 10%);
  font-size: 12.5px;
}
.fpop .chk {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
</style>

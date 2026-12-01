<script setup lang="ts">
/**
 * 提议卡（DA-8，第二十四轮 R9 改为紧凑卡，DA-23、DA-24）：AI 改完一轮出一张，放在这一轮的回答之后。
 * 卡头：类别行「第 N 轮 · 改了 M 项 · K 条没落」（O4 起按操作计；旧转录按张），结论用改动块自带的一句话（summary），右侧「撤回本轮」（最近一轮 = 撤销；更早的按快照恢复，后面也碰过的先确认，CI-5）。
 * 分项平铺：改动（号可点：画布居中、改动页签滚到；超过 8 个折成「+N」；DL-61 跨张时按张一行，张名可点）、牵动（按当前描述估）、
 * 没落（X29 没落的张、DA-12 没收下的单条，警示色——X30 的「部分生效」并进这里，不再在回答之前另起横条）、设计记录（DL-67）。
 * 整轮没落时是黄色「没落」卡，分项写原因。从设计目录恢复的一轮（DL-51）：号与牵动原样，不给「撤回本轮」（撤回看「改动」页签）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { ProposalOutcome } from '@/state/desk/dialogue'
import CompactCard from './CompactCard.vue'
import RecordLines from './RecordLines.vue'

/** restored：从设计目录恢复的一轮（DL-51）；summary：这一轮改动块的一句话 */
const props = defineProps<{ outcome: ProposalOutcome; busy?: boolean; restored?: boolean; summary?: string }>()
const desk = useDesk()
const changes = desk.edit.changes
const applied = computed(() => (props.outcome.applied ? props.outcome : null))
const reasons = computed(() => (props.outcome.applied ? [] : props.outcome.reasons))
/** X30：改动生效了多少——全部落了 / 部分（有张没落、有条没收下）/ 没落 */
const effect = computed(() => (!applied.value ? 'none' : applied.value.failed?.length || applied.value.skipped?.length ? 'partial' : 'full'))
const live = computed(() => !!applied.value && changes.rounds.value.find(r => r.n === applied.value!.round)?.state === 'live')
const note = ref('')
/** DL-61：号按所在的张分组（改动项的 mount）；撤回了的号查不到所在张，单列 */
const groups = computed(() => {
  const out: { mount: string | null; name: string; numbers: number[] }[] = []
  for (const n of applied.value?.numbers ?? []) {
    const mount = changes.byNumber(n)?.mount ?? null
    let g = out.find(x => x.mount === mount)
    if (!g) {
      g = { mount, name: mount === null ? '已撤回' : mount === 'root' ? '根' : (desk.edit.nameOf(mount) ?? mount), numbers: [] }
      out.push(g)
    }
    g.numbers.push(n)
  }
  return out.sort((a, b) => (a.mount === null ? 1 : b.mount === null ? -1 : 0))
})
/** 号超过 8 个折成「+N」，单击展开 */
const FOLD = 8
const unfold = ref(false)
const shownNumbers = computed(() => (unfold.value ? (applied.value?.numbers ?? []) : (applied.value?.numbers ?? []).slice(0, FOLD)))
const sheetName = (mount: string) => (mount === 'root' ? '根' : (desk.edit.nameOf(mount) ?? mount))
const label = computed(() => {
  const a = applied.value
  if (!a) return '没落'
  return [
    `第 ${a.round} 轮`,
    `改了 ${a.numbers.length} 项`,
    // X29（O4，第二十八轮 1a）：没落按操作计；旧转录里按张计的（op 缺省）仍按张说
    a.failed?.length ? (a.failed.every(f => f.op) ? `${a.failed.length} 条没落` : `${a.failed.length} 张没落`) : '',
    // O3：「（已自动修正）」的是落了的，只在没收下一栏备注，不计数
    a.skipped?.filter(x => !x.startsWith('（已自动修正）')).length ? `${a.skipped.filter(x => !x.startsWith('（已自动修正）')).length} 条没收下` : '',
  ]
    .filter(Boolean)
    .join(' · ')
})
const conclusion = computed(() =>
  !applied.value
    ? '这一轮的改动都没落到草图上，草图没变。'
    : (props.summary ?? (applied.value.impact.fresh ? '这一轮画了新框。' : `这一轮改了 ${applied.value.numbers.length} 项。`)),
)
function openSheet(mount: string | null) {
  if (!mount || mount === desk.edit.mount.value) return
  const r = desk.edit.openMount(mount)
  note.value = r.ok ? '' : (r.reason ?? '')
}
function show(n: number) {
  changes.focusItem(n)
  changes.revealItem(n)
}
function withdraw() {
  if (!applied.value) return
  const r = changes.withdrawRound(applied.value.round)
  note.value = !r.ok && r.reason && !changes.pending.value ? r.reason : ''
}
</script>

<template>
  <CompactCard
    :kind="applied ? 'proposal' : 'dropped'"
    :label="label"
    class="proposal"
    :class="{ rejected: !applied }"
    data-testid="proposal-card"
    :data-effect="effect"
  >
    {{ conclusion }}
    <template v-if="applied && !restored" #act>
      <button class="linkbtn" data-testid="withdraw-round" :disabled="!live || busy || !!desk.edit.statusLock.value" @click="withdraw">
        {{ live ? '撤回本轮' : '本轮已撤回' }}
      </button>
    </template>
    <template #body>
      <template v-if="applied">
        <!-- DL-61：跨张时按张一行 -->
        <div v-if="groups.length > 1" class="cc-row" data-testid="proposal-sheets">
          <span class="k">改动</span>
          <span class="v sheets">
            <span v-for="g in groups" :key="g.mount ?? '-'" class="sheet-line" :data-sheet="g.mount ?? ''">
              <button
                class="linkbtn sheet"
                :disabled="!g.mount || g.mount === desk.edit.mount.value"
                :title="g.mount ? `切到「${g.name}」那一张` : ''"
                @click="openSheet(g.mount)"
              >
                {{ g.name }}
              </button>
              <button
                v-for="n in g.numbers"
                :key="n"
                class="num"
                data-testid="proposal-number"
                :title="changes.byNumber(n)?.summary ?? '已撤回'"
                :disabled="!changes.byNumber(n)"
                @click="show(n)"
              >
                #{{ n }}
              </button>
            </span>
          </span>
        </div>
        <div v-else class="cc-row">
          <span class="k">改动</span>
          <span class="v nums">
            <button
              v-for="n in shownNumbers"
              :key="n"
              class="num"
              data-testid="proposal-number"
              :title="changes.byNumber(n)?.summary ?? '已撤回'"
              :disabled="!changes.byNumber(n)"
              @click="show(n)"
            >
              #{{ n }}
            </button>
            <button v-if="!unfold && applied.numbers.length > FOLD" class="num more" data-testid="proposal-more" @click="unfold = true">
              +{{ applied.numbers.length - FOLD }}
            </button>
            <span v-if="!applied.numbers.length" class="muted">没有留下改动项</span>
          </span>
        </div>
        <div class="cc-row">
          <span class="k">影响</span>
          <span class="v" data-testid="proposal-impact"
            ><template v-if="applied.impact.fresh">全是新框（新）</template
            ><template v-else-if="applied.impact.direct !== undefined"
              >直接改 {{ applied.impact.direct }} 个模块<template v-if="applied.impact.dependents"> · 直接受影响 {{ applied.impact.dependents }} 个</template
              ><template v-if="applied.impact.scenarios"> · 涉及 {{ applied.impact.scenarios }} 个场景</template></template
            ><template v-else>牵动 {{ applied.impact.modules }} 个模块 · 涉及 {{ applied.impact.scenarios }} 个场景</template
            ><span class="muted"> · 按当前描述估</span></span
          >
        </div>
        <!-- X29：没落的张（整张回滚，其他张照常落了）；DA-12：没收下的单条（其余照常落了） -->
        <div v-if="applied.failed?.length" class="cc-row" data-testid="proposal-failed">
          <span class="k warn">没落</span>
          <span class="v">
            <span v-for="f in applied.failed" :key="`${f.sheet}#${f.op ?? ''}`" class="line" :data-sheet="f.sheet">{{
              f.op
                ? `「${sheetName(f.sheet)}」那张第 ${f.op} 条：${f.reason}（其余已落）`
                : `「${sheetName(f.sheet)}」那张 ${f.ops} 条：${f.reason}（其他张已落）`
            }}</span>
          </span>
        </div>
        <div v-if="applied.skipped?.length" class="cc-row" data-testid="proposal-skipped">
          <span class="k warn">没收下</span>
          <span class="v">
            <span v-for="(r, n) in applied.skipped" :key="n" class="line">{{ r }}</span>
          </span>
        </div>
        <p v-if="restored" class="muted foot" data-testid="proposal-restored">已随设计保存 · 撤回见「改动」页签</p>
      </template>
      <div v-else class="cc-row">
        <span class="k">原因</span>
        <span class="v">
          <span v-for="(r, n) in reasons" :key="n" class="line">{{ r }}</span>
        </span>
      </div>
      <!-- DL-67：这一轮写进设计记录的 -->
      <RecordLines v-if="outcome.record" :record="outcome.record" />
      <p v-if="note" class="muted foot">{{ note }}</p>
    </template>
  </CompactCard>
</template>

<style scoped>
.nums,
.sheet-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
}

.sheets {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sheet {
  min-width: 5em;
  text-align: left;
}

.num {
  padding: 0 5px;
  font-family: var(--mono);
  font-size: 11px;
  line-height: 17px;
  color: var(--accent);
  background: none;
  border: 1px solid var(--border);
  border-radius: 4px;
  cursor: pointer;
}

.num:hover {
  border-color: var(--accent);
}

.num:disabled {
  opacity: 0.5;
  text-decoration: line-through;
  cursor: default;
}

.num.more {
  color: var(--text-3);
}

.line {
  display: block;
}

.muted {
  color: var(--text-3);
}

.foot {
  margin: 0;
  font-size: 11.5px;
}
</style>

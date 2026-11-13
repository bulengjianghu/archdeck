<script setup lang="ts">
/**
 * 提议卡（DA-8）：AI 改完一轮出一张（DA-12：没收下的单条列在下面）——第几轮、动了哪几个号（可点：画布居中、改动页签滚到）、牵动谁（按当前描述估；全是新框标「新」）、
 * 「撤回本轮」（最近一轮 = 撤销；更早的按快照恢复，后面也碰过的先确认，CI-5）。没落时列原因。
 * 从设计目录恢复的一轮（DL-51）：号与牵动原样，不给「撤回本轮」（撤回看「改动」页签）。
 * DL-61（ADR-0066）：一轮跨张时号按张分组列出（张名可点，切到那一张）；已撤回的号归在最后一组。
 * X29（第二十三轮补丁 C23）：按张隔离时没落的张单列（哪张、几条、为什么）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { ProposalOutcome } from '@/state/desk/dialogue'
import RecordLines from './RecordLines.vue'

/** restored：从设计目录恢复的一轮（DL-51）——号与牵动原样，撤回看「改动」页签 */
const props = defineProps<{ outcome: ProposalOutcome; busy?: boolean; restored?: boolean }>()
const desk = useDesk()
const changes = desk.edit.changes
const applied = computed(() => (props.outcome.applied ? props.outcome : null))
const reasons = computed(() => (props.outcome.applied ? [] : props.outcome.reasons))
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
const sheetName = (mount: string) => (mount === 'root' ? '根' : (desk.edit.nameOf(mount) ?? mount))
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
  <div class="card proposal" :class="{ rejected: !applied }" data-testid="proposal-card">
    <template v-if="applied">
      <p class="head">
        第 {{ applied.round }} 轮 · 动了
        <template v-if="groups.length <= 1">
          <button
            v-for="n in applied.numbers"
            :key="n"
            class="num"
            data-testid="proposal-number"
            :title="changes.byNumber(n)?.summary ?? '已撤回'"
            :disabled="!changes.byNumber(n)"
            @click="show(n)"
          >
            #{{ n }}
          </button>
        </template>
        <span v-else class="muted">{{ groups.filter(g => g.mount !== null).length }} 张</span>
        <span v-if="!applied.numbers.length" class="muted">（没有留下改动项）</span>
      </p>
      <!-- DL-61：跨张时按张列出 -->
      <ul v-if="groups.length > 1" class="sheets" data-testid="proposal-sheets">
        <li v-for="g in groups" :key="g.mount ?? '-'" :data-sheet="g.mount ?? ''">
          <button
            class="link sheet"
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
        </li>
      </ul>
      <p class="impact" data-testid="proposal-impact">
        <template v-if="applied.impact.fresh">全是新框（新）</template>
        <template v-else>牵动 {{ applied.impact.modules }} 个模块 · 涉及 {{ applied.impact.scenarios }} 个场景</template>
        <span class="est">按当前描述估</span>
      </p>
      <!-- X29（第二十三轮补丁 C23）：没落的张（整张回滚，其他张照常落了） -->
      <details v-if="applied.failed?.length" class="skipped failed" data-testid="proposal-failed" open>
        <summary>{{ applied.failed.length }} 张没落（其他张已落）</summary>
        <ul>
          <li v-for="f in applied.failed" :key="f.sheet" :data-sheet="f.sheet">「{{ sheetName(f.sheet) }}」那张 {{ f.ops }} 条都没落：{{ f.reason }}</li>
        </ul>
      </details>
      <!-- DA-12：没收下的单条（其余照常落了） -->
      <details v-if="applied.skipped?.length" class="skipped" data-testid="proposal-skipped" open>
        <summary>{{ applied.skipped.length }} 条没收下（其余已落）</summary>
        <ul>
          <li v-for="(r, n) in applied.skipped" :key="n">{{ r }}</li>
        </ul>
      </details>
      <p v-if="restored" class="acts muted" data-testid="proposal-restored">已随设计保存 · 撤回见「改动」页签</p>
      <p v-else class="acts">
        <button class="link" data-testid="withdraw-round" :disabled="!live || busy || !!desk.edit.statusLock.value" @click="withdraw">
          {{ live ? '撤回本轮' : '本轮已撤回' }}
        </button>
        <span v-if="note" class="muted">{{ note }}</span>
      </p>
    </template>
    <template v-else>
      这一轮没落到草图上：
      <ul>
        <li v-for="(r, n) in reasons" :key="n">{{ r }}</li>
      </ul>
    </template>
    <!-- DL-67：这一轮写进设计记录的 -->
    <RecordLines v-if="outcome.record" :record="outcome.record" />
  </div>
</template>

<style scoped>
.link:disabled {
  color: var(--text-3);
  cursor: not-allowed;
}

.card {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  font-size: 12.5px;
}
.card.rejected {
  border-color: var(--danger, #c44);
}
.head {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.num {
  padding: 0 6px;
  border-radius: 8px;
  border: 1px solid var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  cursor: pointer;
}
.num:disabled {
  opacity: 0.5;
  text-decoration: line-through;
  cursor: default;
}
.sheets {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.sheets li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.sheet {
  min-width: 6em;
  text-align: left;
}
.impact {
  margin: 4px 0 0;
  color: var(--text-2);
}
.est {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 8px;
  font-size: 11px;
  border: 1px dashed var(--border);
  color: var(--text-3);
}
.acts {
  margin: 6px 0 0;
  display: flex;
  gap: 10px;
  align-items: center;
}
.muted {
  color: var(--text-3);
}
.skipped {
  margin: 4px 0 0;
  color: var(--text-2);
}
.skipped summary {
  cursor: pointer;
  color: var(--warning);
}
.skipped ul {
  margin: 2px 0 0;
  padding-left: 18px;
}
</style>

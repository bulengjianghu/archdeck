<script setup lang="ts">
/**
 * 图例 · 分析叠加（IA-11、IA-12，ADR-0095；延续 L45、ADR-0056 决策 1「有记号的开关都留在图例」）：缺省不画、打开才叠到图上的分析记号，收在一个折叠组里——
 * 不稳定度（节点左缘色条，L17）、热度（角标，J5）与它的口径（修改 / 缺陷，IA-12 从「显示 ▾」挪来，修正 0056 结论 1）、组装（O12）、
 * 只引类型（浅色点线，L15）、细分模块级 / 外部（对照态弱承载，V21）。一行 = 勾选态 + 示意 + 名称，单击切换；关着的行淡色常列（L47）。
 * 某一行在当前画法下用不上（代码事实未就绪、不是对照 / 事实态等）时置灰、悬停写明原因（K8、J1）。
 * 组头写开着几项（SP5：开着的叠加不藏在折起来的组里）；组的收放按项目记在本机。开关都不进 URL。
 */
import { computed, ref } from 'vue'
import { HEAT_KINDS } from '@/model'
import { useDesk } from '@/state/inject'
import LegendToggle from './LegendToggle.vue'
import LineSwatch from './LineSwatch.vue'
import StructureSwatch from './StructureSwatch.vue'
import { ASSEMBLY_LINE_TEXT, DEP_TIER_HINT, DEP_TIER_LABEL, EVOLUTION_HINT, FACTS_HINT, HEAT_HINT, HEAT_LABEL, TOGGLE_HINT, TOGGLE_LABEL } from './labels'
import { heatControls } from './useEvolutionPrefs'
import { analysisOpenKey, readFlag, useStructurePrefs, writeFlag } from './useDisplayPrefs'

const props = defineProps<{ structure: boolean; presence: Set<string> }>()
const desk = useDesk()
const heat = heatControls(desk.project ?? '', desk)
const sp = useStructurePrefs(desk.project)

const factsReady = computed(() => desk.facts.status.value === 'ready')
const factsHint = computed(() => (factsReady.value ? '' : FACTS_HINT[desk.facts.status.value]))
const contrast = computed(() => desk.lens.value === 'contrast')
/** 代码事实之上的叠加只在对照 / 事实态画（主张态不叠事实，ADR-0083 裁决 34） */
const NEED_CODE = '打开「代码 ▾」对照或只看依赖后可用'

const asmUsable = computed(() => factsReady.value && !props.structure)
const asmOn = computed(() => asmUsable.value && !!desk.toggles.assembly)
const asmTitle = computed(() => factsHint.value || (props.structure ? '只看依赖时组装照常画在依赖线上（形态记号）' : TOGGLE_HINT.assembly))

const stabUsable = computed(() => factsReady.value && desk.lens.value !== 'claim')
const stabOn = computed(() => stabUsable.value && sp.prefs.value.stability)
const stabTitle = computed(() => factsHint.value || (stabUsable.value ? '节点左缘画不稳定度三档色条（L17；入出明细在关系总览与核对）' : NEED_CODE))

const typeUsable = computed(() => props.structure && !!desk.facts.structure.value?.facts)
const typeOn = computed(() => typeUsable.value && sp.prefs.value.typeOnly)
const typeCount = computed(() =>
  typeUsable.value
    ? (desk.facts.structureDisplay({ typeOnly: false, invokesOnly: sp.prefs.value.invokesOnly, uncoveredOnly: sp.prefs.value.uncoveredOnly })?.hidden.type ?? 0)
    : 0,
)
const typeTitle = computed(() =>
  typeUsable.value ? `${DEP_TIER_LABEL.type} = ${DEP_TIER_HINT.type}；单击画出（浅色点线），再单击收起` : factsHint.value || '打开「代码 ▾」只看依赖后可用',
)

const weakUsable = computed(() => contrast.value && !!desk.facts.contrast.value)
const weakHint = '打开「代码 ▾」对照后可用'
const weakModuleOn = computed(() => weakUsable.value && sp.prefs.value.weakModule)
const weakExternalOn = computed(() => weakUsable.value && sp.prefs.value.weakExternal)

const evoReady = computed(() => desk.evolution.status.value === 'ready')
const evoHint = computed(() => {
  if (evoReady.value) return ''
  const st = desk.evolution.status.value
  return st === 'error' && desk.evolution.error.value ? `${EVOLUTION_HINT.error}：${desk.evolution.error.value}` : EVOLUTION_HINT[st]
})
const heatOn = computed(() => evoReady.value && desk.toggles.heat !== 'off')

/** SP5：组头写开着几项 */
const onCount = computed(() => [asmOn, stabOn, typeOn, weakModuleOn, weakExternalOn, heatOn].filter(x => x.value).length)
const open = ref(readFlag(analysisOpenKey(desk.project), false))
const toggleOpen = () => {
  open.value = !open.value
  writeFlag(analysisOpenKey(desk.project), open.value)
}
</script>

<template>
  <section class="sec" aria-label="分析叠加" data-testid="legend-analysis">
    <button class="sec-title group-toggle" :aria-expanded="open" data-testid="legend-analysis-toggle" @click="toggleOpen">
      <span class="caret" aria-hidden="true">{{ open ? '▾' : '▸' }}</span>
      分析叠加<span v-if="onCount" class="on-count" data-testid="legend-analysis-on"> · 开着 {{ onCount }} 项</span>
    </button>
    <template v-if="open">
      <LegendToggle
        :on="stabOn"
        label="不稳定度"
        :title="stabTitle"
        :disabled="!stabUsable"
        data-testid="toggle-stability"
        @toggle="sp.setStability(!sp.prefs.value.stability)"
      >
        <template #swatch><span class="stab" /></template>
      </LegendToggle>

      <div v-if="!evoReady" class="item muted">{{ evoHint }}</div>
      <LegendToggle
        :on="heatOn"
        :label="TOGGLE_LABEL.heat"
        :title="evoHint || TOGGLE_HINT.heat"
        :disabled="!evoReady"
        data-testid="toggle-heat"
        @toggle="heat.toggle"
      >
        <template #swatch><span class="heat tier-3" /></template>
      </LegendToggle>
      <!-- IA-12：热度口径和热度开关放在一起 -->
      <div v-if="evoReady" class="item sub caliber" role="group" aria-label="热度口径" data-testid="heat-kind">
        <span class="hint">口径</span>
        <span class="segmented">
          <button
            v-for="h in HEAT_KINDS"
            :key="h"
            :class="{ on: heat.kind.value === h }"
            :aria-pressed="heat.kind.value === h"
            :title="HEAT_HINT[h]"
            :data-kind="h"
            @click="heat.choose(h)"
          >
            {{ HEAT_LABEL[h] }}
          </button>
        </span>
      </div>
      <div v-if="heatOn && presence.has('evo:heat')" class="item inline sub" data-testid="legend-heat-tiers">
        <span><span class="heat tier-1" />低</span>
        <span><span class="heat tier-2" />中</span>
        <span><span class="heat tier-3" />高（本层分档）</span>
      </div>

      <LegendToggle
        :on="asmOn"
        :label="TOGGLE_LABEL.assembly"
        :title="asmTitle"
        :disabled="!asmUsable"
        data-testid="toggle-assembly"
        @toggle="desk.setToggles({ assembly: !desk.toggles.assembly })"
      >
        <template #swatch><LineSwatch :look="{ temp: 'assembly' }" arrow="open" /></template>
      </LegendToggle>
      <div v-if="asmOn && presence.has('asm:line')" class="item sub" data-testid="legend-assembly-line">
        <span class="sw"><LineSwatch :look="{ temp: 'assembly' }" arrow="open" /></span>
        <span>{{ ASSEMBLY_LINE_TEXT }}</span>
      </div>

      <LegendToggle
        :on="typeOn"
        :label="DEP_TIER_LABEL.type"
        :title="typeTitle"
        :disabled="!typeUsable"
        data-tier="type"
        data-testid="type-only-count"
        @toggle="sp.setTypeOnly(!sp.prefs.value.typeOnly)"
      >
        <template #swatch><StructureSwatch tier="type" /></template>
        <template v-if="typeUsable">· {{ typeCount }} 条{{ typeOn ? '已显示' : '已收起' }}</template>
      </LegendToggle>

      <LegendToggle
        :on="weakModuleOn"
        label="细分模块级"
        :title="weakUsable ? '模块级：各段都有依赖，但有的只对得上模块、对不到元素；算对得上（裁决 29），打开后在线上另写「模块级 N」' : weakHint"
        :disabled="!weakUsable"
        data-testid="toggle-weak-module"
        @toggle="sp.setWeakModule(!sp.prefs.value.weakModule)"
      />
      <LegendToggle
        :on="weakExternalOn"
        label="细分外部"
        :title="weakUsable ? '外部：经通道、没写契约模块，静态引用核不了；算对得上（裁决 29、Q5 单列），打开后在线上另写「外部 N」' : weakHint"
        :disabled="!weakUsable"
        data-testid="toggle-weak-external"
        @toggle="sp.setWeakExternal(!sp.prefs.value.weakExternal)"
      />
    </template>
  </section>
</template>

<style scoped>
.group-toggle {
  width: 100%;
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  cursor: pointer;
  gap: 4px;
}

.caret {
  width: 10px;
  font-size: 10px;
  color: var(--text-3);
}

.on-count {
  font-weight: 400;
  color: var(--accent);
}

.stab {
  display: inline-block;
  width: 4px;
  height: 12px;
  border-radius: 2px;
  background: linear-gradient(var(--danger), var(--warning), var(--border-strong));
}

.caliber {
  gap: 6px;
}

.hint {
  color: var(--text-3);
}

.segmented {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}

.segmented button {
  padding: 0 8px;
  font: inherit;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--text-2);
  background: none;
  border: none;
  cursor: pointer;
}

.segmented button + button {
  border-left: 1px solid var(--border);
}

.segmented button.on {
  color: var(--accent);
  background: var(--accent-soft);
}
</style>

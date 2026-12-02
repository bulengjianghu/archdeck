<script setup lang="ts">
/**
 * 贴身记号层（IA-92，SPEC §2 画布通道表；M5、M6、R6）：叠在模块右上角、不占位、不改外尺寸——
 * 问题 ⚠ / ✕（暖色、红色）；其余中性（白底灰边）：新增、改、删、无原则、旧版本……（ui-say 的 ✓ 漏猜 多猜 猜了 也画在这里，只传数据）。
 * 模块框上的透镜描边（lens-in / lens-out）、悬停联动的外光晕（p-hov）、差异填充（pdiff-*）由节点组件按 nodeClasses 挂 class，样式在本文件（全局）。
 * 数据只读 desk.principles.nodeState（同一份投影）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { SAY_MARK_TITLE } from '@/state/desk/say'

const props = defineProps<{ moduleId: string }>()
const desk = useDesk()
/** ui-say 的记号（猜了 / ✓ / 漏猜 / 多猜，认可后的待定 / 没讲）接在原则的记号后面，中性色（验收 #21） */
const marks = computed(() => {
  const own = desk.principles.nodeState(props.moduleId).marks
  const say = desk.say.marks()[props.moduleId]
  return say ? [...own, { text: say, tone: 'plain' as const, title: SAY_MARK_TITLE[say] }] : own
})
</script>

<template>
  <span v-if="marks.length" class="node-marks" data-testid="node-marks" :data-module="moduleId">
    <span v-for="m in marks" :key="m.text" class="nmk" :class="m.tone" :title="m.title ?? m.text" data-node-mark>{{ m.text }}</span>
  </span>
</template>

<style scoped>
.node-marks {
  position: absolute;
  top: -10px;
  right: -8px;
  display: flex;
  gap: 2px;
  pointer-events: none;
  z-index: 2;
}
.nmk {
  height: 18px;
  line-height: 16px;
  box-sizing: border-box;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  color: var(--text);
  white-space: nowrap;
}
.nmk.warn {
  background: var(--warning-soft);
  border-color: #ebcb91;
  color: #8a5608;
}
.nmk.bad {
  background: var(--danger-soft);
  border-color: #ebb0b0;
  color: #b42323;
}
</style>

<style>
/* 类名写两遍提高优先级：压过节点组件 scoped 的底色与边框（同为两个类时按加载顺序，不可靠）。SPEC §2：描边 = 透镜（内描 2px，不改外尺寸）；变淡 = 无关（文字仍 ≥4.5:1）；外光晕 = 悬停联动；填充色只给差异 */
.pnode.pnode.lens-in {
  border-color: #1c2330;
  box-shadow: inset 0 0 0 1px #1c2330;
}
.pnode.pnode.lens-out {
  background: #f1f3f6;
  border-color: #e5e8ed;
}
.pnode.pnode.lens-out .name {
  color: #4d5767;
}
.pnode.pnode.p-hov {
  box-shadow: 0 0 0 3px var(--hover-halo);
}
.pnode.pnode.lens-in.p-hov {
  box-shadow:
    inset 0 0 0 1px #1c2330,
    0 0 0 3px var(--hover-halo);
}
.pnode.pnode.pdiff-add {
  background: var(--diff-added-soft);
  border-color: #9ed5b4;
}
.pnode.pnode.pdiff-mod {
  background: var(--diff-changed-soft);
  border-color: #e7c58d;
}
.pnode.pnode.pdiff-del {
  background: #f1f3f6;
  border-color: var(--border);
}
.pnode.pnode.pdiff-del .name {
  text-decoration: line-through;
  color: #4d5767;
}
</style>

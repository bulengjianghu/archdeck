/**
 * 线的预算（L43，第十四轮 F11；第二十六轮 L43③ 修订、L63，ADR-0086，裁决 33、48）：与节点的七个左右（SP4）对等，静息态常显的关系束也有上限；三态都管。
 * 提示口径：常显关系束（画布上静息可见的束，参与者的线计入；承载链、悬停、选中时出现的线另算）与可在矩阵查到的未画条数（L61），统一一行；
 * 有多成员带被折叠时并入「X 带已折叠」。只说事实、不拦操作、不挑线、不改折叠的触发（ADR-0047 裁决 3、O8）。
 */

/** L43：一个层次静息态常显的关系束的预算（议：实测三项目结构视角每层 p90 = 9、最多 30，交互视角 p90 = 13、最多 39；按七个节点每个两条线取 15） */
export const LINE_BUDGET = 15

export interface BudgetLine {
  /** 一行提示的全文 */
  text: string
  /** 超出预算或有带被折叠：画成提醒样式（原型 14 号的琥珀胶囊）；否则是画布下沿的一行浅字（原型 13 号） */
  warn: boolean
  /** 常显关系束、其中参与者的、预算、未画条数 */
  shown: number
  actors: number
  budget: number
  undrawn: number
}

/**
 * L63：预算提示的一行——「常显关系束 X / 15（含参与者 k 条）· 可在矩阵查到的未画 N 条」；k 为 0 时写「（含参与者）」，口径不变；
 * 有折叠的带时前缀「区块带已折叠 · 」。
 */
export function budgetLine(x: { shown: number; actors: number; undrawn: number; folded?: readonly string[] }, budget = LINE_BUDGET): BudgetLine {
  const actors = x.actors ? `（含参与者 ${x.actors} 条）` : '（含参与者）'
  const fold = x.folded?.length ? `${x.folded.map(n => `${n}带`).join('、')}已折叠 · ` : ''
  const over = x.shown > budget
  const head = `${fold}常显关系束 ${x.shown} / ${budget}${actors}${over ? '，超出预算' : ''}`
  // 全角括号后紧接「·」（原型 13、14 号的写法），其余前后各留一个空格
  return {
    text: `${head}${head.endsWith('）') ? '· ' : ' · '}可在矩阵查到的未画 ${x.undrawn} 条`,
    warn: over || !!fold,
    shown: x.shown,
    actors: x.actors,
    budget,
    undrawn: x.undrawn,
  }
}

/**
 * L63（审核 86 G3、Codex 第 8 条修订）：常显关系束 = 画布静息场景实际画出来的线（同一份 canvasScene：带到带合成一束、对照态的依赖差异线、
 * 草图总是画出的改动关系都按画面算；记号类的边（`type: 'mark'`）不算）；其中一端是参与者的计入「含参与者 k 条」。
 */
export function restLines(
  edges: readonly { source: string; target: string; type: string; data: { mark?: unknown } }[],
  actorIds: ReadonlySet<string>,
): { shown: number; actors: number } {
  const lines = edges.filter(e => e.type !== 'mark' && !e.data.mark)
  return { shown: lines.length, actors: lines.filter(e => actorIds.has(e.source) || actorIds.has(e.target)).length }
}

/** 不引 modelRoot 等带副作用的模块：单测（tests/layout/sketchDeskBands.test.ts）也读它 */
/**
 * 第二十七轮 Q16（线 B）：草图里的多成员层夹具——当前版本里 DeskState 撤了分层（ADR-0090），换带、未归层、「+N 条未画」这几个用例改在
 * 草图里给 DeskState 声明两条多成员带：上「同步适配器」（同步适配器、对话会话）、下「会话」（浏览、编辑中的草图）。只在草图与设计版本里允许（提醒，不报错）
 */
export const DESK_TWO_BANDS = {
  'state.desk': [
    { id: 'sync', name: '同步适配器', order: 1, mayDependOn: ['session'], members: ['state.desk.sync', 'state.desk.dialogue'] },
    { id: 'session', name: '会话', order: 2, mayDependOn: [], members: ['state.desk.browse', 'state.desk.edit'] },
  ],
}

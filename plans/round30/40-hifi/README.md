# 第三十轮高保真

- 在线画布（私有）：https://claude.ai/artifact/BbM4Qs7KtUSkwNGHqGNHBY
- 范围：00-requirements.md §4「本轮做」中会改界面的需求（A1–A5、B1–B4、C1–C4、D1–D7、E1–E2）。不出原型：E3、E5 只改描述数据（结果体现在 B 组画板里）；B2 灰色椭圆、C3 底部条透字是样式缺陷，直接修；D8、E4 下一轮。
- 四页 26 张画板，每张 1440×900，壳子与第二十九轮高保真相同（竖栏 · 侧栏 · 画布 · 视图区）。

| 页 | 画板 | 需求 |
|---|---|---|
| 原则 | GoalSupport · Main · ThemeNarrow · ConclusionSel · History · Check · PrincipleLines · EdgeWhy | D1–D7 |
| 描述面板 | ModuleDescribe · ModuleSelected · ModuleLeaf · SystemDescribe · Actor · Relation · AggLine · Bundle · Interface · Scenario · SketchInspect | B1–B4 |
| 侧栏与设计 | Files · Changes · DesignPage | C1–C4 |
| 图的清晰度 | SelectedLines · DrillIn · NoWires · DrillAccess | A1–A5、E1–E2 |

数据取自 h5p-arch-desk 当前版本 c9b6d053 与走查服务 5860；Q2–Q6 按推荐画（Q5 已改挂 0003-3）。
示意而非实测的地方：SelectedLines 的走线坐标与「量具 0 违反」、Scenario 各层参与模块的具体位置、SketchInspect 的三组分组（按原则文字推）、DesignPage 五步的说明文字。

文件：`project/` 是画布源文件（canvas.json + *.dc.html + hifi.css / r30.css）；`gen/` 是后 9 张画板的生成脚本（`node gen/b1.mjs project` 等）。

## 低保真 → 高保真对照（103-proto-all.html）

| 低保真 | 调整后（B） | 高保真画板 |
|---|---|---|
| 96 接入层（层 / 带子模块的模块） | 五问 | ModuleDescribe（层）· ModuleSelected（ModelSource 插件）；叶子模块另有 ModuleLeaf（版本对比） |
| 97 系统 | 是什么 · 分几层 · 守住什么 · 为什么 | SystemDescribe |
| 97 参与者 | 想做成什么（分组） | Actor |
| 97 关系 | 做什么 · 怎么做 · 交换 · 代码里 | Relation |
| 97 聚合线 | 合起来在干什么 · 由哪几条 · 反方向 | AggLine（另有 EdgeWhy：线的「守什么」，D7） |
| 97 束 | 有多重 · 主要在做什么 · 对不上 | Bundle |
| 97 接口 | 提供什么 · 谁提供谁在用 · 约束 | Interface |
| 97 场景 | 要做成什么 · 分几段 · 谁参与 · 证据 | Scenario |
| 97 文件 | 是什么 · 对外给什么 · 谁在用 | Files（视图区） |
| 99 文件页 | 覆盖摘要 · 固定列 · 排除收起 | Files（侧栏） |
| 100 设计 / 改动 / 检视 | | DesignPage · Changes · SketchInspect |
| 101 目标·支撑 / 原则·支撑 / 结论·支撑 / 核对 / 履历 | | GoalSupport · Main · ConclusionSel · Check · History |
| 102 ① 分量 / ② 逐级收窄 / ③ 接上线 / ⑤ 反过来问线 | | Main · ThemeNarrow · PrincipleLines · EdgeWhy |
| 102 ④ 接上场景 | D8，下一轮 | — |
| W-1 / W-5 / W-3（图） | | SelectedLines · DrillIn · NoWires · DrillAccess |

97 里注明「这一页没做」的元素（步骤、环 / 代码依赖 / 耦合、多成员层）没有低保真，也不出高保真。

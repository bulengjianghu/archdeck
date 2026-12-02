/**
 * 【临时桩 · r29-ui-principle】第二十九轮原则支撑链的类型契约（技术交接 15 §3.1 原样）。
 * 正本由 r29-data 的第一个提交落在这里；ui-principle 变基到 data 之后丢弃本提交、以 data 的为准。
 */
// 编号：目标 GO<n>；原则 SP<n>（系统级，沿用 docs/system 的编号）；结论 <来源>-<序>：
//   来自 ADR 的 '0019-1'（显示 0019·1，输入两种都认）；设计里新生的 '<设计 ID>-d<N>'。
export type GoalId = string;
export type PrincipleId = string;
export type ConclusionId = string;

export interface SourceAnchor {          // ADR-0101，AN 组
  doc: string;                           // 相对源码根：'docs/adr/0019-human-owned-writes.md'
  heading?: string[];                    // 标题路径：['决策', '1. 页面只追加']（锚点里用 ' › ' 连接，EV-22）
  rule?: string;                         // 领域规则表格行（首格编号），与 heading/para 二选一（AN-1）
  para?: number;                         // 标题下第几段（从 1 起），缺省 = 标题下第一段
  fp: string;                            // 段落指纹：规范化正文的 sha1 前 12 位（AN-3）
  conclusionFp?: string;                 // 上次复核时结论现行版文字的指纹（反向，AN-4）；只在锚定与 anchor refresh 时写，归档不动（AN-8）
}

export interface Goal { id: GoalId; name: string; text: string; notGoal?: string; source?: SourceAnchor[] }
export interface Theme { id: string; name: string }
export interface Principle {
  id: PrincipleId; name: string; text: string;
  for: GoalId[];                         // 为了（CL-3）
  source?: SourceAnchor[];
}

export type VersionState = 'current' | 'target' | 'old';   // 存的；superseded 由取代算出
// 根目录 principles/ 只有 current / old；target 只在设计副本里，当前版本读时由已认可未归档的设计合成（CL-10）；有 target 时上一版仍是现行（CL-5）
export interface ConclusionVersion {
  v: number;                             // 1 起，修订 +1（M4）
  text: string;                          // 一句人话
  basedOn: (PrincipleId | ConclusionId)[];   // 基于（CL-4），至少一个——否则「无根」
  for?: GoalId[];                        // 可省：直接为了某个目标（缺省经原则推）
  rules?: string[];                      // 落实到项目领域规则编号（D2，如 'L30'；只对有规则文档的项目）
  state: VersionState;
  at: string;                            // 生效 / 认可的日期（YYYY-MM-DD）
  commit?: string;                       // 生效那次提交（40 位，实现后才有）
  design?: string;                       // 经哪个设计产生 / 修订
  decision?: string;                     // 那个设计里的决定号 d<N>
}
export interface Conclusion {
  id: ConclusionId; name: string; theme: string;
  versions: ConclusionVersion[];         // 按 v 升序；最新一版决定状态
  supersedes?: ConclusionId[];           // 取代（M4）：本条接替的结论，旧的失效
  source?: SourceAnchor[];
}

export type ConclusionStatus = 'current' | 'target' | 'old-version' | 'superseded';
export type LandingKind = 'module' | 'invariant' | 'rule' | 'domain-rule';
export interface Landing {
  kind: LandingKind;
  ref: string;                           // 'm:<模块>' | 'm:<模块>#inv<k>'（k 从 1，按 invariants 顺序）| 'u:<规则 ID>' | 'sd:<文档>#rule:<编号>'
  conclusion: ConclusionId;
  version?: number;                      // 引用了旧版本时有（→ 核对 principle.ref-old）
}

export interface PrinciplesIndex {
  goals: Map<GoalId, Goal>; themes: Theme[];
  principles: Map<PrincipleId, Principle>;
  conclusions: Map<ConclusionId, Conclusion>;
  landings: Landing[];                   // 由模块 / 不变式 / rules.yaml / 结论 rules 反推（CL-3）
  statusOf(id: ConclusionId): ConclusionStatus;
  basedOnBy(id: PrincipleId | ConclusionId): ConclusionId[];   // 不计已取代（M4）
}

export interface TracePath { conclusion?: ConclusionId; version?: number; principle?: PrincipleId; goal?: GoalId; via: string[] }
export interface TraceUp { anchor: string; paths: TracePath[]; unrooted: boolean }          // 往上追
export interface TraceDown { anchor: string; conclusions: ConclusionId[]; landings: Landing[];
  modules: { id: string; name: string; via: ConclusionId[] }[] }                          // 往下追

export type PrincipleCheckKind =                                    // TD-29、CL-7
  | 'principle.ref-missing'     // 失效引用（lint 错误，不进待办——描述错误）
  | 'principle.ref-old'         // 引用旧版本            → 待修
  | 'principle.ref-superseded'  // 引用已取代            → 待修
  | 'principle.orphan'          // 无人引用的原则         → 待确认
  | 'principle.cycle'           // 基于成环（lint 错误）
  | 'anchor.missing'            // 锚点失效（lint 错误）
  | 'anchor.drift'              // 来源段落改了待复核     → 待确认（AN-5）
  | 'anchor.doc-behind'         // 结论修订了、活文档那段没改 → 待确认（AN-5；只读来源不报）
  | 'principle.no-landing';     // 无落点的结论           → 提示（不计件，M3）
// 「声称落实却违反」「依据变了」不另出件：原有的违规件（t:violation:… 是正本）与 Z3 需复核件加 principles: PrincipleId[] 标签（CL-7、CL-8、TD-29）

export interface HistoryEvent {                                     // 履历（E2、E3、R7）
  kind: 'design' | 'commit' | 'tag';
  at: string; commit?: string; tag?: string;
  design?: string; title: string;        // 一句人话
  themes: string[];
  changes: { conclusion: ConclusionId; op: 'add' | 'revise' | 'supersede' | 'retire'; from?: number; to?: number }[];
  map?: { added: string[]; changed: string[]; removed: string[] };   // 同一事件的地图改动（模块 ID）
}

/** 模型层入口：文本 → 校验后的索引。模型层不依赖 Vue / DOM / 布局库。 */
import { load } from './load'
import { validate } from './validate'
import { buildIndex } from './indexer'
import { explainerIssues } from './explainer'
import type { Issue, ModelIndex, RawFile } from './types'

export * from './types'
export * from './design'
export * from './names'
export * from './contract'
export type { ProjectSummary, ProjectHealth, SharedHealth, LocalCheck } from './project-summary'
export { localCheckOf, awaitsApproval } from './project-summary'
export { load, migrateSketch } from './load'
export { validate } from './validate'
export { buildIndex, nearestExisting, isLayered, triggerOf, strataOf, stratumOf } from './indexer'
export * from './scenario'
export * from './source'
export * from './governance'
export * from './rework'
export * from './review'
export * from './evolution'
export * from './intent'
export * from './explainer'
export {
  projectLevel,
  mapEndpoint,
  nearestVisibleLevel,
  countHiddenByCurrentOnly,
  edgeId,
  hierarchyKey,
  compareKeys,
  lowestCommonAncestor,
  DEFAULT_PROJECT_OPTIONS,
  FOLD_LIMIT,
  moreNodeId,
  bandNodeId,
  viewNodeOf,
  shelfOf,
  chipSide,
  undrawnDeps,
  undrawnSummary,
} from './project'
export type { Endpoint, UndrawnPair, UndrawnSummary } from './project'
export { diffModels } from './diff'

export interface LoadedModel {
  index: ModelIndex
  issues: Issue[]
}

export function loadModel(files: readonly RawFile[]): LoadedModel {
  const loaded = load(files)
  const checked = validate(loaded.model)
  const index = buildIndex(checked.model)
  return { index, issues: [...loaded.issues, ...checked.issues, ...explainerIssues(index)] }
}
export * from './dialogue'
export * from './changes'
// 设计记录（DL-66–DL-68）：与对话的讲法要求 parseNotes、草图血缘 LineageKind 同名，入口处改名导出
export {
  DESIGN_NOTES_FILE,
  HANDOFF_OUTCOMES,
  HANDOFF_OUTCOME_LABEL,
  PAGE_NOTE_OPS,
  applyPageNoteOp,
  keptIds,
  recordMismatches,
  deletionRecord,
  liveDecisions,
  supersededBy,
  referencedIds,
  LINEAGE_KINDS as NOTE_LINEAGE_KINDS,
  LINEAGE_KIND_LABEL as NOTE_LINEAGE_LABEL,
  NOTE_OPS,
  applyNoteOp,
  applyNoteOps,
  emptyNotes,
  isEmptyNotes,
  isNoteOp,
  isRecordOutcome,
  notesDigest,
  parseNotes as parseDesignNotes,
  removeNote,
  sectionOf as noteSectionOf,
  serializeNotes,
  updateNote,
  openHandoffs,
  blockingHandoffs,
  addHandoff,
  closeHandoffById,
  setStage as setNoteStage,
  AGENT_NOTE_OPS,
  needsSaid,
  applyAgentNoteOp,
  basisOf,
  isRooted,
  decisionConclusionId,
} from './design/notes'
export type {
  NoteStage,
  DesignNotes,
  HandoffOutcome,
  NoteDecision,
  NoteHandoff,
  NoteLineage,
  NoteOpen,
  NoteAuthor,
  NoteSection,
  NoteVoid,
  PageNoteOp,
  RecordMismatch,
  RecordOutcome,
  LineageKind as NoteLineageKind,
} from './design/notes'
// ── 第二十六轮 线 B（ADR-0082）：端口次序（K25）与一层的对照结果（K26–K29） ──
export { portOrder } from './ports/order'
export type { PortEntry, PortGroup } from './ports/order'
export { levelContrast } from './governance/contrast'
export type { ClaimVerdict, ContrastMember, ContrastPlace, ContrastPlaceCounts, DiffKind, LevelContrast, UnjudgedReason } from './governance/contrast'
export { placeCounts, unjudgedReason } from './governance/contrast'
export { conflictedModules } from './governance/carrier'
export { childRank } from './ports/order'
// ── 第二十六轮 · 线 D：矩阵（MX，ADR-0084） ──
export * from './matrix'
// ── 第二十八轮：决定记录（DR-1–DR-8） ──
export * from './intent/decisions'
// ── 第二十八轮：agent 接口的类型契约（规格 §3、§4、§6、§8.1）经入口导出（访问面，rules.yaml model exposes entry）；
//    检查单与旧的 changes/checklist 重名，这里改叫 AgentChecklist ──
export type {
  Actor,
  Basis,
  Checklist as AgentChecklist,
  DecisionAction,
  DecisionRecord,
  ErrorCode,
  EvidenceDoc,
  EvidenceItem,
  Link,
  RejectCode,
  SavedFile,
  UndescribedHint,
  OpenChange,
  WriteOpRef,
  WriteRejected,
  WriteResult,
} from './contracts/agentInterface'
export { REJECT_CODE_LABEL, SCHEMA_VERSION, TOOL_NAME } from './contracts/agentInterface'

// 第二十六轮 线 E：输入输出（IO，ADR-0085）
export * from './io'
// ── 线 D（第二十七轮，ADR-0093）：热度排名 ──
export { heatRank, type HeatRank } from './evolution/rank'
// 融合 W4：架构台调 GIX 的契约与客户端（类型与 Schema 的一部分，src/integration/gix/；契约 §0.4、X6、X7、X11）——外面一律经这里取（访问面）
export * from '../integration/gix/client'
export * from '../integration/gix/paths'
// ── 第二十九轮（ADR-0099、ADR-0101）：原则支撑链——类型契约与索引 ──
// 契约原名 Landing 与场景的 Landing 同名：入口处改名 PrincipleLanding（界面线直接 import contracts/principles 时仍叫 Landing）
export type {
  Conclusion,
  ConclusionId,
  ConclusionStatus,
  ConclusionVersion,
  DecisionBasis,
  Goal,
  GoalId,
  HistoryEvent,
  Landing as PrincipleLanding,
  LandingKind,
  Principle,
  PrincipleCheckKind,
  PrincipleId,
  PrinciplesIndex,
  SourceAnchor,
  SourceDoc,
  SourceFate,
  Theme,
  TraceDown,
  TracePath,
  TraceUp,
  VersionState,
} from './contracts/principles'
export {
  CONCLUSION_STATUSES,
  PRINCIPLE_CHECK_KINDS,
  SOURCE_FATES,
  THEME_ID,
  VERSION_STATES,
  conclusionLabel,
  normalizeConclusionId,
  parseConclusionRef,
  principleRefKind,
  parseSay,
} from './contracts/principles'
export type { SayRecord } from './contracts/principles'
export {
  DOMAIN_RULES_DOC,
  conclusionStatus,
  currentVersion,
  domainRuleLandingRef,
  invariantLandingRef,
  landingsOf,
  latestVersion,
  liveVersions,
  moduleLandingRef,
  moduleRuleLandingRef,
  orderRuleLandingRef,
  principlesIndex,
  refId,
  supersededMap,
  targetVersion,
  versionStatus,
} from './principles'
export { basisChanges, conclusionsOfModule, landingModule, principleFindings, principleIssues, principlesOf, principlesOfRule, rootVersionIssues, type BasisChange, type PrincipleFinding } from './principles/check'
export { TRACE_PATH_LIMIT, traceDown, traceSubject, traceUp, type TraceSubject, type TraceSubjectKind } from './principles/trace'
export { principleItemOf, principleItems, tagViolations } from './rework/principles'
export {
  HEADING_JOIN,
  anchorCheckOf,
  anchorFindings,
  anchorFingerprint,
  anchorIssues,
  checkAnchors,
  conclusionFingerprint,
  isReadonlyDoc,
  locateAnchor,
  locateParagraph,
  paragraphAt,
  paragraphsOf,
  parseSdAnchor,
  sdAnchor,
  suggestAnchor,
  type AnchorCheck,
  type AnchorLocation,
  type AnchorState,
  type AnchorStatus,
  type DocParagraph,
} from './principles/anchors'
export { sha1Hex } from './principles/sha1'
export {
  UNROOTED_SINCE,
  basisRefProblems,
  basisShapeProblems,
  checksUnrooted,
  decisionsOfChange,
  designConclusions,
  uncoveredChanges,
  unrootedDecisions,
  type BasisRefKind,
  type BasisRefProblem,
} from './principles/basis'
export { archivedOps, withTargets, type ConclusionOp, type ConclusionOpKind, type DesignChanges } from './principles/target'
export {
  PRINCIPLES_TOOL,
  conclusionChanges,
  conclusionView,
  historyEvents,
  principleGroupOf,
  principlesDiff,
  principlesView,
  sayContext,
  type PrincipleHistoryCommit,
  type PrincipleHistoryDesign,
} from './principles/views'

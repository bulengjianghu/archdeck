/** 返工清单（docs/architecture/governance.md §4.2） */
export * from './types'
export { reworkList } from './list'
export type { ReworkInput } from './list'
export { reworkMarkdown, reworkItemMarkdown, reworkLocText } from './markdown'
export type { ReworkMarkdownOptions } from './markdown'
export { projectHealth, sharedHealth, topSharedFanIn, DEFAULT_SHARED_RATIO, SHARED_CHANGE_RATIO } from './health'
export { contractCoverage, contractNote } from './coverage'
export type { ContractCoverage } from './coverage'
export { reworkScope, itemUnder } from './scope'
export { checkSketchAgainstHead, codeDepsBetween, coarserRelation, outOfScopeDeps, plannedCover, plannedNewModules, sketchParents, unplannedDeviations, type AddedDep, type HeadSketchCheck, type HeadSketchDeviation, type PlannedNewInput } from './sketchAgainst'
export {
  taskOverlay,
  taskNodeMarks,
  taskViewLevel,
  sketchAnchorTarget,
  agreedModules,
  taskModuleNames,
  type TaskOverlay,
  type TaskOverlayInput,
  type TaskSourcePayload,
  type TaskViolation,
  type TaskModuleMark,
  type TaskNodeMark,
} from './taskView'
export { parseAnchor as parseEvidenceAnchor, evidenceOf, EVIDENCE_ANCHOR_KINDS, type EvidenceAnchor, type EvidenceAnchorKind, type EvidenceCore, type AnchorContext as EvidenceAnchorContext } from './evidence'

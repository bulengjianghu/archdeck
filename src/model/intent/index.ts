/** 意图：草图核验、两个对比、归档判定与指纹比对（X1–X6、X17）；草图编辑与校验（X7、X9–X20，ADR-0024、ADR-0025）。docs/architecture/governance.md §4.4 */
export * from './types'
export { draftStrata, draftPrompt, needsDraft, type StrataDraft } from './draftStrata'
export { compareOwned } from './owned'
export {
  flattenSketch,
  sketchLifetime,
  sketchCheck,
  sketchContradictions,
  parseDesignSketches,
  checkSketches,
  compareSketch,
  compareDesign,
  changeSummary,
  byDesign,
  typesCorrespond,
  reclassified,
} from './check'
export type { FlatSketchModule, SketchCheckOptions, CompareMode, CompareOptions, SketchChange, SketchComparison, RestratumFacet } from './check'
export { archiveVerdict, gateSeverity, PENDING_TASK_NOTE, sketchModules } from './lifecycle'
export * from './approval'
export * from './archive'
export {
  applyEdit,
  applyDesignEdit,
  sheetAddress,
  sheetOf,
  normalizeSheet,
  isolateBySheet,
  sketchesUnder,
  sketchText,
  idImpact,
  seedFromBaseline,
  deriveChildSketch,
  referenceNodes,
  referenceRelations,
  foldReference,
  layoutForSave,
  locate,
  locateAll,
  knownModules,
  moduleId,
  relationId,
  interfaceId,
  kebab,
  shortName,
  mountOf,
  isRootSketch,
  ID_PATTERN,
} from './edit'
export { strataKey, isRootLayer, strataIn, stratumOfMember, rootOrderOf, sketchStrata, stratumBandOf, UNSTRATIFIED } from './edit'
export type { LocatedModule, SeedOptions, SheetFailure, SheetIsolation } from './edit'
export { validateSketch, SKETCH_SOFT_LIMIT } from './validate'
export type { ValidateContext } from './validate'
export { mountScope, underMount, looksLocal } from './scope'
export type { MountScope } from './scope'
export { sketchLineage, lineageSources, isMergeResult, prefixMap, mapId, unmapId, lineageKind, lineagePhrase } from './lineage'
export type { Lineage, LineageKind } from './lineage'
export * from './promotion'
export * from './intentPromotion'
// X60（线 H，ADR-0089）：画布索引（只给草图画布投影）
export { canvasIndex, type CanvasIndex } from './canvasIndex'

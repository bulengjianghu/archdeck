/** 图解（ADR-0055，EX-1–EX-9）：查找、导航、依据与指纹、引用原文、检查 */
export * from './types'
export { basisEntries, explainerBasis, formatBasis, parseBasis, diffBasis, basisLabel, basisHash } from './basis'
export { readBasisMeta, writeBasisMeta, readOriginMeta, writeOriginMeta, stripOriginMeta, formatOrigin, parseOrigin, archRefs, plainText, lineAt, type ArchRef } from './html'
export { explainerOf, explainerModules, explainerHtml, explainerNav, explainerStatus, explainerRefs, htmlRefs } from './lookup'
export { explainerIssues, COPY_MIN_WIDTH, knownModule, unknownArchRefs } from './lint'
export {
  DESIGN_EXPLAINER,
  DESIGN_BASIS_VERSION,
  isDesignExplainerTarget,
  designExplainerFile,
  designExplainerTargetOf,
  designExplainerModules,
  designExplainerTarget,
  designBasis,
  designExplainerStatus,
  stampDesignBasis,
  stripBasisMeta,
  designRefs,
  resolveDesignExplainer,
  explainerCopyPlan,
  explainerCopyLine,
  diagramExplainerHtml,
  type DesignExplainerStatus,
  type DesignExplainerView,
  type DesignExplainerInput,
  type ExplainerCopyPlan,
} from './design'

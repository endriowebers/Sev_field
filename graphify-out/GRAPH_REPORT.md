# Graph Report - SevField  (2026-12-07)

## Corpus Check
- 20 files · ~0 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 193 nodes · 510 edges · 12 communities (10 shown, 2 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- app
- builtinCroquis / VisualEvaluationScreen / stratification
- index / ExportScreen / PlotGridScreen
- NestedStratificationDiagram / NewExperimentScreen
- App / index / HomeScreen
- NestedStratificationDiagram / NewExperimentScreen / index
- PlotGridScreen / useExperimentStore
- ResetEvaluationModal / experimentManager
- EditTreatmentsModal / experimentManager
- VisualEvaluationScreen
- HomeScreen
- sw

## God Nodes (most connected - your core abstractions)
1. `NewExperimentScreen()` - 23 edges
2. `syncExperimentPackageFiles()` - 15 edges
3. `render()` - 15 edges
4. `useExperimentStore` - 12 edges
5. `escapeHtml()` - 12 edges
6. `VisualEvaluationScreen()` - 11 edges
7. `showToast()` - 11 edges
8. `renderExport()` - 11 edges
9. `HomeScreen()` - 10 edges
10. `PlotGridScreen()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `App()` --calls--> `ensureBuiltInCroquisSeeded()`  [EXTRACTED]
  App.tsx → src/utils/experimentManager.ts
- `App()` --calls--> `importBundleText()`  [EXTRACTED]
  App.tsx → src/utils/experimentManager.ts
- `App()` --calls--> `initDatabase()`  [EXTRACTED]
  App.tsx → src/database/index.ts
- `App()` --calls--> `readJsonTextFromPickedFile()`  [EXTRACTED]
  App.tsx → src/utils/experimentManager.ts
- `handleConfirmResetCurrent()` --calls--> `resetExperimentEvaluations()`  [EXTRACTED]
  src/components/ResetEvaluationModal.tsx → src/utils/experimentManager.ts

## Import Cycles
- None detected.

## Communities (12 total, 2 thin omitted)

### Community 0 - "app"
Cohesion: 0.16
Nodes (42): buildCroquiBundle(), buildMetadataCsv(), buildStructuredRows(), cloneExperimentZeroed(), closeModal(), escapeHtml(), exportCsvOnly(), exportDataZip() (+34 more)

### Community 1 - "builtinCroquis / VisualEvaluationScreen / stratification"
Cohesion: 0.10
Nodes (18): BUILTIN_CROQUIS, BuiltInCroquiItem, VisualEvaluationScreen(), handleSaveSeverity(), handleSaveTreatmentName(), generateCartesianTasks(), helper(), ensureBuiltInCroquisSeeded() (+10 more)

### Community 2 - "index / ExportScreen / PlotGridScreen"
Cohesion: 0.19
Nodes (17): db, ExportScreen(), handleExportCsvOnly(), handleExportDataOnlyZip(), handleShareExperimentConfig(), handleShareTeamEvaluations(), ExportSummary, styles (+9 more)

### Community 3 - "NestedStratificationDiagram / NewExperimentScreen"
Cohesion: 0.10
Nodes (8): NestedStratificationDiagram(), renderLevelBoxes(), NewExperimentScreen(), generateInitialMatrix(), handleRandomizeAllBlocks(), handleRandomizeSingleBlock(), handleUpdateDimensions(), shuffleArray()

### Community 4 - "App / index / HomeScreen"
Cohesion: 0.21
Nodes (9): App(), Stack, initDatabase(), HomeScreen(), finalizeImportResult(), handleImportSharedText(), handlePickImportFile(), loadExperiments() (+1 more)

### Community 5 - "NestedStratificationDiagram / NewExperimentScreen / index"
Cohesion: 0.24
Nodes (9): LEVEL_COLORS, Props, styles, PlotCell, styles, theme, HierarchicalTask, STRATIFICATION_PRESETS (+1 more)

### Community 6 - "PlotGridScreen / useExperimentStore"
Cohesion: 0.16
Nodes (7): ExperimentMeta, PlotData, PlotGridScreen(), styles, ActivePlotInfo, ExperimentState, useExperimentStore

### Community 7 - "ResetEvaluationModal / experimentManager"
Cohesion: 0.25
Nodes (9): ResetEvaluationModal(), handleCloneNewEvaluation(), handleConfirmResetCurrent(), ResetEvaluationModalProps, styles, cloneExperimentForNewEvaluation(), ExperimentEvaluationStats, getExperimentEvaluationStats() (+1 more)

### Community 8 - "EditTreatmentsModal / experimentManager"
Cohesion: 0.29
Nodes (6): EditTreatmentsModal(), handleSaveAll(), EditTreatmentsModalProps, styles, getExperimentTreatments(), TreatmentItem

### Community 9 - "VisualEvaluationScreen"
Cohesion: 0.33
Nodes (4): CaptureRecord, PlotInfo, QUICK_SEVERITY_PRESETS, styles

## Knowledge Gaps
- **26 isolated node(s):** `Stack`, `EditTreatmentsModalProps`, `styles`, `LEVEL_COLORS`, `styles` (+21 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 62 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `syncExperimentPackageFiles()` connect `builtinCroquis / VisualEvaluationScreen / stratification` to `index / ExportScreen / PlotGridScreen`?**
  _High betweenness centrality (0.003) - this node is a cross-community bridge._
- **What connects `Stack`, `EditTreatmentsModalProps`, `styles` to the rest of the system?**
  _26 weakly-connected nodes found - possible missing edges._
- **Should `builtinCroquis / VisualEvaluationScreen / stratification` be split into smaller, more focused modules?**
  _Cohesion score 0.10344827586206896 - nodes in this community are weakly interconnected._
- **Should `NestedStratificationDiagram / NewExperimentScreen` be split into smaller, more focused modules?**
  _Cohesion score 0.09881422924901186 - nodes in this community are weakly interconnected._
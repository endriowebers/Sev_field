# SevField — Project Architecture Blueprint

> **Atualizado em:** `07/12/2026` (**v1.2.7**) utilizando `architecture-blueprint-generator` + grafo AST `graphify` (`graphify-out/graph.json` e `graphify-out/GRAPH_REPORT.md`).
> **Propósito:** Referência arquitetural definitiva para humanos e IAs saberem **exatamente quais telas, botões, handlers, estados globais (Zustand), tabelas SQLite e arquivos locais estão interligados**, evitando regressões e pontas soltas em futuras alterações.

---

## 1. Visão Geral Arquitetural e Stack (`v1.2.7`)

O projeto **SevField** é focado exclusivamente na **coleta visual de severidade (%) em campo sob sol forte** em duas aplicações cliente 100% offline-first com paridade total de dados (`croqui_ensaio.json`, `metadata.csv` de 33 colunas e `EVALUATIONS_SYNC`):

| Camada | App Android Nativo (`SevField/src/`) | PWA Offline iOS/Web (`SevField/sevfield-pwa/`) |
| :--- | :--- | :--- |
| **Versão Atual** | **`1.2.7`** (`versionCode 10`, APK `35,08 MB`) | **`1.2.7`** (live em `https://sevfield-campo.netlify.app`, SW `sevfield-pwa-v1.2.7`) |
| **Framework** | React Native `0.86.3` + Expo `~57` + TypeScript | HTML5 + CSS3 + Vanilla JS (zero build step) |
| **Navegação** | `@react-navigation/native-stack` (**5 telas ativas** em `App.tsx`) | Roteador por estado (`state.screen` em `app.js`) |
| **Estado Global** | Zustand (`src/store/useExperimentStore.ts`) | Objeto em memória `DB` + `state` (`localStorage`) |
| **Persistência** | SQLite WAL (`expo-sqlite` → `sevfield.db`) + `expo-file-system/legacy` | `localStorage` (`sevfield_pwa_db_v1`) + Service Worker (`sw.js`) |
| **Croquis Embutidos** | `src/data/builtinCroquis.ts` (`soja_exe_1` + `Soja_ex2`, auto-seed na 1ª abertura + botões no modal) | `sevfield-pwa/croquis/` (cacheados offline no `sw.js` + auto-seed/migração) |
| **Importação (.zip/.json)** | `expo-document-picker` + **`ACTION_VIEW` no `AndroidManifest.xml` (abrir direto do WhatsApp)** + detecção ZIP por *magic bytes* (`PK`) + `parseSevFieldJson()` | `<input type="file" accept=".zip,.json,.txt,...">` + `JSZip` + `parseSevFieldJson()` |
| **Compartilhamento** | **`.ZIP` ultraleve (~2 KB) compatível com WhatsApp** (`shareJsonAsZipFile`), `.ZIP` de dados (~15 KB) e `.CSV` via `expo-sharing` | **`.ZIP` ultraleve (~2 KB)** (`shareJsonAsZipFile`), `.ZIP` de dados e `.CSV` via Web Share API (`shareOrDownloadBlob`) |
| **Visual de Campo** | **Modo Alto Contraste Solar** (`#000000` sobre `#FFFFFF`, bordas `2px`, zero cinza/pastel) + **Banner do Tratamento no topo da Avaliação** | **Modo Alto Contraste Solar** (`styles.css` sem cinzas/pastéis) + **Banner do Tratamento no topo da Avaliação** |
| **Captura de Imagem** | **Arquivada** em `SevField/arquivados_captura_imagem/` (dependências nativas `vision-camera` / `nitro-modules` removidas do build enxuto; instruções de reativação no `README`) | Não aplicável (coleta visual) |

---

## 2. Diagrama de Navegação e Dependências (`v1.2.7`)

```mermaid
flowchart TD
    WhatsApp["WhatsApp / Arquivos (.zip ou .json)"] -->|"ACTION_VIEW content://"| App["App.tsx (initDatabase + ensureBuiltInCroquisSeeded + Linking)"]
    App --> Home["HomeScreen.tsx"]
    App --> NewExp["NewExperimentScreen.tsx"]
    App --> Grid["PlotGridScreen.tsx"]
    App --> Visual["VisualEvaluationScreen.tsx"]
    App --> Exp["ExportScreen.tsx"]

    Home -->|"Abrir Croqui / Avaliar Parcelas"| Grid
    Home -->|"+ Novo / Novo Ensaio"| NewExp
    Home -->|"Exportar"| Exp
    Home -->|"Importar (.ZIP / .JSON / Embutidos)"| DocPick["expo-document-picker"]
    Home -->|"Editar Tratamentos"| EditModal["EditTreatmentsModal.tsx"]
    Home -->|"Nova Av. / Zerar"| ResetModal["ResetEvaluationModal.tsx"]

    NewExp -->|"Finalizar (replace)"| Grid
    NewExp --> StratDiag["NestedStratificationDiagram.tsx"]

    Grid -->|"Tocar Parcela"| Visual
    Grid -->|"Compartilhar Croqui (.ZIP ~2 KB)"| PkgMgr["packageManager.ts"]
    Grid -->|"Exportar"| Exp
    Grid -->|"Editar Tratamentos"| EditModal
    Grid -->|"Nova Av. / Zerar"| ResetModal

    Visual -->|"Voltar Croqui"| Grid
    Visual -->|"Banner Tratamento -> Editar"| ExpMgr["experimentManager.ts"]

    App --> ExpMgr
    Home --> ExpMgr
    EditModal --> ExpMgr
    ResetModal --> ExpMgr
    ExpMgr --> Builtin["src/data/builtinCroquis.ts (Exp. 1 e Exp. 2)"]
    ExpMgr --> DB[("SQLite: sevfield.db")]
    ExpMgr --> PkgMgr
    Visual --> PkgMgr
    Exp --> PkgMgr

    Home --> Store["useExperimentStore.ts (Zustand)"]
    NewExp --> Store
    Grid --> Store
    Visual --> Store
    Exp --> Store

    Archive["arquivados_captura_imagem/ (Isolado do build)"] -.->|"Documentado em README"| ArchiveDocs["CameraScreen, LeafAnalysisScreen, TemplateManualScreen, arucoDetector, leafSeverityAnalyzer, docsTemplates"]
```

---

## 3. Mapa de Interligação Botão → Handler → Store → SQLite → Arquivos

| Tela | Botão / Ação | Handler / Componente | Store (Zustand) | Tabelas SQLite | Arquivos / Efeitos |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **App.tsx** | Abertura do app / Toque em `.zip`/`.json` no WhatsApp | `initDatabase`, `ensureBuiltInCroquisSeeded`, `Linking` (`handleIncomingFileUrl`) | `startExperiment` | Auto-seed/alinhamento de `soja_exe_1` e `Soja_ex2` (`Bloco 4→1`, `T8 Branco e Laranja`) + importação direta `content://` | `readJsonTextFromPickedFile` (cópia p/ cache + detecção ZIP `PK`) |
| **HomeScreen** | `Importar Ensaio` (Modal) | Botões embutidos (`BUILTIN_CROQUIS`), `handlePickImportFile` (`DocumentPicker`) ou `handleImportSharedText` → `importBundleText` | `startExperiment` | Transação: `experiments`, `treatments`, `stratifications`, `plots` ou `captures` + `plots.status` | `syncExperimentPackageFiles` |
| **HomeScreen** | `Abrir Croqui` / Card `Avaliar Parcelas` | `navigation.navigate('PlotGrid')` | lê `currentExperimentId` | — | — |
| **HomeScreen** | `+` / Card `Novo Ensaio` | `navigation.navigate('NewExperiment')` | — | — | — |
| **HomeScreen** | Card `Exportar Dados` | `navigation.navigate('Export')` | lê `currentExperimentId` | — | — |
| **HomeScreen** / **PlotGrid** | `Editar Tratamentos` | `EditTreatmentsModal` → `updateExperimentTreatments` | — | Transação: `UPDATE treatments` + `UPDATE plots` | `syncExperimentPackageFiles` |
| **HomeScreen** / **PlotGrid** | `Nova Av. / Zerar` | `ResetEvaluationModal` → `cloneExperimentForNewEvaluation` / `resetExperimentEvaluations` | `startExperiment` | Transação (`INSERT` clonado ou `DELETE captures` + `plots='empty'`) | `syncExperimentPackageFiles` |
| **NewExperiment** | `Criar e Iniciar Ensaio` | `handleFinalizeExperiment` | `startExperiment` | Transação: `INSERT experiments`, `treatments`, `stratifications`, `plots` | `navigation.replace('PlotGrid')` |
| **PlotGrid** | `Compartilhar Croqui` | `handleShareCroqui` → `buildCroquiBundle` + `shareJsonAsZipFile` | lê `currentExperimentId` | lê ensaio/croqui | Anexo `Croqui_<Ensaio>.zip` (~2 KB, aceito no WhatsApp Android e iOS) |
| **PlotGrid** | Tocar célula da parcela | `handleSelectPlot` | `setActivePlot(plot)` | — | Navega para `VisualEvaluation` |
| **VisualEvaluation** | Banner do Tratamento / `Editar T#` | `handleSaveTreatmentName` → `updateSingleTreatmentName` | `setActivePlot` | Transação: `UPDATE treatments` + `UPDATE plots` | `syncExperimentPackageFiles` |
| **VisualEvaluation** | `Confirmar` / Atalho `%` / `Desfolha` | `handleSaveSeverity` | lê `activePlotInfo` | Upsert `captures` (`visual`) + `UPDATE plots.status` | `syncExperimentPackageFiles` (async) |
| **ExportScreen** | `Exportar Dados (.ZIP)` | `generateDataOnlyZipPackage` | lê `currentExperimentId` | `fetchStructuredCaptures` + `buildCroquiBundle` | ZIP DEFLATE (`metadata.csv` 33 cols + `croqui_ensaio.json` + README) |
| **ExportScreen** | `Compartilhar Croqui (.ZIP)` | `buildCroquiBundle` + `shareJsonAsZipFile` | lê `currentExperimentId` | lê croqui | Anexo `Croqui_<Ensaio>.zip` (~2 KB) |
| **ExportScreen** | `Sincronizar Avaliações (.ZIP)` | `buildTeamSyncBundle` + `shareJsonAsZipFile` | lê `currentExperimentId` | `fetchStructuredCaptures` | Anexo `Avaliacoes_<Ensaio>_<Avaliador>.zip` (~2 KB) |
| **ExportScreen** | `Tabela CSV (.CSV)` | `shareCsvFile` | lê `currentExperimentId` | `fetchStructuredCaptures` | Anexo `metadata_<Ensaio>.csv` (33 colunas) |

---

## 4. Contratos Críticos e Governança (Checklist da IA)

1. **Paridade Android ↔ PWA iOS ↔ R/Python:** qualquer mudança em `croqui_ensaio.json`, `metadata.csv` (33 colunas `;`), `EVALUATIONS_SYNC` ou nos croquis embutidos deve ser espelhada em:
   - `SevField/src/data/` + `SevField/src/utils/packageManager.ts` + `experimentManager.ts`
   - `SevField/sevfield-pwa/croquis/` + `sevfield-pwa/app.js` + `sw.js`
   - `analise_campo_soja_corynespora/scripts/consolidar_dados_campo.py`
2. **Padronização de Blocos e Tratamentos Oficiais:** `Linha 1 = Bloco 4` até `Linha 4 = Bloco 1` (fiel ao campo e ao Mapeamento Espacial); `T08 = Branco e Laranja - Extrato 07 + Conídios`.
3. **Alto Contraste Solar Obrigatório:** nunca usar cinzas apagados (`#64748B`, `#94A3B8`, `#CBD5E1`) ou tons pastéis em textos/botões/ícones — manter `#000000` / `#0F172A` sobre `#FFFFFF` e botões sólidos com texto `#FFFFFF`.
4. **Compartilhamento WhatsApp-safe:** sempre compartilhar croqui/equipe como `.ZIP` (`shareJsonAsZipFile`) mantendo suporte de importação para `.zip`, `.json`, `.txt` e URIs `content://` do WhatsApp.
5. **Versionamento:** ao gerar novo APK/PWA, sincronizar `app.json`, `android/app/build.gradle`, `sevfield-pwa/sw.js`, `sevfield-pwa/app.js` e `Instalador_Android/COMO_INSTALAR.txt`.
6. **Regra Git:** nunca fazer `git push` sem ordem expressa do usuário.

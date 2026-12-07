# SevField — Referência de Contexto para IA (`AI_REFERENCE.md`)

> **Atualizado em:** `07/12/2026` — **Versão Atual: `v1.2.7`** (`versionCode 10` Android | PWA iOS `v1.2.7` em `https://sevfield-campo.netlify.app`).
> **Regra Permanente do Usuário:** Nunca execute `git push` ou envie commits para o GitHub sem ordem explícita do usuário.

---

## 1. Estado Atual do Produto (`v1.2.7`)
O **SevField** é hoje uma plataforma enxuta, 100% offline e de **alto contraste para uso sob sol forte**, dedicada à **avaliação visual de severidade (%) em campo** em duas entregas com paridade total de formato:
1. **App Android Nativo (`SevField/src/`):** React Native `0.86.3` + Expo `~57` + TypeScript + SQLite WAL (`expo-sqlite`) + `expo-document-picker` + `expo-sharing` + `jszip`. Instalador em `Instalador_Android/SevField-v1.2.7.apk` (**35,08 MB**).
2. **PWA Offline iOS / Web (`SevField/sevfield-pwa/`):** HTML/CSS/Vanilla JS + `localStorage` + Service Worker (`sw.js`, cache `sevfield-pwa-v1.2.7`), publicado no Netlify (`https://sevfield-campo.netlify.app`, site ID `30c92d56-99de-4246-aef9-a43e3deba8ca`).

> **Módulo de Captura de Imagem / ArUco / HSV:** foi **arquivado** em `SevField/arquivados_captura_imagem/` com documentação completa de reativação em `arquivados_captura_imagem/README_ARQUIVO_CAPTURA_IMAGEM.md`. As dependências nativas `react-native-vision-camera` e `react-native-nitro-modules` foram removidas do build ativo para reduzir o APK e eliminar conflitos de CMake.

---

## 2. Telas Ativas e Funcionalidades Principais
- **5 telas ativas em `App.tsx`:** `Home`, `NewExperiment`, `PlotGrid`, `VisualEvaluation`, `Export`.
- **Croquis oficiais embutidos (Android e iOS):** `soja_exe_1` (Exp. 1) e `Soja_ex2` (Exp. 2), com **64 parcelas (4×16 DBC)**, **Blocos padronizados `4 → 1`** (Linha 1 = Bloco 4 no topo até Linha 4 = Bloco 1 na base, idêntico ao mapa espacial da análise em R) e **`T8 = Branco e Laranja - Extrato 07 + Conídios`**.
  - Carregados automaticamente na 1ª abertura (`ensureBuiltInCroquisSeeded()` no Android; `preloadBuiltInCroquis()` no PWA iOS) e disponíveis com 1 toque no modal *Importar Ensaio*.
- **Avaliação Visual (`VisualEvaluationScreen.tsx` / `renderEvaluation()`):**
  - **Banner destacado do tratamento no topo** (fonte `20px` negrito `#000000`, nunca truncado, com selo `T# | BLOCO X • PARCELA #Y` e botão `Editar`).
  - **Modo Alto Contraste Solar:** zero textos cinza apagado ou cores pastéis; preto puro `#000000`, bordas `2px`, botões sólidos (`Desfolha` `#B91C1C`, `Confirmar` `#047857`).
- **Compartilhamento e Importação WhatsApp-safe:**
  - Croqui (`Croqui_<Ensaio>.zip`, ~2 KB) e Sincronização de Equipe (`Avaliacoes_<Ensaio>_<Avaliador>.zip`, ~2 KB) são compartilhados como **`.ZIP` ultraleve** (evitando bloqueio de download de `.json` no WhatsApp Android).
  - `AndroidManifest.xml` registra `ACTION_VIEW` (`content://` e `file://`) + `Linking` em `App.tsx` + detecção automática de ZIP por *magic bytes* (`PK`) em `readJsonTextFromPickedFile()`, permitindo tocar direto em `.zip`/`.json` no WhatsApp → **Abrir com SevField**.
  - `parseSevFieldJson()` (Android e iOS) tolera BOM, aspas tipográficas, markdown e textos ao redor.
- **Gestão de Ensaios:** *Editar Tratamentos* (`EditTreatmentsModal` + `experimentManager.ts`, transacional em `treatments` + `plots`) e *Nova Av. / Zerar* (`ResetEvaluationModal`, clona zerado ou zera atual).

---

## 3. Documentação Arquitetural Complementar
- **Mapa completo de interligações (telas, botões, handlers, store, SQLite):** `SevField/Project_Architecture_Blueprint.md`
- **Grafo AST interativo (`graphify`):** `SevField/graphify-out/GRAPH_REPORT.md` e `SevField/graphify-out/graph.json`
- **Análise Estatística em R/Quarto:** `analise_campo_soja_corynespora/ai_docs/AI_context.md`

---

## 4. Build Android (Gotchas Conhecidos)
- Compilar release: `Set-Location SevField\android; .\gradlew.bat assembleRelease --no-daemon`.
- Sempre sincronizar versão em `app.json` (`expo.version`), `android/app/build.gradle` (`versionCode` e `versionName`), `sevfield-pwa/sw.js` (`CACHE_NAME`) e `sevfield-pwa/app.js` (`.version-pill`).
- Se atualizar módulos Expo nativos e surgir erro de `libworklets.so` no Ninja/CMake, remover `.cxx` em `node_modules\expo-modules-core\android\.cxx` e `node_modules\react-native-reanimated\android\.cxx` antes de rodar `assembleRelease`.

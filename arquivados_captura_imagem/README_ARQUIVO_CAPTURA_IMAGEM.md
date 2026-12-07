# Módulos Arquivados — Captura Fotográfica, ArUco e Análise HSV Foliar

> **Data do Arquivamento:** `02/12/2026`
> **Motivo:** Conforme pivot estratégico validado em campo, o aplicativo ativo **SevField** passou a atuar exclusivamente como estação digital rápida de **coleta visual de severidade (%)**, livre de botões e dependências visuais de câmera/prancheta. Todos os módulos relacionados à captura fotográfica, detecção ArUco, prancheta A4 e análise HSV foram preservados integralmente nesta pasta para eventual retomada futura (ex.: módulo de laboratório ou bancada).

---

## 1. Inventário dos Arquivos Arquivados

### Telas (`screens/`)
| Arquivo | Tamanho | Responsabilidade Original |
| :--- | :---: | :--- |
| **`CameraScreen.tsx`** | ~73 KB | Captura fotográfica guiada via `react-native-vision-camera` v5, duplo nivelamento (acelerômetro Reanimated + alinhamento óptico ArUco), obturador automático/manual, registro de desfolha e modal de revisão com tela cheia. |
| **`LeafAnalysisScreen.tsx`** | ~71 KB | Tela experimental de bancada para quantificação automatizada de severidade foliar por segmentação HSV + calibração dimensional por marcadores ArUco (já estava desconectada de `App.tsx`). |
| **`TemplateManualScreen.tsx`** | ~28 KB | Pré-visualização nativa da prancheta A4 com 4 marcadores ArUco (`DICT_4X4_50`, IDs 0–3), seletor de 4 cores de fundo e manual de protocolo fotográfico. |

### Utilitários (`utils/`)
| Arquivo | Tamanho | Responsabilidade Original |
| :--- | :---: | :--- |
| **`arucoDetector.ts`** | ~31 KB | Detector ArUco puro em TypeScript (`DICT_4X4_50`), binarização adaptativa, busca de contornos, homografia e cálculo de alinhamento óptico (`computeOpticalAlignment`). |
| **`leafSeverityAnalyzer.ts`** | ~27 KB | Motor HSV em TypeScript para separação de fundo, tecido sadio e lesões cloróticas/necróticas com conversão de área para $cm^2$/$mm^2$. |
| **`docsTemplates.ts`** | ~51 KB | Templates HTML standalone (`GABARITO_HTML` e `MANUAL_HTML`) para impressão 1:1 da prancheta A4 e manual técnico. |

---

## 2. Problemas Conhecidos (Auditoria Técnica de 02/12/2026)

Caso algum destes módulos seja reativado no futuro, **corrija antes os seguintes itens já mapeados na auditoria**:

1. **`CameraScreen.tsx`:**
   - **Classificação errada no SQLite:** os dois `INSERT INTO captures` omitem a coluna `evaluation_type`, fazendo as fotos serem salvas com o padrão `'visual'` em vez de `'photo'`.
   - **Vazamento de memória nativa (Android OOM):** o loop de 350 ms chama `cameraRef.current.takeSnapshot()` e `snapshot.resize(...)` (`react-native-nitro-image`) sem invocar `.dispose()` nos Bitmaps nativos alocados.
   - **JPEG falso silencioso em caso de erro:** no bloco `catch` de `capturePhotoToFile`, há um fallback que grava uma string base64 dummy 1×1 corrompida no disco e abre o modal de revisão como se a foto fosse válida.
   - **Stale closure no auto-disparo:** o timer de auto-captura referencia `handleTriggerShutter` sem incluí-lo nas dependências do `useEffect`.
   - **HUD ArUco e textos:** os 4 cantos ficam verdes simultaneamente ao detectar apenas 1 marcador; textos de ajuda mencionam `1.2s`/`2.5s` enquanto os timers reais são `1600ms`/`3000ms`.
2. **`LeafAnalysisScreen.tsx`:**
   - Salva severidade apenas dentro do JSON `metadata.severity_pct` (omitindo a coluna real `captures.severity_value`), e fixa `'Médio'`/`'Adaxial'` em vez de ler `stratifications.hierarchy_json`.
3. **`TemplateManualScreen.tsx` & `docsTemplates.ts`:**
   - `shareGabaritoHtml(themeKey)` troca a variável JS `currentTheme`, mas não atualiza o `style` inicial do `<body>` nem chama `setTheme(currentTheme)` no carregamento.
   - Na pré-visualização nativa, `ARUCO_3_GRID` usa um padrão diferente do ID 3 oficial presente no HTML.

---

## 3. Como Reintegrar no Futuro

1. Mover os arquivos desejados de `arquivados_captura_imagem/screens/` e `utils/` de volta para `src/screens/` e `src/utils/`.
2. Registrar novamente as rotas (`Camera`, `TemplateManual`, `LeafAnalysis`) no `Stack.Navigator` em `App.tsx`.
3. Restaurar `shutterMode` / `hsvThresholds` em `src/store/useExperimentStore.ts`, se necessário.
4. Garantir no `packageManager.ts` o uso de `saveApprovedPhotoToPackage()` e `generateFastZipPackage()` (preservando a coluna `evaluation_type = 'photo'` no SQLite).
5. Reinstalar as dependências nativas de câmera removidas do build enxuto antes de compilar o APK com câmera: `npm install react-native-vision-camera@^5.2.3 react-native-nitro-modules@^0.37.1` (além de verificar `android.permission.CAMERA` no `AndroidManifest.xml`).

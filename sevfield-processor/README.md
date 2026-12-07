# SevField Processor — Pós-Processamento Desktop Fitopatológico

Aplicativo desktop complementar ao **SevField Mobile**, desenvolvido para consolidação de dados experimentais, retificação óptica métrica de pranchetas A4 com marcadores fiduciais ArUco e quantificação automatizada de severidade fitopatológica via **R (`pliman`)**.

---

## 1. Como Iniciar o Aplicativo

Na raiz do projeto SevField, execute o script em lote:
```cmd
Iniciar_SevField_Desktop.bat
```
Ou diretamente via terminal:
```bash
cd sevfield-processor
streamlit run desktop_app.py
```
O aplicativo abrirá automaticamente no navegador em: `http://localhost:8501`.

---

## 2. Estrutura de Pastas e Módulos

```
sevfield-processor/
├── desktop_app.py             # Interface gráfica Streamlit (Dashboard 3 etapas)
├── config/
│   ├── pliman_indices.json    # Catálogo de 56 índices de vegetação (RGB/CIELab/HSB)
│   └── pliman_settings.json   # Parâmetros de calibração dinâmica salvos pelo usuário
├── scripts/
│   ├── 01_consolidate_raw.py  # Consolidação e mesclagem de pacotes ZIP/CSV
│   ├── 02_rectify_aruco.py    # Retificação homográfica métrica A4 e extração de folhas
│   ├── 03_pliman_severity.R   # Script R em lote: severidade, ANOVA e teste de Tukey
│   ├── preview_single_pliman.R# Prévia ultrarrápida de 1 imagem para calibração (~1.5s)
│   ├── pliman_params.py       # Helper Python para leitura/gravação de configurações JSON
│   └── train_leaf_model.py    # Script de treinamento do modelo YOLO Nano de segmentação
├── data/
│   ├── 01_input_batches/      # Pacotes recebidos do campo
│   ├── 02_consolidated_raw/   # Dados consolidados e metadados unificados
│   ├── 03_rectified/          # Imagens retificadas com ArUco (A4 métrico)
│   └── 04_output_reports/     # Relatórios finais, gráficos e planilhas de severidade
└── models/                    # Pesos do modelo leve de segmentação (leaf_model.onnx)
```

---

## 3. Fluxo de Trabalho (As 3 Etapas)

1. **Etapa 1 — Consolidação Multi-Avaliador:**
   - Mescla dados de múltiplos tablets/celulares sem sobrescrever parcelas.
   - Detecta e trata desfolha natural de campo.
2. **Etapa 2 — Retificação Geométrica:**
   - Detecta os marcadores ArUco (IDs 0 a 3) e projeta a imagem para o plano ortogonal métrico (2100x2970 px a 254 DPI).
   - Prepara a folha isolada em fundo branco puro `(255, 255, 255)`.
3. **Etapa 3 — Análise de Severidade Fitopatológica:**
   - Permite ao usuário escolher entre 56 índices de vegetação e ajustar limiares de segmentação.
   - Executa teste ANOVA e Tukey para comparar a eficácia dos tratamentos por estrato da planta (baixeiro, terço médio, ponteiro).

---

## 4. Requisitos do Sistema
- **Python 3.12+**: `streamlit`, `opencv-python`, `numpy`, `pandas`, `pillow`, `scipy`.
- **R 4.5.2+**: pacotes `pliman`, `agricolae`, `tidyverse`, `jsonlite`.
- Não requer placa de vídeo dedicada (GPU). Executa 100% no processador comum (CPU).


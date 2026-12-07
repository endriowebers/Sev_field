# 📄 Relatório 3: Fenotipagem de Severidade pliman

> **Gerado em:** 15/11/2026 às 23:48:54  
> **Pipeline:** SevField Processor — Etapa 3  
> **Motor Analítico:** Pacote R `pliman` (Algoritmo de segmentação espectral com índices de cor)

### Parâmetros de Análise Utilizados:
- **Índice Folha/Fundo (`index_lb`):** `B` (Limiar: `Otsu`, Inverter: `FALSE`)
- **Índice Lesão/Sadio (`index_dh`):** `GR` (Limiar: `1.13`, Inverter: `FALSE`)
- **Filtros Morfológicos:** Abertura: `[10, 0]`, Fechamento: `[0, 0]`, Filtro Mediano: `[0, 0]`, Ruído: `0.1`
- **Preenchimento de Furos (`fill_hull`):** `TRUE` | **Fundo Branco:** `TRUE`
- **Watershed:** `FALSE` (Porte: `medium`) | **Contorno:** `TRUE` (Cor: `red`, Tamanho: `1`)

---

## 1. Síntese Geral de Severidade

- **Total de Imagens Processadas:** 9
- **Severidade Média Global:** 34.71% (Desvio Padrão: 16.68%)
- **Amplitude de Severidade:** 17.20% a 69.60%
- **Máscaras de Contorno:** Gravadas em `data/04_masks/` com delimitação das lesões em vermelho

### Resumo Estatístico por Tratamento (Eixo X):

| Tratamento | Qtd Folhas | Severidade Média (%) | Desvio Padrão (%) | Mínimo (%) | Máximo (%) | Grupo Tukey |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Tratamento 5** | 2 | **NaN%** | 0.00% | Inf% | -Inf% | **–** |
| **Tratamento 6** | 7 | **34.71%** | 16.68% | 17.20% | 69.60% | **–** |

---

## 2. Gráfico Oficial de Visualização dos Resultados

O gráfico foi gerado seguindo rigorosamente a estrutura metodológica do usuário:
- **Eixo X:** Tratamentos Experimentais
- **Eixo Y:** Severidade Foliar (%)
- **Camadas:** Dispersão individual (jitter) + Ponto da Média + Barra de Erro Padrão + Letras de Tukey
- **Tema:** `theme_erw` (padrão publicação preto e branco, sem grades menores espúrias)

Arquivo salvo em: `data/05_output/grafico_severidade_tratamentos.png`

---

## 3. Tabela Detalhada por Amostra

| Imagem Retificada | Tratamento | Bloco | Parcela | Estrato | Severidade (%) |
| :--- | :--- | :---: | :---: | :--- | :---: |
| `rectified_Milho_B01_T05_P01_Planta_1_Baixeiro_Av_Endrio_2026_11_07T18_07_19_538Z.jpg` | Tratamento 5 | B01 | P01 | Planta 1 | **NA%** |
| `rectified_Milho_B01_T05_P01_Planta_1_Baixeiro_Av_Endrio_2026_11_07T18_07_45_105Z_DUP2.jpg` | Tratamento 5 | B01 | P01 | Planta 1 | **NA%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T20_59_30_576Z.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **32.38%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_00_00_530Z.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **35.51%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_00_11_832Z_DUP2.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **35.09%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_01_10_361Z_DUP2.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **24.69%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_01_36_401Z.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **28.50%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_02_47_664Z_DUP2.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **69.60%** |
| `rectified_Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_03_19_056Z_DUP2.jpg` | Tratamento 6 | B01 | P02 | Planta 1 | **17.20%** |

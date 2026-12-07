# 📄 Relatório 2: Diagnóstico de Retificação Geométrica ArUco

> **Gerado em:** 15/11/2026 às 23:47:52  
> **Pipeline:** SevField Processor — Etapa 2  
> **Resolução Métrica Padronizada:** **2100 $\times$ 2970 px** ($10\text{ px/mm}$ | $100\text{ px} = 1\text{ mm}^2$)

---

## 1. Resumo da Normalização Geométrica

- **Total de Imagens Processadas:** 9
- **Retificações com Sucesso:** **9** (100.0%)
- **Falhas de Detecção:** **0**
- **Tempo Total de Execução:** 6.97 s (Média: 774 ms/foto)

### Modos de Resolução Geométrica Utilizados:

| Modo de Homografia | Descrição Matemática | Qtd Imagens | Proporção |
| :--- | :--- | :---: | :---: |
| `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | 4 cantos reais detectados | **7** | 77.8% |
| `2_MARCADORES_ESCALA_ISOMETRICA + LAMINA_ISOLADA` | Alinhamento métrico por 2 pontos | **1** | 11.1% |
| `3_MARCADORES_INTERPOLACAO_AFIM + LAMINA_ISOLADA` | Interpolação afim do 4º canto ausente | **1** | 11.1% |

---

## 2. Diagnóstico Imagem por Imagem

| Imagem Original | Imagem Retificada | Status | Marcadores Detectados | Modo | Resolução Orig. | Tempo (ms) |
| :--- | :--- | :---: | :---: | :--- | :---: | :---: |
| `Milho_B01_T05_P01_Planta_1_Baixeiro_Av_Endrio_2026_11_07T18_07_19_538Z.jpg` | `rectified_Milho_B01_T05_P01_Planta_1_Baixeiro_Av_Endrio_2026_11_07T18_07_19_538Z.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `3000x4000` | 172.8 |
| `Milho_B01_T05_P01_Planta_1_Baixeiro_Av_Endrio_2026_11_07T18_07_45_105Z_DUP2.jpg` | `rectified_Milho_B01_T05_P01_Planta_1_Baixeiro_Av_Endrio_2026_11_07T18_07_45_105Z_DUP2.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `3000x4000` | 166.0 |
| `Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T20_59_30_576Z.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T20_59_30_576Z.jpg` | ✅ SUCESSO | 2 ([1, 2]) | `2_MARCADORES_ESCALA_ISOMETRICA + LAMINA_ISOLADA` | `4000x3000` | 253.0 |
| `Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_00_00_530Z.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_00_00_530Z.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `4000x3000` | 324.5 |
| `Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_00_11_832Z_DUP2.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_00_11_832Z_DUP2.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `4000x3000` | 312.0 |
| `Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_01_10_361Z_DUP2.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Baixeiro_Av_Endrio_2026_11_07T21_01_10_361Z_DUP2.jpg` | ✅ SUCESSO | 3 ([0, 1, 2]) | `3_MARCADORES_INTERPOLACAO_AFIM + LAMINA_ISOLADA` | `4000x3000` | 464.5 |
| `Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_01_36_401Z.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_01_36_401Z.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `3000x4000` | 464.7 |
| `Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_02_47_664Z_DUP2.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_02_47_664Z_DUP2.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `3000x4000` | 407.9 |
| `Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_03_19_056Z_DUP2.jpg` | `rectified_Milho_B01_T06_P02_Planta_1_Médio_Av_Endrio_2026_11_07T21_03_19_056Z_DUP2.jpg` | ✅ SUCESSO | 4 ([0, 1, 2, 3]) | `4_MARCADORES_HOMOGRAFIA_PURA + LAMINA_ISOLADA` | `3000x4000` | 406.2 |

---

## 3. Prontidão para a Etapa 3 (pliman em R)

Todas as imagens retificadas encontram-se em `data/03_rectified/` e possuem a mesma métrica física exata.
O pacote R **pliman** pode agora executar `measure_disease()` sem qualquer distorção de perspectiva angular.

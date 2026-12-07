# Manual de Operação e Boas Práticas: SevField
**Aplicativo de Coleta, Avaliação Visual Direta e Padronização Fotográfica de Severidade Fitopatológica a Campo**

---

## 1. Visão Geral e Princípios Fundamentais

O **SevField** foi projetado especificamente para superar os desafios da quantificação de doenças de plantas em ensaios agronômicos a campo (ex: Ferrugem Asiática, Mancha Alvo, Cercospora e Antracnose na cultura da soja; Ferrugem Polissora, Mancha Branca e Cercospora no milho).

### Modos Operacionais Disponíveis:
1. **Modo Avaliação Visual Direta de Severidade (%) [Recomendado para Rotina e Agilidade]**:
   - O avaliador digita diretamente a severidade observada (0% a 100%) guiado pela estratificação e croqui do ensaio.
   - Teclado numérico contínuo, botões de preenchimento rápido (0%, 1%, 2%, 5%, 10%, 20%, 50%), registro de desfolha e auditoria em tabela em tempo real.
   - Elimina o tempo e cansaço físico de posicionar pranchetas em centenas de folhas sob vento ou dossel fechado.
2. **Modo Captura Fotográfica Padronizada com ArUco [Fenotipagem e Banco de Imagens]**:
   - Amostragem *in situ* não destrutiva com prancheta métrica de marcadores ArUco.
   - Nivelamento ortogonal guiado por giroscópio para calibração milimétrica em laboratório.
   - O avaliador pode transitar entre os dois modos a qualquer momento com um único toque no botão `[ 📷 Foto ]` ou `[ 📝 Digitar % ]`.

### Pilares do Sistema:
1. **100% Offline e Independente**: Opera em áreas rurais sem sinal de celular ou internet. Cada aparelho armazena seus dados em banco de dados local SQLite (`WAL Mode`).
2. **Estratificação Flexível e Rastreabilidade Completa**: O ensaio acompanha a estrutura experimental exata (Blocos Casualizados DBC ou Inteiramente Casualizado DIC, tratamentos aleatorizados e estratificação do dossel: *Planta › Terço › Folha*).
3. **Múltiplos Avaliadores Sem Conflito**: O croqui é compartilhado via arquivo de configuração (.json). Cada avaliador pode coletar parcelas diferentes em aparelhos separados e mesclar os dados no final sem sobreposição.

---

## 2. Modo Avaliação Visual Direta de Severidade (%)

Este modo foi concebido a partir da experiência prática de campo, permitindo máxima velocidade de coleta com rigor científico absoluto no registro dos dados.

### A. Fluxo Operacional Passo a Passo
1. **Seleção da Parcela no Croqui Espacial**:
   - Na tela do **Croqui de Campo (`PlotGrid`)**, toque em qualquer parcela que deseja avaliar. O app abre imediatamente a tela de **Avaliação Visual**.
2. **Cabeçalho de Identificação Clara**:
   - O topo exibe em destaque:
     `Bloco X • Parcela #Y • Tratamento Z (Descrição Agronômica)`.
   - Um botão de atalho `[ 📷 Foto ]` permite acionar a câmera caso uma folha necessite de registro visual comprobatório.
3. **Identificação do Estrato e Amostra Atual**:
   - O breadcrumb e a barra de progresso indicam exatamente a amostra atual:
     `Planta 1 › Baixeiro › Folha 2 (Amostra 2 de 9)`.
4. **Inserção do Valor de Severidade**:
   - O cursor já se posiciona no campo numérico com foco automático.
   - O teclado nativo abre no modo numérico (`decimal-pad`).
   - Digite o valor de severidade de **`0.0%` a `100.0%`** (ex: `2.5` ou `15`).
   - **Atalhos Rápidos (Pills)**: Toque nos botões de atalho rápido para valores frequentes (`0%`, `1%`, `2%`, `5%`, `10%`, `20%`, `50%`) para preencher instantaneamente.
   - **Desfolha Severa**: Se a folha estiver ausente por senescência ou queda precoce provocada pelo patógeno, toque em **`🍂 Desfolha`**.
5. **Confirmação e Avanço Instantâneo**:
   - Toque em **`Confirmar ➔`** ou pressione a tecla de envio do teclado virtual.
   - O dado é gravado no banco SQLite local e a tela avança automaticamente para a folha seguinte, mantendo o teclado aberto e pronto para a próxima digitação.
6. **Tabela de Auditoria em Tempo Real**:
   - Na parte inferior da tela, uma tabela lista todas as folhas e estratos da parcela com status colorido:
     - 🟢 **Verde**: Folha avaliada com sua porcentagem correspondente (ex: `3.5%`).
     - 🔴 **Vermelho**: Registrada como Desfolha.
     - ⚪ **Cinza**: Pendente.
   - **Edição Rápida**: Se digitou uma nota errada, basta tocar na linha correspondente da tabela para recarregá-la no campo e corrigir o valor.
7. **Conclusão da Parcela**:
   - Ao confirmar a última folha da parcela, um modal exibe o resumo completo com a **Severidade Média ($\bar{x}$)** calculada para a parcela.
   - Toque em **`Próxima Parcela ➔`** para ir diretamente para a parcela seguinte da sua fila de trabalho.

---

## 3. Modo Captura Fotográfica Padronizada (Prancheta ArUco)

Para garantir que os algoritmos de visão computacional (OpenCV, Segment Anything Model ou redes neurais profundas) processem as imagens com acurácia máxima, a amostragem em campo deve seguir a geometria descrita abaixo.

### A. Geometria da Prancheta de Contraste
```
+-------------------------------------------------------------+
| [ArUco #1]                                       [ArUco #2] |
|                                                             |
|                                                             |
|                 +-------------------------+                 |
|                 |                         |                 |
|                 |     FOLÍOLO CENTRAL     |                 |
|                 |     PLANO ESTENDIDO     |                 |
|                 |                         |                 |
|                 +-------------------------+                 |
|                                                             |
|                                                             |
| [ArUco #3]                                       [ArUco #4] |
+-------------------------------------------------------------+
```

* **Material Recomendado**: Chapa de PVC ou acrílico rígido, fosco e leve (tamanho A4 ou 20 x 30 cm).
* **Cor de Fundo**: Azul royal fosco ou preto fosco (alto contraste com o verde do limbo foliar da soja e com os sintomas castanho-avermelhados).
* **Marcadores ArUco**:
  * Pelo menos 4 marcadores ArUco (dicionário `DICT_4X4_50` ou `DICT_5X5_50`) fixados nos 4 cantos da prancheta.
  * Cada marcador deve ter dimensão física conhecida (ex: 30 mm x 30 mm ou 40 mm x 40 mm).
* **Critério de Detecção no App**:
  > **Regra de Campo**: A imagem **NÃO** precisa necessariamente enquadrar todos os 4 marcadores simultaneamente. **Se pelo menos 1 marcador ArUco estiver nítido e bem definido**, isso é matematicamente suficiente para que o algoritmo de pós-processamento determine a resolução espacial (pixels por milímetro) e a orientação planar da folha.

### B. Posicionamento do Avaliador e da Folha
1. Deslize a prancheta suavemente por trás da folha sem romper o pecíolo.
2. Mantenha o folíolo central plano sobre o fundo contrastante.
3. Evite posicionar os dedos sobre a área da folha ou sobre os marcadores ArUco.
4. Mantenha o celular paralelo à prancheta até que a **bolha virtual de nivelamento fique verde** (indicando ângulo de 90° ± tolerância selecionada).

---

## 4. Passo a Passo de Operação do Aplicativo

### Etapa 1: Cadastro do Ensaio
1. Abra o app e clique em **`Criar Novo Ensaio`**.
2. **Nome do Ensaio**: Digite um nome claro (ex: `Soja_Safra_2026_Ensaio01`). O app converte espaços automaticamente em underscores (`_`) para evitar erros de arquivo.
3. **Avaliador**: Digite seu nome ou iniciais (ex: `Av_Joao`). Isso será incorporado no nome de cada fotografia para garantir que nenhum arquivo seja substituído ao mesclar dados da equipe no Google Drive.
4. **Cultura e Alvo**: Especifique a cultura (ex: `Soja`) e a doença (ex: `Ferrugem Asiática`).
5. **Delineamento**: Selecione **DBC** (Blocos Casualizados) ou **DIC** (Inteiramente Casualizado).

---

### Etapa 2: Croqui Matricial e Aleatorização de Tratamentos
No campo real, os tratamentos nunca ficam alinhados em colunas idênticas entre repetições; cada bloco possui sua própria sequência sorteada.

1. **Definir Dimensões**: Ajuste o número de Linhas (Blocos) e Colunas (Tratamentos).
2. **Aleatorização Automática**:
   * Clique no botão **`🎲 Aleatorizar Blocos`**. O aplicativo aplica o algoritmo Fisher-Yates de casualização independente para cada bloco do ensaio.
3. **Entrada Manual da Ordem dos Blocos**:
   * Se o ensaio já tiver sido sorteado fisicamente em mapa de papel, clique em **`📋 Ordem dos Blocos`**.
   * O app lista cada bloco com seus chips de tratamentos atuais.
   * Clique em **`Digitar`** para inserir a sequência exata das parcelas (ex: `3, 1, 5, 2, 4`) ou em **`Sortear`** para refazer um bloco específico.
4. **Edição Individual e Importação CSV**:
   * Toque em qualquer célula da grade matricial para alterar o tratamento ou bloco daquela parcela específica.
   * Se tiver uma planilha prévia, use **`Importar via CSV`** colando os dados em formato `Linha, Coluna, Bloco, Tratamento`.
5. **Validador Estatístico em Tempo Real**:
   * O app checa instantaneamente se todos os tratamentos possuem o mesmo número de repetições e se há tratamentos duplicados dentro do mesmo bloco (DBC), emitindo avisos visuais claros antes de permitir o avanço.

---

### Etapa 3: Dicionário Agronômico de Tratamentos
* O sistema identifica todos os números de tratamento presentes no croqui (ex: T1, T2, T3, T4, T5).
* Digite a descrição agronômica de cada um (ex: `T1: Testemunha`, `T2: Fungicida A 0.5 L/ha`, `T3: Fungicida B 0.3 L/ha + Óleo`).
* Essas descrições ficam gravadas no banco e acompanharão os metadados de cada foto exportada.

---

### Etapa 4: Estratificação Livre e Amostragem
1. **Nível Principal**: Insira o critério de estratificação do dossel (ex: `Terço da Planta`).
2. **Estratos**: Adicione ou remova estratos dinamicamente (ex: `Baixeiro`, `Médio`, `Superior`).
3. **Subnível (Amostras)**: Defina a unidade amostral (ex: `Folha`) e a quantidade coletada por estrato (ex: `3 folhas por terço`).
4. **Face Foliar**: Ative opcionalmente se desejar fotografar ambas as faces (`Adaxial` e `Abaxial`).
5. **Modo Padrão do Obturador**: Escolha `Automático (Ao Nivelar)` ou `Manual (Botão)`.

---

### Etapa 5: Compartilhamento do Croqui com a Equipe
Para que vários avaliadores dividam as parcelas do mesmo campo:
1. Na tela do **Croqui Espacial de Campo (`PlotGrid`)**, clique no banner em destaque:
   **`[ 📤 Compartilhar Croqui com a Equipe ]`**.
2. O aplicativo abre o menu nativo de compartilhamento (WhatsApp, Drive, Bluetooth, Email) contendo o arquivo de configuração `.sevfield.json`.
3. Os demais membros da equipe podem simplesmente abrir o SevField em seus celulares, clicar em **`Importar Ensaio da Equipe`** na tela inicial e colar ou carregar o arquivo.
4. **Resultado**: Todos os aparelhos passam a ter o croqui, blocos e tratamentos rigorosamente idênticos. Cada avaliador pode avaliar parcelas diferentes de forma independente!

---

### Etapa 6: Coleta Fotográfica Guiada e Ajustes Rápidos

1. **Navegação Livre**: Na grade do croqui, clique em qualquer parcela para iniciar ou retomar a avaliação. As parcelas são coloridas em tempo real:
   * ⚪ **Pendente**: Não iniciada.
   * 🟡 **Parcial**: Coleta em andamento.
   * 🟢 **Concluído**: Todas as folhas da parcela registradas.
2. **Guia Passo a Passo no Cabeçalho**:
   * O visor exibe continuamente a amostra atual:  
     `Parcela #01 • Bloco 1 • T3 (Fungicida B) • Baixeiro - Folha 1 de 3`.
3. **Menu de Ajustes Rápidos durante a Captura**:
   * Clique no ícone de opções (`⚙️` / `tune`) no topo direito ou toque no badge do modo de disparo.
   * **Alternar Modo do Obturador**:
     * **Automático ⚡**: Dispara automaticamente após 1.2s de estabilidade ortogonal (nível verde) e pelo menos 1 marcador ArUco visível.
     * **Manual 👆**: O avaliador decide o momento exato do disparo tocando no botão central do obturador.
   * **Tolerância do Nível**: Alterne entre `Padrão (±3°)` e `Flexível (±6°)` para dias de vento ou dossel muito denso.
4. **Modal Obrigatório de Confirmação de Qualidade**:
   * Imediatamente após cada captura, uma tela de inspeção é exibida.
   * O avaliador confere se a foto está nítida, sem sombras fortes e sem dedos sobre a folha.
   * Clique em **`[Aprovar e Avançar]`** para registrar no banco e ir para a próxima folha.
   * Clique em **`[Descartar e Refazer]`** caso a foto tenha ficado tremida.
5. **Tratamento de Exceções**:
   * **Folha Ausente (Desfolha Severa)**: Se a planta perdeu o tecido foliar e não há o que fotografar, clique em **`[Registrar Desfolha]`**. O sistema registra a ausência no banco de dados (`is_defoliated = 1`) sem interromper o fluxo nem gerar arquivos vazios.
   * **Correção de Foto Anterior**: Se você fotografar a folha errada por engano, clique em **`[← Voltar Amostra]`**. O app exclui o registro anterior e permite fotografar novamente.

---

## 5. Exportação, Sincronização e Google Drive

### A. Prevenção de Sobreposição de Arquivos
Quando múltiplos avaliadores sobem suas fotos para a mesma pasta no Google Drive, o SevField garante risco **ZERO** de sobreposição ou apagamento acidental de imagens:

1. **Nomenclatura Estruturada e Rastreável**:
   ```
   [ENSAIO]_B[Bloco]_T[Tratamento]_P[Parcela]_[Estrato]_[Subamostra]_Av_[Avaliador]_[Timestamp].jpg
   ```
   *Exemplo*:  
   `Soja_Safra_2026_B01_T03_P01_Baixeiro_Folha1_Av_Joao_20261031_143000.jpg`  
   `Soja_Safra_2026_B02_T01_P06_Baixeiro_Folha1_Av_Maria_20261031_143522.jpg`

2. **Detecção de Reavaliações / Duplicatas**:
   * Se dois avaliadores fotografarem a mesma parcela por engano, ou se uma folha for reavaliada, o sistema adiciona o sufixo `_DUP2`, `_DUP3` mantendo **ambos os arquivos intactos** e sinalizando a ocorrência na coluna `Status_Duplicacao` da planilha `metadata.csv`.
3. **Ausência de Arquivos Fantasmas**:
   * As desfolhas são computadas na tabela de metadados como `DESFOLHA_SEM_IMAGEM`, garantindo que nenhum arquivo em branco sobrescreva fotos reais.

### B. Procedimento de Exportação no Celular / Tablet

Na tela do croqui de campo, toque no ícone de nuvem (`☁️`) no canto superior direito para acessar a tela de exportação. Você terá duas opções de pacote:

1. **`[ ⚡ Exportar Dados de Severidade (~15 KB) ]` (Recomendado para avaliações digitadas)**:
   - Compacta estritamente a planilha `metadata.csv`, o `croqui_ensaio.json` e o guia de sincronização.
   - **Tamanho ultra-otimizado**: apenas ~15 KB.
   - Envio instantâneo via WhatsApp, Telegram, e-mail ou sincronização em segundo plano, mesmo em conexões de dados rurais precárias.
2. **`[ 📷 Exportar Pacote Completo (com Fotos) ]`**:
   - Compacta todas as fotografias em alta resolução armazenadas na pasta `imagens/` junto com os metadados.
   - Ideal quando houver registro fotográfico para fenotipagem e retificação ArUco.

Após a geração, o menu nativo do Android se abre: selecione **WhatsApp**, **Google Drive**, **Gmail** ou **Salvar nos Arquivos**.

---

## 6. Processamento no Computador (SevField Desktop)

O processamento e junção dos pacotes de todos os avaliadores é realizado pelo aplicativo de computador na pasta `sevfield-processor`:

1. Inicie o sistema dando dois cliques no arquivo **`Iniciar_SevField_Desktop.bat`**.
2. **Seletor Superior de Modo**:
   - **`📊 Valores de Severidade Visual (%)`**: Para consolidar e analisar dados de severidade digitados a campo.
   - **`📷 Imagens para Análise (ArUco / Fotos)`**: Para calibrar marcadores ArUco, recortar o fundo e rodar o pipeline do *pliman* em R.
3. **Consolidação Automática (Merge Multi-Avaliador)**:
   - Deposite os pacotes `.zip` de todos os tablets na pasta `data/01_raw_zips/` ou faça o upload direto pela tela.
   - Clique em **"Processar e Consolidar Pacotes"**. O sistema unifica todos os dados no arquivo `metadata_master.csv` sem perder ou sobrepor avaliações.
4. **Análises Disponíveis no Modo Severidade Visual**:
   - **Heatmap do Campo**: Mapa interativo com as cores das parcelas (verde = baixa severidade, vermelho = alta severidade).
   - **Estatística por Tratamento e Estrato**: Médias, desvios, erros padrão, $CV\%$ e taxa de desfolha.
   - **Auditoria de Avaliadores**: Comparativo entre a calibração de cada técnico/pesquisador.
   - **Exportações**: Download de planilha Excel multiabas (`.xlsx`) e script em R pronto para rodar ANOVA e Teste de Tukey.

---

## 7. Estrutura da Planilha `metadata.csv`

A tabela exportada segue o padrão internacional de metadados agronômicos, delimitada por ponto e vírgula (`;`), pronta para importação direta em Python (`pandas.read_csv`), R (`read.csv2`) ou Excel:

| Coluna | Descrição | Exemplo |
| :--- | :--- | :--- |
| `ID_Captura` | Identificador único da foto/avaliação no banco SQLite | `102` |
| `Nome_Arquivo` | Nome exato da imagem no disco (ou `AVALIACAO_VISUAL_SEM_FOTO`) | `Soja_B01_T03_P01_Baixeiro_Folha1_Av_Joao_20261031_143000.jpg` |
| `Data_Hora` | Timestamp ISO com data e hora da coleta | `2026-10-31T17:30:00.000Z` |
| `Experimento` | Nome sanitizado do ensaio | `Soja_Safra_2026` |
| `Avaliador` | Nome do profissional responsável | `Joao_da_Silva` |
| `Cultura` | Cultura avaliada | `Soja` |
| `Alvo` | Doença ou patógeno | `Ferrugem Asiática` |
| `Bloco` | Número do bloco experimental | `1` |
| `Tratamento_Num` | Código numérico do tratamento | `3` |
| `Tratamento_Desc` | Descrição do produto e dosagem | `"Fungicida B (0.3 L/ha) + Óleo"` |
| `Parcela` | Número da parcela no croqui | `1` |
| `Linha_Croqui` | Posição na linha da grade | `1` |
| `Coluna_Croqui` | Posição na coluna da grade | `1` |
| `Estrato` | Terço ou nível da planta | `Baixeiro` |
| `Subamostra` | Número da folha avaliada | `Folha 1` |
| `Face_Folha` | Adaxial ou Abaxial | `Adaxial` |
| `Severidade_Visual_Pct` | Porcentagem observada diretamente pelo avaliador (%) | `4.5` (ou vazio se desfolhado) |
| `Tipo_Avaliacao` | Modo utilizado (`visual` ou `photo`) | `visual` |
| `Desfolha_Ausente`| Indicador de perda foliar | `NAO` (ou `SIM` se desfolhado) |
| `Status_Duplicacao`| Rastreabilidade de unicidade | `ORIGINAL` ou `REAVALIACAO_DUPLICADA` |
| `Metadados` | Sensores ou observações complementares | `{"mode":"visual_input"}` |

---

## 8. Pipeline de Pós-Processamento e Análise Estatística

Para os analistas de dados e pesquisadores no laboratório:
1. Abra a pasta `imagens/` e carregue o `metadata.csv`.
2. Para cada imagem:
   - Detecte o(s) marcador(es) ArUco com OpenCV (`cv2.aruco.detectMarkers`).
   - Se 1 marcador for detectado: utilize o lado conhecido (ex: 30 mm) para derivar o fator de escala métrica $F = \frac{\text{lado em mm}}{\text{lado em pixels}}$.
   - Se múltiplos marcadores forem detectados: realize a homografia planar para retificação angular fina.
   - Aplique o algoritmo de segmentação (ex: U-Net ou thresholding em espaço de cor HSV / LAB) para separar a área total do limbo da área lesionada por sintomas.
   - Calcule a **Severidade Real (%)**:
     $$\text{Severidade (\%)} = \left(\frac{\text{Área Lesionada (mm²)}}{\text{Área Foliar Total (mm²)}}\right) \times 100$$
3. Registros com `Desfolha_Ausente = SIM` devem ser tratados no modelo estatístico (AUDPC / AACPD) conforme o protocolo experimental adotado (ex: atribuindo 100% de severidade ou tratando como área fotossintética perdida).

---
*SevField - Desenvolvido para pesquisa fitopatológica de precisão a campo.*

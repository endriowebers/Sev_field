export interface StratumLevel {
  id: string;
  name: string;
  type: 'custom' | 'numeric';
  items: string[];
  numericCount?: number;
  prefix?: string;
}

export interface HierarchicalTask {
  index: number;
  path: string[];
  pathMap: Record<string, string>;
  label: string;
  strataPath: string;
  levelValue: string;
  sublevelValue: string;
  surfaceValue?: string;
}

/**
 * Gera recursivamente o produto cartesiano de todos os níveis de estratificação definidos.
 */
export function generateCartesianTasks(levels: StratumLevel[]): HierarchicalTask[] {
  if (!levels || levels.length === 0) return [];

  // Filtra níveis válidos com pelo menos 1 item
  const validLevels = levels.filter((lvl) => lvl.items && lvl.items.length > 0);
  if (validLevels.length === 0) return [];

  const results: Array<{ path: string[]; pathMap: Record<string, string> }> = [];

  function helper(levelIndex: number, currentPath: string[], currentMap: Record<string, string>) {
    if (levelIndex === validLevels.length) {
      results.push({ path: [...currentPath], pathMap: { ...currentMap } });
      return;
    }

    const currentLevel = validLevels[levelIndex];
    for (const item of currentLevel.items) {
      currentPath.push(item);
      currentMap[currentLevel.name] = item;
      helper(levelIndex + 1, currentPath, currentMap);
      currentPath.pop();
      delete currentMap[currentLevel.name];
    }
  }

  helper(0, [], {});

  return results.map((res, idx) => {
    const label = res.path.join(' • ');
    const strataPath = res.path.join(' › ');
    const levelValue = res.path[0] || '';
    const sublevelValue = res.path[1] || (res.path[0] ? `Amostra ${idx + 1}` : '');
    
    // Tenta encontrar se algum nível foi identificado como face
    const surfaceKey = Object.keys(res.pathMap).find(
      (k) => k.toLowerCase().includes('face') || k.toLowerCase().includes('superfície')
    );
    const surfaceValue = surfaceKey ? res.pathMap[surfaceKey] : undefined;

    return {
      index: idx,
      path: res.path,
      pathMap: res.pathMap,
      label,
      strataPath,
      levelValue,
      sublevelValue,
      surfaceValue,
    };
  });
}

/**
 * Presets agronômicos comuns para agilizar o cadastro de campo
 */
export const STRATIFICATION_PRESETS: Array<{
  id: string;
  title: string;
  description: string;
  icon: string;
  levels: StratumLevel[];
}> = [
  {
    id: 'soja_tercos',
    title: 'Soja / Feijão (3 Terços)',
    description: 'Terço da Planta (Baixeiro, Médio, Superior) › 3 Folhas',
    icon: 'leaf-outline',
    levels: [
      {
        id: 'lvl_1',
        name: 'Terço da Planta',
        type: 'custom',
        items: ['Baixeiro', 'Médio', 'Superior'],
      },
      {
        id: 'lvl_2',
        name: 'Folha',
        type: 'numeric',
        prefix: 'Folha',
        numericCount: 3,
        items: ['Folha 1', 'Folha 2', 'Folha 3'],
      },
    ],
  },
  {
    id: 'soja_completa_faces',
    title: 'Soja Detalhada com Faces',
    description: '2 Plantas › 3 Terços › 2 Folhas › Face (Adaxial / Abaxial)',
    icon: 'layers-outline',
    levels: [
      {
        id: 'lvl_1',
        name: 'Planta',
        type: 'numeric',
        prefix: 'Planta',
        numericCount: 2,
        items: ['Planta 1', 'Planta 2'],
      },
      {
        id: 'lvl_2',
        name: 'Terço da Planta',
        type: 'custom',
        items: ['Baixeiro', 'Médio', 'Superior'],
      },
      {
        id: 'lvl_3',
        name: 'Folha',
        type: 'numeric',
        prefix: 'Folha',
        numericCount: 2,
        items: ['Folha 1', 'Folha 2'],
      },
      {
        id: 'lvl_4',
        name: 'Face Foliar',
        type: 'custom',
        items: ['Adaxial', 'Abaxial'],
      },
    ],
  },
  {
    id: 'milho_andares',
    title: 'Milho / Sorgo / Cereais',
    description: 'Andar Foliar (Baixo, Médio, Espiga, Bandeira) › 2 Amostras',
    icon: 'git-network-outline',
    levels: [
      {
        id: 'lvl_1',
        name: 'Posição no Colmo',
        type: 'custom',
        items: ['Baixo', 'Médio', 'Folha da Espiga', 'Bandeira'],
      },
      {
        id: 'lvl_2',
        name: 'Amostra',
        type: 'numeric',
        prefix: 'Folha',
        numericCount: 2,
        items: ['Folha 1', 'Folha 2'],
      },
    ],
  },
  {
    id: 'fruticultura_copa',
    title: 'Fruticultura / Café / Copa',
    description: 'Quadrante (N, S, L, O) › 2 Ramos › 2 Folhas',
    icon: 'compass-outline',
    levels: [
      {
        id: 'lvl_1',
        name: 'Quadrante da Copa',
        type: 'custom',
        items: ['Norte', 'Sul', 'Leste', 'Oeste'],
      },
      {
        id: 'lvl_2',
        name: 'Ramo',
        type: 'numeric',
        prefix: 'Ramo',
        numericCount: 2,
        items: ['Ramo 1', 'Ramo 2'],
      },
      {
        id: 'lvl_3',
        name: 'Folha',
        type: 'numeric',
        prefix: 'Folha',
        numericCount: 2,
        items: ['Folha 1', 'Folha 2'],
      },
    ],
  },
  {
    id: 'amostragem_direta',
    title: 'Amostragem Direta',
    description: 'Apenas Folhas numeradas na Parcela (sem subdivisões)',
    icon: 'grid-outline',
    levels: [
      {
        id: 'lvl_1',
        name: 'Folha',
        type: 'numeric',
        prefix: 'Folha',
        numericCount: 5,
        items: ['Folha 1', 'Folha 2', 'Folha 3', 'Folha 4', 'Folha 5'],
      },
    ],
  },
];

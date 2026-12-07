export const theme = {
  colors: {
    primary: '#0B1F6A', // Azul-marinho profundo (alto contraste sob sol forte)
    background: '#F1F5F9', // Fundo claro limpo para máximo contraste com cartões brancos
    textPrimary: '#000000', // Preto puro (máxima legibilidade ao ar livre)
    textSecondary: '#0F172A', // Quase preto (sem cinza apagado ou pastel)
    border: '#1E293B', // Bordas escuras bem definidas
    card: '#FFFFFF', // Cartões e inputs brancos puros
    success: '#047857', // Verde esmeralda forte (Concluído)
    warning: '#B45309', // Âmbar escuro forte (Parcial)
    empty: '#475569', // Ardósia escura visível (Pendente — nunca cinza claro)
  },
  typography: {
    fontFamily: {
      heading: 'Orbitron', // Títulos, AppBar e Destaques Numéricos
      body: 'Space Grotesk', // Corpo do Texto e Labels
    },
  },
  borderRadius: {
    card: 16,
    input: 12,
    full: 999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
  },
};

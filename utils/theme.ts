export interface BrandingSettings {
  nome_site: string;
  subtitulo_menu: string;
  login_titulo: string;
  login_subtitulo: string;
  tema_id: string;
  cor_primaria: string;
  cor_destaque: string;
  logo_url: string | null;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  cor_primaria: string;
  cor_destaque: string;
}

export const DEFAULT_BRANDING: BrandingSettings = {
  nome_site: 'Tabela Dindin',
  subtitulo_menu: 'Gestão de Doces',
  login_titulo: 'Descubra o lucro real de cada receita e lote produzido.',
  login_subtitulo:
    'Cadastre seus insumos uma única vez, monte fichas técnicas com precificação automática e acompanhe o faturamento do seu negócio em tempo real.',
  tema_id: 'framboesa',
  cor_primaria: '#c23b5a',
  cor_destaque: '#e0657f',
  logo_url: null,
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'framboesa',
    name: 'Framboesa Clássica',
    description: 'Elegante e acolhedor (padrão)',
    cor_primaria: '#c23b5a',
    cor_destaque: '#e0657f',
  },
  {
    id: 'chocolate',
    name: 'Chocolate & Caramelo',
    description: 'Sofisticado com toque artesanal',
    cor_primaria: '#7c3f24',
    cor_destaque: '#c0733d',
  },
  {
    id: 'pistache',
    name: 'Pistache Gourmet',
    description: 'Fresco, moderno e natural',
    cor_primaria: '#2f7d5b',
    cor_destaque: '#4ea87e',
  },
  {
    id: 'morango',
    name: 'Morango & Rosa',
    description: 'Vibrante e doce na medida certa',
    cor_primaria: '#db2777',
    cor_destaque: '#f472b6',
  },
  {
    id: 'maracuja',
    name: 'Maracujá Solar',
    description: 'Quente, tropical e energético',
    cor_primaria: '#d97706',
    cor_destaque: '#f59e0b',
  },
  {
    id: 'acai',
    name: 'Açaí & Uva',
    description: 'Marcante e contemporâneo',
    cor_primaria: '#6d28d9',
    cor_destaque: '#9333ea',
  },
];

export function isValidHex(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color.trim());
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = isValidHex(hex) ? hex.trim().slice(1) : 'c23b5a';
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const ratioA = 1 - ratioB;
  return rgbToHex(
    r1 * ratioA + r2 * ratioB,
    g1 * ratioA + g2 * ratioB,
    b1 * ratioA + b2 * ratioB
  );
}

export function computeThemeTokens(corPrimaria: string, corDestaque: string) {
  const primary = isValidHex(corPrimaria)
    ? corPrimaria.trim().toLowerCase()
    : DEFAULT_BRANDING.cor_primaria;
  const accent = isValidHex(corDestaque)
    ? corDestaque.trim().toLowerCase()
    : mixHex(primary, '#ffffff', 0.22);

  return {
    '--brand': primary,
    '--brand-hover': mixHex(primary, '#000000', 0.16),
    '--brand-soft': mixHex(primary, '#ffffff', 0.91),
    '--brand-soft-hover': mixHex(primary, '#ffffff', 0.83),
    '--brand-border': mixHex(primary, '#ffffff', 0.74),
    '--brand-accent': accent,
    '--brand-dark-from': mixHex(primary, '#140c0a', 0.72),
    '--brand-dark-via': mixHex(primary, '#1c100d', 0.52),
    '--brand-dark-to': mixHex(primary, '#000000', 0.18),
  };
}

export function applyThemeToDocument(corPrimaria: string, corDestaque: string) {
  if (typeof document === 'undefined') return;
  const tokens = computeThemeTokens(corPrimaria, corDestaque);
  const root = document.documentElement;
  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(key, value);
  }
}

export function normalizeBranding(
  partial?: Partial<BrandingSettings> | null
): BrandingSettings {
  return {
    nome_site: partial?.nome_site?.trim() || DEFAULT_BRANDING.nome_site,
    subtitulo_menu:
      partial?.subtitulo_menu?.trim() || DEFAULT_BRANDING.subtitulo_menu,
    login_titulo:
      partial?.login_titulo?.trim() || DEFAULT_BRANDING.login_titulo,
    login_subtitulo:
      partial?.login_subtitulo?.trim() || DEFAULT_BRANDING.login_subtitulo,
    tema_id: partial?.tema_id?.trim() || DEFAULT_BRANDING.tema_id,
    cor_primaria: isValidHex(partial?.cor_primaria ?? '')
      ? partial!.cor_primaria!.trim().toLowerCase()
      : DEFAULT_BRANDING.cor_primaria,
    cor_destaque: isValidHex(partial?.cor_destaque ?? '')
      ? partial!.cor_destaque!.trim().toLowerCase()
      : DEFAULT_BRANDING.cor_destaque,
    logo_url:
      typeof partial?.logo_url === 'string' && partial.logo_url.trim()
        ? partial.logo_url.trim()
        : null,
  };
}

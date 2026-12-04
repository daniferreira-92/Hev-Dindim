export interface ExtractedPaletteSuggestion {
  id: string;
  name: string;
  description: string;
  cor_primaria: string;
  cor_secundaria: string;
  cor_destaque: string;
}

export interface ImageColorExtractionResult {
  dominantColors: string[];
  primary: string;
  secondary: string;
  accent: string;
  suggestions: ExtractedPaletteSuggestion[];
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function rgbToHex({ r, g, b }: Rgb): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const hn = ((h % 1) + 1) % 1;
  const sn = clamp01(s);
  const ln = clamp01(l);

  if (sn === 0) {
    const v = Math.round(ln * 255);
    return { r: v, g: v, b: v };
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;

  return {
    r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hn) * 255),
    b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  };
}

function colorDistance(a: Rgb, b: Rgb): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Ajusta levemente a luminosidade para garantir boa leitura de texto branco
 * em botões e cabeçalhos sem descaracterizar a cor original da imagem.
 */
function ensureUiReadablePrimary(rgb: Rgb): Rgb {
  const { h, s, l } = rgbToHsl(rgb);
  const targetL = Math.max(0.24, Math.min(0.54, l));
  const targetS = s < 0.12 ? s : Math.max(0.32, s);
  return hslToRgb(h, targetS, targetL);
}

function ensureAccent(rgb: Rgb): Rgb {
  const { h, s, l } = rgbToHsl(rgb);
  const targetL = Math.max(0.42, Math.min(0.68, l));
  const targetS = s < 0.12 ? s : Math.max(0.38, s);
  return hslToRgb(h, targetS, targetL);
}

function shiftTone(rgb: Rgb, hDelta: number, lTarget: number): Rgb {
  const { h, s } = rgbToHsl(rgb);
  return hslToRgb(h + hDelta, Math.max(0.28, s), lTarget);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Não foi possível ler os pixels desta imagem.'));
    img.src = src;
  });
}

export async function extractPaletteFromImageFile(
  file: File
): Promise<ImageColorExtractionResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);

    const maxSize = 96;
    const scale = Math.min(
      1,
      maxSize / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
    );
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Seu navegador não suportou HTML5 Canvas.');
    }

    ctx.drawImage(img, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);

    const buckets = new Map<
      string,
      { rSum: number; gSum: number; bSum: number; count: number; score: number }
    >();
    const fallbackBuckets = new Map<
      string,
      { rSum: number; gSum: number; bSum: number; count: number; score: number }
    >();

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 140) continue; // Ignora fundo transparente

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const { s, l } = rgbToHsl({ r, g, b });

      // Quantização em blocos de 16 níveis por canal
      const qr = Math.floor(r / 16);
      const qg = Math.floor(g / 16);
      const qb = Math.floor(b / 16);
      const key = `${qr}-${qg}-${qb}`;

      // Ignora fundos quase brancos ou quase pretos na coleta principal
      const isExtremeNeutral = l > 0.91 || l < 0.09 || (s < 0.08 && l > 0.82);

      // Peso favorece cores vibrantes da marca sem ignorar a predominância
      const weight = 1 + s * 2.6 + (1 - Math.abs(l - 0.48)) * 0.8;

      const targetMap = isExtremeNeutral ? fallbackBuckets : buckets;
      const existing = targetMap.get(key);
      if (existing) {
        existing.rSum += r;
        existing.gSum += g;
        existing.bSum += b;
        existing.count += 1;
        existing.score += weight;
      } else {
        targetMap.set(key, {
          rSum: r,
          gSum: g,
          bSum: b,
          count: 1,
          score: weight,
        });
      }
    }

    const activeMap = buckets.size > 0 ? buckets : fallbackBuckets;
    const sortedClusters = Array.from(activeMap.values())
      .map((b) => ({
        rgb: {
          r: Math.round(b.rSum / b.count),
          g: Math.round(b.gSum / b.count),
          b: Math.round(b.bSum / b.count),
        },
        score: b.score,
      }))
      .sort((a, b) => b.score - a.score);

    const distinctRgbs: Rgb[] = [];
    for (const cluster of sortedClusters) {
      const isDistinct = distinctRgbs.every(
        (existing) => colorDistance(existing, cluster.rgb) >= 52
      );
      if (isDistinct) {
        distinctRgbs.push(cluster.rgb);
      }
      if (distinctRgbs.length >= 5) break;
    }

    // Fallback seguro para imagens monocromáticas
    if (distinctRgbs.length === 0) {
      distinctRgbs.push({ r: 194, g: 59, b: 90 });
    }
    if (distinctRgbs.length === 1) {
      distinctRgbs.push(shiftTone(distinctRgbs[0], 0.06, 0.58));
    }
    if (distinctRgbs.length === 2) {
      distinctRgbs.push(shiftTone(distinctRgbs[0], -0.05, 0.44));
    }

    const [c1, c2, c3] = distinctRgbs;

    const primaryRgb = ensureUiReadablePrimary(c1);
    const secondaryRgb = ensureUiReadablePrimary(c2);
    const accentRgb = ensureAccent(c2);
    const thirdAccentRgb = ensureAccent(c3);

    const primaryHex = rgbToHex(primaryRgb);
    const secondaryHex = rgbToHex(secondaryRgb);
    const accentHex = rgbToHex(accentRgb);

    const suggestions: ExtractedPaletteSuggestion[] = [
      {
        id: 'imagem-principal',
        name: 'Principal da Imagem',
        description: 'Cor dominante com destaque harmonioso',
        cor_primaria: primaryHex,
        cor_secundaria: secondaryHex,
        cor_destaque: accentHex,
      },
      {
        id: 'imagem-contraste',
        name: 'Contraste Vibrante',
        description: 'Inverte o protagonismo com a cor secundária',
        cor_primaria: secondaryHex,
        cor_secundaria: primaryHex,
        cor_destaque: rgbToHex(ensureAccent(c1)),
      },
      {
        id: 'imagem-elegante',
        name: 'Refinado & Suave',
        description: 'Versão mais profunda com toque da 3ª cor',
        cor_primaria: rgbToHex(shiftTone(c1, 0, 0.34)),
        cor_secundaria: rgbToHex(c3),
        cor_destaque: thirdAccentRgb ? rgbToHex(thirdAccentRgb) : accentHex,
      },
    ];

    return {
      dominantColors: distinctRgbs.map(rgbToHex),
      primary: primaryHex,
      secondary: secondaryHex,
      accent: accentHex,
      suggestions,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

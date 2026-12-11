import type {
  EstoqueCasaRow,
  EstoqueComercioRow,
  Venda,
} from '@/types/database';

/**
 * Calcula Estoque em Casa: Total Produzido (concluído) - Total Transferido para Comércios
 */
export function calculateHomeStock(
  totalProduzido: number,
  totalTransferido: number
): number {
  return Math.round((Number(totalProduzido) - Number(totalTransferido)) * 100) / 100;
}

/**
 * Calcula Estoque no Comércio: Total Transferido para o Local - Total Vendido naquele Local
 */
export function calculateShopStock(
  totalTransferidoLocal: number,
  totalVendidoLocal: number
): number {
  return (
    Math.round((Number(totalTransferidoLocal) - Number(totalVendidoLocal)) * 100) /
    100
  );
}

/**
 * Valida se há estoque suficiente em casa antes de transferir para um comércio.
 */
export function validateTransferFromHome(
  quantidadeSolicitada: number,
  estoqueDisponivelCasa: number
): { valid: boolean; error?: string } {
  const qtd = Number(quantidadeSolicitada) || 0;
  const disp = Number(estoqueDisponivelCasa) || 0;

  if (qtd <= 0) {
    return {
      valid: false,
      error: 'Informe uma quantidade maior que zero para enviar.',
    };
  }
  if (!Number.isInteger(qtd)) {
    return {
      valid: false,
      error: 'A quantidade enviada deve ser um número inteiro de unidades.',
    };
  }
  if (qtd > disp) {
    return {
      valid: false,
      error: `Estoque insuficiente no Meu Freezer! Você tem ${Math.max(
        0,
        Math.floor(disp)
      )} unidade(s) em casa e tentou enviar ${qtd}.`,
    };
  }
  return { valid: true };
}

/**
 * Valida se há estoque suficiente no comércio selecionado antes de registrar a venda.
 */
export function validateSaleFromShop(
  quantidadeVendida: number,
  estoqueDisponivelComercio: number
): { valid: boolean; error?: string } {
  const qtd = Number(quantidadeVendida) || 0;
  const disp = Number(estoqueDisponivelComercio) || 0;

  if (qtd <= 0) {
    return {
      valid: false,
      error: 'A quantidade vendida deve ser maior que zero.',
    };
  }
  if (qtd > disp) {
    return {
      valid: false,
      error: `Estoque insuficiente neste comércio! Disponível no local: ${Math.max(
        0,
        Math.floor(disp)
      )} unidade(s), solicitado: ${qtd}.`,
    };
  }
  return { valid: true };
}

export interface ShopSaleMetrics {
  valorTotal: number;
  custoTotal: number;
  custoTransporte: number;
  lucroBruto: number;
  lucroReal: number;
  margemRealPct: number;
  estoqueAposVenda: number;
}

/**
 * Calcula Valor Total, Custo Total do Lote, Lucro Bruto, Transporte e Lucro Líquido Real de uma venda.
 * O custo de transporte NÃO altera o custo unitário do dindin — é abatido apenas do lucro líquido.
 */
export function calculateShopSaleMetrics(input: {
  quantidadeVendida: number;
  valorUnitarioVenda: number;
  custoUnitarioLote: number;
  estoqueAtualComercio: number;
  custoTransporte?: number;
}): ShopSaleMetrics {
  const qtd = Math.max(0, Number(input.quantidadeVendida) || 0);
  const valorUn = Math.max(0, Number(input.valorUnitarioVenda) || 0);
  const custoUn = Math.max(0, Number(input.custoUnitarioLote) || 0);
  const estoqueAtual = Number(input.estoqueAtualComercio) || 0;
  const custoTransporte = Math.max(0, Number(input.custoTransporte ?? 0) || 0);

  const valorTotal = Math.round(qtd * valorUn * 100) / 100;
  const custoTotal = Math.round(qtd * custoUn * 100) / 100;
  const lucroBruto = Math.round((valorTotal - custoTotal) * 100) / 100;
  const lucroReal = Math.round((lucroBruto - custoTransporte) * 100) / 100;
  const margemRealPct = valorTotal > 0 ? (lucroReal / valorTotal) * 100 : 0;
  const estoqueAposVenda = Math.round((estoqueAtual - qtd) * 100) / 100;

  return {
    valorTotal,
    custoTotal,
    custoTransporte,
    lucroBruto,
    lucroReal,
    margemRealPct,
    estoqueAposVenda,
  };
}

export interface BestClientRankingItem {
  localId: string;
  nome: string;
  unidadesVendidas: number;
  faturamento: number;
  lucro: number;
  margemPct: number;
  qtdVendas: number;
}

/**
 * Gera o ranking de "Melhores Clientes" (comércios parceiros que mais deram lucro).
 */
export function buildBestClientsRanking(
  vendas: Pick<
    Venda,
    | 'local_id'
    | 'cliente'
    | 'total_unidades'
    | 'quantidade_vendida'
    | 'valor_total'
    | 'lucro_estimado'
    | 'locais_estoque'
  >[]
): BestClientRankingItem[] {
  const map = new Map<string, BestClientRankingItem>();

  for (const v of vendas) {
    const localNome = v.locais_estoque?.nome || v.cliente?.trim();
    if (!v.local_id && !localNome) continue;

    const key = v.local_id || `cliente:${(localNome ?? '').toLowerCase()}`;
    const nome = localNome || 'Comércio Parceiro';
    const curr = map.get(key) ?? {
      localId: key,
      nome,
      unidadesVendidas: 0,
      faturamento: 0,
      lucro: 0,
      margemPct: 0,
      qtdVendas: 0,
    };

    const unidades = Number(v.quantidade_vendida ?? v.total_unidades ?? 0);
    curr.unidadesVendidas += unidades;
    curr.faturamento += Number(v.valor_total ?? 0);
    curr.lucro += Number(v.lucro_estimado ?? 0);
    curr.qtdVendas += 1;
    curr.margemPct =
      curr.faturamento > 0 ? (curr.lucro / curr.faturamento) * 100 : 0;

    map.set(key, curr);
  }

  return Array.from(map.values()).sort((a, b) => b.lucro - a.lucro);
}

/**
 * Soma o total de unidades disponíveis em casa (apenas saldos positivos).
 */
export function sumHomeUnits(rows: EstoqueCasaRow[]): number {
  return rows.reduce((sum, r) => sum + Math.max(0, Number(r.estoque_casa)), 0);
}

/**
 * Soma o total de unidades atualmente nos comércios parceiros (apenas saldos positivos).
 */
export function sumShopsUnits(rows: EstoqueComercioRow[]): number {
  return rows.reduce(
    (sum, r) => sum + Math.max(0, Number(r.estoque_comercio)),
    0
  );
}

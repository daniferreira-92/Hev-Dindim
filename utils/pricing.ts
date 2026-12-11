export interface BusinessHourlyInputs {
  custos_fixos_mensais: number;
  salario_desejado: number;
  dias_trabalhados_mes: number;
  horas_trabalhadas_dia: number;
}

export interface BusinessHourlyRates {
  totalHorasMes: number;
  custoFixoHora: number;
  custoMaoObraHora: number;
  custoTotalHora: number;
  custoFixoMinuto: number;
  custoMaoObraMinuto: number;
  salarioDia: number;
}

// ============================================================================
// NOVO MODELO TÉCNICO (PETROLINA-PE): Configurações Globais + Lote Real
// ============================================================================
export interface GlobalCostInputs {
  fatura_agua: number;
  percentual_rateio_agua: number; // em % (ex: 10 para 10%)
  tarifa_kwh: number;
  consumo_freezer_kwh: number;
  percentual_uso_freezer: number; // em % (ex: 50 para 50%)
  consumo_liquidificador_kwh: number;
  meta_vendas_mensal: number;
  valor_botijao_gas: number;
  custo_gas_por_lote: number;
  custo_gas_por_minuto?: number;
  custo_transporte_fixo_mensal?: number;
  salario_desejado: number;
  dias_trabalhados: number;
  horas_trabalhadas_dia: number;
  valor_hora_mao_obra?: number;
  lucro_minimo_percentual?: number;
  taxa_cartao_percentual?: number;
  margem_perdas_percentual?: number;
  markup_padrao_percentual?: number;
}

export interface GlobalCostSummary {
  custoAguaMensal: number;
  consumoFreezerRateadoKwh: number;
  consumoEnergiaTotalKwh: number;
  custoEnergiaMensal: number;
  custoTransporteFixoMensal: number;
  custoFixoMensalTotal: number;
  custoFixoUnitario: number;
  totalHorasMes: number;
  maoDeObraHora: number;
  valorHoraMaoObra: number;
  lucroMinimoPercentual: number;
  taxaCartaoPercentual: number;
  margemPerdasPercentual: number;
  markupPadraoPercentual: number;
  custoGasPorLote: number;
  custoGasPorMinuto: number;
}

export interface BatchCalculationInputs {
  globalConfig: GlobalCostInputs;
  quantidadeRealProduzida: number;
  custoTotalInsumosLote: number;
  custoEmbalagemUnidade: number;
  requerFogo: boolean;
  tempoPreparoHoras: number;
  margemLucroDesejada: number;
  precoVendaDefinido?: number | null;
}

export interface BatchCalculationResult {
  custoInsumoUnitario: number;
  custoEmbalagemUnidade: number;
  custoFixoUnitario: number;
  custoGasUnitario: number;
  maoDeObraUnitaria: number;
  custoTotalUnitario: number;
  precoSugerido: number;
  precoVendaConsiderado: number;
  lucroLiquidoRealUnidade: number;
  margemLucroRealPct: number;
  // Totais do lote
  custoTotalInsumosLote: number;
  custoTotalEmbalagemLote: number;
  custoTotalFixoLote: number;
  custoTotalGasLote: number;
  custoTotalMaoObraLote: number;
  custoTotalRealLote: number;
  faturamentoTotalLote: number;
  lucroTotalRealLote: number;
  // Participação percentual no preço de venda
  shareInsumosPct: number;
  shareEmbalagemPct: number;
  shareFixoGasPct: number;
  shareMaoObraPct: number;
  shareLucroPct: number;
}

export const DEFAULT_GLOBAL_CONFIG: GlobalCostInputs = {
  fatura_agua: 114.0,
  percentual_rateio_agua: 10.0,
  tarifa_kwh: 1.07,
  consumo_freezer_kwh: 60.0,
  percentual_uso_freezer: 50.0,
  consumo_liquidificador_kwh: 1.6,
  meta_vendas_mensal: 300,
  valor_botijao_gas: 116.0,
  custo_gas_por_lote: 0.3,
  custo_gas_por_minuto: 0.03,
  custo_transporte_fixo_mensal: 0,
  salario_desejado: 1200.0,
  dias_trabalhados: 20,
  horas_trabalhadas_dia: 4,
  valor_hora_mao_obra: 1.0,
  lucro_minimo_percentual: 20.0,
  taxa_cartao_percentual: 4.0,
  margem_perdas_percentual: 5.0,
  markup_padrao_percentual: 100.0,
};

export const DEFAULT_BUSINESS_CONFIG: BusinessHourlyInputs = {
  custos_fixos_mensais: 45.21,
  salario_desejado: 1200,
  dias_trabalhados_mes: 20,
  horas_trabalhadas_dia: 4,
};

/**
 * Calcula os custos fixos mensais (Água + Energia), rateio fixo por unidade e
 * valor da hora de mão de obra a partir de `configuracoes_globais`.
 */
export function calculateGlobalCosts(
  input: GlobalCostInputs
): GlobalCostSummary {
  const faturaAgua = Math.max(0, Number(input.fatura_agua) || 0);
  const rateioAguaPct = Math.max(0, Number(input.percentual_rateio_agua) || 0);
  const tarifaKwh = Math.max(0, Number(input.tarifa_kwh) || 0);
  const consumoFreezer = Math.max(0, Number(input.consumo_freezer_kwh) || 0);
  const usoFreezerPct = Math.max(0, Number(input.percentual_uso_freezer) || 0);
  const consumoLiquidificador = Math.max(
    0,
    Number(input.consumo_liquidificador_kwh) || 0
  );
  const metaVendas = Math.max(0, Number(input.meta_vendas_mensal) || 0);
  const custoGasPorLote = Math.max(0, Number(input.custo_gas_por_lote) || 0);
  const custoGasPorMinuto =
    input.custo_gas_por_minuto !== undefined
      ? Math.max(0, Number(input.custo_gas_por_minuto) || 0)
      : 0.03;
  const salario = Math.max(0, Number(input.salario_desejado) || 0);
  const dias = Math.max(0, Number(input.dias_trabalhados) || 0);
  const horasDia = Math.max(0, Number(input.horas_trabalhadas_dia) || 0);

  const custoAguaMensal = faturaAgua * (rateioAguaPct / 100);
  const consumoFreezerRateadoKwh = consumoFreezer * (usoFreezerPct / 100);
  const consumoEnergiaTotalKwh =
    consumoFreezerRateadoKwh + consumoLiquidificador;
  const custoEnergiaMensal = consumoEnergiaTotalKwh * tarifaKwh;
  const custoTransporteFixoMensal = Math.max(
    0,
    Number(input.custo_transporte_fixo_mensal ?? 0) || 0
  );
  const custoFixoMensalTotal =
    custoAguaMensal + custoEnergiaMensal + custoTransporteFixoMensal;
  const custoFixoUnitario =
    metaVendas > 0 ? custoFixoMensalTotal / metaVendas : 0;

  const totalHorasMes = dias * horasDia;
  const maoDeObraHora = totalHorasMes > 0 ? salario / totalHorasMes : 0;
  const valorHoraMaoObra =
    input.valor_hora_mao_obra !== undefined
      ? Math.max(0, Number(input.valor_hora_mao_obra) || 0)
      : 1.0;
  const lucroMinimoPercentual =
    input.lucro_minimo_percentual !== undefined
      ? Math.max(0, Number(input.lucro_minimo_percentual) || 0)
      : 20.0;
  const taxaCartaoPercentual =
    input.taxa_cartao_percentual !== undefined
      ? Math.min(99, Math.max(0, Number(input.taxa_cartao_percentual) || 0))
      : 4.0;
  const margemPerdasPercentual =
    input.margem_perdas_percentual !== undefined
      ? Math.max(0, Number(input.margem_perdas_percentual) || 0)
      : 5.0;
  const markupPadraoPercentual =
    input.markup_padrao_percentual !== undefined
      ? Math.max(0, Number(input.markup_padrao_percentual) || 0)
      : 100.0;

  return {
    custoAguaMensal,
    consumoFreezerRateadoKwh,
    consumoEnergiaTotalKwh,
    custoEnergiaMensal,
    custoTransporteFixoMensal,
    custoFixoMensalTotal,
    custoFixoUnitario,
    totalHorasMes,
    maoDeObraHora,
    valorHoraMaoObra,
    lucroMinimoPercentual,
    taxaCartaoPercentual,
    margemPerdasPercentual,
    markupPadraoPercentual,
    custoGasPorLote,
    custoGasPorMinuto,
  };
}

/**
 * Memória de Cálculo completa para um Lote de Produção real.
 */
export function calculateBatchCosting(
  input: BatchCalculationInputs
): BatchCalculationResult {
  const global = calculateGlobalCosts(input.globalConfig);
  const qtd = Math.max(0, Number(input.quantidadeRealProduzida) || 0);
  const insumosLote = Math.max(0, Number(input.custoTotalInsumosLote) || 0);
  const embalagemUn = Math.max(0, Number(input.custoEmbalagemUnidade) || 0);
  const tempoHoras = Math.max(0, Number(input.tempoPreparoHoras) || 0);
  const margemDesejada = Math.max(0, Number(input.margemLucroDesejada) || 0);

  const custoInsumoUnitario = qtd > 0 ? insumosLote / qtd : 0;
  const custoEmbalagemUnidade = embalagemUn;
  const custoFixoUnitario = global.custoFixoUnitario;
  const custoGasUnitario =
    input.requerFogo && qtd > 0 ? global.custoGasPorLote / qtd : 0;
  const maoDeObraUnitaria =
    qtd > 0 ? (global.maoDeObraHora * tempoHoras) / qtd : 0;

  const custoTotalUnitario =
    custoInsumoUnitario +
    custoEmbalagemUnidade +
    custoFixoUnitario +
    custoGasUnitario +
    maoDeObraUnitaria;

  const precoSugerido = custoTotalUnitario * (1 + margemDesejada / 100);

  const hasCustomPrice =
    input.precoVendaDefinido !== undefined &&
    input.precoVendaDefinido !== null &&
    Number(input.precoVendaDefinido) >= 0;
  const precoVendaConsiderado = hasCustomPrice
    ? Number(input.precoVendaDefinido)
    : precoSugerido;

  const lucroLiquidoRealUnidade = precoVendaConsiderado - custoTotalUnitario;
  const margemLucroRealPct =
    precoVendaConsiderado > 0
      ? (lucroLiquidoRealUnidade / precoVendaConsiderado) * 100
      : 0;

  const custoTotalEmbalagemLote = custoEmbalagemUnidade * qtd;
  const custoTotalFixoLote = custoFixoUnitario * qtd;
  const custoTotalGasLote = custoGasUnitario * qtd;
  const custoTotalMaoObraLote = maoDeObraUnitaria * qtd;
  const custoTotalRealLote = custoTotalUnitario * qtd;
  const faturamentoTotalLote = precoVendaConsiderado * qtd;
  const lucroTotalRealLote = faturamentoTotalLote - custoTotalRealLote;

  const denom = precoVendaConsiderado > 0 ? precoVendaConsiderado : custoTotalUnitario;
  const shareInsumosPct = denom > 0 ? (custoInsumoUnitario / denom) * 100 : 0;
  const shareEmbalagemPct =
    denom > 0 ? (custoEmbalagemUnidade / denom) * 100 : 0;
  const shareFixoGasPct =
    denom > 0 ? ((custoFixoUnitario + custoGasUnitario) / denom) * 100 : 0;
  const shareMaoObraPct = denom > 0 ? (maoDeObraUnitaria / denom) * 100 : 0;
  const shareLucroPct =
    precoVendaConsiderado > 0 && lucroLiquidoRealUnidade > 0
      ? (lucroLiquidoRealUnidade / precoVendaConsiderado) * 100
      : 0;

  return {
    custoInsumoUnitario,
    custoEmbalagemUnidade,
    custoFixoUnitario,
    custoGasUnitario,
    maoDeObraUnitaria,
    custoTotalUnitario,
    precoSugerido,
    precoVendaConsiderado,
    lucroLiquidoRealUnidade,
    margemLucroRealPct,
    custoTotalInsumosLote: insumosLote,
    custoTotalEmbalagemLote,
    custoTotalFixoLote,
    custoTotalGasLote,
    custoTotalMaoObraLote,
    custoTotalRealLote,
    faturamentoTotalLote,
    lucroTotalRealLote,
    shareInsumosPct,
    shareEmbalagemPct,
    shareFixoGasPct,
    shareMaoObraPct,
    shareLucroPct,
  };
}

// ============================================================================
// FUNÇÕES COMPATÍVEIS PARA RECEITAS (usando custos globais Petrolina-PE)
// ============================================================================
export interface RecipePricingInputs {
  somaIngredientes: number;
  somaSubReceitas?: number;
  somaEmbalagens?: number;
  isSubReceita?: boolean;
  rendimento: number;
  tempoPreparoMinutos?: number;
  tempoPreparoHoras?: number;
  margemLucroDesejada: number;
  requerFogo?: boolean;
  tempoFogoMinutos?: number;
  custoFixoUnitarioGlobal?: number;
  custoGasPorLote?: number;
  custoGasPorMinuto?: number;
  custoFixoHora?: number;
  custoMaoObraHora: number;
  custoMaoObraUnidadeManual?: number | null;
  precoVendaReal?: number | null;
  taxaCartaoPercentual?: number;
  margemPerdasPercentual?: number;
  lucroMinimoPercentual?: number;
}

export interface RecipePricingBreakdown {
  custoInsumosTotal: number;
  custoEmbalagensTotal: number;
  custoFixoTotal: number;
  custoGasTotal: number;
  custoMaoObraTotal: number;
  custoTempoTotal: number;
  custoTotalLote: number;
  custoInsumosBaseUnidade: number;
  custoPerdaInsumosUnidade: number;
  custoInsumosUnidade: number;
  custoEmbalagensUnidade: number;
  custoFixoUnidade: number;
  custoGasUnidade: number;
  custoMaoObraUnidade: number;
  custoTempoUnidade: number;
  custoTotalUnitario: number;
  precoVendaSugerido: number;
  precoVendaAtivo: number;
  descontoCartaoUnidade: number;
  receitaLiquidaUnidade: number;
  lucroLiquidoUnidade: number;
  lucroLiquidoLote: number;
  porcentagemLucroReal: number;
  abaixoDoMinimo: boolean;
  shareInsumosPct: number;
  shareTempoPct: number;
  shareLucroPct: number;
}

/**
 * Identifica insumos de embalagem (saquinhos, adesivos, etiquetas, potes)
 * cuja quantidade no lote acompanha diretamente o rendimento da receita.
 */
export function isPackagingInsumo(insumo?: {
  nome?: string | null;
  unidade?: string | null;
} | null): boolean {
  if (!insumo) return false;
  const nome = (insumo.nome ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const keywords = [
    'saco',
    'saquinho',
    'embalagem',
    'adesivo',
    'etiqueta',
    'pote',
    'fitilho',
    'laco',
    'caixa',
    'colher',
  ];
  return (
    (insumo.unidade === 'un' && keywords.some((kw) => nome.includes(kw))) ||
    keywords.some((kw) => nome.includes(kw))
  );
}

export function calculateHourlyRates(
  input: BusinessHourlyInputs
): BusinessHourlyRates {
  const custosFixos = Math.max(0, Number(input.custos_fixos_mensais) || 0);
  const salario = Math.max(0, Number(input.salario_desejado) || 0);
  const dias = Math.max(0, Number(input.dias_trabalhados_mes) || 0);
  const horasDia = Math.max(0, Number(input.horas_trabalhadas_dia) || 0);

  const totalHorasMes = dias * horasDia;
  const custoFixoHora = totalHorasMes > 0 ? custosFixos / totalHorasMes : 0;
  const custoMaoObraHora = totalHorasMes > 0 ? salario / totalHorasMes : 0;
  const custoTotalHora = custoFixoHora + custoMaoObraHora;

  return {
    totalHorasMes,
    custoFixoHora,
    custoMaoObraHora,
    custoTotalHora,
    custoFixoMinuto: custoFixoHora / 60,
    custoMaoObraMinuto: custoMaoObraHora / 60,
    salarioDia: dias > 0 ? salario / dias : 0,
  };
}

export function calculateRecipePricing(
  input: RecipePricingInputs
): RecipePricingBreakdown {
  const somaIngredientesBase = Math.max(0, Number(input.somaIngredientes) || 0);
  const somaSubReceitas = Math.max(0, Number(input.somaSubReceitas) || 0);
  const somaIngredientes = somaIngredientesBase + somaSubReceitas;
  const somaEmbalagens = input.isSubReceita
    ? 0
    : Math.max(0, Number(input.somaEmbalagens) || 0);
  const rendimento = Math.max(0, Number(input.rendimento) || 0);
  const tempoMinutos =
    input.tempoPreparoMinutos !== undefined
      ? Math.max(0, Math.round(Number(input.tempoPreparoMinutos) || 0))
      : Math.max(0, Number(input.tempoPreparoHoras) || 0) * 60;
  const tempoHoras = tempoMinutos / 60;
  const margemDesejada = Math.max(0, Number(input.margemLucroDesejada) || 0);
  const custoMaoObraHora = Math.max(0, Number(input.custoMaoObraHora) || 0);
  const taxaCartaoPct = input.isSubReceita
    ? 0
    : Math.min(99, Math.max(0, Number(input.taxaCartaoPercentual ?? 0) || 0));
  const margemPerdasPct = input.isSubReceita
    ? 0
    : Math.max(0, Number(input.margemPerdasPercentual ?? 0) || 0);
  const lucroMinimoPct = Math.max(
    0,
    Number(input.lucroMinimoPercentual ?? 20) || 0
  );

  // 1. Custo de Insumos (+ Sub-receitas) com Margem de Perdas (%)
  const custoInsumosBaseUnidade =
    rendimento > 0 ? somaIngredientes / rendimento : 0;
  const custoPerdaInsumosUnidade =
    custoInsumosBaseUnidade * (margemPerdasPct / 100);
  const custoInsumosUnidade =
    custoInsumosBaseUnidade + custoPerdaInsumosUnidade;

  const custoEmbalagensUnidade =
    rendimento > 0 ? somaEmbalagens / rendimento : 0;
  const custoInsumosTotal =
    somaIngredientes * (1 + margemPerdasPct / 100) + somaEmbalagens;

  // 2. Custo Fixo (zerado em Sub-receitas para evitar rateio em dobro por grama) + Gás
  const custoFixoUnidade = input.isSubReceita
    ? 0
    : input.custoFixoUnitarioGlobal !== undefined
    ? Math.max(0, Number(input.custoFixoUnitarioGlobal) || 0)
    : rendimento > 0
    ? (tempoHoras * Math.max(0, Number(input.custoFixoHora) || 0)) / rendimento
    : 0;

  const tempoFogoMin = Math.max(0, Number(input.tempoFogoMinutos ?? 0) || 0);
  const custoGasPorMinuto = Math.max(
    0,
    Number(input.custoGasPorMinuto ?? 0.03) || 0
  );
  const custoGasTotal = input.requerFogo
    ? input.tempoFogoMinutos !== undefined
      ? tempoFogoMin * custoGasPorMinuto
      : Math.max(0, Number(input.custoGasPorLote) || 0.3)
    : 0;
  const custoGasUnidade = rendimento > 0 ? custoGasTotal / rendimento : 0;

  // 3. Mão de Obra Unitária = ((valor_hora_mao_obra / 60) * tempo_preparo_minutos) / rendimento
  const hasManualLabor =
    input.custoMaoObraUnidadeManual !== undefined &&
    input.custoMaoObraUnidadeManual !== null &&
    Number(input.custoMaoObraUnidadeManual) >= 0;

  const custoMaoObraUnidade = hasManualLabor
    ? Number(input.custoMaoObraUnidadeManual)
    : rendimento > 0
    ? ((custoMaoObraHora / 60) * tempoMinutos) / rendimento
    : 0;
  const custoMaoObraTotal = custoMaoObraUnidade * rendimento;

  const custoFixoTotal = custoFixoUnidade * rendimento;
  const custoTempoTotal = custoFixoTotal + custoGasTotal + custoMaoObraTotal;
  const custoTempoUnidade =
    custoFixoUnidade + custoGasUnidade + custoMaoObraUnidade;

  // 4. Custo Total Unitário
  const custoTotalUnitario =
    custoInsumosUnidade + custoEmbalagensUnidade + custoTempoUnidade;
  const custoTotalLote = custoTotalUnitario * rendimento;

  const precoVendaSugerido =
    custoTotalUnitario * (1 + margemDesejada / 100);

  const hasRealPrice =
    input.precoVendaReal !== undefined &&
    input.precoVendaReal !== null &&
    Number(input.precoVendaReal) > 0;
  const precoVendaAtivo = hasRealPrice
    ? Number(input.precoVendaReal)
    : precoVendaSugerido;

  // 5. Receita Líquida (pós-taxa de cartão), Lucro Real e Margem Real (%)
  const descontoCartaoUnidade = precoVendaAtivo * (taxaCartaoPct / 100);
  const receitaLiquidaUnidade = precoVendaAtivo - descontoCartaoUnidade;
  const lucroLiquidoUnidade = receitaLiquidaUnidade - custoTotalUnitario;
  const lucroLiquidoLote = lucroLiquidoUnidade * rendimento;
  const porcentagemLucroReal =
    receitaLiquidaUnidade > 0
      ? (lucroLiquidoUnidade / receitaLiquidaUnidade) * 100
      : 0;
  const abaixoDoMinimo = porcentagemLucroReal < lucroMinimoPct;

  const denom =
    receitaLiquidaUnidade > 0 ? receitaLiquidaUnidade : custoTotalUnitario;
  const shareInsumosPct =
    denom > 0
      ? ((custoInsumosUnidade + custoEmbalagensUnidade) / denom) * 100
      : 0;
  const shareTempoPct = denom > 0 ? (custoTempoUnidade / denom) * 100 : 0;
  const shareLucroPct =
    receitaLiquidaUnidade > 0 && lucroLiquidoUnidade > 0
      ? (lucroLiquidoUnidade / receitaLiquidaUnidade) * 100
      : 0;

  return {
    custoInsumosTotal,
    custoEmbalagensTotal: somaEmbalagens,
    custoFixoTotal,
    custoGasTotal,
    custoMaoObraTotal,
    custoTempoTotal,
    custoTotalLote,
    custoInsumosBaseUnidade,
    custoPerdaInsumosUnidade,
    custoInsumosUnidade,
    custoEmbalagensUnidade,
    custoFixoUnidade,
    custoGasUnidade,
    custoMaoObraUnidade,
    custoTempoUnidade,
    custoTotalUnitario,
    precoVendaSugerido,
    precoVendaAtivo,
    descontoCartaoUnidade,
    receitaLiquidaUnidade,
    lucroLiquidoUnidade,
    lucroLiquidoLote,
    porcentagemLucroReal,
    abaixoDoMinimo,
    shareInsumosPct,
    shareTempoPct,
    shareLucroPct,
  };
}

export function formatMinutesToLabel(
  minutes: number | null | undefined
): string {
  const totalMin = Math.max(0, Math.round(Number(minutes ?? 0) || 0));
  if (totalMin <= 0) return '0 min';
  const wholeHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (wholeHours === 0) return `${remMin} min`;
  if (remMin === 0) return `${wholeHours}h`;
  return `${wholeHours}h ${remMin}min`;
}

export function formatMinutesEquivalent(
  minutes: number | null | undefined
): string {
  const totalMin = Math.max(0, Math.round(Number(minutes ?? 0) || 0));
  if (totalMin <= 0) return 'Equivale a 0 min';
  return `Equivale a ${formatMinutesToLabel(totalMin)}`;
}

export function formatHoursToLabel(hours: number | null | undefined): string {
  const h = Number(hours ?? 0);
  if (!Number.isFinite(h) || h <= 0) return '0 min';
  return formatMinutesToLabel(Math.round(h * 60));
}

// ============================================================================
// CÁLCULO DEFINITIVO DO LOTE DE PRODUÇÃO (com variação de rendimento real)
// ============================================================================
export interface ProductionBatchInputs {
  custoInsumosLote: number; // Custo original dos ingredientes da receita (fixo no lote)
  custoEmbalagemUnidade: number; // Soma de saquinho/adesivo por unidade
  custoFixoUnitario: number; // Rateio água/luz por unidade (configuracoes_globais)
  requerFogo: boolean;
  custoGasPorLote: number; // Ex: R$ 0,30 se requer_fogo = true
  maoDeObraUnitaria: number; // Custo de mão de obra por unidade da receita
  quantidadeRealProduzida: number; // Quantidade real que saiu no dia
  precoVendaRealUnitario: number; // Preço de venda real da receita
}

export interface ProductionBatchSummary {
  custoInsumosLote: number;
  custoEmbalagemTotal: number;
  custoFixoTotal: number;
  custoGasTotal: number;
  custoMaoObraTotal: number;
  custoTotalLote: number;
  custoUnitarioReal: number;
  faturamentoPrevistoLote: number;
  lucroRealLote: number;
  margemRealLotePct: number;
  custoGasUnitario: number;
  custoInsumoUnitarioReal: number;
}

export function calculateProductionBatch(
  input: ProductionBatchInputs
): ProductionBatchSummary {
  const qtdReal = Math.max(0, Number(input.quantidadeRealProduzida) || 0);
  const custoInsumosLote = Math.max(0, Number(input.custoInsumosLote) || 0);
  const custoEmbUn = Math.max(0, Number(input.custoEmbalagemUnidade) || 0);
  const custoFixoUn = Math.max(0, Number(input.custoFixoUnitario) || 0);
  const custoGasLote = Math.max(0, Number(input.custoGasPorLote) || 0);
  const maoDeObraUn = Math.max(0, Number(input.maoDeObraUnitaria) || 0);
  const precoVendaReal = Math.max(0, Number(input.precoVendaRealUnitario) || 0);

  const custoEmbalagemTotal = custoEmbUn * qtdReal;
  const custoFixoTotal = custoFixoUn * qtdReal;
  const custoGasTotal = input.requerFogo ? custoGasLote : 0;
  const custoMaoObraTotal = maoDeObraUn * qtdReal;

  const custoTotalLote =
    custoInsumosLote +
    custoEmbalagemTotal +
    custoFixoTotal +
    custoGasTotal +
    custoMaoObraTotal;

  const custoUnitarioReal = qtdReal > 0 ? custoTotalLote / qtdReal : 0;
  const faturamentoPrevistoLote = qtdReal * precoVendaReal;
  const lucroRealLote = faturamentoPrevistoLote - custoTotalLote;
  const margemRealLotePct =
    faturamentoPrevistoLote > 0
      ? (lucroRealLote / faturamentoPrevistoLote) * 100
      : 0;

  return {
    custoInsumosLote,
    custoEmbalagemTotal,
    custoFixoTotal,
    custoGasTotal,
    custoMaoObraTotal,
    custoTotalLote,
    custoUnitarioReal,
    faturamentoPrevistoLote,
    lucroRealLote,
    margemRealLotePct,
    custoGasUnitario: qtdReal > 0 ? custoGasTotal / qtdReal : 0,
    custoInsumoUnitarioReal: qtdReal > 0 ? custoInsumosLote / qtdReal : 0,
  };
}

// ============================================================================
// CONTROLE DE ESTOQUE DE INSUMOS: Semáforo + Custo Médio Ponderado em Compras
// ============================================================================
export type StockTrafficLight = 'saudavel' | 'baixo' | 'urgente';

export interface StockStatusInfo {
  status: StockTrafficLight;
  label: string;
  percentualEmbalagem: number;
  limiteBaixo: number;
}

/**
 * Classifica o estoque do insumo em semáforo:
 * - Vermelho (`urgente`): estoque zerado ou negativo (<= 0) -> "Comprar Urgente"
 * - Amarelo (`baixo`): estoque abaixo de 20% da embalagem original (ou abaixo do estoque mínimo configurado)
 * - Verde (`saudavel`): estoque >= 20% da embalagem original
 */
export function getStockStatus(input: {
  estoque_atual: number;
  conteudo_embalagem: number;
  estoque_minimo?: number | null;
}): StockStatusInfo {
  const atual = Number(input.estoque_atual) || 0;
  const embalagem = Math.max(0, Number(input.conteudo_embalagem) || 0);
  const minimoConfig = Math.max(0, Number(input.estoque_minimo ?? 0) || 0);
  const limiteVintePorCento = embalagem * 0.2;
  const limiteBaixo = Math.max(limiteVintePorCento, minimoConfig);
  const percentualEmbalagem = embalagem > 0 ? (atual / embalagem) * 100 : 0;

  if (atual <= 0) {
    return {
      status: 'urgente',
      label: 'Comprar Urgente',
      percentualEmbalagem,
      limiteBaixo,
    };
  }

  if (atual < limiteBaixo) {
    return {
      status: 'baixo',
      label: 'Estoque Baixo',
      percentualEmbalagem,
      limiteBaixo,
    };
  }

  return {
    status: 'saudavel',
    label: 'Saudável',
    percentualEmbalagem,
    limiteBaixo,
  };
}

export interface PurchaseAverageCostInputs {
  estoqueAtual: number;
  custoUnitarioAtual: number;
  conteudoEmbalagem: number;
  quantidadeComprada: number;
  valorPago: number;
}

export interface PurchaseAverageCostResult {
  novoEstoque: number;
  custoUnitarioCompra: number;
  novoCustoUnitario: number;
  novoPrecoEmbalagem: number;
}

/**
 * Soma a nova compra ao estoque atual e calcula o novo custo médio ponderado.
 * Quando o estoque anterior é positivo, pondera o saldo remanescente pelo custo antigo
 * com a nova entrada pelo valor pago. Quando é <= 0, adota o custo da nova compra.
 */
export function calculatePurchaseAverageCost(
  input: PurchaseAverageCostInputs
): PurchaseAverageCostResult {
  const estoqueAtual = Number(input.estoqueAtual) || 0;
  const custoAtual = Math.max(0, Number(input.custoUnitarioAtual) || 0);
  const embalagem = Math.max(0.0001, Number(input.conteudoEmbalagem) || 1);
  const qtdComprada = Math.max(0, Number(input.quantidadeComprada) || 0);
  const valorPago = Math.max(0, Number(input.valorPago) || 0);

  const novoEstoque = Math.round((estoqueAtual + qtdComprada) * 10000) / 10000;
  const custoUnitarioCompra = qtdComprada > 0 ? valorPago / qtdComprada : 0;

  let novoCustoUnitario = custoAtual;
  if (qtdComprada > 0) {
    if (estoqueAtual > 0) {
      const valorEstoqueAnterior = estoqueAtual * custoAtual;
      novoCustoUnitario =
        (valorEstoqueAnterior + valorPago) / (estoqueAtual + qtdComprada);
    } else {
      novoCustoUnitario = custoUnitarioCompra;
    }
  }

  const novoPrecoEmbalagem =
    Math.round(novoCustoUnitario * embalagem * 100) / 100;

  return {
    novoEstoque,
    custoUnitarioCompra,
    novoCustoUnitario,
    novoPrecoEmbalagem,
  };
}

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

export interface RecipePricingInputs {
  somaIngredientes: number;
  rendimento: number;
  tempoPreparoHoras: number;
  margemLucroDesejada: number;
  custoFixoHora: number;
  custoMaoObraHora: number;
}

export interface RecipePricingBreakdown {
  custoInsumosTotal: number;
  custoFixoTotal: number;
  custoMaoObraTotal: number;
  custoTempoTotal: number;
  custoTotalLote: number;
  custoInsumosUnidade: number;
  custoFixoUnidade: number;
  custoMaoObraUnidade: number;
  custoTempoUnidade: number;
  custoTotalUnitario: number;
  precoVendaSugerido: number;
  lucroLiquidoUnidade: number;
  lucroLiquidoLote: number;
  porcentagemLucroReal: number;
  shareInsumosPct: number;
  shareTempoPct: number;
  shareLucroPct: number;
}

export const DEFAULT_BUSINESS_CONFIG: BusinessHourlyInputs = {
  custos_fixos_mensais: 217.5,
  salario_desejado: 1200,
  dias_trabalhados_mes: 20,
  horas_trabalhadas_dia: 4,
};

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
  const somaIngredientes = Math.max(0, Number(input.somaIngredientes) || 0);
  const rendimento = Math.max(0, Number(input.rendimento) || 0);
  const tempoHoras = Math.max(0, Number(input.tempoPreparoHoras) || 0);
  const margemDesejada = Math.max(0, Number(input.margemLucroDesejada) || 0);
  const custoFixoHora = Math.max(0, Number(input.custoFixoHora) || 0);
  const custoMaoObraHora = Math.max(0, Number(input.custoMaoObraHora) || 0);

  const custoFixoTotal = tempoHoras * custoFixoHora;
  const custoMaoObraTotal = tempoHoras * custoMaoObraHora;
  const custoTempoTotal = custoFixoTotal + custoMaoObraTotal;
  const custoTotalLote = somaIngredientes + custoTempoTotal;

  const custoInsumosUnidade =
    rendimento > 0 ? somaIngredientes / rendimento : 0;
  const custoFixoUnidade = rendimento > 0 ? custoFixoTotal / rendimento : 0;
  const custoMaoObraUnidade =
    rendimento > 0 ? custoMaoObraTotal / rendimento : 0;
  const custoTempoUnidade = rendimento > 0 ? custoTempoTotal / rendimento : 0;
  const custoTotalUnitario = custoInsumosUnidade + custoTempoUnidade;

  const precoVendaSugerido =
    custoTotalUnitario * (1 + margemDesejada / 100);
  const lucroLiquidoUnidade = precoVendaSugerido - custoTotalUnitario;
  const lucroLiquidoLote = lucroLiquidoUnidade * rendimento;
  const porcentagemLucroReal =
    precoVendaSugerido > 0
      ? (lucroLiquidoUnidade / precoVendaSugerido) * 100
      : 0;

  const shareInsumosPct =
    precoVendaSugerido > 0
      ? (custoInsumosUnidade / precoVendaSugerido) * 100
      : 0;
  const shareTempoPct =
    precoVendaSugerido > 0
      ? (custoTempoUnidade / precoVendaSugerido) * 100
      : 0;
  const shareLucroPct =
    precoVendaSugerido > 0
      ? Math.max(0, 100 - shareInsumosPct - shareTempoPct)
      : 0;

  return {
    custoInsumosTotal: somaIngredientes,
    custoFixoTotal,
    custoMaoObraTotal,
    custoTempoTotal,
    custoTotalLote,
    custoInsumosUnidade,
    custoFixoUnidade,
    custoMaoObraUnidade,
    custoTempoUnidade,
    custoTotalUnitario,
    precoVendaSugerido,
    lucroLiquidoUnidade,
    lucroLiquidoLote,
    porcentagemLucroReal,
    shareInsumosPct,
    shareTempoPct,
    shareLucroPct,
  };
}

export function formatHoursToLabel(hours: number | null | undefined): string {
  const h = Number(hours ?? 0);
  if (!Number.isFinite(h) || h <= 0) return '0 min';
  const totalMin = Math.round(h * 60);
  const wholeHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (wholeHours === 0) return `${remMin} min`;
  if (remMin === 0) return `${wholeHours}h`;
  return `${wholeHours}h ${remMin}min`;
}

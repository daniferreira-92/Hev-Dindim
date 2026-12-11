'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Droplets,
  Zap,
  Flame,
  Briefcase,
  Target,
  Save,
  RotateCcw,
  ArrowRight,
  Calculator,
  ShieldAlert,
  CreditCard,
  Percent,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { ConfiguracaoGlobal } from '@/types/database';
import { formatCurrency, formatNumber, formatUnitCost } from '@/utils/format';
import {
  calculateGlobalCosts,
  DEFAULT_GLOBAL_CONFIG,
} from '@/utils/pricing';
import { FeedbackBanner, LoadingState } from '@/components/Feedback';

interface GlobalFormState {
  fatura_agua: string;
  percentual_rateio_agua: string;
  tarifa_kwh: string;
  consumo_freezer_kwh: string;
  percentual_uso_freezer: string;
  consumo_liquidificador_kwh: string;
  meta_vendas_mensal: string;
  valor_botijao_gas: string;
  custo_gas_por_lote: string;
  custo_gas_por_minuto: string;
  custo_transporte_fixo_mensal: string;
  salario_desejado: string;
  dias_trabalhados: string;
  horas_trabalhadas_dia: string;
  valor_hora_mao_obra: string;
  lucro_minimo_percentual: string;
  taxa_cartao_percentual: string;
  margem_perdas_percentual: string;
  markup_padrao_percentual: string;
}

function defaultFormState(): GlobalFormState {
  return {
    fatura_agua: DEFAULT_GLOBAL_CONFIG.fatura_agua.toFixed(2),
    percentual_rateio_agua: String(DEFAULT_GLOBAL_CONFIG.percentual_rateio_agua),
    tarifa_kwh: DEFAULT_GLOBAL_CONFIG.tarifa_kwh.toFixed(2),
    consumo_freezer_kwh: String(DEFAULT_GLOBAL_CONFIG.consumo_freezer_kwh),
    percentual_uso_freezer: String(DEFAULT_GLOBAL_CONFIG.percentual_uso_freezer),
    consumo_liquidificador_kwh: String(
      DEFAULT_GLOBAL_CONFIG.consumo_liquidificador_kwh
    ),
    meta_vendas_mensal: String(DEFAULT_GLOBAL_CONFIG.meta_vendas_mensal),
    valor_botijao_gas: DEFAULT_GLOBAL_CONFIG.valor_botijao_gas.toFixed(2),
    custo_gas_por_lote: DEFAULT_GLOBAL_CONFIG.custo_gas_por_lote.toFixed(2),
    custo_gas_por_minuto: (
      DEFAULT_GLOBAL_CONFIG.custo_gas_por_minuto ?? 0.03
    ).toFixed(4),
    custo_transporte_fixo_mensal: (
      DEFAULT_GLOBAL_CONFIG.custo_transporte_fixo_mensal ?? 0
    ).toFixed(2),
    salario_desejado: DEFAULT_GLOBAL_CONFIG.salario_desejado.toFixed(2),
    dias_trabalhados: String(DEFAULT_GLOBAL_CONFIG.dias_trabalhados),
    horas_trabalhadas_dia: String(DEFAULT_GLOBAL_CONFIG.horas_trabalhadas_dia),
    valor_hora_mao_obra: (
      DEFAULT_GLOBAL_CONFIG.valor_hora_mao_obra ?? 1
    ).toFixed(2),
    lucro_minimo_percentual: String(
      DEFAULT_GLOBAL_CONFIG.lucro_minimo_percentual ?? 20
    ),
    taxa_cartao_percentual: String(
      DEFAULT_GLOBAL_CONFIG.taxa_cartao_percentual ?? 4
    ),
    margem_perdas_percentual: String(
      DEFAULT_GLOBAL_CONFIG.margem_perdas_percentual ?? 5
    ),
    markup_padrao_percentual: String(
      DEFAULT_GLOBAL_CONFIG.markup_padrao_percentual ?? 100
    ),
  };
}

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function GlobalCostsSettings() {
  const [form, setForm] = useState<GlobalFormState>(defaultFormState);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadGlobalConfig() {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('configuracoes_globais')
          .select('*')
          .eq('id', 1)
          .maybeSingle();

        if (error) throw error;

        if (!cancelled && data) {
          const cfg = data as ConfiguracaoGlobal;
          setForm({
            fatura_agua: String(cfg.fatura_agua),
            percentual_rateio_agua: String(cfg.percentual_rateio_agua),
            tarifa_kwh: String(cfg.tarifa_kwh),
            consumo_freezer_kwh: String(cfg.consumo_freezer_kwh),
            percentual_uso_freezer: String(cfg.percentual_uso_freezer),
            consumo_liquidificador_kwh: String(cfg.consumo_liquidificador_kwh),
            meta_vendas_mensal: String(cfg.meta_vendas_mensal),
            valor_botijao_gas: String(cfg.valor_botijao_gas),
            custo_gas_por_lote: String(cfg.custo_gas_por_lote),
            custo_gas_por_minuto: String(cfg.custo_gas_por_minuto ?? 0.03),
            custo_transporte_fixo_mensal: String(
              cfg.custo_transporte_fixo_mensal ?? 0
            ),
            salario_desejado: String(cfg.salario_desejado),
            dias_trabalhados: String(cfg.dias_trabalhados),
            horas_trabalhadas_dia: String(cfg.horas_trabalhadas_dia),
            valor_hora_mao_obra: String(cfg.valor_hora_mao_obra ?? 1),
            lucro_minimo_percentual: String(cfg.lucro_minimo_percentual ?? 20),
            taxa_cartao_percentual: String(cfg.taxa_cartao_percentual ?? 4),
            margem_perdas_percentual: String(cfg.margem_perdas_percentual ?? 5),
            markup_padrao_percentual: String(
              cfg.markup_padrao_percentual ?? 100
            ),
          });
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar ajustes globais: ${err.message}`
                : 'Erro ao carregar ajustes globais.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadGlobalConfig();
    return () => {
      cancelled = true;
    };
  }, []);

  const summary = useMemo(() => {
    return calculateGlobalCosts({
      fatura_agua: parseNum(form.fatura_agua),
      percentual_rateio_agua: parseNum(form.percentual_rateio_agua),
      tarifa_kwh: parseNum(form.tarifa_kwh),
      consumo_freezer_kwh: parseNum(form.consumo_freezer_kwh),
      percentual_uso_freezer: parseNum(form.percentual_uso_freezer),
      consumo_liquidificador_kwh: parseNum(form.consumo_liquidificador_kwh),
      meta_vendas_mensal: Math.round(parseNum(form.meta_vendas_mensal)),
      valor_botijao_gas: parseNum(form.valor_botijao_gas),
      custo_gas_por_lote: parseNum(form.custo_gas_por_lote),
      custo_gas_por_minuto: parseNum(form.custo_gas_por_minuto),
      custo_transporte_fixo_mensal: parseNum(form.custo_transporte_fixo_mensal),
      salario_desejado: parseNum(form.salario_desejado),
      dias_trabalhados: Math.round(parseNum(form.dias_trabalhados)),
      horas_trabalhadas_dia: Math.round(parseNum(form.horas_trabalhadas_dia)),
      valor_hora_mao_obra: parseNum(form.valor_hora_mao_obra),
      lucro_minimo_percentual: parseNum(form.lucro_minimo_percentual),
      taxa_cartao_percentual: parseNum(form.taxa_cartao_percentual),
      margem_perdas_percentual: parseNum(form.margem_perdas_percentual),
      markup_padrao_percentual: parseNum(form.markup_padrao_percentual),
    });
  }, [form]);

  function handleRestorePetrolinaDefaults() {
    setForm(defaultFormState());
    setFeedback({
      type: 'success',
      message:
        'Valores técnicos de Petrolina-PE carregados no formulário. Clique em "Salvar Ajustes Globais" para confirmar.',
    });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const metaVendas = Math.round(parseNum(form.meta_vendas_mensal));
    const dias = Math.round(parseNum(form.dias_trabalhados));
    const horas = Math.round(parseNum(form.horas_trabalhadas_dia));

    if (metaVendas < 1) {
      setFeedback({
        type: 'error',
        message: 'A meta de vendas mensal deve ser maior que zero.',
      });
      return;
    }
    if (dias < 1 || dias > 31) {
      setFeedback({
        type: 'error',
        message: 'Os dias trabalhados devem estar entre 1 e 31.',
      });
      return;
    }
    if (horas < 1 || horas > 24) {
      setFeedback({
        type: 'error',
        message: 'As horas trabalhadas por dia devem estar entre 1 e 24.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        id: 1,
        fatura_agua: Math.max(0, parseNum(form.fatura_agua)),
        percentual_rateio_agua: Math.min(
          100,
          Math.max(0, parseNum(form.percentual_rateio_agua))
        ),
        tarifa_kwh: Math.max(0, parseNum(form.tarifa_kwh)),
        consumo_freezer_kwh: Math.max(0, parseNum(form.consumo_freezer_kwh)),
        percentual_uso_freezer: Math.min(
          100,
          Math.max(0, parseNum(form.percentual_uso_freezer))
        ),
        consumo_liquidificador_kwh: Math.max(
          0,
          parseNum(form.consumo_liquidificador_kwh)
        ),
        meta_vendas_mensal: metaVendas,
        valor_botijao_gas: Math.max(0, parseNum(form.valor_botijao_gas)),
        custo_gas_por_lote: Math.max(0, parseNum(form.custo_gas_por_lote)),
        custo_gas_por_minuto: Math.max(0, parseNum(form.custo_gas_por_minuto)),
        custo_transporte_fixo_mensal: Math.max(
          0,
          parseNum(form.custo_transporte_fixo_mensal)
        ),
        salario_desejado: Math.max(0, parseNum(form.salario_desejado)),
        dias_trabalhados: dias,
        horas_trabalhadas_dia: horas,
        valor_hora_mao_obra: Math.max(0, parseNum(form.valor_hora_mao_obra)),
        lucro_minimo_percentual: Math.min(
          100,
          Math.max(0, parseNum(form.lucro_minimo_percentual))
        ),
        taxa_cartao_percentual: Math.min(
          99,
          Math.max(0, parseNum(form.taxa_cartao_percentual))
        ),
        margem_perdas_percentual: Math.min(
          100,
          Math.max(0, parseNum(form.margem_perdas_percentual))
        ),
        markup_padrao_percentual: Math.max(
          0,
          parseNum(form.markup_padrao_percentual)
        ),
      };

      const { error } = await supabase
        .from('configuracoes_globais')
        .upsert(payload, { onConflict: 'id' });

      if (error) throw error;

      setFeedback({
        type: 'success',
        message:
          'Ajustes Globais salvos com sucesso! Todos os cálculos de Lançar Lote e Receitas já estão usando os novos custos reais.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao salvar ajustes globais.',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <LoadingState message="Carregando ajustes globais..." />;
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* KPIs em Tempo Real */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Custo Fixo Mensal
            </span>
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Calculator className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatCurrency(summary.custoFixoMensalTotal)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Água {formatCurrency(summary.custoAguaMensal)} + Luz{' '}
            {formatCurrency(summary.custoEnergiaMensal)}
            {summary.custoTransporteFixoMensal > 0
              ? ` + Transp. ${formatCurrency(summary.custoTransporteFixoMensal)}`
              : ''}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Rateio Água/Luz (un)
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <Target className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-emerald-700 mt-3">
            {formatUnitCost(summary.custoFixoUnitario)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Baseado na meta de {form.meta_vendas_mensal || '0'} un/mês
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Custo do Gás / Minuto
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Flame className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatUnitCost(summary.custoGasPorMinuto)}
            <span className="text-xs font-semibold text-[#8c766d] ml-1">
              /min
            </span>
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Botijão: {formatCurrency(parseNum(form.valor_botijao_gas))}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Meta Salarial (Mês)
            </span>
            <div className="p-2 rounded-xl bg-brand-soft text-brand">
              <Briefcase className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-brand mt-3">
            {formatCurrency(parseNum(form.salario_desejado))}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Meta financeira • acompanhada no Dashboard
          </p>
        </div>
      </div>

      {/* Formulário dividido em Segurança Financeira + 4 blocos técnicos */}
      <form onSubmit={handleSave} className="space-y-5">
        {/* Bloco Destaque: Parâmetros de Segurança Financeira */}
        <section className="bg-white rounded-2xl border-2 border-brand/25 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#f3ebe2]">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#2b1b17]">
                  Parâmetros do Negócio & Segurança Financeira
                </h2>
                <p className="text-xs text-[#8c766d]">
                  Protegem suas receitas contra prejuízos com taxas de cartão,
                  perdas e margem abaixo do mínimo aceitável.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 font-bold">
                <CreditCard className="w-3.5 h-3.5" />
                Cartão: -{summary.taxaCartaoPercentual}%
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-bold">
                Perdas: +{summary.margemPerdasPercentual}%
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold">
                <Percent className="w-3.5 h-3.5" />
                Mínimo: {summary.lucroMinimoPercentual}%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                Valor da Minha Hora (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.valor_hora_mao_obra}
                onChange={(e) =>
                  setForm({ ...form, valor_hora_mao_obra: e.target.value })
                }
                placeholder="1.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-extrabold"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Aplicado no tempo de preparo
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                Lucro Mínimo Aceitável (%) *
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                required
                value={form.lucro_minimo_percentual}
                onChange={(e) =>
                  setForm({ ...form, lucro_minimo_percentual: e.target.value })
                }
                placeholder="20"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-extrabold text-emerald-700"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Abaixo disso dispara alerta vermelho
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                Taxa da Maquininha (%) *
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="99"
                required
                value={form.taxa_cartao_percentual}
                onChange={(e) =>
                  setForm({ ...form, taxa_cartao_percentual: e.target.value })
                }
                placeholder="4"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-extrabold text-red-700"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Descontada sobre o preço real
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                Margem p/ Perdas (%) *
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                required
                value={form.margem_perdas_percentual}
                onChange={(e) =>
                  setForm({
                    ...form,
                    margem_perdas_percentual: e.target.value,
                  })
                }
                placeholder="5"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-extrabold text-amber-700"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Acréscimo de segurança nos insumos
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                Markup Padrão (%) *
              </label>
              <input
                type="number"
                step="1"
                min="0"
                required
                value={form.markup_padrao_percentual}
                onChange={(e) =>
                  setForm({
                    ...form,
                    markup_padrao_percentual: e.target.value,
                  })
                }
                placeholder="100"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-extrabold"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Base do Preço Sugerido
              </p>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Bloco 1: Água */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#f3ebe2]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-sky-50 text-sky-600">
                  <Droplets className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#2b1b17]">
                    Água (Rateio)
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    Base Petrolina-PE: R$ 114,00 • 10%
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 text-xs font-extrabold">
                {formatCurrency(summary.custoAguaMensal)}/mês
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Fatura de Água (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.fatura_agua}
                  onChange={(e) =>
                    setForm({ ...form, fatura_agua: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Percentual de Rateio (%) *
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  required
                  value={form.percentual_rateio_agua}
                  onChange={(e) =>
                    setForm({ ...form, percentual_rateio_agua: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>
            </div>
          </section>

          {/* Bloco 2: Energia Elétrica */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#f3ebe2]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#2b1b17]">
                    Energia Elétrica
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    {formatNumber(summary.consumoEnergiaTotalKwh, 2)} kWh/mês
                    (Freezer + Liquidificador)
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-xs font-extrabold">
                {formatCurrency(summary.custoEnergiaMensal)}/mês
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Tarifa kWh (R$) *
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  required
                  value={form.tarifa_kwh}
                  onChange={(e) =>
                    setForm({ ...form, tarifa_kwh: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Liquidificador (kWh/mês) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  value={form.consumo_liquidificador_kwh}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      consumo_liquidificador_kwh: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Consumo Freezer (kWh/mês) *
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  value={form.consumo_freezer_kwh}
                  onChange={(e) =>
                    setForm({ ...form, consumo_freezer_kwh: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Uso do Freezer p/ Doces (%) *
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  required
                  value={form.percentual_uso_freezer}
                  onChange={(e) =>
                    setForm({ ...form, percentual_uso_freezer: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>
            </div>
          </section>

          {/* Bloco 3: Gás e Meta Mensal */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-[#f3ebe2]">
              <div className="p-2.5 rounded-xl bg-orange-50 text-orange-600">
                <Flame className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#2b1b17]">
                  Gás & Meta de Vendas Mensal
                </h2>
                <p className="text-xs text-[#8c766d]">
                  Usado no rateio fixo unitário e em receitas que vão ao fogo.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Produção Estimada (Meta Mensal) *
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  required
                  value={form.meta_vendas_mensal}
                  onChange={(e) =>
                    setForm({ ...form, meta_vendas_mensal: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Valor Botijão (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.valor_botijao_gas}
                  onChange={(e) =>
                    setForm({ ...form, valor_botijao_gas: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Custo Gás / Minuto (R$) *
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  required
                  value={form.custo_gas_por_minuto}
                  onChange={(e) =>
                    setForm({ ...form, custo_gas_por_minuto: e.target.value })
                  }
                  placeholder="0.0300"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
                <button
                  type="button"
                  onClick={() => {
                    const botijao = parseNum(form.valor_botijao_gas);
                    const estimado = botijao > 0 ? botijao / 4333 : 0.03;
                    setForm({
                      ...form,
                      custo_gas_por_minuto: estimado.toFixed(4),
                    });
                  }}
                  className="text-[11px] font-bold text-orange-700 hover:underline mt-1 cursor-pointer"
                >
                  Estimar pelo botijão P13 (~
                  {formatUnitCost(
                    parseNum(form.valor_botijao_gas) > 0
                      ? parseNum(form.valor_botijao_gas) / 4333
                      : 0.03
                  )}
                  /min)
                </button>
              </div>
            </div>
          </section>

          {/* Bloco 4: Meta Salarial / Pró-labore */}
          <section className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#f3ebe2]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                  <Briefcase className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#2b1b17]">
                    Meta Salarial (Pró-labore)
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    Tratada como meta financeira no Dashboard (não entra no rateio do Custo Fixo por unidade). Cada receita define sua Mão de Obra fixa (padrão R$ 1,00/un).
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-extrabold">
                Meta: {formatCurrency(parseNum(form.salario_desejado))}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Salário Desejado (Meta Mensal R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.salario_desejado}
                  onChange={(e) =>
                    setForm({ ...form, salario_desejado: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Dias / Mês *
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="31"
                  required
                  value={form.dias_trabalhados}
                  onChange={(e) =>
                    setForm({ ...form, dias_trabalhados: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Horas / Dia *
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="24"
                  required
                  value={form.horas_trabalhadas_dia}
                  onChange={(e) =>
                    setForm({ ...form, horas_trabalhadas_dia: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Barra de ações */}
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleRestorePetrolinaDefaults}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#fcfaf7] hover:bg-[#f5eee6] text-[#54413b] border border-[#e5d9cc] text-xs font-bold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Restaurar Padrão Petrolina-PE</span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/producao"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-brand hover:bg-brand-soft transition-colors"
            >
              <span>Ir para Lançar Lote</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving ? 'Salvando...' : 'Salvar Ajustes Globais'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

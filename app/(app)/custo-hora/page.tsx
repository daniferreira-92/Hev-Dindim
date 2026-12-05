'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Clock,
  Save,
  Wallet,
  CalendarDays,
  Timer,
  Calculator,
  Sparkles,
  RefreshCw,
  ArrowRight,
  Briefcase,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { ConfiguracaoNegocio, CustoFixo } from '@/types/database';
import { formatCurrency, formatNumber, formatUnitCost } from '@/utils/format';
import {
  calculateHourlyRates,
  DEFAULT_BUSINESS_CONFIG,
} from '@/utils/pricing';
import { FeedbackBanner, LoadingState } from '@/components/Feedback';

interface NegocioFormState {
  custos_fixos_mensais: string;
  salario_desejado: string;
  dias_trabalhados_mes: string;
  horas_trabalhadas_dia: string;
}

const initialForm: NegocioFormState = {
  custos_fixos_mensais: String(DEFAULT_BUSINESS_CONFIG.custos_fixos_mensais),
  salario_desejado: String(DEFAULT_BUSINESS_CONFIG.salario_desejado),
  dias_trabalhados_mes: String(DEFAULT_BUSINESS_CONFIG.dias_trabalhados_mes),
  horas_trabalhadas_dia: String(DEFAULT_BUSINESS_CONFIG.horas_trabalhadas_dia),
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function CustoHoraPage() {
  const [form, setForm] = useState<NegocioFormState>(initialForm);
  const [somaCustosFixosCadastrados, setSomaCustosFixosCadastrados] =
    useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchData() {
      try {
        const supabase = createClient();
        const [configRes, fixosRes] = await Promise.all([
          supabase
            .from('configuracoes_negocio')
            .select('*')
            .eq('id', 1)
            .maybeSingle(),
          supabase
            .from('custos_fixos')
            .select('valor_mensal, ativo')
            .eq('ativo', true),
        ]);

        if (configRes.error) throw configRes.error;
        if (fixosRes.error) throw fixosRes.error;

        if (!cancelled) {
          const cfg = configRes.data as ConfiguracaoNegocio | null;
          if (cfg) {
            setForm({
              custos_fixos_mensais: String(cfg.custos_fixos_mensais),
              salario_desejado: String(cfg.salario_desejado),
              dias_trabalhados_mes: String(cfg.dias_trabalhados_mes),
              horas_trabalhadas_dia: String(cfg.horas_trabalhadas_dia),
            });
          }

          const somaFixos = (
            (fixosRes.data as Pick<CustoFixo, 'valor_mensal' | 'ativo'>[]) ?? []
          ).reduce((sum, item) => sum + Number(item.valor_mensal), 0);
          setSomaCustosFixosCadastrados(somaFixos);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar configurações de custo/hora: ${err.message}`
                : 'Erro ao carregar configurações do negócio.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchData();
    return () => {
      cancelled = true;
    };
  }, []);

  const rates = useMemo(() => {
    return calculateHourlyRates({
      custos_fixos_mensais: parseNum(form.custos_fixos_mensais),
      salario_desejado: parseNum(form.salario_desejado),
      dias_trabalhados_mes: Math.round(parseNum(form.dias_trabalhados_mes)),
      horas_trabalhadas_dia: Math.round(parseNum(form.horas_trabalhadas_dia)),
    });
  }, [form]);

  function handleSyncFixedCosts() {
    setForm((prev) => ({
      ...prev,
      custos_fixos_mensais: somaCustosFixosCadastrados.toFixed(2),
    }));
    setFeedback({
      type: 'success',
      message: `Valor atualizado com a soma da aba Custos Fixos (${formatCurrency(
        somaCustosFixosCadastrados
      )}). Clique em "Salvar Parâmetros" para aplicar nas receitas.`,
    });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const custosFixos = parseNum(form.custos_fixos_mensais);
    const salario = parseNum(form.salario_desejado);
    const dias = Math.round(parseNum(form.dias_trabalhados_mes));
    const horas = Math.round(parseNum(form.horas_trabalhadas_dia));

    if (custosFixos < 0) {
      setFeedback({
        type: 'error',
        message: 'Os custos fixos mensais não podem ser negativos.',
      });
      return;
    }
    if (salario < 0) {
      setFeedback({
        type: 'error',
        message: 'O salário desejado (pró-labore) não pode ser negativo.',
      });
      return;
    }
    if (dias < 1 || dias > 31) {
      setFeedback({
        type: 'error',
        message: 'Informe entre 1 e 31 dias trabalhados por mês.',
      });
      return;
    }
    if (horas < 1 || horas > 24) {
      setFeedback({
        type: 'error',
        message: 'Informe entre 1 e 24 horas trabalhadas por dia.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from('configuracoes_negocio').upsert(
        {
          id: 1,
          custos_fixos_mensais: Math.round(custosFixos * 100) / 100,
          salario_desejado: Math.round(salario * 100) / 100,
          dias_trabalhados_mes: dias,
          horas_trabalhadas_dia: horas,
        },
        { onConflict: 'id' }
      );

      if (error) throw error;

      setFeedback({
        type: 'success',
        message:
          'Parâmetros de Custo por Hora salvos! Todas as suas receitas já foram recalculadas automaticamente.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao salvar configurações do negócio.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Custo por Hora & Pró-labore
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Defina seus custos fixos mensais, o salário desejado e sua jornada de
            trabalho para ratear automaticamente o valor da sua hora em cada
            receita.
          </p>
        </div>

        <Link
          href="/receitas"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-sm font-bold transition-colors self-start sm:self-auto"
        >
          <span>Ver nas Receitas</span>
          <ArrowRight className="w-4 h-4 text-brand" />
        </Link>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {loading ? (
        <LoadingState message="Carregando parâmetros de custo por hora..." />
      ) : (
        <>
          {/* Cards de Resultado em Tempo Real */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Custo Fixo / Hora
                </span>
                <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
                  <Wallet className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
                {formatCurrency(rates.custoFixoHora)}
                <span className="text-xs font-semibold text-[#8c766d] ml-1">
                  / hora
                </span>
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                {formatUnitCost(rates.custoFixoMinuto)} por minuto
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Mão de Obra / Hora
                </span>
                <div className="p-2 rounded-xl bg-brand-soft text-brand">
                  <Briefcase className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-brand mt-3">
                {formatCurrency(rates.custoMaoObraHora)}
                <span className="text-xs font-semibold text-[#8c766d] ml-1">
                  / hora
                </span>
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                {formatCurrency(rates.salarioDia)}/dia •{' '}
                {formatUnitCost(rates.custoMaoObraMinuto)}/min
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Custo Total / Hora
                </span>
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                  <Calculator className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-emerald-700 mt-3">
                {formatCurrency(rates.custoTotalHora)}
                <span className="text-xs font-semibold text-[#8c766d] ml-1">
                  / hora
                </span>
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                Fixo + Pró-labore somados
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Horas Trabalhadas / Mês
                </span>
                <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                  <Clock className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
                {formatNumber(rates.totalHorasMes, 0)} h
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                {form.dias_trabalhados_mes || '0'} dias ×{' '}
                {form.horas_trabalhadas_dia || '0'}h por dia
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Formulário Principal */}
            <form
              onSubmit={handleSave}
              className="lg:col-span-2 bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-6"
            >
              <div className="flex items-center gap-3 pb-4 border-b border-[#f3ebe2]">
                <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                  <Timer className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#2b1b17]">
                    Parâmetros Financeiros e de Jornada
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    Os valores de Custo por Hora acima atualizam em tempo real
                    enquanto você digita.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Custos Fixos Mensais */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="custos-fixos-mensais"
                      className="block text-sm font-semibold text-[#2b1b17]"
                    >
                      Custos Fixos Mensais (R$) *
                    </label>
                  </div>
                  <input
                    id="custos-fixos-mensais"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.custos_fixos_mensais}
                    onChange={(e) =>
                      setForm({ ...form, custos_fixos_mensais: e.target.value })
                    }
                    placeholder="Ex: 217.50"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                  />
                  {somaCustosFixosCadastrados > 0 && (
                    <button
                      type="button"
                      onClick={handleSyncFixedCosts}
                      className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-brand hover:underline cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        Puxar soma da aba Custos Fixos (
                        {formatCurrency(somaCustosFixosCadastrados)})
                      </span>
                    </button>
                  )}
                </div>

                {/* Salário Desejado */}
                <div>
                  <label
                    htmlFor="salario-desejado"
                    className="block text-sm font-semibold text-[#2b1b17] mb-1.5"
                  >
                    Salário Desejado / Pró-labore (R$) *
                  </label>
                  <input
                    id="salario-desejado"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.salario_desejado}
                    onChange={(e) =>
                      setForm({ ...form, salario_desejado: e.target.value })
                    }
                    placeholder="Ex: 1200.00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                  />
                  <p className="text-xs text-[#8c766d] mt-1.5">
                    Quanto você deseja tirar por mês pelo seu trabalho na
                    produção.
                  </p>
                </div>

                {/* Dias Trabalhados no Mês */}
                <div>
                  <label
                    htmlFor="dias-mes"
                    className="block text-sm font-semibold text-[#2b1b17] mb-1.5"
                  >
                    Dias Trabalhados por Mês *
                  </label>
                  <div className="relative">
                    <CalendarDays className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="dias-mes"
                      type="number"
                      step="1"
                      min="1"
                      max="31"
                      required
                      value={form.dias_trabalhados_mes}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          dias_trabalhados_mes: e.target.value,
                        })
                      }
                      placeholder="Ex: 20"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                    />
                  </div>
                </div>

                {/* Horas Trabalhadas por Dia */}
                <div>
                  <label
                    htmlFor="horas-dia"
                    className="block text-sm font-semibold text-[#2b1b17] mb-1.5"
                  >
                    Horas Trabalhadas por Dia *
                  </label>
                  <div className="relative">
                    <Clock className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="horas-dia"
                      type="number"
                      step="1"
                      min="1"
                      max="24"
                      required
                      value={form.horas_trabalhadas_dia}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          horas_trabalhadas_dia: e.target.value,
                        })
                      }
                      placeholder="Ex: 4"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#f3ebe2]">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {saving ? 'Salvando...' : 'Salvar Parâmetros'}
                  </span>
                </button>
              </div>
            </form>

            {/* Painel Explicativo / Exemplo Prático */}
            <aside className="brand-hero-gradient rounded-2xl p-6 text-white shadow-md space-y-4">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-bold text-white/95">
                <Sparkles className="w-3.5 h-3.5" />
                Como isso entra no seu preço
              </div>

              <h3 className="text-lg font-extrabold leading-snug">
                Exemplo prático em uma receita
              </h3>

              <p className="text-xs text-white/85 leading-relaxed">
                Com os valores atuais, cada <strong>1 hora</strong> de produção
                custa{' '}
                <strong>{formatCurrency(rates.custoTotalHora)}</strong> (
                {formatCurrency(rates.custoFixoHora)} de custos fixos +{' '}
                {formatCurrency(rates.custoMaoObraHora)} de mão de obra).
              </p>

              <div className="p-4 rounded-xl bg-white/10 border border-white/15 space-y-2.5 text-xs">
                <p className="font-bold text-amber-300 uppercase tracking-wider text-[11px]">
                  Receita de 1 hora (rende 12 un):
                </p>
                <div className="flex justify-between">
                  <span className="text-white/80">Custo Fixo / unidade</span>
                  <span className="font-bold">
                    {formatCurrency(rates.custoFixoHora / 12)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/80">Mão de Obra / unidade</span>
                  <span className="font-bold">
                    {formatCurrency(rates.custoMaoObraHora / 12)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-white/15 text-sm">
                  <span className="font-bold text-white">
                    Rateio total / unidade
                  </span>
                  <span className="font-extrabold text-emerald-300">
                    {formatCurrency(rates.custoTotalHora / 12)}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-white/75 leading-relaxed">
                Esse valor é somado automaticamente ao custo dos insumos na aba{' '}
                <strong>Receitas</strong>, garantindo que você pague suas contas
                e seu salário antes de calcular o lucro líquido da empresa.
              </p>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

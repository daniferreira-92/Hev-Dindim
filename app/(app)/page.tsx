'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  TrendingUp,
  CircleDollarSign,
  Factory,
  Receipt,
  Package,
  BookOpenCheck,
  Wallet,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  Trophy,
  Snowflake,
  Store,
  ShoppingBag,
  Recycle,
  Target,
  Briefcase,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  CustoFixo,
  EstoqueCasaRow,
  EstoqueComercioRow,
  Financeiro,
  Insumo,
  Producao,
  ReceitaComCusto,
  Venda,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatMonthLabel,
  formatNumber,
  formatPercent,
  getTodayISO,
} from '@/utils/format';
import {
  buildBestClientsRanking,
  sumHomeUnits,
  sumShopsUnits,
} from '@/utils/distribution';
import { getStockStatus } from '@/utils/pricing';
import { FeedbackBanner, LoadingState } from '@/components/Feedback';
import { useBranding } from '@/components/BrandingProvider';

type PeriodFilter = '30d' | '90d' | 'mes' | 'todos';

const PIE_COLORS = ['#059669', '#dc2626'];

export default function DashboardPage() {
  const { branding } = useBranding();
  const [period, setPeriod] = useState<PeriodFilter>('todos');
  const [rankingSource, setRankingSource] = useState<'produzidos' | 'vendidos'>(
    'produzidos'
  );
  const [salarySource, setSalarySource] = useState<'producao' | 'vendas'>(
    'producao'
  );
  const [salaryGoalConfig, setSalaryGoalConfig] = useState<{
    salario_desejado: number;
    meta_vendas_mensal: number;
  }>({ salario_desejado: 1200, meta_vendas_mensal: 300 });
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [producoes, setProducoes] = useState<Producao[]>([]);
  const [vendas, setVendas] = useState<Venda[]>([]);
  const [estoqueCasa, setEstoqueCasa] = useState<EstoqueCasaRow[]>([]);
  const [estoqueComercios, setEstoqueComercios] = useState<
    EstoqueComercioRow[]
  >([]);
  const [currentMonthPrefix, setCurrentMonthPrefix] = useState<string>('');
  const [custosFixos, setCustosFixos] = useState<CustoFixo[]>([]);
  const [financeiro, setFinanceiro] = useState<Financeiro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchDashboard() {
      try {
        const supabase = createClient();
        const [
          insRes,
          recRes,
          prodRes,
          fixRes,
          finRes,
          vendRes,
          casaRes,
          comRes,
          cfgRes,
        ] = await Promise.all([
          supabase.from('insumos').select('*'),
          supabase.from('vw_receitas_custos').select('*'),
          supabase
            .from('producao')
            .select('*, receitas(id, nome, tipo, unidade_rendimento)')
            .order('data_producao', { ascending: false }),
          supabase.from('custos_fixos').select('*'),
          supabase
            .from('financeiro')
            .select('*')
            .order('data_lancamento', { ascending: false }),
          supabase
            .from('vendas')
            .select(
              'id, data_venda, local_id, cliente, receita_id, quantidade_vendida, total_unidades, valor_total, custo_total, lucro_estimado, locais_estoque(id, nome), receitas(id, nome), venda_itens(receita_id, quantidade, receitas(id, nome))'
            )
            .order('data_venda', { ascending: false }),
          supabase.from('vw_estoque_casa').select('*'),
          supabase.from('vw_estoque_comercios').select('*'),
          supabase
            .from('configuracoes_globais')
            .select('salario_desejado, meta_vendas_mensal')
            .eq('id', 1)
            .maybeSingle(),
        ]);

        if (insRes.error) throw insRes.error;
        if (recRes.error) throw recRes.error;
        if (prodRes.error) throw prodRes.error;
        if (fixRes.error) throw fixRes.error;
        if (finRes.error) throw finRes.error;

        if (!cancelled) {
          setCurrentMonthPrefix(getTodayISO().slice(0, 7));
          setInsumos((insRes.data as Insumo[]) ?? []);
          setReceitas((recRes.data as ReceitaComCusto[]) ?? []);
          setProducoes((prodRes.data as Producao[]) ?? []);
          setCustosFixos((fixRes.data as CustoFixo[]) ?? []);
          setFinanceiro((finRes.data as Financeiro[]) ?? []);
          if (!vendRes.error) {
            setVendas((vendRes.data as unknown as Venda[]) ?? []);
          }
          if (!casaRes.error) {
            setEstoqueCasa((casaRes.data as EstoqueCasaRow[]) ?? []);
          }
          if (!comRes.error) {
            setEstoqueComercios((comRes.data as EstoqueComercioRow[]) ?? []);
          }
          if (!cfgRes.error && cfgRes.data) {
            setSalaryGoalConfig({
              salario_desejado: Number(cfgRes.data.salario_desejado ?? 1200),
              meta_vendas_mensal: Number(cfgRes.data.meta_vendas_mensal ?? 300),
            });
          }
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? `Não foi possível carregar o painel: ${err.message}`
              : 'Erro ao carregar dados do painel.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchDashboard();
    return () => {
      cancelled = true;
    };
  }, []);

  const cutoffDate = useMemo(() => {
    if (period === 'todos') return null;
    const now = new Date();
    if (period === 'mes') {
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-01`;
    }
    const days = period === '30d' ? 30 : 90;
    const past = new Date(now);
    past.setDate(now.getDate() - days);
    return `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(past.getDate()).padStart(2, '0')}`;
  }, [period]);

  const producoesFiltradas = useMemo(() => {
    return producoes.filter((p) => {
      if (p.status === 'cancelado') return false;
      if (!cutoffDate) return true;
      return p.data_producao >= cutoffDate;
    });
  }, [producoes, cutoffDate]);

  const financeiroFiltrado = useMemo(() => {
    return financeiro.filter((f) => {
      if (f.status === 'cancelado') return false;
      if (!cutoffDate) return true;
      return f.data_lancamento >= cutoffDate;
    });
  }, [financeiro, cutoffDate]);

  const kpis = useMemo(() => {
    const faturamentoLotes = producoesFiltradas.reduce(
      (sum, p) => sum + Number(p.faturamento),
      0
    );
    const lucroLotes = producoesFiltradas.reduce(
      (sum, p) => sum + Number(p.lucro),
      0
    );
    const unidadesProduzidas = producoesFiltradas.reduce(
      (sum, p) => sum + Number(p.quantidade_real),
      0
    );
    const margemMediaLotes =
      faturamentoLotes > 0 ? (lucroLotes / faturamentoLotes) * 100 : 0;

    const custosFixosMensais = custosFixos
      .filter((c) => c.ativo)
      .reduce((sum, c) => sum + Number(c.valor_mensal), 0);

    const entradasCaixa = financeiroFiltrado
      .filter((f) => f.tipo === 'receita')
      .reduce((sum, f) => sum + Number(f.valor), 0);

    const saidasCaixa = financeiroFiltrado
      .filter((f) => f.tipo === 'despesa')
      .reduce((sum, f) => sum + Number(f.valor), 0);

    return {
      faturamentoLotes,
      lucroLotes,
      unidadesProduzidas,
      margemMediaLotes,
      custosFixosMensais,
      entradasCaixa,
      saidasCaixa,
      saldoCaixa: entradasCaixa - saidasCaixa,
    };
  }, [producoesFiltradas, custosFixos, financeiroFiltrado]);

  // Gráfico 1: Faturamento vs Lucro (por mês, ou por lote se tudo no mesmo mês)
  const revenueChartData = useMemo(() => {
    if (producoesFiltradas.length === 0) return [];
    const distinctMonths = new Set(
      producoesFiltradas.map((p) => p.data_producao.slice(0, 7))
    );

    if (distinctMonths.size <= 1) {
      return [...producoesFiltradas]
        .reverse()
        .slice(-8)
        .map((p) => ({
          label: p.lote.replace(/^LOTE-/i, ''),
          Faturamento: Number(p.faturamento),
          Lucro: Number(p.lucro),
        }));
    }

    const byMonth = new Map<string, { Faturamento: number; Lucro: number }>();
    for (const p of producoesFiltradas) {
      const key = p.data_producao.slice(0, 7);
      const curr = byMonth.get(key) ?? { Faturamento: 0, Lucro: 0 };
      curr.Faturamento += Number(p.faturamento);
      curr.Lucro += Number(p.lucro);
      byMonth.set(key, curr);
    }

    return Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, vals]) => ({
        label: formatMonthLabel(monthKey),
        Faturamento: Number(vals.Faturamento.toFixed(2)),
        Lucro: Number(vals.Lucro.toFixed(2)),
      }));
  }, [producoesFiltradas]);

  // Gráfico 2: Receitas mais rentáveis (por lucro acumulado nos lotes ou preço sugerido)
  const topRecipesData = useMemo(() => {
    if (producoesFiltradas.length > 0) {
      const byRecipe = new Map<string, { nome: string; Lucro: number }>();
      for (const p of producoesFiltradas) {
        const nome = p.receitas?.nome ?? 'Receita';
        const curr = byRecipe.get(p.receita_id) ?? { nome, Lucro: 0 };
        curr.Lucro += Number(p.lucro);
        byRecipe.set(p.receita_id, curr);
      }
      return Array.from(byRecipe.values())
        .sort((a, b) => b.Lucro - a.Lucro)
        .slice(0, 5)
        .map((r) => ({
          nome: r.nome.length > 18 ? `${r.nome.slice(0, 18)}…` : r.nome,
          Lucro: Number(r.Lucro.toFixed(2)),
        }));
    }

    return [...receitas]
      .sort(
        (a, b) =>
          Number(b.preco_sugerido_venda) -
          Number(b.custo_unitario) -
          (Number(a.preco_sugerido_venda) - Number(a.custo_unitario))
      )
      .slice(0, 5)
      .map((r) => ({
        nome: r.nome.length > 18 ? `${r.nome.slice(0, 18)}…` : r.nome,
        Lucro: Number(
          (Number(r.preco_sugerido_venda) - Number(r.custo_unitario)).toFixed(2)
        ),
      }));
  }, [producoesFiltradas, receitas]);

  // Novo Relatório: Ranking de Sabores Mais Produzidos / Mais Vendidos (Top 5)
  const flavorRanking = useMemo(() => {
    const totals = new Map<string, { nome: string; quantidade: number }>();

    if (rankingSource === 'vendidos') {
      for (const v of vendas) {
        if (cutoffDate && v.data_venda < cutoffDate) continue;
        if (v.receita_id && v.quantidade_vendida) {
          const nome = v.receitas?.nome ?? 'Sabor';
          const curr = totals.get(v.receita_id) ?? { nome, quantidade: 0 };
          curr.quantidade += Number(v.quantidade_vendida);
          totals.set(v.receita_id, curr);
        }
        for (const it of v.venda_itens ?? []) {
          const nome = it.receitas?.nome ?? 'Sabor';
          const curr = totals.get(it.receita_id) ?? { nome, quantidade: 0 };
          curr.quantidade += Number(it.quantidade);
          totals.set(it.receita_id, curr);
        }
      }
    } else {
      for (const p of producoesFiltradas) {
        const nome = p.receitas?.nome ?? 'Sabor';
        const curr = totals.get(p.receita_id) ?? { nome, quantidade: 0 };
        curr.quantidade += Number(p.quantidade_real);
        totals.set(p.receita_id, curr);
      }
    }

    const sorted = Array.from(totals.values()).sort(
      (a, b) => b.quantidade - a.quantidade
    );
    const totalGeral = sorted.reduce((s, x) => s + x.quantidade, 0);

    return {
      totalGeral,
      top5: sorted.slice(0, 5).map((item, idx) => ({
        rank: idx + 1,
        nomeCompleto: item.nome,
        nome: item.nome.length > 20 ? `${item.nome.slice(0, 20)}…` : item.nome,
        Unidades: Number(item.quantidade.toFixed(2)),
        sharePct: totalGeral > 0 ? (item.quantidade / totalGeral) * 100 : 0,
      })),
    };
  }, [rankingSource, vendas, producoesFiltradas, cutoffDate]);

  // Gráfico 3: Entradas vs Saídas (Financeiro)
  const cashflowPieData = useMemo(() => {
    if (kpis.entradasCaixa === 0 && kpis.saidasCaixa === 0) return [];
    return [
      { name: 'Entradas', value: Number(kpis.entradasCaixa.toFixed(2)) },
      { name: 'Saídas', value: Number(kpis.saidasCaixa.toFixed(2)) },
    ];
  }, [kpis.entradasCaixa, kpis.saidasCaixa]);

  const lowStockInsumos = useMemo(
    () =>
      insumos.filter(
        (i) =>
          getStockStatus({
            estoque_atual: Number(i.estoque_atual),
            conteudo_embalagem: Number(i.conteudo_embalagem),
            estoque_minimo: Number(i.estoque_minimo),
          }).status !== 'saudavel'
      ),
    [insumos]
  );

  // KPIs da Esteira de Distribuição e Vendas do Mês (FASE 4)
  const distributionKpis = useMemo(() => {
    const totalDindinsCasa = sumHomeUnits(estoqueCasa);
    const totalDindinsComercios = sumShopsUnits(estoqueComercios);
    const comerciosAtivosComEstoque = new Set(
      estoqueComercios
        .filter((c) => Number(c.estoque_comercio) > 0)
        .map((c) => c.local_id)
    ).size;

    const vendasFiltradas = vendas.filter((v) => {
      if (!cutoffDate) return true;
      return v.data_venda >= cutoffDate;
    });

    const vendasMes = currentMonthPrefix
      ? vendas.filter((v) => v.data_venda.startsWith(currentMonthPrefix))
      : vendas;

    const faturamentoVendasMes = vendasMes.reduce(
      (sum, v) => sum + Number(v.valor_total ?? 0),
      0
    );
    const lucroVendasMes = vendasMes.reduce(
      (sum, v) => sum + Number(v.lucro_estimado ?? 0),
      0
    );
    const unidadesVendidasMes = vendasMes.reduce(
      (sum, v) => sum + Number(v.quantidade_vendida ?? v.total_unidades ?? 0),
      0
    );
    const margemVendasMes =
      faturamentoVendasMes > 0
        ? (lucroVendasMes / faturamentoVendasMes) * 100
        : 0;

    const faturamentoVendasPeriodo = vendasFiltradas.reduce(
      (sum, v) => sum + Number(v.valor_total ?? 0),
      0
    );
    const lucroVendasPeriodo = vendasFiltradas.reduce(
      (sum, v) => sum + Number(v.lucro_estimado ?? 0),
      0
    );

    const melhoresClientes = buildBestClientsRanking(vendasFiltradas).slice(
      0,
      5
    );

    const lotesSobrasMes = producoes.filter(
      (p) =>
        p.status !== 'cancelado' &&
        Boolean(p.usou_estoque_previo) &&
        (!currentMonthPrefix || p.data_producao.startsWith(currentMonthPrefix))
    );
    const economiaSobrasMes = lotesSobrasMes.reduce(
      (sum, p) => sum + Number(p.economia_sobras ?? 0),
      0
    );
    const unidadesSobrasMes = lotesSobrasMes.reduce(
      (sum, p) => sum + Number(p.quantidade_real ?? 0),
      0
    );
    const economiaSobrasTotal = producoes
      .filter((p) => p.status !== 'cancelado' && Boolean(p.usou_estoque_previo))
      .reduce((sum, p) => sum + Number(p.economia_sobras ?? 0), 0);

    return {
      totalDindinsCasa,
      totalDindinsComercios,
      comerciosAtivosComEstoque,
      faturamentoVendasMes,
      lucroVendasMes,
      unidadesVendidasMes,
      margemVendasMes,
      faturamentoVendasPeriodo,
      lucroVendasPeriodo,
      melhoresClientes,
      economiaSobrasMes,
      unidadesSobrasMes,
      lotesSobrasMesCount: lotesSobrasMes.length,
      economiaSobrasTotal,
    };
  }, [
    estoqueCasa,
    estoqueComercios,
    vendas,
    producoes,
    cutoffDate,
    currentMonthPrefix,
  ]);

  // Progresso da Meta Salarial (Mão de Obra acumulada no mês atual)
  const salaryGoalMetrics = useMemo(() => {
    const metaSalarial = Math.max(0, Number(salaryGoalConfig.salario_desejado || 1200));
    const metaUnidades = Math.max(1, Number(salaryGoalConfig.meta_vendas_mensal || 300));

    const recipeById = new Map<string, ReceitaComCusto>();
    for (const r of receitas) {
      recipeById.set(r.id, r);
    }

    const resolveRecipeLaborUnit = (receitaId?: string | null) => {
      if (!receitaId) return 1.0;
      const r = recipeById.get(receitaId);
      if (!r) return 1.0;
      if (r.tipo === 'sub_receita') return 0;
      const manual = Number(r.custo_mao_obra_unidade_manual ?? r.custo_mao_obra_unidade ?? 0);
      return manual > 0 ? manual : 1.0;
    };

    let acumuladoProducao = 0;
    let unidadesProducao = 0;
    for (const p of producoes) {
      if (p.status === 'cancelado') continue;
      if (currentMonthPrefix && !p.data_producao.startsWith(currentMonthPrefix)) {
        continue;
      }
      const r = recipeById.get(p.receita_id);
      const isSubReceita =
        p.receitas?.tipo === 'sub_receita' || r?.tipo === 'sub_receita';
      if (isSubReceita) continue;

      const qty = Math.max(0, Number(p.quantidade_real ?? 0));
      const loteLabor = Number(p.custo_mao_obra_unitario_lote ?? 0);
      const unitLabor =
        loteLabor > 0 ? loteLabor : resolveRecipeLaborUnit(p.receita_id);

      acumuladoProducao += qty * unitLabor;
      unidadesProducao += qty;
    }

    let acumuladoVendas = 0;
    let unidadesVendas = 0;
    for (const v of vendas) {
      if (currentMonthPrefix && !v.data_venda.startsWith(currentMonthPrefix)) {
        continue;
      }
      if (v.venda_itens && v.venda_itens.length > 0) {
        for (const item of v.venda_itens) {
          const qty = Math.max(0, Number(item.quantidade ?? 0));
          acumuladoVendas += qty * resolveRecipeLaborUnit(item.receita_id);
          unidadesVendas += qty;
        }
      } else {
        const qty = Math.max(
          0,
          Number(v.quantidade_vendida ?? v.total_unidades ?? 0)
        );
        acumuladoVendas += qty * resolveRecipeLaborUnit(v.receita_id);
        unidadesVendas += qty;
      }
    }

    const acumulado =
      salarySource === 'producao' ? acumuladoProducao : acumuladoVendas;
    const unidades =
      salarySource === 'producao' ? unidadesProducao : unidadesVendas;
    const faltante = Math.max(0, metaSalarial - acumulado);
    const excedente = Math.max(0, acumulado - metaSalarial);
    const percentual = metaSalarial > 0 ? (acumulado / metaSalarial) * 100 : 0;
    const percentualBarra = Math.min(100, Math.max(0, percentual));
    const metaAtingida = metaSalarial > 0 && acumulado >= metaSalarial;

    return {
      metaSalarial,
      metaUnidades,
      acumulado,
      unidades,
      acumuladoProducao,
      unidadesProducao,
      acumuladoVendas,
      unidadesVendas,
      faltante,
      excedente,
      percentual,
      percentualBarra,
      metaAtingida,
    };
  }, [
    salaryGoalConfig,
    receitas,
    producoes,
    vendas,
    currentMonthPrefix,
    salarySource,
  ]);

  const showOnboarding =
    insumos.length === 0 || receitas.length === 0 || producoes.length === 0;

  return (
    <div className="space-y-6">
      {/* Header + Filtro de Período */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Relatório Geral • {branding.nome_site}
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Visão completa da sua produção, margens de lucro e fluxo de caixa.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-2xl bg-white border border-[#eae0d5] shadow-xs self-start sm:self-auto">
          {(
            [
              { id: 'mes', label: 'Este mês' },
              { id: '30d', label: '30 dias' },
              { id: '90d', label: '90 dias' },
              { id: 'todos', label: 'Tudo' },
            ] as { id: PeriodFilter; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                period === opt.id
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-[#6e5a53] hover:text-[#2b1b17]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <FeedbackBanner
          type="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      {loading ? (
        <LoadingState message="Preparando seu painel financeiro..." />
      ) : (
        <>
          {/* Guia de Primeiros Passos (aparece até o dono completar o primeiro ciclo) */}
          {showOnboarding && (
            <div className="brand-hero-gradient rounded-3xl p-6 text-white shadow-lg">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/80 mb-2">
                <Sparkles className="w-4 h-4" />
                Primeiros passos no {branding.nome_site}
              </div>
              <h2 className="text-xl font-extrabold">
                Configure seu negócio em 3 passos simples
              </h2>
              <p className="text-sm text-rose-100/85 mt-1">
                Siga a ordem abaixo para substituir sua planilha de Excel com
                cálculos automáticos:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-5">
                {[
                  {
                    step: 1,
                    done: insumos.length > 0,
                    title: 'Cadastrar Insumos',
                    desc: 'Informe preço e peso das embalagens.',
                    href: '/insumos',
                    icon: Package,
                  },
                  {
                    step: 2,
                    done: receitas.length > 0,
                    title: 'Criar Receitas',
                    desc: 'Monte a ficha técnica e veja o preço ideal.',
                    href: '/receitas',
                    icon: BookOpenCheck,
                  },
                  {
                    step: 3,
                    done: producoes.length > 0,
                    title: 'Registrar 1º Lote',
                    desc: 'Acompanhe faturamento e lucro real.',
                    href: '/producao',
                    icon: Factory,
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.step}
                      href={item.href}
                      className={`p-4 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                        item.done
                          ? 'bg-white/15 border-emerald-300/40'
                          : 'bg-white/10 hover:bg-white/15 border-white/15'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`p-2 rounded-xl shrink-0 ${
                            item.done
                              ? 'bg-emerald-500/25 text-emerald-200'
                              : 'bg-white/15 text-white'
                          }`}
                        >
                          {item.done ? (
                            <CheckCircle2 className="w-5 h-5" />
                          ) : (
                            <Icon className="w-5 h-5" />
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-bold">
                            {item.step}. {item.title}
                          </p>
                          <p className="text-xs text-rose-100/80 mt-0.5">
                            {item.done ? 'Concluído!' : item.desc}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-rose-200 shrink-0 mt-1" />
                    </Link>
                  );
                })}
              </div>
            </div>
          )}

          {/* KPIs da Esteira de Distribuição & Vendas do Mês (FASE 4) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Link
              href="/freezer"
              className="bg-white rounded-2xl border border-[#eae0d5] hover:border-sky-300 p-5 shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Dindins na Minha Casa
                </span>
                <div className="p-2 rounded-xl bg-sky-50 text-sky-600 group-hover:scale-105 transition-transform">
                  <Snowflake className="w-5 h-5" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-[#2b1b17] mt-2.5">
                {formatNumber(distributionKpis.totalDindinsCasa)} un
              </p>
              <p className="text-xs text-sky-700 font-semibold mt-1 inline-flex items-center gap-1">
                <span>Abrir Meu Freezer</span>
                <ArrowRight className="w-3 h-3" />
              </p>
            </Link>

            <Link
              href="/comercios"
              className="bg-white rounded-2xl border border-[#eae0d5] hover:border-brand/40 p-5 shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Dindins nos Comércios
                </span>
                <div className="p-2 rounded-xl bg-brand-soft text-brand group-hover:scale-105 transition-transform">
                  <Store className="w-5 h-5" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-[#2b1b17] mt-2.5">
                {formatNumber(distributionKpis.totalDindinsComercios)} un
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                Em {distributionKpis.comerciosAtivosComEstoque} comércio(s)
                parceiro(s)
              </p>
            </Link>

            <Link
              href="/vendas"
              className="bg-white rounded-2xl border border-[#eae0d5] hover:border-blue-300 p-5 shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Faturamento Bruto (Mês)
                </span>
                <div className="p-2 rounded-xl bg-blue-50 text-blue-600 group-hover:scale-105 transition-transform">
                  <ShoppingBag className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
                {formatCurrency(distributionKpis.faturamentoVendasMes)}
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                {formatNumber(distributionKpis.unidadesVendidasMes)} un vendidas
                no mês
              </p>
            </Link>

            <Link
              href="/vendas"
              className="bg-white rounded-2xl border border-[#eae0d5] hover:border-emerald-300 p-5 shadow-xs transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Lucro Líquido Real (Mês)
                </span>
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 group-hover:scale-105 transition-transform">
                  <TrendingUp className="w-5 h-5" />
                </div>
              </div>
              <p
                className={`text-2xl font-extrabold mt-3 ${
                  distributionKpis.lucroVendasMes >= 0
                    ? 'text-emerald-600'
                    : 'text-red-600'
                }`}
              >
                {formatCurrency(distributionKpis.lucroVendasMes)}
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                Margem real nas vendas:{' '}
                <strong className="text-emerald-700">
                  {formatPercent(distributionKpis.margemVendasMes)}
                </strong>
              </p>
            </Link>
          </div>

          {/* Novo Relatório: Progresso da Meta Salarial */}
          <section className="bg-white rounded-3xl border border-[#eae0d5] p-6 shadow-xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Target className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-[#2b1b17]">
                      Progresso da Meta Salarial
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold">
                      {currentMonthPrefix
                        ? formatMonthLabel(currentMonthPrefix)
                        : 'Mês Atual'}
                    </span>
                  </div>
                  <p className="text-xs text-[#6e5a53] mt-0.5">
                    Soma da mão de obra fixa (ex: R$ 1,00/un) das unidades{' '}
                    {salarySource === 'producao'
                      ? 'efetivamente produzidas'
                      : 'efetivamente vendidas'}{' '}
                    neste mês.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex p-1 rounded-xl bg-[#faf6f1] border border-[#eae0d5]">
                  <button
                    type="button"
                    onClick={() => setSalarySource('producao')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      salarySource === 'producao'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-[#6e5a53] hover:text-[#2b1b17]'
                    }`}
                  >
                    Produção ({formatNumber(salaryGoalMetrics.unidadesProducao)} un)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalarySource('vendas')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      salarySource === 'vendas'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-[#6e5a53] hover:text-[#2b1b17]'
                    }`}
                  >
                    Vendas ({formatNumber(salaryGoalMetrics.unidadesVendas)} un)
                  </button>
                </div>

                <Link
                  href="/custos-fixos"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#faf6f1] hover:bg-[#f2e8dc] text-[#2b1b17] border border-[#eae0d5] text-xs font-bold transition-colors"
                >
                  <Briefcase className="w-3.5 h-3.5 text-brand" />
                  <span>Ajustar Meta</span>
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-[#fcfaf7] border border-[#eae0d5] p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  Meta Salarial Mensal
                </p>
                <p className="text-2xl font-extrabold text-[#2b1b17] mt-1.5">
                  {formatCurrency(salaryGoalMetrics.metaSalarial)}
                </p>
                <p className="text-[11px] text-[#8c766d] mt-1">
                  Produção estimada: {formatNumber(salaryGoalMetrics.metaUnidades)} un/mês
                </p>
              </div>

              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Mão de Obra Acumulada no Mês
                </p>
                <p className="text-2xl font-extrabold text-emerald-700 mt-1.5">
                  {formatCurrency(salaryGoalMetrics.acumulado)}
                </p>
                <p className="text-[11px] text-emerald-800/80 font-medium mt-1">
                  {formatNumber(salaryGoalMetrics.unidades)} un{' '}
                  {salarySource === 'producao' ? 'produzidas' : 'vendidas'} no mês
                </p>
              </div>

              <div
                className={`rounded-2xl border p-4 ${
                  salaryGoalMetrics.metaAtingida
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-amber-50/70 border-amber-200'
                }`}
              >
                <p
                  className={`text-[11px] font-bold uppercase tracking-wider ${
                    salaryGoalMetrics.metaAtingida
                      ? 'text-emerald-100'
                      : 'text-amber-800'
                  }`}
                >
                  {salaryGoalMetrics.metaAtingida
                    ? 'Meta Salarial Batida!'
                    : 'Falta para Bater a Meta'}
                </p>
                <p
                  className={`text-2xl font-extrabold mt-1.5 ${
                    salaryGoalMetrics.metaAtingida
                      ? 'text-white'
                      : 'text-amber-800'
                  }`}
                >
                  {salaryGoalMetrics.metaAtingida
                    ? `+${formatCurrency(salaryGoalMetrics.excedente)}`
                    : formatCurrency(salaryGoalMetrics.faltante)}
                </p>
                <p
                  className={`text-[11px] font-medium mt-1 ${
                    salaryGoalMetrics.metaAtingida
                      ? 'text-emerald-100'
                      : 'text-amber-900/75'
                  }`}
                >
                  {salaryGoalMetrics.metaAtingida
                    ? 'Acima do seu salário mensal estipulado'
                    : `Restam ~${formatNumber(
                        Math.ceil(salaryGoalMetrics.faltante),
                        0
                      )} un (a R$ 1,00/un)`}
                </p>
              </div>
            </div>

            {/* Barra de Progresso Visual (Verde) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-emerald-700">
                  {formatPercent(salaryGoalMetrics.percentual)} da meta salarial alcançada
                </span>
                <span className="font-semibold text-[#6e5a53]">
                  {formatCurrency(salaryGoalMetrics.acumulado)} de{' '}
                  {formatCurrency(salaryGoalMetrics.metaSalarial)}
                </span>
              </div>
              <div className="w-full h-4 rounded-full bg-emerald-100/90 overflow-hidden border border-emerald-200/80">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500 ease-out"
                  style={{ width: `${salaryGoalMetrics.percentualBarra}%` }}
                />
              </div>
            </div>
          </section>

          {/* Card Diferencial (FASE 4): Economia com Aproveitamento de Sobras no Mês */}
          <div className="bg-emerald-50/80 rounded-2xl border border-emerald-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Recycle className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                  Valor Economizado com Aproveitamento de Sobras no Mês
                </p>
                <div className="flex flex-wrap items-baseline gap-3 mt-1">
                  <p className="text-3xl font-extrabold text-emerald-700">
                    {formatCurrency(distributionKpis.economiaSobrasMes)}
                  </p>
                  <span className="text-xs font-bold text-emerald-900/80">
                    {distributionKpis.lotesSobrasMesCount > 0
                      ? `${distributionKpis.lotesSobrasMesCount} lote(s) reaproveitado(s) • ${formatNumber(
                          distributionKpis.unidadesSobrasMes
                        )} un produzidas`
                      : 'Nenhum lote de aproveitamento lançado neste mês ainda'}
                  </span>
                </div>
                {distributionKpis.economiaSobrasTotal >
                  distributionKpis.economiaSobrasMes && (
                  <p className="text-[11px] font-semibold text-emerald-800/80 mt-0.5">
                    Economia acumulada histórica:{' '}
                    {formatCurrency(distributionKpis.economiaSobrasTotal)}
                  </p>
                )}
              </div>
            </div>

            <Link
              href="/producao"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-emerald-100/70 text-emerald-800 border border-emerald-300 text-xs font-extrabold transition-colors shrink-0 self-start sm:self-auto"
            >
              <span>Lançar Aproveitamento</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* KPIs Financeiros & Produção */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Faturamento (Lotes)
                </span>
                <div className="p-2 rounded-xl bg-brand-soft text-brand">
                  <CircleDollarSign className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
                {formatCurrency(kpis.faturamentoLotes)}
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                {formatNumber(kpis.unidadesProduzidas)} unidades produzidas
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Lucro dos Lotes
                </span>
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                  <TrendingUp className="w-5 h-5" />
                </div>
              </div>
              <p
                className={`text-2xl font-extrabold mt-3 ${
                  kpis.lucroLotes >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {formatCurrency(kpis.lucroLotes)}
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                Margem média: {formatPercent(kpis.margemMediaLotes)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Saldo no Caixa
                </span>
                <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                  <Wallet className="w-5 h-5" />
                </div>
              </div>
              <p
                className={`text-2xl font-extrabold mt-3 ${
                  kpis.saldoCaixa >= 0 ? 'text-[#2b1b17]' : 'text-red-600'
                }`}
              >
                {formatCurrency(kpis.saldoCaixa)}
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                Entradas {formatCurrency(kpis.entradasCaixa)} • Saídas{' '}
                {formatCurrency(kpis.saidasCaixa)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
                  Custos Fixos / Mês
                </span>
                <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
                  <Receipt className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
                {formatCurrency(kpis.custosFixosMensais)}
              </p>
              <p className="text-xs text-[#8c766d] mt-1">
                {custosFixos.filter((c) => c.ativo).length} conta(s) fixa(s)
                ativa(s)
              </p>
            </div>
          </div>

          {/* Gráficos Recharts */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Gráfico 1: Faturamento x Lucro */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-extrabold text-[#2b1b17]">
                    Faturamento vs. Lucro
                  </h3>
                  <p className="text-xs text-[#8c766d]">
                    Desempenho dos lotes produzidos no período
                  </p>
                </div>
                <Link
                  href="/producao"
                  className="text-xs font-bold text-brand hover:underline"
                >
                  Ver lotes
                </Link>
              </div>

              {revenueChartData.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-[#8c766d] bg-[#faf6f1] rounded-xl border border-dashed border-[#e2d6c8] p-6">
                  <Factory className="w-8 h-8 text-brand/50 mb-2" />
                  <p className="font-semibold text-[#54413b]">
                    Sem lotes produzidos neste período
                  </p>
                  <p className="text-xs mt-1">
                    Registre uma produção para visualizar o gráfico de
                    faturamento e lucro.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={revenueChartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#f0e7dd"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 12, fill: '#6e5a53' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: '#6e5a53' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val) => `R$${val}`}
                      />
                      <Tooltip
                        formatter={(value) =>
                          formatCurrency(Number(value ?? 0))
                        }
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e8ddd1',
                          boxShadow: '0 10px 25px rgba(43,27,23,0.08)',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar
                        dataKey="Faturamento"
                        fill={branding.cor_primaria}
                        radius={[8, 8, 0, 0]}
                        maxBarSize={42}
                      />
                      <Bar
                        dataKey="Lucro"
                        fill="#059669"
                        radius={[8, 8, 0, 0]}
                        maxBarSize={42}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Gráfico 2: Fluxo de Caixa */}
            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-extrabold text-[#2b1b17]">
                    Entradas vs. Saídas
                  </h3>
                  <p className="text-xs text-[#8c766d]">
                    Distribuição do fluxo de caixa
                  </p>
                </div>
                <Link
                  href="/financeiro"
                  className="text-xs font-bold text-brand hover:underline"
                >
                  Detalhes
                </Link>
              </div>

              {cashflowPieData.length === 0 ? (
                <div className="flex-1 min-h-64 flex flex-col items-center justify-center text-center text-sm text-[#8c766d] bg-[#faf6f1] rounded-xl border border-dashed border-[#e2d6c8] p-6">
                  <Wallet className="w-8 h-8 text-brand/50 mb-2" />
                  <p className="font-semibold text-[#54413b]">
                    Sem movimentações no caixa
                  </p>
                  <p className="text-xs mt-1">
                    Os lançamentos financeiros aparecerão aqui.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full flex flex-col">
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={cashflowPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={4}
                        >
                          {cashflowPieData.map((entry, idx) => (
                            <Cell
                              key={entry.name}
                              fill={PIE_COLORS[idx % PIE_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value) =>
                            formatCurrency(Number(value ?? 0))
                          }
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid #e8ddd1',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#f3ebe2] text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0" />
                      <div>
                        <p className="text-[#8c766d]">Entradas</p>
                        <p className="font-bold text-[#2b1b17]">
                          {formatCurrency(kpis.entradasCaixa)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600 shrink-0" />
                      <div>
                        <p className="text-[#8c766d]">Saídas</p>
                        <p className="font-bold text-[#2b1b17]">
                          {formatCurrency(kpis.saidasCaixa)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Ranking de Melhores Clientes (Comércios que mais deram lucro - FASE 4) */}
          <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600">
                  <Store className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#2b1b17]">
                    Ranking de Melhores Clientes (Comércios)
                  </h3>
                  <p className="text-xs text-[#8c766d]">
                    Estabelecimentos que mais geraram lucro líquido real no
                    período selecionado
                  </p>
                </div>
              </div>

              <Link
                href="/comercios"
                className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline self-start sm:self-auto"
              >
                <span>Gerenciar comércios</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {distributionKpis.melhoresClientes.length === 0 ? (
              <div className="py-8 text-center text-sm text-[#8c766d] bg-[#faf6f1] rounded-xl border border-dashed border-[#e2d6c8]">
                Nenhuma venda em comércio registrada ainda neste período.
                Registre vendas em{' '}
                <Link href="/vendas" className="font-bold text-brand underline">
                  Registrar Venda
                </Link>{' '}
                para ver o ranking dos seus melhores clientes!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {distributionKpis.melhoresClientes.map((cli, idx) => (
                  <div
                    key={cli.localId}
                    className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                      idx === 0
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-[#fcfaf7] border-[#efe5da]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                            idx === 0
                              ? 'bg-emerald-700 text-white'
                              : idx === 1
                              ? 'bg-amber-500 text-white'
                              : 'bg-[#e9dfd3] text-[#54413b]'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-extrabold text-sm text-[#2b1b17] truncate">
                            {cli.nome}
                          </p>
                          <p className="text-[11px] text-[#8c766d]">
                            {formatNumber(cli.unidadesVendidas)} un •{' '}
                            {cli.qtdVendas} venda(s)
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-black/10 text-emerald-700 shrink-0">
                        {formatPercent(cli.margemPct)}
                      </span>
                    </div>

                    <div className="flex items-end justify-between pt-2 border-t border-black/5">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                          Faturamento
                        </span>
                        <span className="text-xs font-bold text-[#2b1b17]">
                          {formatCurrency(cli.faturamento)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold uppercase text-emerald-700 block">
                          Lucro Real
                        </span>
                        <span className="text-base font-extrabold text-emerald-700">
                          {formatCurrency(cli.lucro)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Novo Relatório: Ranking de Sabores Mais Produzidos / Vendidos (Top 5) */}
          <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
                  <Trophy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#2b1b17]">
                    Ranking de Sabores (Top 5)
                  </h3>
                  <p className="text-xs text-[#8c766d]">
                    Sabores com maior volume no período selecionado (
                    {formatNumber(flavorRanking.totalGeral)} un no total)
                  </p>
                </div>
              </div>

              <div className="inline-flex p-1 rounded-xl bg-[#f5efe8] self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setRankingSource('produzidos')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    rankingSource === 'produzidos'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-[#6e5a53] hover:text-[#2b1b17]'
                  }`}
                >
                  Mais Produzidos
                </button>
                <button
                  type="button"
                  onClick={() => setRankingSource('vendidos')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    rankingSource === 'vendidos'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-[#6e5a53] hover:text-[#2b1b17]'
                  }`}
                >
                  Mais Vendidos
                </button>
              </div>
            </div>

            {flavorRanking.top5.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#8c766d] bg-[#faf6f1] rounded-xl border border-dashed border-[#e2d6c8]">
                {rankingSource === 'vendidos'
                  ? 'Nenhuma venda registrada neste período. Registre vendas na aba Vendas ou alterne para "Mais Produzidos".'
                  : 'Nenhum lote produzido neste período.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                {/* Gráfico de Barras Horizontal */}
                <div className="lg:col-span-7 h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={flavorRanking.top5}
                      layout="vertical"
                      margin={{ top: 4, right: 20, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#f0e7dd"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 11, fill: '#6e5a53' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val) => `${val} un`}
                      />
                      <YAxis
                        type="category"
                        dataKey="nome"
                        width={130}
                        tick={{ fontSize: 12, fill: '#2b1b17', fontWeight: 600 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value) => [
                          `${formatNumber(Number(value ?? 0))} unidades`,
                          rankingSource === 'vendidos'
                            ? 'Vendidas'
                            : 'Produzidas',
                        ]}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e8ddd1',
                        }}
                      />
                      <Bar
                        dataKey="Unidades"
                        fill="#047857"
                        radius={[0, 8, 8, 0]}
                        barSize={24}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Lista Pódio Top 5 */}
                <div className="lg:col-span-5 space-y-2">
                  {flavorRanking.top5.map((item) => (
                    <div
                      key={item.nomeCompleto}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#fcfaf7] border border-[#efe5da]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                            item.rank === 1
                              ? 'bg-emerald-700 text-white'
                              : item.rank === 2
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-[#efe5da] text-[#54413b]'
                          }`}
                        >
                          #{item.rank}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#2b1b17] truncate">
                            {item.nomeCompleto}
                          </p>
                          <p className="text-[11px] text-[#8c766d]">
                            {formatPercent(item.sharePct)} do total
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-extrabold text-emerald-700 shrink-0">
                        {formatNumber(item.Unidades)} un
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Linha inferior: Top Receitas + Últimos Lotes + Alertas */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Top Receitas */}
            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-extrabold text-[#2b1b17]">
                    Receitas Mais Lucrativas
                  </h3>
                  <p className="text-xs text-[#8c766d]">
                    {producoesFiltradas.length > 0
                      ? 'Lucro acumulado nos lotes'
                      : 'Lucro unitário estimado na ficha'}
                  </p>
                </div>
                <Link
                  href="/receitas"
                  className="text-xs font-bold text-brand hover:underline"
                >
                  Receitas
                </Link>
              </div>

              {topRecipesData.length === 0 ? (
                <div className="h-56 flex flex-col items-center justify-center text-center text-xs text-[#8c766d] bg-[#faf6f1] rounded-xl border border-dashed border-[#e2d6c8] p-4">
                  Cadastre suas receitas para comparar a lucratividade de cada
                  sabor.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={topRecipesData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#f0e7dd"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 11, fill: '#6e5a53' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val) => `R$${val}`}
                      />
                      <YAxis
                        type="category"
                        dataKey="nome"
                        width={110}
                        tick={{ fontSize: 11, fill: '#2b1b17' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value) =>
                          formatCurrency(Number(value ?? 0))
                        }
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e8ddd1',
                        }}
                      />
                      <Bar
                        dataKey="Lucro"
                        fill="#d97706"
                        radius={[0, 8, 8, 0]}
                        barSize={20}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Últimos Lotes + Alertas de Estoque */}
            <div className="lg:col-span-2 space-y-5">
              {lowStockInsumos.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 text-amber-800 font-bold text-sm">
                      <AlertTriangle className="w-4 h-4" />
                      <span>
                        Atenção: {lowStockInsumos.length} insumo(s) com estoque
                        baixo
                      </span>
                    </div>
                    <Link
                      href="/insumos"
                      className="text-xs font-bold text-amber-900 underline"
                    >
                      Ver estoque
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {lowStockInsumos.slice(0, 6).map((ins) => (
                      <span
                        key={ins.id}
                        className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-xs font-semibold text-amber-900"
                      >
                        {ins.nome}: {formatNumber(ins.estoque_atual)}{' '}
                        {ins.unidade}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base font-extrabold text-[#2b1b17]">
                      Últimos Lotes Produzidos
                    </h3>
                    <p className="text-xs text-[#8c766d]">
                      Resumo rápido da sua produção recente
                    </p>
                  </div>
                  <Link
                    href="/producao"
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
                  >
                    <span>Ver todos</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                {producoesFiltradas.length === 0 ? (
                  <p className="text-sm text-[#8c766d] py-6 text-center bg-[#faf6f1] rounded-xl border border-dashed border-[#e2d6c8]">
                    Nenhum lote registrado neste período.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#f0e7dd] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                          <th className="py-2.5 pr-3">Data</th>
                          <th className="py-2.5 px-3">Receita / Lote</th>
                          <th className="py-2.5 px-3">Qtd.</th>
                          <th className="py-2.5 px-3 text-right">Faturamento</th>
                          <th className="py-2.5 pl-3 text-right">Lucro</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f4ece3]">
                        {producoesFiltradas.slice(0, 5).map((lote) => (
                          <tr key={lote.id} className="hover:bg-[#fdfaf6]">
                            <td className="py-3 pr-3 text-xs font-semibold text-[#6e5a53]">
                              {formatDate(lote.data_producao)}
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-bold text-[#2b1b17]">
                                {lote.receitas?.nome ?? 'Receita'}
                              </p>
                              <p className="text-[11px] font-mono text-[#8c766d]">
                                {lote.lote}
                              </p>
                            </td>
                            <td className="py-3 px-3 text-xs font-semibold text-[#54413b]">
                              {formatNumber(lote.quantidade_real)}{' '}
                              {lote.receitas?.unidade_rendimento ?? 'un'}
                            </td>
                            <td className="py-3 px-3 text-right font-semibold text-[#2b1b17]">
                              {formatCurrency(lote.faturamento)}
                            </td>
                            <td
                              className={`py-3 pl-3 text-right font-extrabold ${
                                Number(lote.lucro) >= 0
                                  ? 'text-emerald-600'
                                  : 'text-red-600'
                              }`}
                            >
                              {formatCurrency(lote.lucro)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

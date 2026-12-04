'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ShoppingBag,
  Plus,
  Search,
  Pencil,
  Trash2,
  CircleDollarSign,
  TrendingUp,
  ReceiptText,
  PackageCheck,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  FormaPagamentoVenda,
  Producao,
  ReceitaComCusto,
  Venda,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  getTodayISO,
} from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

type PeriodFilter = 'todos' | 'hoje' | '7d' | '30d' | 'mes';

const FORMAS_PAGAMENTO: FormaPagamentoVenda[] = [
  'Pix',
  'Dinheiro',
  'Cartão de Débito',
  'Cartão de Crédito',
  'iFood/Delivery',
];

interface VendaFormState {
  data_venda: string;
  receita_id: string;
  quantidade: string;
  valor_unitario: string;
  custo_unitario: string;
  forma_pagamento: FormaPagamentoVenda;
  cliente: string;
  observacoes: string;
}

const initialForm: VendaFormState = {
  data_venda: '',
  receita_id: '',
  quantidade: '1',
  valor_unitario: '',
  custo_unitario: '0',
  forma_pagamento: 'Pix',
  cliente: '',
  observacoes: '',
};

export default function VendasPage() {
  const [vendas, setVendas] = useState<Venda[]>([]);
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [producoes, setProducoes] = useState<
    Pick<Producao, 'receita_id' | 'quantidade_real' | 'status'>[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  // Filtros
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<PeriodFilter>('todos');
  const [monthFilter, setMonthFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<string>('todos');

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Venda | null>(null);
  const [form, setForm] = useState<VendaFormState>(initialForm);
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
        const [vendasRes, receitasRes, prodRes] = await Promise.all([
          supabase
            .from('vendas')
            .select('*, receitas(id, nome, unidade_rendimento)')
            .order('data_venda', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('vw_receitas_custos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('producao')
            .select('receita_id, quantidade_real, status'),
        ]);

        if (vendasRes.error) {
          if (
            vendasRes.error.code === '42P01' ||
            vendasRes.error.message.toLowerCase().includes('vendas')
          ) {
            throw new Error(
              'A tabela "vendas" ainda não foi criada no Supabase. Execute o script SQL supabase/migrations/004_vendas.sql no SQL Editor do Supabase e atualize a página.'
            );
          }
          throw vendasRes.error;
        }
        if (receitasRes.error) throw receitasRes.error;
        if (prodRes.error) throw prodRes.error;

        if (!cancelled) {
          setVendas((vendasRes.data as Venda[]) ?? []);
          setReceitas((receitasRes.data as ReceitaComCusto[]) ?? []);
          setProducoes(
            (prodRes.data as Pick<
              Producao,
              'receita_id' | 'quantidade_real' | 'status'
            >[]) ?? []
          );
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : 'Erro ao carregar dados de vendas.',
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
  }, [refreshKey]);

  const receitasMap = useMemo(() => {
    const map = new Map<string, ReceitaComCusto>();
    receitas.forEach((r) => map.set(r.id, r));
    return map;
  }, [receitas]);

  // Saldo disponível por sabor: Total Produzido (não cancelado) - Total Vendido
  const stockByRecipe = useMemo(() => {
    const produced = new Map<string, number>();
    for (const p of producoes) {
      if (p.status === 'cancelado') continue;
      produced.set(
        p.receita_id,
        (produced.get(p.receita_id) ?? 0) + Number(p.quantidade_real)
      );
    }

    const sold = new Map<string, number>();
    for (const v of vendas) {
      sold.set(v.receita_id, (sold.get(v.receita_id) ?? 0) + Number(v.quantidade));
    }

    const map = new Map<
      string,
      { produzido: number; vendido: number; disponivel: number }
    >();
    for (const r of receitas) {
      const prod = produced.get(r.id) ?? 0;
      const vend = sold.get(r.id) ?? 0;
      map.set(r.id, {
        produzido: prod,
        vendido: vend,
        disponivel: prod - vend,
      });
    }
    return map;
  }, [receitas, producoes, vendas]);

  const flavorStockList = useMemo(() => {
    return receitas
      .map((r) => {
        const st = stockByRecipe.get(r.id) ?? {
          produzido: 0,
          vendido: 0,
          disponivel: 0,
        };
        return { receita: r, ...st };
      })
      .filter((item) => item.produzido > 0 || item.vendido > 0)
      .sort((a, b) => b.disponivel - a.disponivel);
  }, [receitas, stockByRecipe]);

  const cutoffDate = useMemo(() => {
    if (period === 'todos') return null;
    const now = new Date();
    if (period === 'hoje') {
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;
    }
    if (period === 'mes') {
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-01`;
    }
    const days = period === '7d' ? 7 : 30;
    const past = new Date(now);
    past.setDate(now.getDate() - days);
    return `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(past.getDate()).padStart(2, '0')}`;
  }, [period]);

  const filteredVendas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendas.filter((item) => {
      const matchPeriod = !cutoffDate || item.data_venda >= cutoffDate;
      const matchMonth =
        !monthFilter || item.data_venda.startsWith(monthFilter);
      const matchPayment =
        paymentFilter === 'todos' || item.forma_pagamento === paymentFilter;
      const matchSearch =
        !q ||
        (item.receitas?.nome ?? '').toLowerCase().includes(q) ||
        (item.cliente ?? '').toLowerCase().includes(q) ||
        (item.observacoes ?? '').toLowerCase().includes(q);
      return matchPeriod && matchMonth && matchPayment && matchSearch;
    });
  }, [vendas, search, cutoffDate, monthFilter, paymentFilter]);

  const summary = useMemo(() => {
    const count = filteredVendas.length;
    const totalVendido = filteredVendas.reduce(
      (sum, v) => sum + Number(v.valor_total),
      0
    );
    const unidadesVendidas = filteredVendas.reduce(
      (sum, v) => sum + Number(v.quantidade),
      0
    );
    const lucroEstimado = filteredVendas.reduce(
      (sum, v) => sum + Number(v.lucro_estimado),
      0
    );
    const ticketMedio = count > 0 ? totalVendido / count : 0;
    const margemMedia =
      totalVendido > 0 ? (lucroEstimado / totalVendido) * 100 : 0;

    return {
      count,
      totalVendido,
      unidadesVendidas,
      ticketMedio,
      lucroEstimado,
      margemMedia,
    };
  }, [filteredVendas]);

  const liveCalc = useMemo(() => {
    const qtd = parseFloat(form.quantidade.replace(',', '.')) || 0;
    const valorUnit = parseFloat(form.valor_unitario.replace(',', '.')) || 0;
    const custoUnit = parseFloat(form.custo_unitario.replace(',', '.')) || 0;

    const total = qtd * valorUnit;
    const custoTotal = qtd * custoUnit;
    const lucro = total - custoTotal;
    const margem = total > 0 ? (lucro / total) * 100 : 0;

    return { total, custoTotal, lucro, margem };
  }, [form.quantidade, form.valor_unitario, form.custo_unitario]);

  const selectedStockInfo = useMemo(() => {
    if (!form.receita_id) return null;
    const base = stockByRecipe.get(form.receita_id);
    if (!base) return null;
    // Se estiver editando uma venda deste mesmo sabor, devolve a qtd anterior no cálculo
    const prevQty =
      editing && editing.receita_id === form.receita_id
        ? Number(editing.quantidade)
        : 0;
    return {
      ...base,
      disponivelAjustado: base.disponivel + prevQty,
    };
  }, [form.receita_id, stockByRecipe, editing]);

  function applyRecipeDefaults(receitaId: string) {
    const receita = receitasMap.get(receitaId);
    if (!receita) {
      setForm((prev) => ({ ...prev, receita_id: receitaId }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      receita_id: receitaId,
      valor_unitario: Number(receita.preco_sugerido_venda).toFixed(2),
      custo_unitario: Number(receita.custo_unitario).toFixed(4),
    }));
  }

  function openNewModal(preselectedReceitaId?: string) {
    setEditing(null);
    const target =
      (preselectedReceitaId ? receitasMap.get(preselectedReceitaId) : null) ??
      receitas[0];

    setForm({
      data_venda: getTodayISO(),
      receita_id: target?.id ?? '',
      quantidade: '1',
      valor_unitario: target
        ? Number(target.preco_sugerido_venda).toFixed(2)
        : '',
      custo_unitario: target ? Number(target.custo_unitario).toFixed(4) : '0',
      forma_pagamento: 'Pix',
      cliente: '',
      observacoes: '',
    });
    setModalOpen(true);
  }

  function openEditModal(item: Venda) {
    setEditing(item);
    setForm({
      data_venda: item.data_venda,
      receita_id: item.receita_id,
      quantidade: String(item.quantidade),
      valor_unitario: String(item.valor_unitario),
      custo_unitario: String(item.custo_unitario),
      forma_pagamento: item.forma_pagamento,
      cliente: item.cliente ?? '',
      observacoes: item.observacoes ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const qtd = parseFloat(form.quantidade.replace(',', '.'));
    const valorUnit = parseFloat(form.valor_unitario.replace(',', '.'));
    const custoUnit = parseFloat(form.custo_unitario.replace(',', '.')) || 0;

    if (!form.receita_id) {
      setFeedback({ type: 'error', message: 'Selecione o sabor vendido.' });
      return;
    }
    if (Number.isNaN(qtd) || qtd <= 0) {
      setFeedback({
        type: 'error',
        message: 'A quantidade vendida deve ser maior que zero.',
      });
      return;
    }
    if (Number.isNaN(valorUnit) || valorUnit < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um valor unitário válido.',
      });
      return;
    }

    const receitaNome = receitasMap.get(form.receita_id)?.nome ?? 'Produto';
    const clienteTrim = form.cliente.trim();
    const obsTrim = form.observacoes.trim();
    const valorTotal = Math.round(qtd * valorUnit * 100) / 100;
    const descricaoFinanceiro = `Venda - ${receitaNome} (${formatNumber(qtd)} un)${
      clienteTrim ? ` • ${clienteTrim}` : ''
    }`;

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        data_venda: form.data_venda || getTodayISO(),
        receita_id: form.receita_id,
        quantidade: qtd,
        valor_unitario: valorUnit,
        custo_unitario: Math.max(0, custoUnit),
        forma_pagamento: form.forma_pagamento,
        cliente: clienteTrim || null,
        observacoes: obsTrim || null,
      };

      if (editing) {
        const { error } = await supabase
          .from('vendas')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;

        // Atualiza também o lançamento correspondente no Financeiro
        if (valorTotal > 0) {
          const { error: finErr } = await supabase
            .from('financeiro')
            .update({
              data_lancamento: payload.data_venda,
              descricao: descricaoFinanceiro,
              valor: valorTotal,
              forma_pagamento: payload.forma_pagamento,
              observacoes: payload.observacoes,
            })
            .eq('venda_id', editing.id);
          if (finErr) throw finErr;
        }

        setFeedback({
          type: 'success',
          message: `Venda de "${receitaNome}" atualizada e sincronizada com o Financeiro!`,
        });
      } else {
        const { data: inserted, error } = await supabase
          .from('vendas')
          .insert(payload)
          .select('id, valor_total')
          .single();
        if (error) throw error;

        // Lança automaticamente a entrada no Financeiro
        if (inserted && Number(inserted.valor_total) > 0) {
          const { error: finErr } = await supabase.from('financeiro').insert({
            data_lancamento: payload.data_venda,
            tipo: 'receita',
            categoria: 'Venda',
            descricao: descricaoFinanceiro,
            valor: Number(inserted.valor_total),
            status: 'pago',
            forma_pagamento: payload.forma_pagamento,
            venda_id: inserted.id,
            observacoes: payload.observacoes,
          });
          if (finErr) throw finErr;
        }

        setFeedback({
          type: 'success',
          message: `Venda registrada (${formatCurrency(valorTotal)}) e lançada automaticamente no Financeiro!`,
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar venda.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: Venda) {
    const confirmed = window.confirm(
      `Deseja excluir esta venda de "${
        item.receitas?.nome ?? 'Produto'
      }" (${formatCurrency(
        item.valor_total
      )})? O lançamento financeiro correspondente também será estornado do caixa.`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();

      // Estorna explicitamente o lançamento financeiro vinculado (além do ON DELETE CASCADE)
      await supabase.from('financeiro').delete().eq('venda_id', item.id);

      const { error } = await supabase
        .from('vendas')
        .delete()
        .eq('id', item.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message:
          'Venda excluída e lançamento estornado automaticamente do Financeiro!',
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir venda.',
      });
    }
  }

  const parsedQtd = parseFloat(form.quantidade.replace(',', '.')) || 0;
  const exceedsStock =
    selectedStockInfo !== null &&
    selectedStockInfo.produzido > 0 &&
    parsedQtd > selectedStockInfo.disponivelAjustado;

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Vendas
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Registre suas vendas diárias com lançamento automático no caixa e
            controle de saldo disponível por sabor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openNewModal()}
          disabled={receitas.length === 0}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar Venda</span>
        </button>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {receitas.length === 0 && !loading && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-900">
          <p>
            <strong>Antes de lançar uma venda:</strong> cadastre pelo menos uma
            receita para puxar automaticamente o preço sugerido e o custo.
          </p>
          <Link
            href="/receitas"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
          >
            Ir para Receitas
          </Link>
        </div>
      )}

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Total Vendido
            </span>
            <div className="p-2 rounded-xl bg-brand-soft text-brand">
              <CircleDollarSign className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatCurrency(summary.totalVendido)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            {summary.count} venda(s) no período
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Unidades Vendidas
            </span>
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <PackageCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatNumber(summary.unidadesVendidas)} un
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Média de{' '}
            {summary.count > 0
              ? formatNumber(summary.unidadesVendidas / summary.count, 1)
              : '0'}{' '}
            un por venda
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Ticket Médio
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <ReceiptText className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatCurrency(summary.ticketMedio)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Preço médio/un:{' '}
            {formatCurrency(
              summary.unidadesVendidas > 0
                ? summary.totalVendido / summary.unidadesVendidas
                : 0
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Lucro Estimado
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <p
            className={`text-2xl font-extrabold mt-3 ${
              summary.lucroEstimado >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
          >
            {formatCurrency(summary.lucroEstimado)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Margem média: {formatPercent(summary.margemMedia)}
          </p>
        </div>
      </div>

      {/* Saldo Disponível por Sabor (Produzido - Vendido) */}
      {!loading && flavorStockList.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#2b1b17] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-brand" />
                Saldo Disponível para Venda por Sabor
              </h2>
              <p className="text-xs text-[#8c766d]">
                Calculado automaticamente (Lotes Produzidos − Vendas). Clique em
                um sabor para vender rápido.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {flavorStockList.map(({ receita, produzido, vendido, disponivel }) => {
              const isOut = disponivel <= 0;
              const isLow = disponivel > 0 && disponivel <= 5;
              return (
                <button
                  key={receita.id}
                  type="button"
                  onClick={() => openNewModal(receita.id)}
                  className="text-left p-3 rounded-xl border border-[#efe5da] bg-[#fcfaf7] hover:bg-white hover:border-brand transition-all cursor-pointer group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-[#2b1b17] group-hover:text-brand truncate">
                      {receita.nome}
                    </p>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                        isOut
                          ? 'bg-red-50 text-red-700'
                          : isLow
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {formatNumber(disponivel)} {receita.unidade_rendimento}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8c766d] mt-1">
                    Prod: {formatNumber(produzido)} • Vend: {formatNumber(vendido)} •{' '}
                    <span className="font-semibold text-[#54413b]">
                      {formatCurrency(receita.preco_sugerido_venda)}
                    </span>
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por sabor, cliente ou obs..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand text-sm"
            />
          </div>

          <select
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as PeriodFilter);
              setMonthFilter('');
            }}
            className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-brand"
          >
            <option value="todos">Todo o período</option>
            <option value="hoje">Somente hoje</option>
            <option value="7d">Últimos 7 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="mes">Este mês</option>
          </select>

          <div className="flex items-center gap-2">
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                if (e.target.value) setPeriod('todos');
              }}
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
            />
            {monthFilter && (
              <button
                type="button"
                onClick={() => setMonthFilter('')}
                className="px-2.5 py-2.5 rounded-xl bg-[#f5eee6] hover:bg-[#ebe0d4] text-xs font-bold text-[#54413b] cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-brand"
          >
            <option value="todos">Todas as formas de pagamento</option>
            {FORMAS_PAGAMENTO.map((fp) => (
              <option key={fp} value={fp}>
                {fp}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Histórico de Vendas */}
      {loading ? (
        <LoadingState message="Carregando histórico de vendas..." />
      ) : filteredVendas.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={
            vendas.length === 0
              ? 'Nenhuma venda registrada ainda'
              : 'Nenhuma venda encontrada com esses filtros'
          }
          description={
            vendas.length === 0
              ? 'Registre sua primeira venda para atualizar automaticamente o caixa, o lucro estimado e o saldo disponível por sabor.'
              : 'Tente alterar o período, a forma de pagamento ou o termo de busca.'
          }
          actionLabel={
            vendas.length === 0 && receitas.length > 0
              ? 'Registrar Primeira Venda'
              : undefined
          }
          onAction={
            vendas.length === 0 && receitas.length > 0
              ? () => openNewModal()
              : undefined
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Data</th>
                  <th className="py-3.5 px-4">Sabor / Cliente</th>
                  <th className="py-3.5 px-4">Qtd.</th>
                  <th className="py-3.5 px-4">Valor Unit.</th>
                  <th className="py-3.5 px-4">Total</th>
                  <th className="py-3.5 px-4">Lucro Est.</th>
                  <th className="py-3.5 px-4">Pagamento</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filteredVendas.map((item) => {
                  const margem =
                    Number(item.valor_total) > 0
                      ? (Number(item.lucro_estimado) /
                          Number(item.valor_total)) *
                        100
                      : 0;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#fdfaf6] transition-colors"
                    >
                      <td className="py-4 px-5 font-semibold text-[#54413b]">
                        {formatDate(item.data_venda)}
                      </td>
                      <td className="py-4 px-4">
                        <p className="font-bold text-[#2b1b17]">
                          {item.receitas?.nome ?? 'Receita'}
                        </p>
                        {(item.cliente || item.observacoes) && (
                          <p className="text-xs text-[#8c766d] mt-0.5">
                            {[item.cliente, item.observacoes]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#54413b]">
                        {formatNumber(item.quantidade)}{' '}
                        {item.receitas?.unidade_rendimento ?? 'un'}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#2b1b17]">
                        {formatCurrency(item.valor_unitario)}
                      </td>
                      <td className="py-4 px-4 font-extrabold text-[#2b1b17]">
                        {formatCurrency(item.valor_total)}
                      </td>
                      <td className="py-4 px-4">
                        <p
                          className={`font-extrabold ${
                            Number(item.lucro_estimado) >= 0
                              ? 'text-emerald-600'
                              : 'text-red-600'
                          }`}
                        >
                          {formatCurrency(item.lucro_estimado)}
                        </p>
                        <p className="text-[11px] text-[#8c766d]">
                          {formatPercent(margem)} margem
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#f6f1eb] text-[#54413b] text-xs font-semibold">
                          {item.forma_pagamento}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                            title="Editar venda"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Excluir venda e estornar do Financeiro"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Nova / Editar Venda */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Venda' : 'Registrar Nova Venda'}
        subtitle="O preço sugerido e o custo são puxados da receita e a entrada é lançada automaticamente no Financeiro."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Data da Venda *
              </label>
              <input
                type="date"
                required
                value={form.data_venda}
                onChange={(e) =>
                  setForm({ ...form, data_venda: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Forma de Pagamento *
              </label>
              <select
                value={form.forma_pagamento}
                onChange={(e) =>
                  setForm({
                    ...form,
                    forma_pagamento: e.target.value as FormaPagamentoVenda,
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              >
                {FORMAS_PAGAMENTO.map((fp) => (
                  <option key={fp} value={fp}>
                    {fp}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Receita / Sabor Vendido *
            </label>
            <select
              required
              value={form.receita_id}
              onChange={(e) => applyRecipeDefaults(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
            >
              <option value="">Selecione um sabor...</option>
              {receitas.map((r) => {
                const st = stockByRecipe.get(r.id);
                const saldoLabel =
                  st && st.produzido > 0
                    ? ` • Saldo: ${formatNumber(st.disponivel)} ${r.unidade_rendimento}`
                    : '';
                return (
                  <option key={r.id} value={r.id}>
                    {r.nome} — {formatCurrency(r.preco_sugerido_venda)}
                    {saldoLabel}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Quantidade Vendida (un) *
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                required
                value={form.quantidade}
                onChange={(e) =>
                  setForm({ ...form, quantidade: e.target.value })
                }
                placeholder="Ex: 5"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Valor Unitário (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.valor_unitario}
                onChange={(e) =>
                  setForm({ ...form, valor_unitario: e.target.value })
                }
                placeholder="Ex: 6.50"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Editável caso haja desconto ou taxa de entrega/app.
              </p>
            </div>
          </div>

          {exceedsStock && selectedStockInfo && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                Saldo disponível atual deste sabor:{' '}
                <strong>
                  {formatNumber(selectedStockInfo.disponivelAjustado)} un
                </strong>
                . Você ainda pode registrar esta venda normalmente.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Cliente (opcional)
              </label>
              <input
                type="text"
                value={form.cliente}
                onChange={(e) => setForm({ ...form, cliente: e.target.value })}
                placeholder="Ex: Maria, Pedido iFood #42..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Observação (opcional)
              </label>
              <input
                type="text"
                value={form.observacoes}
                onChange={(e) =>
                  setForm({ ...form, observacoes: e.target.value })
                }
                placeholder="Ex: Desconto combo 5 un..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>
          </div>

          {/* Preview ao vivo */}
          <div className="p-4 rounded-2xl brand-hero-gradient text-white grid grid-cols-3 gap-3">
            <div>
              <p className="text-[11px] text-white/80 font-semibold">
                Custo Estimado
              </p>
              <p className="text-base font-extrabold mt-0.5">
                {formatCurrency(liveCalc.custoTotal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-amber-300 font-semibold">
                Total da Venda
              </p>
              <p className="text-base font-extrabold text-amber-300 mt-0.5">
                {formatCurrency(liveCalc.total)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-300 font-semibold">
                Lucro ({formatPercent(liveCalc.margem)})
              </p>
              <p
                className={`text-base font-extrabold mt-0.5 ${
                  liveCalc.lucro >= 0 ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {formatCurrency(liveCalc.lucro)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#f0e7dd]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving
                ? 'Salvando...'
                : editing
                ? 'Salvar Alterações'
                : 'Registrar Venda'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

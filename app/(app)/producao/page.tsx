'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Factory,
  Plus,
  Search,
  Pencil,
  Trash2,
  TrendingUp,
  CircleDollarSign,
  PackageCheck,
  Calculator,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  Producao,
  ReceitaComCusto,
  StatusProducao,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  generateBatchCode,
  getTodayISO,
} from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const STATUS_LABELS: Record<StatusProducao, { label: string; style: string }> = {
  planejado: {
    label: 'Planejado',
    style: 'bg-slate-100 text-slate-700',
  },
  em_producao: {
    label: 'Em produção',
    style: 'bg-amber-50 text-amber-700 border border-amber-200',
  },
  concluido: {
    label: 'Concluído',
    style: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  cancelado: {
    label: 'Cancelado',
    style: 'bg-red-50 text-red-700 border border-red-200',
  },
};

interface ProducaoFormState {
  data_producao: string;
  receita_id: string;
  lote: string;
  quantidade_real: string;
  custo_total_producao: string;
  valor_unitario_venda: string;
  status: StatusProducao;
  observacoes: string;
  lancar_financeiro: boolean;
}

export default function ProducaoPage() {
  const [lotes, setLotes] = useState<Producao[]>([]);
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Producao | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  const [form, setForm] = useState<ProducaoFormState>({
    data_producao: '',
    receita_id: '',
    lote: '',
    quantidade_real: '',
    custo_total_producao: '',
    valor_unitario_venda: '',
    status: 'concluido',
    observacoes: '',
    lancar_financeiro: true,
  });

  useEffect(() => {
    let cancelled = false;
    async function fetchData() {
      try {
        const supabase = createClient();
        const [lotesRes, receitasRes] = await Promise.all([
          supabase
            .from('producao')
            .select('*, receitas(id, nome, unidade_rendimento)')
            .order('data_producao', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('vw_receitas_custos')
            .select('*')
            .order('nome', { ascending: true }),
        ]);

        if (lotesRes.error) throw lotesRes.error;
        if (receitasRes.error) throw receitasRes.error;

        if (!cancelled) {
          setLotes((lotesRes.data as Producao[]) ?? []);
          setReceitas((receitasRes.data as ReceitaComCusto[]) ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar produção: ${err.message}`
                : 'Erro ao carregar produção.',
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

  const filteredLotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lotes.filter((item) => {
      const matchStatus =
        statusFilter === 'todos' || item.status === statusFilter;
      const matchQuery =
        !q ||
        item.lote.toLowerCase().includes(q) ||
        (item.receitas?.nome ?? '').toLowerCase().includes(q) ||
        (item.observacoes ?? '').toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
  }, [lotes, search, statusFilter]);

  const summary = useMemo(() => {
    const valid = filteredLotes.filter((l) => l.status !== 'cancelado');
    return valid.reduce(
      (acc, l) => ({
        unidades: acc.unidades + Number(l.quantidade_real),
        faturamento: acc.faturamento + Number(l.faturamento),
        custo: acc.custo + Number(l.custo_total_producao),
        lucro: acc.lucro + Number(l.lucro),
      }),
      { unidades: 0, faturamento: 0, custo: 0, lucro: 0 }
    );
  }, [filteredLotes]);

  const liveCalc = useMemo(() => {
    const qtd = parseFloat(form.quantidade_real.replace(',', '.')) || 0;
    const custoTotal =
      parseFloat(form.custo_total_producao.replace(',', '.')) || 0;
    const valorVenda =
      parseFloat(form.valor_unitario_venda.replace(',', '.')) || 0;

    const faturamento = qtd * valorVenda;
    const lucro = faturamento - custoTotal;
    const custoUnitReal = qtd > 0 ? custoTotal / qtd : 0;
    const margem = faturamento > 0 ? (lucro / faturamento) * 100 : 0;

    return { faturamento, lucro, custoUnitReal, margem };
  }, [
    form.quantidade_real,
    form.custo_total_producao,
    form.valor_unitario_venda,
  ]);

  function applyRecipeDefaults(receitaId: string) {
    const receita = receitasMap.get(receitaId);
    if (!receita) return;
    setForm((prev) => ({
      ...prev,
      receita_id: receitaId,
      quantidade_real: String(receita.rendimento),
      custo_total_producao: Number(receita.custo_total).toFixed(2),
      valor_unitario_venda: Number(receita.preco_sugerido_venda).toFixed(2),
    }));
  }

  function openNewModal() {
    setEditing(null);
    const firstRecipe = receitas[0];
    setForm({
      data_producao: getTodayISO(),
      receita_id: firstRecipe?.id ?? '',
      lote: generateBatchCode(lotes.length),
      quantidade_real: firstRecipe ? String(firstRecipe.rendimento) : '',
      custo_total_producao: firstRecipe
        ? Number(firstRecipe.custo_total).toFixed(2)
        : '0',
      valor_unitario_venda: firstRecipe
        ? Number(firstRecipe.preco_sugerido_venda).toFixed(2)
        : '',
      status: 'concluido',
      observacoes: '',
      lancar_financeiro: true,
    });
    setModalOpen(true);
  }

  function openEditModal(item: Producao) {
    setEditing(item);
    setForm({
      data_producao: item.data_producao,
      receita_id: item.receita_id,
      lote: item.lote,
      quantidade_real: String(item.quantidade_real),
      custo_total_producao: String(item.custo_total_producao),
      valor_unitario_venda: String(item.valor_unitario_venda),
      status: item.status,
      observacoes: item.observacoes ?? '',
      lancar_financeiro: false,
    });
    setModalOpen(true);
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const qtd = parseFloat(form.quantidade_real.replace(',', '.'));
    const custoTotal = parseFloat(form.custo_total_producao.replace(',', '.'));
    const valorVenda = parseFloat(form.valor_unitario_venda.replace(',', '.'));

    if (!form.receita_id) {
      setFeedback({ type: 'error', message: 'Selecione uma receita.' });
      return;
    }
    if (!form.lote.trim()) {
      setFeedback({ type: 'error', message: 'Informe o código do lote.' });
      return;
    }
    if (Number.isNaN(qtd) || qtd <= 0) {
      setFeedback({
        type: 'error',
        message: 'A quantidade real produzida deve ser maior que zero.',
      });
      return;
    }
    if (Number.isNaN(custoTotal) || custoTotal < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um custo total válido.',
      });
      return;
    }
    if (Number.isNaN(valorVenda) || valorVenda < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um valor unitário de venda válido.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        data_producao: form.data_producao,
        receita_id: form.receita_id,
        lote: form.lote.trim(),
        quantidade_real: qtd,
        custo_total_producao: custoTotal,
        valor_unitario_venda: valorVenda,
        status: form.status,
        observacoes: form.observacoes.trim() || null,
      };

      if (editing) {
        const { error } = await supabase
          .from('producao')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Lote "${payload.lote}" atualizado com sucesso!`,
        });
      } else {
        const { data: inserted, error } = await supabase
          .from('producao')
          .insert(payload)
          .select('id, faturamento')
          .single();
        if (error) throw error;

        if (
          form.lancar_financeiro &&
          inserted &&
          Number(inserted.faturamento) > 0 &&
          form.status !== 'cancelado'
        ) {
          const receitaNome =
            receitasMap.get(form.receita_id)?.nome ?? 'Produção';
          const { error: finError } = await supabase.from('financeiro').insert({
            data_lancamento: form.data_producao,
            tipo: 'receita',
            categoria: 'Venda de Lote',
            descricao: `Lote ${payload.lote} - ${receitaNome} (${formatNumber(qtd)} un)`,
            valor: Number(inserted.faturamento),
            status: form.status === 'concluido' ? 'pago' : 'pendente',
            producao_id: inserted.id,
          });
          if (finError) throw finError;
        }

        setFeedback({
          type: 'success',
          message: form.lancar_financeiro
            ? `Lote "${payload.lote}" registrado e faturamento lançado no Financeiro!`
            : `Lote "${payload.lote}" registrado com sucesso!`,
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar lote.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: Producao) {
    const confirmed = window.confirm(
      `Deseja realmente excluir o lote "${item.lote}"?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('producao')
        .delete()
        .eq('id', item.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Lote "${item.lote}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir lote.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Produção / Lotes
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Registre cada lote produzido, compare o rendimento real e acompanhe
            o faturamento e o lucro exato.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          disabled={receitas.length === 0}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-md shadow-[#c23b5a]/20 transition-all cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar Lote</span>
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
            <strong>Antes de registrar um lote:</strong> cadastre pelo menos uma
            receita na aba Receitas para puxar os custos automaticamente.
          </p>
          <Link
            href="/receitas"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
          >
            Ir para Receitas
          </Link>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Unidades Produzidas
            </span>
            <PackageCheck className="w-5 h-5 text-[#c23b5a]" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatNumber(summary.unidades)} un
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Faturamento dos Lotes
            </span>
            <CircleDollarSign className="w-5 h-5 text-blue-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatCurrency(summary.faturamento)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Custo de Produção
            </span>
            <Calculator className="w-5 h-5 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatCurrency(summary.custo)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Lucro Total dos Lotes
            </span>
            <TrendingUp className="w-5 h-5 text-emerald-600" />
          </div>
          <p
            className={`text-2xl font-extrabold mt-2 ${
              summary.lucro >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
          >
            {formatCurrency(summary.lucro)}
          </p>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código do lote ou receita..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/20 focus:border-[#c23b5a] text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-[#c23b5a]"
        >
          <option value="todos">Todos os status</option>
          <option value="concluido">Concluído</option>
          <option value="em_producao">Em produção</option>
          <option value="planejado">Planejado</option>
          <option value="cancelado">Cancelado</option>
        </select>
      </div>

      {/* Tabela */}
      {loading ? (
        <LoadingState message="Carregando histórico de produção..." />
      ) : filteredLotes.length === 0 ? (
        <EmptyState
          icon={Factory}
          title={
            lotes.length === 0
              ? 'Nenhum lote produzido ainda'
              : 'Nenhum lote encontrado'
          }
          description={
            lotes.length === 0
              ? 'Registre sua primeira produção para calcular automaticamente o faturamento e o lucro do lote.'
              : 'Tente ajustar a busca ou o filtro de status.'
          }
          actionLabel={
            lotes.length === 0 && receitas.length > 0
              ? 'Registrar Primeiro Lote'
              : undefined
          }
          onAction={
            lotes.length === 0 && receitas.length > 0 ? openNewModal : undefined
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Data / Lote</th>
                  <th className="py-3.5 px-4">Receita</th>
                  <th className="py-3.5 px-4">Qtd. Real</th>
                  <th className="py-3.5 px-4">Venda Unit.</th>
                  <th className="py-3.5 px-4">Faturamento</th>
                  <th className="py-3.5 px-4">Lucro</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filteredLotes.map((item) => {
                  const statusInfo = STATUS_LABELS[item.status];
                  const margemLote =
                    Number(item.faturamento) > 0
                      ? (Number(item.lucro) / Number(item.faturamento)) * 100
                      : 0;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#fdfaf6] transition-colors"
                    >
                      <td className="py-4 px-5">
                        <p className="font-bold text-[#2b1b17]">
                          {formatDate(item.data_producao)}
                        </p>
                        <p className="text-xs font-mono text-[#8c766d] mt-0.5">
                          {item.lote}
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <p className="font-semibold text-[#2b1b17]">
                          {item.receitas?.nome ?? 'Receita'}
                        </p>
                        <p className="text-xs text-[#8c766d]">
                          Custo lote: {formatCurrency(item.custo_total_producao)}
                        </p>
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#54413b]">
                        {formatNumber(item.quantidade_real)}{' '}
                        {item.receitas?.unidade_rendimento ?? 'un'}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#2b1b17]">
                        {formatCurrency(item.valor_unitario_venda)}
                      </td>
                      <td className="py-4 px-4 font-bold text-[#2b1b17]">
                        {formatCurrency(item.faturamento)}
                      </td>
                      <td className="py-4 px-4">
                        <p
                          className={`font-extrabold ${
                            Number(item.lucro) >= 0
                              ? 'text-emerald-600'
                              : 'text-red-600'
                          }`}
                        >
                          {formatCurrency(item.lucro)}
                        </p>
                        <p className="text-[11px] text-[#8c766d]">
                          {formatPercent(margemLote)} margem
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${statusInfo.style}`}
                        >
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-[#c23b5a] hover:bg-[#fdf0f3] transition-colors cursor-pointer"
                            title="Editar lote"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Excluir lote"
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

      {/* Modal de Lote */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Lote de Produção' : 'Registrar Novo Lote'}
        subtitle="Ao escolher a receita, o custo e o preço sugerido são preenchidos automaticamente."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Data da Produção *
              </label>
              <input
                type="date"
                required
                value={form.data_producao}
                onChange={(e) =>
                  setForm({ ...form, data_producao: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Código do Lote *
              </label>
              <input
                type="text"
                required
                value={form.lote}
                onChange={(e) => setForm({ ...form, lote: e.target.value })}
                placeholder="Ex: LOTE-2026-01"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Receita Produzida *
            </label>
            <select
              required
              value={form.receita_id}
              onChange={(e) => applyRecipeDefaults(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
            >
              <option value="">Selecione uma receita...</option>
              {receitas.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome} (Rende {formatNumber(r.rendimento)} {r.unidade_rendimento}{' '}
                  • Custo {formatCurrency(r.custo_total)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Qtd. Real Produzida *
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                required
                value={form.quantidade_real}
                onChange={(e) =>
                  setForm({ ...form, quantidade_real: e.target.value })
                }
                placeholder="Ex: 18"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Custo Total Lote (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.custo_total_producao}
                onChange={(e) =>
                  setForm({ ...form, custo_total_producao: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Venda Unitária (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.valor_unitario_venda}
                onChange={(e) =>
                  setForm({ ...form, valor_unitario_venda: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as StatusProducao })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              >
                <option value="concluido">Concluído</option>
                <option value="em_producao">Em produção</option>
                <option value="planejado">Planejado</option>
                <option value="cancelado">Cancelado</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Observações (opcional)
              </label>
              <input
                type="text"
                value={form.observacoes}
                onChange={(e) =>
                  setForm({ ...form, observacoes: e.target.value })
                }
                placeholder="Ex: Encomenda festa sábado..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>
          </div>

          {/* Preview ao vivo */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#2b1b17] to-[#4b252e] text-white grid grid-cols-3 gap-3">
            <div>
              <p className="text-[11px] text-rose-200/80 font-semibold">
                Custo Unit. Real
              </p>
              <p className="text-base font-extrabold mt-0.5">
                {formatCurrency(liveCalc.custoUnitReal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-amber-300 font-semibold">
                Faturamento
              </p>
              <p className="text-base font-extrabold text-amber-300 mt-0.5">
                {formatCurrency(liveCalc.faturamento)}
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

          {!editing && (
            <label className="flex items-center gap-3 p-3.5 rounded-xl bg-[#faf6f1] border border-[#eae0d5] cursor-pointer">
              <input
                type="checkbox"
                checked={form.lancar_financeiro}
                onChange={(e) =>
                  setForm({ ...form, lancar_financeiro: e.target.checked })
                }
                className="w-4 h-4 accent-[#c23b5a] rounded"
              />
              <span className="text-xs font-semibold text-[#2b1b17]">
                Lançar o faturamento deste lote automaticamente no Financeiro
              </span>
            </label>
          )}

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
              className="px-6 py-2.5 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving
                ? 'Salvando...'
                : editing
                ? 'Salvar Alterações'
                : 'Registrar Lote'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

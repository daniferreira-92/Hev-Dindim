'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Plus,
  Search,
  Pencil,
  Trash2,
  ArrowDownCircle,
  ArrowUpCircle,
  Scale,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  Financeiro,
  StatusFinanceiro,
  TipoFinanceiro,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  getTodayISO,
} from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const CATEGORIAS_RECEITA = [
  'Venda de Lote',
  'Venda Avulsa',
  'Encomenda / Eventos',
  'Revenda',
  'Outros',
];

const CATEGORIAS_DESPESA = [
  'Compra de Insumos',
  'Embalagens',
  'Custo Fixo',
  'Entrega / Frete',
  'Marketing',
  'Equipamentos',
  'Outros',
];

const FORMAS_PAGAMENTO = [
  'Pix',
  'Dinheiro',
  'Cartão de Débito',
  'Cartão de Crédito',
  'Transferência',
  'Boleto',
];

interface FinanceiroFormState {
  data_lancamento: string;
  tipo: TipoFinanceiro;
  categoria: string;
  descricao: string;
  valor: string;
  status: StatusFinanceiro;
  forma_pagamento: string;
  observacoes: string;
}

const initialForm: FinanceiroFormState = {
  data_lancamento: '',
  tipo: 'receita',
  categoria: 'Venda Avulsa',
  descricao: '',
  valor: '',
  status: 'pago',
  forma_pagamento: 'Pix',
  observacoes: '',
};

export default function FinanceiroPage() {
  const [lancamentos, setLancamentos] = useState<Financeiro[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [tipoFilter, setTipoFilter] = useState<string>('todos');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Financeiro | null>(null);
  const [form, setForm] = useState<FinanceiroFormState>(initialForm);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchFinanceiro() {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('financeiro')
          .select('*')
          .order('data_lancamento', { ascending: false })
          .order('created_at', { ascending: false });

        if (error) throw error;
        if (!cancelled) {
          setLancamentos((data as Financeiro[]) ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar financeiro: ${err.message}`
                : 'Erro ao carregar financeiro.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchFinanceiro();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lancamentos.filter((item) => {
      const matchMonth =
        !monthFilter || item.data_lancamento.startsWith(monthFilter);
      const matchTipo = tipoFilter === 'todos' || item.tipo === tipoFilter;
      const matchStatus =
        statusFilter === 'todos' || item.status === statusFilter;
      const matchSearch =
        !q ||
        item.descricao.toLowerCase().includes(q) ||
        item.categoria.toLowerCase().includes(q) ||
        (item.forma_pagamento ?? '').toLowerCase().includes(q);
      return matchMonth && matchTipo && matchStatus && matchSearch;
    });
  }, [lancamentos, search, monthFilter, tipoFilter, statusFilter]);

  const summary = useMemo(() => {
    return filtered.reduce(
      (acc, item) => {
        if (item.status === 'cancelado') return acc;
        const val = Number(item.valor);
        if (item.tipo === 'receita') {
          acc.entradas += val;
        } else {
          acc.saidas += val;
        }
        return acc;
      },
      { entradas: 0, saidas: 0 }
    );
  }, [filtered]);

  const saldo = summary.entradas - summary.saidas;

  function openNewModal(defaultType: TipoFinanceiro = 'receita') {
    setEditing(null);
    setForm({
      ...initialForm,
      data_lancamento: getTodayISO(),
      tipo: defaultType,
      categoria:
        defaultType === 'receita' ? CATEGORIAS_RECEITA[0] : CATEGORIAS_DESPESA[0],
    });
    setModalOpen(true);
  }

  function openEditModal(item: Financeiro) {
    setEditing(item);
    setForm({
      data_lancamento: item.data_lancamento,
      tipo: item.tipo,
      categoria: item.categoria,
      descricao: item.descricao,
      valor: String(item.valor),
      status: item.status,
      forma_pagamento: item.forma_pagamento ?? 'Pix',
      observacoes: item.observacoes ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const valor = parseFloat(form.valor.replace(',', '.'));
    if (!form.descricao.trim()) {
      setFeedback({ type: 'error', message: 'Informe uma descrição.' });
      return;
    }
    if (Number.isNaN(valor) || valor <= 0) {
      setFeedback({
        type: 'error',
        message: 'O valor precisa ser maior que zero.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        data_lancamento: form.data_lancamento,
        tipo: form.tipo,
        categoria: form.categoria,
        descricao: form.descricao.trim(),
        valor,
        status: form.status,
        forma_pagamento: form.forma_pagamento || null,
        observacoes: form.observacoes.trim() || null,
      };

      if (editing) {
        const { error } = await supabase
          .from('financeiro')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: 'Lançamento atualizado com sucesso!',
        });
      } else {
        const { error } = await supabase.from('financeiro').insert(payload);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message:
            payload.tipo === 'receita'
              ? 'Entrada registrada no fluxo de caixa!'
              : 'Saída registrada no fluxo de caixa!',
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar lançamento.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(item: Financeiro) {
    const nextStatus: StatusFinanceiro =
      item.status === 'pago' ? 'pendente' : 'pago';
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('financeiro')
        .update({ status: nextStatus })
        .eq('id', item.id);
      if (error) throw error;
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao atualizar status.',
      });
    }
  }

  async function handleDelete(item: Financeiro) {
    const confirmed = window.confirm(
      `Deseja realmente excluir o lançamento "${item.descricao}"?`
    );
    if (!confirmed) return;

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('financeiro')
        .delete()
        .eq('id', item.id);
      if (error) throw error;
      setFeedback({ type: 'success', message: 'Lançamento excluído.' });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir lançamento.',
      });
    }
  }

  const categoriasDisponiveis =
    form.tipo === 'receita' ? CATEGORIAS_RECEITA : CATEGORIAS_DESPESA;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Financeiro (Fluxo de Caixa)
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Acompanhe todas as entradas de vendas e saídas de insumos ou contas
            pagas.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => openNewModal('despesa')}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white hover:bg-red-50 text-red-700 border border-red-200 text-sm font-bold transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Despesa</span>
          </button>
          <button
            type="button"
            onClick={() => openNewModal('receita')}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-md shadow-[#c23b5a]/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Entrada</span>
          </button>
        </div>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Resumo Financeiro */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <ArrowUpCircle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Total de Entradas
            </p>
            <p className="text-2xl font-extrabold text-emerald-600 mt-0.5">
              {formatCurrency(summary.entradas)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <ArrowDownCircle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Total de Saídas
            </p>
            <p className="text-2xl font-extrabold text-red-600 mt-0.5">
              {formatCurrency(summary.saidas)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#fdf0f3] text-[#c23b5a] flex items-center justify-center shrink-0">
            <Scale className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Saldo do Período
            </p>
            <p
              className={`text-2xl font-extrabold mt-0.5 ${
                saldo >= 0 ? 'text-[#2b1b17]' : 'text-red-600'
              }`}
            >
              {formatCurrency(saldo)}
            </p>
          </div>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar descrição ou categoria..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
          />
        </div>

        <div className="flex items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm text-[#2b1b17] focus:outline-none focus:border-[#c23b5a]"
          />
          {monthFilter && (
            <button
              type="button"
              onClick={() => setMonthFilter('')}
              className="px-3 py-2.5 rounded-xl bg-[#f5eee6] hover:bg-[#ebe0d4] text-xs font-bold text-[#54413b] cursor-pointer"
              title="Mostrar todos os meses"
            >
              Todos
            </button>
          )}
        </div>

        <select
          value={tipoFilter}
          onChange={(e) => setTipoFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-[#c23b5a]"
        >
          <option value="todos">Entradas e Saídas</option>
          <option value="receita">Somente Entradas</option>
          <option value="despesa">Somente Saídas</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-[#c23b5a]"
        >
          <option value="todos">Todos os status</option>
          <option value="pago">Pago / Recebido</option>
          <option value="pendente">Pendente</option>
          <option value="cancelado">Cancelado</option>
        </select>
      </div>

      {/* Tabela */}
      {loading ? (
        <LoadingState message="Carregando fluxo de caixa..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Nenhum lançamento neste período"
          description="Registre suas vendas, compras de ingredientes ou contas pagas para acompanhar a saúde financeira do Tabela Dindin."
          actionLabel="Registrar Primeiro Lançamento"
          onAction={() => openNewModal('receita')}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Data</th>
                  <th className="py-3.5 px-4">Descrição</th>
                  <th className="py-3.5 px-4">Categoria</th>
                  <th className="py-3.5 px-4">Pagamento</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Valor</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filtered.map((item) => {
                  const isReceita = item.tipo === 'receita';
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#fdfaf6] transition-colors"
                    >
                      <td className="py-4 px-5 font-semibold text-[#54413b]">
                        {formatDate(item.data_lancamento)}
                      </td>
                      <td className="py-4 px-4">
                        <p className="font-bold text-[#2b1b17]">
                          {item.descricao}
                        </p>
                        {item.observacoes && (
                          <p className="text-xs text-[#8c766d] mt-0.5">
                            {item.observacoes}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#f6f1eb] text-[#54413b] text-xs font-semibold">
                          {item.categoria}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-[#6e5a53]">
                        {item.forma_pagamento ?? '-'}
                      </td>
                      <td className="py-4 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(item)}
                          title="Clique para alternar entre Pago e Pendente"
                          className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                            item.status === 'pago'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : item.status === 'pendente'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.status === 'pago'
                            ? isReceita
                              ? 'Recebido'
                              : 'Pago'
                            : item.status === 'pendente'
                            ? 'Pendente'
                            : 'Cancelado'}
                        </button>
                      </td>
                      <td
                        className={`py-4 px-4 text-right font-extrabold ${
                          isReceita ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {isReceita ? '+' : '-'} {formatCurrency(item.valor)}
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-[#c23b5a] hover:bg-[#fdf0f3] transition-colors cursor-pointer"
                            title="Editar"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Excluir"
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

      {/* Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
        subtitle="Registre uma entrada de dinheiro ou uma despesa do negócio."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Seletor Receita / Despesa */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#f5efe8]">
            <button
              type="button"
              onClick={() =>
                setForm({
                  ...form,
                  tipo: 'receita',
                  categoria: CATEGORIAS_RECEITA[0],
                })
              }
              className={`py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                form.tipo === 'receita'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-[#6e5a53] hover:text-[#2b1b17]'
              }`}
            >
              Entrada (Receita)
            </button>
            <button
              type="button"
              onClick={() =>
                setForm({
                  ...form,
                  tipo: 'despesa',
                  categoria: CATEGORIAS_DESPESA[0],
                })
              }
              className={`py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                form.tipo === 'despesa'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-[#6e5a53] hover:text-[#2b1b17]'
              }`}
            >
              Saída (Despesa)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Data *
              </label>
              <input
                type="date"
                required
                value={form.data_lancamento}
                onChange={(e) =>
                  setForm({ ...form, data_lancamento: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Valor (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.valor}
                onChange={(e) => setForm({ ...form, valor: e.target.value })}
                placeholder="Ex: 120.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Descrição *
            </label>
            <input
              type="text"
              required
              value={form.descricao}
              onChange={(e) => setForm({ ...form, descricao: e.target.value })}
              placeholder={
                form.tipo === 'receita'
                  ? 'Ex: Venda de 25 dindins na feira'
                  : 'Ex: Compra de leite condensado no atacado'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Categoria
              </label>
              <select
                value={form.categoria}
                onChange={(e) =>
                  setForm({ ...form, categoria: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              >
                {categoriasDisponiveis.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Pagamento
              </label>
              <select
                value={form.forma_pagamento}
                onChange={(e) =>
                  setForm({ ...form, forma_pagamento: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              >
                {FORMAS_PAGAMENTO.map((fp) => (
                  <option key={fp} value={fp}>
                    {fp}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({
                    ...form,
                    status: e.target.value as StatusFinanceiro,
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              >
                <option value="pago">
                  {form.tipo === 'receita' ? 'Recebido' : 'Pago'}
                </option>
                <option value="pendente">Pendente</option>
                <option value="cancelado">Cancelado</option>
              </select>
            </div>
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
              placeholder="Alguma anotação extra..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
            />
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
              className="px-6 py-2.5 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving
                ? 'Salvando...'
                : editing
                ? 'Salvar Alterações'
                : 'Salvar Lançamento'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

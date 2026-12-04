'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Receipt,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  ArrowUpRight,
  Wallet,
  CheckCircle2,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { CustoFixo } from '@/types/database';
import { formatCurrency, getTodayISO } from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const CATEGORIAS_CUSTO = [
  'Operacional',
  'Energia Elétrica',
  'Gás',
  'Aluguel',
  'Impostos / MEI',
  'Internet / Telefone',
  'Marketing',
  'Outros',
];

interface CustoFormState {
  nome: string;
  categoria: string;
  valor_mensal: string;
  dia_vencimento: string;
  ativo: boolean;
  observacoes: string;
}

const initialForm: CustoFormState = {
  nome: '',
  categoria: 'Operacional',
  valor_mensal: '',
  dia_vencimento: '10',
  ativo: true,
  observacoes: '',
};

export default function CustosFixosPage() {
  const [custos, setCustos] = useState<CustoFixo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustoFixo | null>(null);
  const [form, setForm] = useState<CustoFormState>(initialForm);
  const [saving, setSaving] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchCustos() {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('custos_fixos')
          .select('*')
          .order('ativo', { ascending: false })
          .order('dia_vencimento', { ascending: true });

        if (error) throw error;
        if (!cancelled) {
          setCustos((data as CustoFixo[]) ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar custos fixos: ${err.message}`
                : 'Erro ao carregar custos fixos.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchCustos();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const totals = useMemo(() => {
    const ativos = custos.filter((c) => c.ativo);
    const mensal = ativos.reduce((acc, c) => acc + Number(c.valor_mensal), 0);
    return {
      ativosCount: ativos.length,
      mensal,
      diario: mensal / 30,
    };
  }, [custos]);

  function openNewModal() {
    setEditing(null);
    setForm(initialForm);
    setModalOpen(true);
  }

  function openEditModal(item: CustoFixo) {
    setEditing(item);
    setForm({
      nome: item.nome,
      categoria: item.categoria,
      valor_mensal: String(item.valor_mensal),
      dia_vencimento: item.dia_vencimento ? String(item.dia_vencimento) : '',
      ativo: item.ativo,
      observacoes: item.observacoes ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const valor = parseFloat(form.valor_mensal.replace(',', '.'));
    const dia = form.dia_vencimento ? parseInt(form.dia_vencimento, 10) : null;

    if (!form.nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome do custo fixo.' });
      return;
    }
    if (Number.isNaN(valor) || valor < 0) {
      setFeedback({ type: 'error', message: 'Informe um valor mensal válido.' });
      return;
    }
    if (dia !== null && (Number.isNaN(dia) || dia < 1 || dia > 31)) {
      setFeedback({
        type: 'error',
        message: 'O dia de vencimento deve estar entre 1 e 31.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        nome: form.nome.trim(),
        categoria: form.categoria,
        valor_mensal: valor,
        dia_vencimento: dia,
        ativo: form.ativo,
        observacoes: form.observacoes.trim() || null,
      };

      if (editing) {
        const { error } = await supabase
          .from('custos_fixos')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Custo fixo "${payload.nome}" atualizado!`,
        });
      } else {
        const { error } = await supabase.from('custos_fixos').insert(payload);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Custo fixo "${payload.nome}" cadastrado!`,
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar custo fixo.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: CustoFixo) {
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('custos_fixos')
        .update({ ativo: !item.ativo })
        .eq('id', item.id);
      if (error) throw error;
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao alterar status.',
      });
    }
  }

  async function handleLaunchToFinance(item: CustoFixo) {
    if (Number(item.valor_mensal) <= 0) {
      setFeedback({
        type: 'error',
        message: 'O valor precisa ser maior que R$ 0,00 para lançar no Financeiro.',
      });
      return;
    }

    setLaunchingId(item.id);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.from('financeiro').insert({
        data_lancamento: getTodayISO(),
        tipo: 'despesa',
        categoria: 'Custo Fixo',
        descricao: `${item.nome} (${item.categoria})`,
        valor: Number(item.valor_mensal),
        status: 'pago',
        custo_fixo_id: item.id,
      });
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Despesa "${item.nome}" (${formatCurrency(item.valor_mensal)}) lançada no Financeiro!`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao lançar no Financeiro.',
      });
    } finally {
      setLaunchingId(null);
    }
  }

  async function handleDelete(item: CustoFixo) {
    const confirmed = window.confirm(
      `Deseja realmente excluir o custo fixo "${item.nome}"?`
    );
    if (!confirmed) return;

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('custos_fixos')
        .delete()
        .eq('id', item.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Custo fixo "${item.nome}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir custo fixo.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Custos Fixos Mensais
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Controle energia, gás, aluguel, MEI e contas fixas para saber quanto
            precisa faturar todos os meses.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-md shadow-[#c23b5a]/20 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Custo Fixo</span>
        </button>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#fdf0f3] text-[#c23b5a] flex items-center justify-center shrink-0">
            <Wallet className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Total Mensal Ativo
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {formatCurrency(totals.mensal)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Calendar className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Custo Fixo Diário (÷30)
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {formatCurrency(totals.diario)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Contas Ativas
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {totals.ativosCount}
            </p>
          </div>
        </div>
      </div>

      {/* Lista */}
      {loading ? (
        <LoadingState message="Carregando custos fixos..." />
      ) : custos.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="Nenhum custo fixo cadastrado"
          description="Cadastre suas contas mensais (como gás, energia do freezer, MEI, internet) para acompanhar seus gastos fixos."
          actionLabel="Cadastrar Primeiro Custo Fixo"
          onAction={openNewModal}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Despesa</th>
                  <th className="py-3.5 px-4">Categoria</th>
                  <th className="py-3.5 px-4">Vencimento</th>
                  <th className="py-3.5 px-4">Valor Mensal</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {custos.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-[#fdfaf6] transition-colors ${
                      !item.ativo ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="py-4 px-5">
                      <p className="font-bold text-[#2b1b17]">{item.nome}</p>
                      {item.observacoes && (
                        <p className="text-xs text-[#8c766d] mt-0.5">
                          {item.observacoes}
                        </p>
                      )}
                    </td>
                    <td className="py-4 px-4 text-[#54413b] font-medium">
                      {item.categoria}
                    </td>
                    <td className="py-4 px-4 text-[#54413b]">
                      {item.dia_vencimento ? `Dia ${item.dia_vencimento}` : '-'}
                    </td>
                    <td className="py-4 px-4 font-extrabold text-[#2b1b17]">
                      {formatCurrency(item.valor_mensal)}
                    </td>
                    <td className="py-4 px-4">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                          item.ativo
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.ativo ? 'Ativo' : 'Pausado'}
                      </button>
                    </td>
                    <td className="py-4 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleLaunchToFinance(item)}
                          disabled={launchingId === item.id}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#fdf0f3] hover:bg-[#f9dce4] text-[#c23b5a] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                          title="Lançar pagamento desta conta no Financeiro"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>
                            {launchingId === item.id
                              ? 'Lançando...'
                              : 'Lançar no Caixa'}
                          </span>
                        </button>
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Custo Fixo' : 'Novo Custo Fixo'}
        subtitle="Despesas recorrentes que acontecem todo mês no seu negócio."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Nome da Despesa *
            </label>
            <input
              type="text"
              required
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Ex: Energia do Freezer, Gás de Cozinha, DAS MEI..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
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
                {CATEGORIAS_CUSTO.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Valor Mensal (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.valor_mensal}
                onChange={(e) =>
                  setForm({ ...form, valor_mensal: e.target.value })
                }
                placeholder="Ex: 150.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Dia Vencimento
              </label>
              <input
                type="number"
                min="1"
                max="31"
                value={form.dia_vencimento}
                onChange={(e) =>
                  setForm({ ...form, dia_vencimento: e.target.value })
                }
                placeholder="1 a 31"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
              />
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
              placeholder="Ex: Pago via Pix automático..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-[#c23b5a] text-sm"
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
              className="w-4 h-4 accent-[#c23b5a] rounded"
            />
            <span className="text-sm font-semibold text-[#2b1b17]">
              Custo fixo ativo no cálculo mensal
            </span>
          </label>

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
                : 'Cadastrar Custo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

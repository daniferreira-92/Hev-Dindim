'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpenCheck,
  Plus,
  Search,
  Pencil,
  Trash2,
  Sparkles,
  CircleDollarSign,
  TrendingUp,
  Layers,
  X,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  Insumo,
  ReceitaComCusto,
  ReceitaIngrediente,
} from '@/types/database';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatUnitCost,
} from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const CATEGORIAS_RECEITA = [
  'Gourmet',
  'Tradicional',
  'Frutas',
  'Trufado',
  'Especial',
  'Outros',
];

interface IngredienteDraft {
  insumo_id: string;
  quantidade_usada: string;
}

interface ReceitaFormState {
  nome: string;
  categoria: string;
  descricao: string;
  rendimento: string;
  unidade_rendimento: string;
  margem_lucro_desejada: string;
  ingredientes: IngredienteDraft[];
}

const emptyForm: ReceitaFormState = {
  nome: '',
  categoria: 'Gourmet',
  descricao: '',
  rendimento: '15',
  unidade_rendimento: 'un',
  margem_lucro_desejada: '100',
  ingredientes: [],
};

export default function ReceitasPage() {
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [ingredientesByReceita, setIngredientesByReceita] = useState<
    Record<string, ReceitaIngrediente[]>
  >({});
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('todos');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ReceitaComCusto | null>(null);
  const [form, setForm] = useState<ReceitaFormState>(emptyForm);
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
        const [receitasRes, insumosRes, ingRes] = await Promise.all([
          supabase
            .from('vw_receitas_custos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('insumos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('receita_ingredientes')
            .select('*, insumos(id, nome, unidade, custo_unitario)'),
        ]);

        if (receitasRes.error) throw receitasRes.error;
        if (insumosRes.error) throw insumosRes.error;
        if (ingRes.error) throw ingRes.error;

        if (!cancelled) {
          setReceitas((receitasRes.data as ReceitaComCusto[]) ?? []);
          setInsumos((insumosRes.data as Insumo[]) ?? []);

          const grouped: Record<string, ReceitaIngrediente[]> = {};
          for (const row of (ingRes.data as ReceitaIngrediente[]) ?? []) {
            if (!grouped[row.receita_id]) grouped[row.receita_id] = [];
            grouped[row.receita_id].push(row);
          }
          setIngredientesByReceita(grouped);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar receitas: ${err.message}`
                : 'Erro ao carregar receitas.',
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

  const insumosMap = useMemo(() => {
    const map = new Map<string, Insumo>();
    insumos.forEach((i) => map.set(i.id, i));
    return map;
  }, [insumos]);

  const filteredReceitas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receitas.filter((r) => {
      const matchCat =
        categoryFilter === 'todos' || (r.categoria ?? 'Outros') === categoryFilter;
      const matchQ =
        !q ||
        r.nome.toLowerCase().includes(q) ||
        (r.descricao ?? '').toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [receitas, search, categoryFilter]);

  const livePricing = useMemo(() => {
    const custoTotal = form.ingredientes.reduce((sum, item) => {
      const insumo = insumosMap.get(item.insumo_id);
      const qtd = parseFloat(item.quantidade_usada.replace(',', '.')) || 0;
      if (!insumo || qtd <= 0) return sum;
      return sum + qtd * Number(insumo.custo_unitario);
    }, 0);

    const rendimento = parseFloat(form.rendimento.replace(',', '.')) || 0;
    const margem =
      parseFloat(form.margem_lucro_desejada.replace(',', '.')) || 0;
    const custoUnitario = rendimento > 0 ? custoTotal / rendimento : 0;
    const precoSugerido = custoUnitario * (1 + margem / 100);
    const lucroUnitario = precoSugerido - custoUnitario;

    return {
      custoTotal,
      custoUnitario,
      precoSugerido,
      lucroUnitario,
    };
  }, [form.ingredientes, form.rendimento, form.margem_lucro_desejada, insumosMap]);

  function openNewModal() {
    setEditing(null);
    setForm({
      ...emptyForm,
      ingredientes:
        insumos.length > 0
          ? [{ insumo_id: insumos[0].id, quantidade_usada: '' }]
          : [],
    });
    setModalOpen(true);
  }

  function openEditModal(receita: ReceitaComCusto) {
    setEditing(receita);
    const existing = ingredientesByReceita[receita.id] ?? [];
    setForm({
      nome: receita.nome,
      categoria: receita.categoria ?? 'Gourmet',
      descricao: receita.descricao ?? '',
      rendimento: String(receita.rendimento),
      unidade_rendimento: receita.unidade_rendimento ?? 'un',
      margem_lucro_desejada: String(receita.margem_lucro_desejada),
      ingredientes: existing.map((ing) => ({
        insumo_id: ing.insumo_id,
        quantidade_usada: String(ing.quantidade_usada),
      })),
    });
    setModalOpen(true);
  }

  function addIngredientRow() {
    if (insumos.length === 0) return;
    const usedIds = new Set(form.ingredientes.map((i) => i.insumo_id));
    const nextInsumo = insumos.find((i) => !usedIds.has(i.id)) ?? insumos[0];
    setForm((prev) => ({
      ...prev,
      ingredientes: [
        ...prev.ingredientes,
        { insumo_id: nextInsumo.id, quantidade_usada: '' },
      ],
    }));
  }

  function updateIngredientRow(
    index: number,
    patch: Partial<IngredienteDraft>
  ) {
    setForm((prev) => {
      const next = [...prev.ingredientes];
      next[index] = { ...next[index], ...patch };
      return { ...prev, ingredientes: next };
    });
  }

  function removeIngredientRow(index: number) {
    setForm((prev) => ({
      ...prev,
      ingredientes: prev.ingredientes.filter((_, i) => i !== index),
    }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const rendimento = parseFloat(form.rendimento.replace(',', '.'));
    const margem = parseFloat(form.margem_lucro_desejada.replace(',', '.'));

    if (!form.nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome da receita.' });
      return;
    }
    if (Number.isNaN(rendimento) || rendimento <= 0) {
      setFeedback({
        type: 'error',
        message: 'O rendimento deve ser maior que zero.',
      });
      return;
    }
    if (Number.isNaN(margem) || margem < 0) {
      setFeedback({
        type: 'error',
        message: 'A margem de lucro deve ser igual ou maior que 0%.',
      });
      return;
    }

    // Valida e agrupa ingredientes (evita duplicatas do mesmo insumo)
    const aggregated = new Map<string, number>();
    for (const row of form.ingredientes) {
      if (!row.insumo_id) continue;
      const qtd = parseFloat(row.quantidade_usada.replace(',', '.'));
      if (Number.isNaN(qtd) || qtd <= 0) continue;
      aggregated.set(row.insumo_id, (aggregated.get(row.insumo_id) ?? 0) + qtd);
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const receitaPayload = {
        nome: form.nome.trim(),
        categoria: form.categoria,
        descricao: form.descricao.trim() || null,
        rendimento,
        unidade_rendimento: form.unidade_rendimento.trim() || 'un',
        margem_lucro_desejada: margem,
      };

      let receitaId = editing?.id;

      if (editing) {
        const { error } = await supabase
          .from('receitas')
          .update(receitaPayload)
          .eq('id', editing.id);
        if (error) throw error;

        const { error: delError } = await supabase
          .from('receita_ingredientes')
          .delete()
          .eq('receita_id', editing.id);
        if (delError) throw delError;
      } else {
        const { data, error } = await supabase
          .from('receitas')
          .insert(receitaPayload)
          .select('id')
          .single();
        if (error) throw error;
        receitaId = data.id;
      }

      if (receitaId && aggregated.size > 0) {
        const rows = Array.from(aggregated.entries()).map(
          ([insumo_id, quantidade_usada]) => ({
            receita_id: receitaId,
            insumo_id,
            quantidade_usada,
          })
        );
        const { error: ingError } = await supabase
          .from('receita_ingredientes')
          .insert(rows);
        if (ingError) throw ingError;
      }

      setFeedback({
        type: 'success',
        message: editing
          ? `Receita "${receitaPayload.nome}" atualizada com sucesso!`
          : `Receita "${receitaPayload.nome}" criada com precificação automática!`,
      });
      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar receita.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(receita: ReceitaComCusto) {
    const confirmed = window.confirm(
      `Tem certeza que deseja excluir a receita "${receita.nome}"?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('receitas')
        .delete()
        .eq('id', receita.id);

      if (error) {
        if (error.code === '23503') {
          throw new Error(
            `Não é possível excluir "${receita.nome}" pois já existem lotes de produção registrados com ela.`
          );
        }
        throw error;
      }

      setFeedback({
        type: 'success',
        message: `Receita "${receita.nome}" excluída.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir receita.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Receitas & Precificação
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Monte suas fichas técnicas e descubra o custo unitário e o preço
            sugerido de venda automaticamente.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-md shadow-[#c23b5a]/20 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Receita</span>
        </button>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {insumos.length === 0 && !loading && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-900">
          <p>
            <strong>Dica:</strong> Cadastre seus insumos primeiro para poder
            adicioná-los nas suas receitas e calcular o custo automaticamente.
          </p>
          <Link
            href="/insumos"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 transition-colors"
          >
            Ir para Insumos
          </Link>
        </div>
      )}

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar receita por sabor ou descrição..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/20 focus:border-[#c23b5a] text-sm"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/20 focus:border-[#c23b5a]"
        >
          <option value="todos">Todas as categorias</option>
          {CATEGORIAS_RECEITA.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Lista de Receitas */}
      {loading ? (
        <LoadingState message="Carregando fichas técnicas..." />
      ) : filteredReceitas.length === 0 ? (
        <EmptyState
          icon={BookOpenCheck}
          title={
            receitas.length === 0
              ? 'Nenhuma receita cadastrada ainda'
              : 'Nenhuma receita encontrada'
          }
          description={
            receitas.length === 0
              ? 'Crie sua primeira receita (ex: Dindin de Ninho com Nutella) selecionando os insumos e a margem de lucro desejada.'
              : 'Tente buscar por outro nome ou categoria.'
          }
          actionLabel={receitas.length === 0 ? 'Criar Primeira Receita' : undefined}
          onAction={receitas.length === 0 ? openNewModal : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredReceitas.map((receita) => {
            const ings = ingredientesByReceita[receita.id] ?? [];
            const lucroUnit =
              Number(receita.preco_sugerido_venda) -
              Number(receita.custo_unitario);

            return (
              <div
                key={receita.id}
                className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs hover:shadow-md transition-shadow flex flex-col overflow-hidden"
              >
                <div className="p-5 flex-1 space-y-4">
                  {/* Topo do Card */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#fdf0f3] text-[#c23b5a]">
                        {receita.categoria ?? 'Tradicional'}
                      </span>
                      <h3 className="text-lg font-extrabold text-[#2b1b17] mt-1.5">
                        {receita.nome}
                      </h3>
                      {receita.descricao && (
                        <p className="text-xs text-[#7c675f] mt-0.5 line-clamp-2">
                          {receita.descricao}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(receita)}
                        className="p-2 rounded-xl text-[#6e5a53] hover:text-[#c23b5a] hover:bg-[#fdf0f3] transition-colors cursor-pointer"
                        title="Editar receita"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(receita)}
                        className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        title="Excluir receita"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Métricas principais */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[11px] font-semibold text-[#8c766d]">
                        Custo Total
                      </p>
                      <p className="text-base font-extrabold text-[#2b1b17] mt-0.5">
                        {formatCurrency(receita.custo_total)}
                      </p>
                      <p className="text-[11px] text-[#8c766d]">
                        Rende {formatNumber(receita.rendimento)}{' '}
                        {receita.unidade_rendimento}
                      </p>
                    </div>

                    <div className="p-3 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[11px] font-semibold text-[#8c766d]">
                        Custo Unitário
                      </p>
                      <p className="text-base font-extrabold text-[#2b1b17] mt-0.5">
                        {formatCurrency(receita.custo_unitario)}
                      </p>
                      <p className="text-[11px] text-[#8c766d]">
                        Margem: {formatPercent(receita.margem_lucro_desejada)}
                      </p>
                    </div>
                  </div>

                  {/* Preço Sugerido */}
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50/70 border border-emerald-200/80 flex items-center justify-between">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        Preço Sugerido
                      </p>
                      <p className="text-xs text-emerald-700/80 mt-0.5">
                        Lucro est.: {formatCurrency(lucroUnit)} /{' '}
                        {receita.unidade_rendimento}
                      </p>
                    </div>
                    <p className="text-xl font-extrabold text-emerald-700">
                      {formatCurrency(receita.preco_sugerido_venda)}
                    </p>
                  </div>

                  {/* Ingredientes resumidos */}
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c766d] mb-2 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      Ingredientes ({ings.length})
                    </p>
                    {ings.length === 0 ? (
                      <p className="text-xs text-[#9c867c] italic">
                        Nenhum ingrediente vinculado ainda.
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {ings.slice(0, 4).map((ing) => (
                          <li
                            key={ing.id}
                            className="flex items-center justify-between text-xs text-[#54413b]"
                          >
                            <span className="truncate pr-2">
                              {ing.insumos?.nome ?? 'Insumo'}
                            </span>
                            <span className="font-semibold text-[#2b1b17] shrink-0">
                              {formatNumber(ing.quantidade_usada)}{' '}
                              {ing.insumos?.unidade ?? ''}
                            </span>
                          </li>
                        ))}
                        {ings.length > 4 && (
                          <li className="text-xs font-semibold text-[#c23b5a] pt-0.5">
                            + {ings.length - 4} ingrediente(s)
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Construtor de Receita */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Receita' : 'Nova Receita'}
        subtitle="Adicione os ingredientes e ajuste a margem de lucro para simular o preço ideal."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Nome da Receita *
              </label>
              <input
                type="text"
                required
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                placeholder="Ex: Dindin Gourmet de Ninho com Nutella"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Categoria
              </label>
              <select
                value={form.categoria}
                onChange={(e) =>
                  setForm({ ...form, categoria: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              >
                {CATEGORIAS_RECEITA.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Rendimento *
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                required
                value={form.rendimento}
                onChange={(e) =>
                  setForm({ ...form, rendimento: e.target.value })
                }
                placeholder="Ex: 15"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Unidade do Rendimento
              </label>
              <input
                type="text"
                value={form.unidade_rendimento}
                onChange={(e) =>
                  setForm({ ...form, unidade_rendimento: e.target.value })
                }
                placeholder="Ex: un, pote, caixa"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Margem de Lucro (%) *
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={form.margem_lucro_desejada}
                onChange={(e) =>
                  setForm({ ...form, margem_lucro_desejada: e.target.value })
                }
                placeholder="Ex: 100"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Observações / Modo de Preparo (opcional)
            </label>
            <input
              type="text"
              value={form.descricao}
              onChange={(e) => setForm({ ...form, descricao: e.target.value })}
              placeholder="Ex: Usar 15g de Nutella em cada saquinho antes de encher..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
            />
          </div>

          {/* Lista Dinâmica de Ingredientes */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-[#2b1b17]">
                Ingredientes da Receita
              </label>
              <button
                type="button"
                onClick={addIngredientRow}
                disabled={insumos.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#fdf0f3] hover:bg-[#f9dee5] text-[#c23b5a] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar Ingrediente</span>
              </button>
            </div>

            {insumos.length === 0 ? (
              <p className="text-xs text-[#8c766d] bg-[#faf6f1] p-3 rounded-xl border border-[#efe5da]">
                Você ainda não cadastrou nenhum insumo. Cadastre os insumos na
                aba Insumos para vinculá-los aqui.
              </p>
            ) : form.ingredientes.length === 0 ? (
              <p className="text-xs text-[#8c766d] bg-[#faf6f1] p-3 rounded-xl border border-[#efe5da]">
                Clique em &ldquo;Adicionar Ingrediente&rdquo; para montar a
                ficha técnica.
              </p>
            ) : (
              <div className="space-y-2.5">
                {form.ingredientes.map((row, index) => {
                  const insumo = insumosMap.get(row.insumo_id);
                  const qtd =
                    parseFloat(row.quantidade_usada.replace(',', '.')) || 0;
                  const subtotal = insumo
                    ? qtd * Number(insumo.custo_unitario)
                    : 0;

                  return (
                    <div
                      key={index}
                      className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[#faf6f1] border border-[#efe5da]"
                    >
                      <div className="col-span-12 sm:col-span-6">
                        <select
                          value={row.insumo_id}
                          onChange={(e) =>
                            updateIngredientRow(index, {
                              insumo_id: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm text-[#2b1b17] focus:outline-none focus:border-[#c23b5a]"
                        >
                          {insumos.map((ins) => (
                            <option key={ins.id} value={ins.id}>
                              {ins.nome} ({formatUnitCost(ins.custo_unitario)}/
                              {ins.unidade})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-6 sm:col-span-3 relative">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={row.quantidade_usada}
                          onChange={(e) =>
                            updateIngredientRow(index, {
                              quantidade_usada: e.target.value,
                            })
                          }
                          placeholder="Qtd."
                          className="w-full pl-3 pr-10 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm focus:outline-none focus:border-[#c23b5a]"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8c766d]">
                          {insumo?.unidade ?? ''}
                        </span>
                      </div>

                      <div className="col-span-4 sm:col-span-2 text-right">
                        <span className="text-xs font-bold text-[#2b1b17]">
                          {formatCurrency(subtotal)}
                        </span>
                      </div>

                      <div className="col-span-2 sm:col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => removeIngredientRow(index)}
                          className="p-1.5 rounded-lg text-[#8c766d] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Remover ingrediente"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Simulação de Precificação em Tempo Real */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#2b1b17] to-[#4b252e] text-white grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <p className="text-[11px] text-rose-200/80 font-semibold">
                Custo Total
              </p>
              <p className="text-base font-extrabold mt-0.5">
                {formatCurrency(livePricing.custoTotal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-rose-200/80 font-semibold">
                Custo Unitário
              </p>
              <p className="text-base font-extrabold mt-0.5">
                {formatCurrency(livePricing.custoUnitario)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1">
                <TrendingUp className="w-3 h-3" />
                Lucro / un
              </p>
              <p className="text-base font-extrabold text-emerald-300 mt-0.5">
                {formatCurrency(livePricing.lucroUnitario)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-amber-300 font-semibold flex items-center gap-1">
                <CircleDollarSign className="w-3 h-3" />
                Preço Sugerido
              </p>
              <p className="text-lg font-extrabold text-amber-300 mt-0.5">
                {formatCurrency(livePricing.precoSugerido)}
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
              className="px-6 py-2.5 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving
                ? 'Salvando...'
                : editing
                ? 'Salvar Alterações'
                : 'Salvar Receita'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

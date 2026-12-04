'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Package,
  Plus,
  Search,
  Pencil,
  Trash2,
  AlertTriangle,
  Calculator,
  Boxes,
  Tag,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { Insumo, UnidadeInsumo } from '@/types/database';
import { formatCurrency, formatNumber, formatUnitCost } from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const UNIDADES: { value: UnidadeInsumo; label: string }[] = [
  { value: 'g', label: 'Gramas (g)' },
  { value: 'kg', label: 'Quilos (kg)' },
  { value: 'ml', label: 'Mililitros (ml)' },
  { value: 'l', label: 'Litros (l)' },
  { value: 'un', label: 'Unidade (un)' },
];

interface InsumoFormState {
  nome: string;
  unidade: UnidadeInsumo;
  conteudo_embalagem: string;
  preco_embalagem: string;
  marca: string;
  fornecedor: string;
  estoque_atual: string;
  estoque_minimo: string;
}

const initialForm: InsumoFormState = {
  nome: '',
  unidade: 'g',
  conteudo_embalagem: '1000',
  preco_embalagem: '',
  marca: '',
  fornecedor: '',
  estoque_atual: '0',
  estoque_minimo: '0',
};

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('todos');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Insumo | null>(null);
  const [form, setForm] = useState<InsumoFormState>(initialForm);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchInsumos() {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('insumos')
          .select('*')
          .order('nome', { ascending: true });

        if (error) throw error;
        if (!cancelled) {
          setInsumos((data as Insumo[]) ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar insumos: ${err.message}`
                : 'Erro ao carregar insumos.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchInsumos();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return insumos.filter((item) => {
      const matchesUnit =
        unitFilter === 'todos' || item.unidade === unitFilter;
      const matchesQuery =
        !query ||
        item.nome.toLowerCase().includes(query) ||
        (item.marca ?? '').toLowerCase().includes(query) ||
        (item.fornecedor ?? '').toLowerCase().includes(query);
      return matchesUnit && matchesQuery;
    });
  }, [insumos, search, unitFilter]);

  const lowStockCount = useMemo(
    () =>
      insumos.filter(
        (i) => i.estoque_minimo > 0 && i.estoque_atual <= i.estoque_minimo
      ).length,
    [insumos]
  );

  const previewUnitCost = useMemo(() => {
    const conteudo = parseFloat(form.conteudo_embalagem.replace(',', '.'));
    const preco = parseFloat(form.preco_embalagem.replace(',', '.'));
    if (!conteudo || conteudo <= 0 || Number.isNaN(preco) || preco < 0) {
      return 0;
    }
    return preco / conteudo;
  }, [form.conteudo_embalagem, form.preco_embalagem]);

  function openNewModal() {
    setEditing(null);
    setForm(initialForm);
    setModalOpen(true);
  }

  function openEditModal(item: Insumo) {
    setEditing(item);
    setForm({
      nome: item.nome,
      unidade: item.unidade,
      conteudo_embalagem: String(item.conteudo_embalagem),
      preco_embalagem: String(item.preco_embalagem),
      marca: item.marca ?? '',
      fornecedor: item.fornecedor ?? '',
      estoque_atual: String(item.estoque_atual ?? 0),
      estoque_minimo: String(item.estoque_minimo ?? 0),
    });
    setModalOpen(true);
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const conteudo = parseFloat(form.conteudo_embalagem.replace(',', '.'));
    const preco = parseFloat(form.preco_embalagem.replace(',', '.'));
    const estoqueAtual = parseFloat(form.estoque_atual.replace(',', '.')) || 0;
    const estoqueMinimo =
      parseFloat(form.estoque_minimo.replace(',', '.')) || 0;

    if (!form.nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome do insumo.' });
      return;
    }
    if (Number.isNaN(conteudo) || conteudo <= 0) {
      setFeedback({
        type: 'error',
        message: 'O conteúdo da embalagem deve ser maior que zero.',
      });
      return;
    }
    if (Number.isNaN(preco) || preco < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um preço válido para a embalagem.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        nome: form.nome.trim(),
        unidade: form.unidade,
        conteudo_embalagem: conteudo,
        preco_embalagem: preco,
        marca: form.marca.trim() || null,
        fornecedor: form.fornecedor.trim() || null,
        estoque_atual: Math.max(0, estoqueAtual),
        estoque_minimo: Math.max(0, estoqueMinimo),
      };

      if (editing) {
        const { error } = await supabase
          .from('insumos')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Insumo "${payload.nome}" atualizado! As receitas que usam este item foram recalculadas automaticamente.`,
        });
      } else {
        const { error } = await supabase.from('insumos').insert(payload);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Insumo "${payload.nome}" cadastrado com sucesso!`,
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar insumo.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: Insumo) {
    const confirmed = window.confirm(
      `Tem certeza que deseja excluir o insumo "${item.nome}"?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('insumos')
        .delete()
        .eq('id', item.id);

      if (error) {
        if (error.code === '23503') {
          throw new Error(
            `Não é possível excluir "${item.nome}" porque ele está sendo usado em uma ou mais receitas. Remova-o das receitas primeiro.`
          );
        }
        throw error;
      }

      setFeedback({
        type: 'success',
        message: `Insumo "${item.nome}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir insumo.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Insumos & Ingredientes
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Cadastre o preço da embalagem e o sistema calcula automaticamente o
            custo por grama, ml ou unidade.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#c23b5a] hover:bg-[#a52d49] text-white text-sm font-bold shadow-md shadow-[#c23b5a]/20 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Insumo</span>
        </button>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Cards de resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#fdf0f3] text-[#c23b5a] flex items-center justify-center shrink-0">
            <Boxes className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Insumos Cadastrados
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {insumos.length}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Estoque Baixo
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {lowStockCount}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Tag className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Preço Médio / Embalagem
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {formatCurrency(
                insumos.length > 0
                  ? insumos.reduce((acc, i) => acc + Number(i.preco_embalagem), 0) /
                      insumos.length
                  : 0
              )}
            </p>
          </div>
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
            placeholder="Buscar por nome, marca ou fornecedor..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/20 focus:border-[#c23b5a] text-sm"
          />
        </div>
        <select
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
          className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/20 focus:border-[#c23b5a]"
        >
          <option value="todos">Todas as unidades</option>
          {UNIDADES.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </select>
      </div>

      {/* Tabela */}
      {loading ? (
        <LoadingState message="Carregando seus insumos..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title={
            insumos.length === 0
              ? 'Nenhum insumo cadastrado ainda'
              : 'Nenhum insumo encontrado'
          }
          description={
            insumos.length === 0
              ? 'Cadastre seus ingredientes (como leite condensado, creme de leite, açúcar, saquinhos) para montar suas receitas e calcular o preço de venda.'
              : 'Tente alterar os filtros ou o termo de busca.'
          }
          actionLabel={insumos.length === 0 ? 'Cadastrar Primeiro Insumo' : undefined}
          onAction={insumos.length === 0 ? openNewModal : undefined}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Insumo</th>
                  <th className="py-3.5 px-4">Embalagem</th>
                  <th className="py-3.5 px-4">Preço Embalagem</th>
                  <th className="py-3.5 px-4">Custo por Unidade</th>
                  <th className="py-3.5 px-4">Estoque</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filtered.map((item) => {
                  const isLowStock =
                    item.estoque_minimo > 0 &&
                    item.estoque_atual <= item.estoque_minimo;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#fdfaf6] transition-colors"
                    >
                      <td className="py-4 px-5">
                        <p className="font-bold text-[#2b1b17]">{item.nome}</p>
                        {(item.marca || item.fornecedor) && (
                          <p className="text-xs text-[#8c766d] mt-0.5">
                            {[item.marca, item.fornecedor]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4 font-medium text-[#54413b]">
                        {formatNumber(item.conteudo_embalagem, 2)} {item.unidade}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#2b1b17]">
                        {formatCurrency(item.preco_embalagem)}
                      </td>
                      <td className="py-4 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#fdf0f3] text-[#c23b5a] font-bold text-xs">
                          {formatUnitCost(item.custo_unitario)} / {item.unidade}
                        </span>
                      </td>
                      <td className="py-4 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg ${
                            isLowStock
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-[#f6f1eb] text-[#5c4942]'
                          }`}
                        >
                          {isLowStock && <AlertTriangle className="w-3.5 h-3.5" />}
                          {formatNumber(item.estoque_atual, 2)} {item.unidade}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-[#c23b5a] hover:bg-[#fdf0f3] transition-colors cursor-pointer"
                            title="Editar insumo"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Excluir insumo"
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

      {/* Modal Cadastro / Edição */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Insumo' : 'Novo Insumo'}
        subtitle="Preencha os dados da embalagem comprada para calcular o custo exato."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Nome do Ingrediente *
            </label>
            <input
              type="text"
              required
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Ex: Leite Condensado, Açúcar Cristal, Saquinho 5x24..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Unidade *
              </label>
              <select
                value={form.unidade}
                onChange={(e) =>
                  setForm({ ...form, unidade: e.target.value as UnidadeInsumo })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              >
                {UNIDADES.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Conteúdo ({form.unidade}) *
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={form.conteudo_embalagem}
                onChange={(e) =>
                  setForm({ ...form, conteudo_embalagem: e.target.value })
                }
                placeholder="Ex: 395 ou 1000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Preço Embalagem (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.preco_embalagem}
                onChange={(e) =>
                  setForm({ ...form, preco_embalagem: e.target.value })
                }
                placeholder="Ex: 6.50"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>
          </div>

          {/* Preview do custo unitário */}
          <div className="p-4 rounded-2xl bg-[#fdf0f3] border border-[#f5d0da] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-white text-[#c23b5a] shadow-xs">
                <Calculator className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#9c344d]">
                  Custo Calculado por Unidade
                </p>
                <p className="text-xs text-[#7d4955]">
                  Usado automaticamente nas suas receitas
                </p>
              </div>
            </div>
            <p className="text-lg font-extrabold text-[#c23b5a]">
              {formatUnitCost(previewUnitCost)} / {form.unidade}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Marca (opcional)
              </label>
              <input
                type="text"
                value={form.marca}
                onChange={(e) => setForm({ ...form, marca: e.target.value })}
                placeholder="Ex: Piracanjuba, Itambé..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Fornecedor (opcional)
              </label>
              <input
                type="text"
                value={form.fornecedor}
                onChange={(e) =>
                  setForm({ ...form, fornecedor: e.target.value })
                }
                placeholder="Ex: Atacadão, Assaí..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Estoque Atual ({form.unidade})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.estoque_atual}
                onChange={(e) =>
                  setForm({ ...form, estoque_atual: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Alerta de Estoque Mínimo ({form.unidade})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.estoque_minimo}
                onChange={(e) =>
                  setForm({ ...form, estoque_minimo: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#c23b5a]/25 focus:border-[#c23b5a] text-sm"
              />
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
                : 'Cadastrar Insumo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

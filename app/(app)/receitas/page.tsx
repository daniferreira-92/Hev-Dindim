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
  Clock,
  Package,
  Briefcase,
  Percent,
  SlidersHorizontal,
  Flame,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  ConfiguracaoGlobal,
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
import {
  calculateGlobalCosts,
  calculateRecipePricing,
  DEFAULT_GLOBAL_CONFIG,
  formatHoursToLabel,
} from '@/utils/pricing';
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

const TEMPO_PRESETS = [
  { label: '30 min', hours: '0.5' },
  { label: '45 min', hours: '0.75' },
  { label: '1h', hours: '1' },
  { label: '1h30', hours: '1.5' },
  { label: '2h', hours: '2' },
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
  requer_fogo: boolean;
  tempo_preparo_horas: string;
  margem_lucro_desejada: string;
  ingredientes: IngredienteDraft[];
}

const emptyForm: ReceitaFormState = {
  nome: '',
  categoria: 'Gourmet',
  descricao: '',
  rendimento: '12',
  unidade_rendimento: 'un',
  requer_fogo: false,
  tempo_preparo_horas: '1',
  margem_lucro_desejada: '25',
  ingredientes: [],
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function ReceitasPage() {
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [ingredientesByReceita, setIngredientesByReceita] = useState<
    Record<string, ReceitaIngrediente[]>
  >({});
  const [globalConfig, setGlobalConfig] = useState<ConfiguracaoGlobal | null>(
    null
  );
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
        const [receitasRes, insumosRes, ingRes, bizRes] = await Promise.all([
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
          supabase
            .from('configuracoes_globais')
            .select('*')
            .eq('id', 1)
            .maybeSingle(),
        ]);

        if (receitasRes.error) throw receitasRes.error;
        if (insumosRes.error) throw insumosRes.error;
        if (ingRes.error) throw ingRes.error;
        if (bizRes.error) throw bizRes.error;

        if (!cancelled) {
          setReceitas((receitasRes.data as ReceitaComCusto[]) ?? []);
          setInsumos((insumosRes.data as Insumo[]) ?? []);
          setGlobalConfig((bizRes.data as ConfiguracaoGlobal | null) ?? null);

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

  const globalSummary = useMemo(() => {
    if (globalConfig) {
      return calculateGlobalCosts({
        fatura_agua: Number(globalConfig.fatura_agua),
        percentual_rateio_agua: Number(globalConfig.percentual_rateio_agua),
        tarifa_kwh: Number(globalConfig.tarifa_kwh),
        consumo_freezer_kwh: Number(globalConfig.consumo_freezer_kwh),
        percentual_uso_freezer: Number(globalConfig.percentual_uso_freezer),
        consumo_liquidificador_kwh: Number(
          globalConfig.consumo_liquidificador_kwh
        ),
        meta_vendas_mensal: Number(globalConfig.meta_vendas_mensal),
        valor_botijao_gas: Number(globalConfig.valor_botijao_gas),
        custo_gas_por_lote: Number(globalConfig.custo_gas_por_lote),
        salario_desejado: Number(globalConfig.salario_desejado),
        dias_trabalhados: Number(globalConfig.dias_trabalhados),
        horas_trabalhadas_dia: Number(globalConfig.horas_trabalhadas_dia),
      });
    }
    return calculateGlobalCosts(DEFAULT_GLOBAL_CONFIG);
  }, [globalConfig]);

  const insumosMap = useMemo(() => {
    const map = new Map<string, Insumo>();
    insumos.forEach((i) => map.set(i.id, i));
    return map;
  }, [insumos]);

  const filteredReceitas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receitas.filter((r) => {
      const matchCat =
        categoryFilter === 'todos' ||
        (r.categoria ?? 'Outros') === categoryFilter;
      const matchQ =
        !q ||
        r.nome.toLowerCase().includes(q) ||
        (r.descricao ?? '').toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [receitas, search, categoryFilter]);

  const livePricing = useMemo(() => {
    const somaIngredientes = form.ingredientes.reduce((sum, item) => {
      const insumo = insumosMap.get(item.insumo_id);
      const qtd = parseNum(item.quantidade_usada);
      if (!insumo || qtd <= 0) return sum;
      return sum + qtd * Number(insumo.custo_unitario);
    }, 0);

    return calculateRecipePricing({
      somaIngredientes,
      rendimento: parseNum(form.rendimento),
      tempoPreparoHoras: parseNum(form.tempo_preparo_horas),
      margemLucroDesejada: parseNum(form.margem_lucro_desejada),
      requerFogo: form.requer_fogo,
      custoFixoUnitarioGlobal: globalSummary.custoFixoUnitario,
      custoGasPorLote: globalSummary.custoGasPorLote,
      custoMaoObraHora: globalSummary.maoDeObraHora,
    });
  }, [
    form.ingredientes,
    form.rendimento,
    form.tempo_preparo_horas,
    form.margem_lucro_desejada,
    form.requer_fogo,
    insumosMap,
    globalSummary,
  ]);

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
      requer_fogo: Boolean(receita.requer_fogo),
      tempo_preparo_horas: String(receita.tempo_preparo_horas ?? 1),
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

    const rendimento = parseNum(form.rendimento);
    const tempoHoras = parseNum(form.tempo_preparo_horas);
    const margem = parseNum(form.margem_lucro_desejada);

    if (!form.nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome da receita.' });
      return;
    }
    if (rendimento <= 0) {
      setFeedback({
        type: 'error',
        message: 'O rendimento deve ser maior que zero.',
      });
      return;
    }
    if (tempoHoras < 0) {
      setFeedback({
        type: 'error',
        message: 'O tempo de preparo não pode ser negativo.',
      });
      return;
    }
    if (margem < 0) {
      setFeedback({
        type: 'error',
        message: 'A margem de lucro deve ser igual ou maior que 0%.',
      });
      return;
    }

    // Agrupa ingredientes (evita duplicatas do mesmo insumo)
    const aggregated = new Map<string, number>();
    for (const row of form.ingredientes) {
      if (!row.insumo_id) continue;
      const qtd = parseNum(row.quantidade_usada);
      if (qtd <= 0) continue;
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
        rendimento_esperado: Math.max(1, Math.round(rendimento)),
        unidade_rendimento: form.unidade_rendimento.trim() || 'un',
        requer_fogo: form.requer_fogo,
        tempo_preparo_horas: tempoHoras,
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
          ? `Receita "${receitaPayload.nome}" atualizada com precificação por Custo/Hora!`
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
            `Não é possível excluir "${receita.nome}" pois já existem lotes ou vendas registrados com ela.`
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
            Precificação completa somando insumos, custos fixos rateados por
            hora e sua mão de obra (pró-labore).
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer"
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

      {/* Faixa informativa dos Ajustes Globais ativos */}
      {!loading && (
        <div className="bg-white rounded-2xl border border-[#eae0d5] px-5 py-3.5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[#2b1b17]">
              <Clock className="w-4 h-4 text-brand" />
              Custos Globais ativos:
            </span>
            <span className="text-[#54413b]">
              Água/Luz:{' '}
              <strong className="text-[#2b1b17]">
                {formatUnitCost(globalSummary.custoFixoUnitario)}/un
              </strong>
            </span>
            <span className="text-[#54413b]">
              Gás/lote:{' '}
              <strong className="text-[#2b1b17]">
                {formatCurrency(globalSummary.custoGasPorLote)}
              </strong>
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-brand-soft text-brand font-bold">
              Mão de Obra: {formatCurrency(globalSummary.maoDeObraHora)}/h
            </span>
          </div>
          <Link
            href="/configuracoes"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand hover:underline shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Ajustar Custos Globais</span>
          </Link>
        </div>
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
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand text-sm"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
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
              ? 'Crie sua primeira receita (ex: Dindin de Ninho com Nutella) selecionando os insumos, o tempo de preparo e a margem desejada.'
              : 'Tente buscar por outro nome ou categoria.'
          }
          actionLabel={
            receitas.length === 0 ? 'Criar Primeira Receita' : undefined
          }
          onAction={receitas.length === 0 ? openNewModal : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredReceitas.map((receita) => {
            const ings = ingredientesByReceita[receita.id] ?? [];

            return (
              <div
                key={receita.id}
                className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs hover:shadow-md transition-shadow flex flex-col overflow-hidden"
              >
                <div className="p-5 flex-1 space-y-4">
                  {/* Topo do Card */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand-soft text-brand">
                          {receita.categoria ?? 'Tradicional'}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#f5efe8] text-[#5c4942]">
                          <Clock className="w-3 h-3" />
                          {formatHoursToLabel(receita.tempo_preparo_horas)}
                        </span>
                        {receita.requer_fogo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                            <Flame className="w-3 h-3" />
                            Gás
                          </span>
                        )}
                      </div>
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
                        className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                        title="Abrir detalhamento e editar receita"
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

                  {/* Quebra de Custo Unitário */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                        Insumos/un
                      </p>
                      <p className="text-sm font-extrabold text-[#2b1b17] mt-0.5">
                        {formatCurrency(receita.custo_insumos_unidade)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                        Fixo+M.O./un
                      </p>
                      <p className="text-sm font-extrabold text-[#2b1b17] mt-0.5">
                        {formatCurrency(receita.custo_tempo_unidade)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                        Custo Total/un
                      </p>
                      <p className="text-sm font-extrabold text-brand mt-0.5">
                        {formatCurrency(receita.custo_total_unitario)}
                      </p>
                    </div>
                  </div>

                  {/* Preço Sugerido + Lucro Real */}
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50/70 border border-emerald-200/80 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        Preço Sugerido
                      </p>
                      <p className="text-xs text-emerald-800/85 mt-0.5">
                        Lucro:{' '}
                        <strong>
                          {formatCurrency(receita.lucro_liquido_unidade)}
                        </strong>{' '}
                        ({formatPercent(receita.porcentagem_lucro_real)} real)
                      </p>
                    </div>
                    <p className="text-xl font-extrabold text-emerald-700 shrink-0">
                      {formatCurrency(receita.preco_sugerido_venda)}
                    </p>
                  </div>

                  {/* Rodapé de rendimento + ingredientes */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#8c766d] mb-2">
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5" />
                        Ingredientes ({ings.length})
                      </span>
                      <span>
                        Rende {formatNumber(receita.rendimento)}{' '}
                        {receita.unidade_rendimento}
                      </span>
                    </div>
                    {ings.length === 0 ? (
                      <p className="text-xs text-[#9c867c] italic">
                        Nenhum ingrediente vinculado ainda.
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {ings.slice(0, 3).map((ing) => (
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
                        {ings.length > 3 && (
                          <li className="text-xs font-semibold text-brand pt-0.5">
                            + {ings.length - 3} ingrediente(s)
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Botão rápido de detalhamento */}
                <button
                  type="button"
                  onClick={() => openEditModal(receita)}
                  className="w-full py-2.5 px-5 bg-[#fcfaf7] hover:bg-brand-soft border-t border-[#f0e7dd] text-xs font-bold text-[#5b4740] hover:text-brand transition-colors cursor-pointer"
                >
                  Abrir Detalhamento Completo & Editar
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Construtor de Receita + Card de Detalhamento Estilo Dashboard */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Detalhamento & Edição da Receita' : 'Nova Receita'}
        subtitle="Informe os ingredientes, o tempo de preparo e a margem desejada para ver a formação completa do preço."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {/* Linha 1: Nome + Categoria */}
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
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
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              >
                {CATEGORIAS_RECEITA.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Linha 2: Rendimento + Unidade + Tempo de Preparo + Margem */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
                placeholder="Ex: 12"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Unidade
              </label>
              <input
                type="text"
                value={form.unidade_rendimento}
                onChange={(e) =>
                  setForm({ ...form, unidade_rendimento: e.target.value })
                }
                placeholder="un, pote..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Tempo de Preparo (h) *
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                required
                value={form.tempo_preparo_horas}
                onChange={(e) =>
                  setForm({ ...form, tempo_preparo_horas: e.target.value })
                }
                placeholder="Ex: 1 ou 0.5"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Equivale a{' '}
                <strong>
                  {formatHoursToLabel(parseNum(form.tempo_preparo_horas))}
                </strong>
              </p>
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
                placeholder="Ex: 25"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
              <p className="text-[11px] text-[#8c766d] mt-1">
                Sobre o custo total
              </p>
            </div>
          </div>

          {/* Atalhos rápidos de tempo + Toggle Requer Fogo */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-[#8c766d] mr-1">
                Atalhos de tempo:
              </span>
              {TEMPO_PRESETS.map((preset) => {
                const active =
                  Math.abs(
                    parseNum(form.tempo_preparo_horas) -
                      parseFloat(preset.hours)
                  ) < 0.01;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setForm({ ...form, tempo_preparo_horas: preset.hours })
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-brand text-white'
                        : 'bg-[#f5efe8] text-[#5b4740] hover:bg-brand-soft hover:text-brand'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({ ...prev, requer_fogo: !prev.requer_fogo }))
              }
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer shrink-0 ${
                form.requer_fogo
                  ? 'bg-orange-50 border-orange-300 text-orange-700'
                  : 'bg-[#fcfaf7] border-[#e2d6c8] text-[#6e5a53]'
              }`}
            >
              <Flame className="w-4 h-4" />
              <span>
                {form.requer_fogo
                  ? 'Vai ao fogo (Soma Gás)'
                  : 'Não vai ao fogo'}
              </span>
            </button>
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
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
            />
          </div>

          {/* Lista Dinâmica de Ingredientes */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-[#2b1b17]">
                Ingredientes da Receita ({form.ingredientes.length})
              </label>
              <button
                type="button"
                onClick={addIngredientRow}
                disabled={insumos.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-soft hover:bg-brand-soft-hover text-brand text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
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
                  const qtd = parseNum(row.quantidade_usada);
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
                          className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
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
                          className="w-full pl-3 pr-10 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm focus:outline-none focus:border-brand"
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

          {/* ============================================================== */}
          {/* CARD DE DETALHAMENTO ESTILO DASHBOARD (CUSTO POR HORA + LUCRO) */}
          {/* ============================================================== */}
          <div className="rounded-2xl border border-[#e8ddd1] bg-[#fcfaf7] overflow-hidden shadow-xs">
            {/* Faixa Superior: Preço Sugerido + Custo Total */}
            <div className="brand-hero-gradient px-5 py-4 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/80 flex items-center gap-1.5">
                  <CircleDollarSign className="w-3.5 h-3.5 text-amber-300" />
                  Preço de Venda Sugerido (por {form.unidade_rendimento || 'un'})
                </p>
                <p className="text-3xl font-extrabold text-amber-300 mt-1">
                  {formatCurrency(livePricing.precoVendaSugerido)}
                </p>
              </div>
              <div className="flex items-center gap-5 text-right">
                <div>
                  <p className="text-[11px] text-white/75 font-semibold">
                    Custo Total Unitário
                  </p>
                  <p className="text-lg font-extrabold text-white">
                    {formatCurrency(livePricing.custoTotalUnitario)}
                  </p>
                </div>
                <div className="pl-5 border-l border-white/20">
                  <p className="text-[11px] text-white/75 font-semibold">
                    Custo da Receita (Lote)
                  </p>
                  <p className="text-lg font-extrabold text-white">
                    {formatCurrency(livePricing.custoTotalLote)}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Barra Visual de Composição do Preço */}
              {livePricing.precoVendaSugerido > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#6e5a53]">
                    <span>Composição do Preço de Venda</span>
                    <span>100%</span>
                  </div>
                  <div className="h-3 w-full rounded-full overflow-hidden flex bg-[#ede4da]">
                    <div
                      className="bg-amber-500 transition-all duration-300"
                      style={{ width: `${livePricing.shareInsumosPct}%` }}
                      title={`Insumos: ${formatPercent(
                        livePricing.shareInsumosPct
                      )}`}
                    />
                    <div
                      className="bg-blue-500 transition-all duration-300"
                      style={{ width: `${livePricing.shareTempoPct}%` }}
                      title={`Custo Fixo + Mão de Obra: ${formatPercent(
                        livePricing.shareTempoPct
                      )}`}
                    />
                    <div
                      className="bg-emerald-500 transition-all duration-300"
                      style={{ width: `${livePricing.shareLucroPct}%` }}
                      title={`Lucro Líquido Real: ${formatPercent(
                        livePricing.shareLucroPct
                      )}`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#6e5a53]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                      Insumos ({formatPercent(livePricing.shareInsumosPct)})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                      Fixo + Mão de Obra (
                      {formatPercent(livePricing.shareTempoPct)})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      Lucro Líquido Real (
                      {formatPercent(livePricing.porcentagemLucroReal)})
                    </span>
                  </div>
                </div>
              )}

              {/* 4 Blocos de Detalhamento Exato */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* 1. Custo de Insumos */}
                <div className="p-3.5 rounded-xl bg-white border border-[#eae0d5] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                      Custo de Insumos
                    </span>
                    <Package className="w-4 h-4 text-amber-600" />
                  </div>
                  <p className="text-lg font-extrabold text-[#2b1b17]">
                    {formatCurrency(livePricing.custoInsumosUnidade)}
                    <span className="text-[11px] font-semibold text-[#8c766d] ml-1">
                      /un
                    </span>
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    Lote: {formatCurrency(livePricing.custoInsumosTotal)}
                  </p>
                </div>

                {/* 2. Custo Fixo + Mão de Obra */}
                <div className="p-3.5 rounded-xl bg-white border border-[#eae0d5] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                      Fixo + Mão de Obra
                    </span>
                    <Briefcase className="w-4 h-4 text-blue-600" />
                  </div>
                  <p className="text-lg font-extrabold text-[#2b1b17]">
                    {formatCurrency(livePricing.custoTempoUnidade)}
                    <span className="text-[11px] font-semibold text-[#8c766d] ml-1">
                      /un
                    </span>
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    Água/Luz {formatUnitCost(livePricing.custoFixoUnidade)}
                    {livePricing.custoGasUnidade > 0
                      ? ` • Gás ${formatUnitCost(livePricing.custoGasUnidade)}`
                      : ''}{' '}
                    • M.O. {formatCurrency(livePricing.custoMaoObraUnidade)}
                  </p>
                </div>

                {/* 3. Lucro Líquido */}
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Lucro Líquido
                    </span>
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                  </div>
                  <p className="text-lg font-extrabold text-emerald-700">
                    {formatCurrency(livePricing.lucroLiquidoUnidade)}
                    <span className="text-[11px] font-semibold text-emerald-700/80 ml-1">
                      /un
                    </span>
                  </p>
                  <p className="text-[11px] text-emerald-800/80">
                    Lote: {formatCurrency(livePricing.lucroLiquidoLote)}
                  </p>
                </div>

                {/* 4. Porcentagem de Lucro Real */}
                <div className="p-3.5 rounded-xl bg-brand-soft border border-brand-border space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-brand">
                      Lucro Real (%)
                    </span>
                    <Percent className="w-4 h-4 text-brand" />
                  </div>
                  <p className="text-lg font-extrabold text-brand">
                    {formatPercent(livePricing.porcentagemLucroReal)}
                  </p>
                  <p className="text-[11px] text-[#6e5a53]">
                    Sobre o preço de venda
                  </p>
                </div>
              </div>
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
                : 'Salvar Receita'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

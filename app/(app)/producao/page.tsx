'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Factory,
  Search,
  Pencil,
  Trash2,
  TrendingUp,
  CircleDollarSign,
  PackageCheck,
  Calculator,
  Flame,
  Droplets,
  Package,
  Briefcase,
  Box,
  Sparkles,
  Sliders,
  RotateCcw,
  Save,
  CheckCircle2,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  ConfiguracaoGlobal,
  Insumo,
  Producao,
  ReceitaComCusto,
  StatusProducao,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  formatUnitCost,
  generateBatchCode,
  getTodayISO,
} from '@/utils/format';
import {
  calculateBatchCosting,
  calculateGlobalCosts,
  DEFAULT_GLOBAL_CONFIG,
  formatHoursToLabel,
  type GlobalCostInputs,
} from '@/utils/pricing';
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

interface LoteFormState {
  data_producao: string;
  receita_id: string;
  lote: string;
  quantidade_real_produzida: string;
  custo_total_insumos_lote: string;
  custo_embalagem_unidade: string;
  tempo_preparo_horas: string;
  requer_fogo: boolean;
  margem_lucro_desejada: string;
  preco_venda_definido: string;
  status: StatusProducao;
  observacoes: string;
  lancar_financeiro: boolean;
}

const emptyForm: LoteFormState = {
  data_producao: '',
  receita_id: '',
  lote: '',
  quantidade_real_produzida: '12',
  custo_total_insumos_lote: '0',
  custo_embalagem_unidade: '0.10',
  tempo_preparo_horas: '1',
  requer_fogo: false,
  margem_lucro_desejada: '35',
  preco_venda_definido: '',
  status: 'concluido',
  observacoes: '',
  lancar_financeiro: false,
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function ProducaoPage() {
  const [lotes, setLotes] = useState<Producao[]>([]);
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [globalConfig, setGlobalConfig] = useState<GlobalCostInputs>(
    DEFAULT_GLOBAL_CONFIG
  );
  const [suggestedPackagingCost, setSuggestedPackagingCost] =
    useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');

  const [editing, setEditing] = useState<Producao | null>(null);
  const [form, setForm] = useState<LoteFormState>(emptyForm);
  const [formInitialized, setFormInitialized] = useState(false);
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
        const [lotesRes, receitasRes, globalRes, insRes] = await Promise.all([
          supabase
            .from('producao')
            .select(
              '*, receitas(id, nome, unidade_rendimento, requer_fogo, tempo_preparo_horas)'
            )
            .order('data_producao', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('vw_receitas_custos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('configuracoes_globais')
            .select('*')
            .eq('id', 1)
            .maybeSingle(),
          supabase.from('insumos').select('nome, custo_unitario'),
        ]);

        if (lotesRes.error) throw lotesRes.error;
        if (receitasRes.error) throw receitasRes.error;
        if (globalRes.error) throw globalRes.error;

        if (!cancelled) {
          const loadedLotes = (lotesRes.data as Producao[]) ?? [];
          const loadedReceitas = (receitasRes.data as ReceitaComCusto[]) ?? [];
          const loadedGlobal = globalRes.data as ConfiguracaoGlobal | null;

          setLotes(loadedLotes);
          setReceitas(loadedReceitas);

          const activeGlobal: GlobalCostInputs = loadedGlobal
            ? {
                fatura_agua: Number(loadedGlobal.fatura_agua),
                percentual_rateio_agua: Number(
                  loadedGlobal.percentual_rateio_agua
                ),
                tarifa_kwh: Number(loadedGlobal.tarifa_kwh),
                consumo_freezer_kwh: Number(loadedGlobal.consumo_freezer_kwh),
                percentual_uso_freezer: Number(
                  loadedGlobal.percentual_uso_freezer
                ),
                consumo_liquidificador_kwh: Number(
                  loadedGlobal.consumo_liquidificador_kwh
                ),
                meta_vendas_mensal: Number(loadedGlobal.meta_vendas_mensal),
                valor_botijao_gas: Number(loadedGlobal.valor_botijao_gas),
                custo_gas_por_lote: Number(loadedGlobal.custo_gas_por_lote),
                salario_desejado: Number(loadedGlobal.salario_desejado),
                dias_trabalhados: Number(loadedGlobal.dias_trabalhados),
                horas_trabalhadas_dia: Number(
                  loadedGlobal.horas_trabalhadas_dia
                ),
              }
            : DEFAULT_GLOBAL_CONFIG;

          setGlobalConfig(activeGlobal);

          // Detecta automaticamente custo unitário de saquinho + adesivo cadastrados em Insumos
          let packCost = 0;
          const insList =
            (insRes.data as Pick<Insumo, 'nome' | 'custo_unitario'>[]) ?? [];
          for (const ins of insList) {
            const n = ins.nome.toLowerCase();
            if (
              n.includes('saco') ||
              n.includes('embalagem') ||
              n.includes('adesivo')
            ) {
              packCost += Number(ins.custo_unitario);
            }
          }
          setSuggestedPackagingCost(packCost);

          if (!formInitialized) {
            const first = loadedReceitas[0];
            const initialPack = packCost > 0 ? packCost : 0.1;
            const qtdInit = first
              ? Number(first.rendimento_esperado || first.rendimento || 12)
              : 12;
            const insInit = first ? Number(first.custo_insumos_total || 0) : 0;
            const tempoInit = first
              ? Number(first.tempo_preparo_horas ?? 1)
              : 1;
            const fogoInit = Boolean(first?.requer_fogo);
            const margemInit = first
              ? Number(first.margem_lucro_desejada ?? 35)
              : 35;

            const calc = calculateBatchCosting({
              globalConfig: activeGlobal,
              quantidadeRealProduzida: qtdInit,
              custoTotalInsumosLote: insInit,
              custoEmbalagemUnidade: initialPack,
              requerFogo: fogoInit,
              tempoPreparoHoras: tempoInit,
              margemLucroDesejada: margemInit,
            });

            setForm({
              data_producao: getTodayISO(),
              receita_id: first?.id ?? '',
              lote: generateBatchCode(loadedLotes.length),
              quantidade_real_produzida: String(qtdInit),
              custo_total_insumos_lote: insInit.toFixed(2),
              custo_embalagem_unidade: initialPack.toFixed(4),
              tempo_preparo_horas: String(tempoInit),
              requer_fogo: fogoInit,
              margem_lucro_desejada: String(margemInit),
              preco_venda_definido: calc.precoSugerido.toFixed(2),
              status: 'concluido',
              observacoes: '',
              lancar_financeiro: false,
            });
            setFormInitialized(true);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar lotes de produção: ${err.message}`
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
  }, [refreshKey, formInitialized]);

  const receitasMap = useMemo(() => {
    const map = new Map<string, ReceitaComCusto>();
    receitas.forEach((r) => map.set(r.id, r));
    return map;
  }, [receitas]);

  const globalSummary = useMemo(
    () => calculateGlobalCosts(globalConfig),
    [globalConfig]
  );

  // Memória de Cálculo em Tempo Real
  const memory = useMemo(() => {
    const precoDefinidoTrim = form.preco_venda_definido.trim();
    const precoDefinidoNum =
      precoDefinidoTrim !== '' ? parseNum(precoDefinidoTrim) : null;

    return calculateBatchCosting({
      globalConfig,
      quantidadeRealProduzida: parseNum(form.quantidade_real_produzida),
      custoTotalInsumosLote: parseNum(form.custo_total_insumos_lote),
      custoEmbalagemUnidade: parseNum(form.custo_embalagem_unidade),
      requerFogo: form.requer_fogo,
      tempoPreparoHoras: parseNum(form.tempo_preparo_horas),
      margemLucroDesejada: parseNum(form.margem_lucro_desejada),
      precoVendaDefinido: precoDefinidoNum,
    });
  }, [globalConfig, form]);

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

  function handleSelectRecipe(receitaId: string) {
    const rec = receitasMap.get(receitaId);
    if (!rec) {
      setForm((prev) => ({ ...prev, receita_id: receitaId }));
      return;
    }

    const qtd = Number(rec.rendimento_esperado || rec.rendimento || 12);
    const insTotal = Number(rec.custo_insumos_total || 0);
    const tempo = Number(rec.tempo_preparo_horas ?? 1);
    const fogo = Boolean(rec.requer_fogo);
    const margem = Number(rec.margem_lucro_desejada ?? 35);
    const emb = parseNum(form.custo_embalagem_unidade);

    const calc = calculateBatchCosting({
      globalConfig,
      quantidadeRealProduzida: qtd,
      custoTotalInsumosLote: insTotal,
      custoEmbalagemUnidade: emb,
      requerFogo: fogo,
      tempoPreparoHoras: tempo,
      margemLucroDesejada: margem,
    });

    setForm((prev) => ({
      ...prev,
      receita_id: receitaId,
      quantidade_real_produzida: String(qtd),
      custo_total_insumos_lote: insTotal.toFixed(2),
      tempo_preparo_horas: String(tempo),
      requer_fogo: fogo,
      margem_lucro_desejada: String(margem),
      preco_venda_definido: calc.precoSugerido.toFixed(2),
    }));
  }

  function resetToNewBatch() {
    setEditing(null);
    const first = receitas[0];
    const pack = suggestedPackagingCost > 0 ? suggestedPackagingCost : 0.1;
    const qtd = first
      ? Number(first.rendimento_esperado || first.rendimento || 12)
      : 12;
    const ins = first ? Number(first.custo_insumos_total || 0) : 0;
    const tempo = first ? Number(first.tempo_preparo_horas ?? 1) : 1;
    const fogo = Boolean(first?.requer_fogo);
    const margem = first ? Number(first.margem_lucro_desejada ?? 35) : 35;

    const calc = calculateBatchCosting({
      globalConfig,
      quantidadeRealProduzida: qtd,
      custoTotalInsumosLote: ins,
      custoEmbalagemUnidade: pack,
      requerFogo: fogo,
      tempoPreparoHoras: tempo,
      margemLucroDesejada: margem,
    });

    setForm({
      data_producao: getTodayISO(),
      receita_id: first?.id ?? '',
      lote: generateBatchCode(lotes.length),
      quantidade_real_produzida: String(qtd),
      custo_total_insumos_lote: ins.toFixed(2),
      custo_embalagem_unidade: pack.toFixed(4),
      tempo_preparo_horas: String(tempo),
      requer_fogo: fogo,
      margem_lucro_desejada: String(margem),
      preco_venda_definido: calc.precoSugerido.toFixed(2),
      status: 'concluido',
      observacoes: '',
      lancar_financeiro: false,
    });
  }

  function handleEditBatch(item: Producao) {
    setEditing(item);
    const rec = receitasMap.get(item.receita_id);
    setForm({
      data_producao: item.data_producao,
      receita_id: item.receita_id,
      lote: item.lote,
      quantidade_real_produzida: String(item.quantidade_real),
      custo_total_insumos_lote: Number(
        item.custo_total_insumos_lote || item.custo_total_producao
      ).toFixed(2),
      custo_embalagem_unidade: Number(
        item.custo_embalagem_unidade || 0
      ).toFixed(4),
      tempo_preparo_horas: String(
        item.tempo_preparo_horas_lote ?? rec?.tempo_preparo_horas ?? 1
      ),
      requer_fogo:
        Number(item.custo_gas_unitario_lote || 0) > 0 ||
        Boolean(rec?.requer_fogo),
      margem_lucro_desejada: String(rec?.margem_lucro_desejada ?? 35),
      preco_venda_definido: Number(
        item.preco_venda_definido || item.valor_unitario_venda
      ).toFixed(2),
      status: item.status,
      observacoes: item.observacoes ?? '',
      lancar_financeiro: false,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const qtd = parseNum(form.quantidade_real_produzida);
    const insumosLote = parseNum(form.custo_total_insumos_lote);
    const embalagemUn = parseNum(form.custo_embalagem_unidade);
    const tempoHoras = parseNum(form.tempo_preparo_horas);
    const precoDefinido =
      form.preco_venda_definido.trim() !== ''
        ? parseNum(form.preco_venda_definido)
        : memory.precoSugerido;

    if (!form.receita_id) {
      setFeedback({ type: 'error', message: 'Selecione a receita do lote.' });
      return;
    }
    if (!form.lote.trim()) {
      setFeedback({ type: 'error', message: 'Informe o código do lote.' });
      return;
    }
    if (qtd <= 0) {
      setFeedback({
        type: 'error',
        message: 'A quantidade real produzida deve ser maior que zero.',
      });
      return;
    }
    if (insumosLote < 0 || embalagemUn < 0 || precoDefinido < 0) {
      setFeedback({
        type: 'error',
        message: 'Os valores financeiros não podem ser negativos.',
      });
      return;
    }

    const custoTotalRealLote =
      Math.round(memory.custoTotalRealLote * 100) / 100;

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        data_producao: form.data_producao || getTodayISO(),
        receita_id: form.receita_id,
        lote: form.lote.trim(),
        quantidade_real: qtd,
        custo_total_insumos_lote: Math.round(insumosLote * 100) / 100,
        custo_embalagem_unidade: Math.round(embalagemUn * 10000) / 10000,
        custo_fixo_unitario_lote:
          Math.round(memory.custoFixoUnitario * 10000) / 10000,
        custo_gas_unitario_lote:
          Math.round(memory.custoGasUnitario * 10000) / 10000,
        custo_mao_obra_unitario_lote:
          Math.round(memory.maoDeObraUnitaria * 10000) / 10000,
        tempo_preparo_horas_lote: tempoHoras,
        preco_sugerido_unitario: Math.round(memory.precoSugerido * 100) / 100,
        preco_venda_definido: Math.round(precoDefinido * 100) / 100,
        custo_total_producao: custoTotalRealLote,
        valor_unitario_venda: Math.round(precoDefinido * 100) / 100,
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
          message: `Lote "${payload.lote}" atualizado com a nova memória de cálculo!`,
        });
        setEditing(null);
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
            data_lancamento: payload.data_producao,
            tipo: 'receita',
            categoria: 'Venda de Lote',
            descricao: `Lote ${payload.lote} - ${receitaNome} (${formatNumber(
              qtd
            )} un)`,
            valor: Number(inserted.faturamento),
            status: form.status === 'concluido' ? 'pago' : 'pendente',
            producao_id: inserted.id,
          });
          if (finError) throw finError;
        }

        setFeedback({
          type: 'success',
          message: form.lancar_financeiro
            ? `Lote "${payload.lote}" lançado (${formatNumber(
                qtd
              )} un) e faturamento enviado ao Financeiro!`
            : `Lote "${payload.lote}" lançado com sucesso! Custo real: ${formatCurrency(
                memory.custoTotalUnitario
              )}/un.`,
        });
      }

      setForm((prev) => ({
        ...prev,
        lote: generateBatchCode(lotes.length + 1),
        observacoes: '',
      }));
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

      if (editing?.id === item.id) {
        resetToNewBatch();
      }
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

  const selectedRecipe = receitasMap.get(form.receita_id);

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Lançar Lote de Produção
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Informe o rendimento real e veja na hora o custo unitário exato com
            insumos, embalagem, água, energia, gás e mão de obra.
          </p>
        </div>

        <Link
          href="/configuracoes"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-colors self-start sm:self-auto"
        >
          <Sliders className="w-4 h-4 text-brand" />
          <span>
            Ajustes Globais (Fixo {formatUnitCost(globalSummary.custoFixoUnitario)}
            /un)
          </span>
        </Link>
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
            <strong>Antes de lançar um lote:</strong> cadastre pelo menos uma
            receita na aba Receitas para puxar os ingredientes automaticamente.
          </p>
          <Link
            href="/receitas"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
          >
            Ir para Receitas
          </Link>
        </div>
      )}

      {/* ================================================================= */}
      {/* WORKSPACE COMERCIAL: FORMULÁRIO (ESQ) + MEMÓRIA DE CÁLCULO (DIR) */}
      {/* ================================================================= */}
      {loading ? (
        <LoadingState message="Carregando custos globais e receitas..." />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Coluna Esquerda (7/12): Formulário de Lançamento */}
          <form
            onSubmit={handleSave}
            className="xl:col-span-7 bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5"
          >
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#f3ebe2]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                  <Factory className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#2b1b17]">
                    {editing
                      ? `Editando Lote ${editing.lote}`
                      : 'Dados do Lote Produzido'}
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    Preencha o que realmente rendeu na sua cozinha hoje.
                  </p>
                </div>
              </div>

              {editing && (
                <button
                  type="button"
                  onClick={resetToNewBatch}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f5efe8] hover:bg-[#ebe1d5] text-xs font-bold text-[#54413b] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Novo Lote</span>
                </button>
              )}
            </div>

            {/* 1. Qual a Receita? */}
            <div>
              <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                1. Qual a Receita? *
              </label>
              <select
                required
                value={form.receita_id}
                onChange={(e) => handleSelectRecipe(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
              >
                <option value="">Selecione a receita produzida...</option>
                {receitas.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome} (Esp.: {formatNumber(r.rendimento_esperado || r.rendimento)}{' '}
                    {r.unidade_rendimento} • Insumos:{' '}
                    {formatCurrency(r.custo_insumos_total)}
                    {r.requer_fogo ? ' • 🔥 Vai ao fogo' : ''})
                  </option>
                ))}
              </select>
            </div>

            {/* 2, 3 e 4: Rendimento Real, Custo Insumos Lote, Custo Embalagem/un */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                  2. Unidades Reais *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={form.quantidade_real_produzida}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      quantidade_real_produzida: e.target.value,
                    })
                  }
                  placeholder="Ex: 12"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold"
                />
                <p className="text-[11px] text-[#8c766d] mt-1">
                  Quanto rendeu de verdade
                </p>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                  3. Insumos do Lote (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.custo_total_insumos_lote}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      custo_total_insumos_lote: e.target.value,
                    })
                  }
                  placeholder="Ex: 31.73"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold"
                />
                <p className="text-[11px] text-[#8c766d] mt-1">
                  Total de ingredientes gastos
                </p>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                  4. Embalagem / un (R$) *
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  required
                  value={form.custo_embalagem_unidade}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      custo_embalagem_unidade: e.target.value,
                    })
                  }
                  placeholder="Ex: 0.10"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold"
                />
                {suggestedPackagingCost > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        custo_embalagem_unidade:
                          suggestedPackagingCost.toFixed(4),
                      })
                    }
                    className="text-[11px] font-bold text-brand hover:underline mt-1 cursor-pointer"
                  >
                    Usar Saco+Adesivo ({formatUnitCost(suggestedPackagingCost)})
                  </button>
                ) : (
                  <p className="text-[11px] text-[#8c766d] mt-1">
                    Saquinho + adesivo por un
                  </p>
                )}
              </div>
            </div>

            {/* Tempo, Fogo/Gás, Margem e Preço de Venda Definido */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#f3ebe2]">
              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Tempo Preparo (h)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={form.tempo_preparo_horas}
                  onChange={(e) =>
                    setForm({ ...form, tempo_preparo_horas: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
                />
                <p className="text-[11px] text-[#8c766d] mt-0.5">
                  {formatHoursToLabel(parseNum(form.tempo_preparo_horas))}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Margem Desejada (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={form.margem_lucro_desejada}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      margem_lucro_desejada: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
                />
                <p className="text-[11px] text-[#8c766d] mt-0.5">
                  Para o preço sugerido
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Preço Definido (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.preco_venda_definido}
                  onChange={(e) =>
                    setForm({ ...form, preco_venda_definido: e.target.value })
                  }
                  placeholder="Ex: 6.50"
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-bold text-emerald-700"
                />
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      preco_venda_definido: memory.precoSugerido.toFixed(2),
                    })
                  }
                  className="text-[11px] font-bold text-brand hover:underline mt-0.5 cursor-pointer"
                >
                  Usar sugerido ({formatCurrency(memory.precoSugerido)})
                </button>
              </div>

              <div className="flex flex-col justify-center">
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Vai ao Fogo (Gás)?
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      requer_fogo: !prev.requer_fogo,
                    }))
                  }
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    form.requer_fogo
                      ? 'bg-orange-50 border-orange-300 text-orange-700'
                      : 'bg-[#fcfaf7] border-[#e2d6c8] text-[#6e5a53]'
                  }`}
                >
                  <Flame className="w-4 h-4" />
                  <span>{form.requer_fogo ? 'Sim (Com Gás)' : 'Não'}</span>
                </button>
              </div>
            </div>

            {/* Metadados do Lote: Data, Código, Status, Observação */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#f3ebe2]">
              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Data da Produção *
                </label>
                <input
                  type="date"
                  required
                  value={form.data_producao}
                  onChange={(e) =>
                    setForm({ ...form, data_producao: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Código do Lote *
                </label>
                <input
                  type="text"
                  required
                  value={form.lote}
                  onChange={(e) => setForm({ ...form, lote: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Status
                </label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      status: e.target.value as StatusProducao,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
                >
                  <option value="concluido">Concluído</option>
                  <option value="em_producao">Em produção</option>
                  <option value="planejado">Planejado</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                Observações (opcional)
              </label>
              <input
                type="text"
                value={form.observacoes}
                onChange={(e) =>
                  setForm({ ...form, observacoes: e.target.value })
                }
                placeholder="Ex: Rendeu 2 unidades a mais que o esperado, lote bem cremoso..."
                className="w-full px-3.5 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
              />
            </div>

            {!editing && (
              <label className="flex items-center gap-3 p-3 rounded-xl bg-[#faf6f1] border border-[#eae0d5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.lancar_financeiro}
                  onChange={(e) =>
                    setForm({ ...form, lancar_financeiro: e.target.checked })
                  }
                  className="w-4 h-4 accent-brand rounded"
                />
                <span className="text-xs font-semibold text-[#2b1b17]">
                  Também lançar o faturamento previsto deste lote no Financeiro
                  (deixe desmarcado se você registra as vendas pela aba Vendas)
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              {editing && (
                <button
                  type="button"
                  onClick={resetToNewBatch}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] transition-colors cursor-pointer"
                >
                  Cancelar Edição
                </button>
              )}
              <button
                type="submit"
                disabled={saving || receitas.length === 0}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Salvando Lote...'
                    : editing
                    ? 'Salvar Alterações do Lote'
                    : 'Confirmar & Lançar Lote'}
                </span>
              </button>
            </div>
          </form>

          {/* Coluna Direita (5/12): CARD DE MEMÓRIA DE CÁLCULO EM TEMPO REAL */}
          <aside className="xl:col-span-5 bg-white rounded-2xl border border-[#eae0d5] shadow-sm overflow-hidden xl:sticky xl:top-6">
            {/* Topo do Card */}
            <div className="brand-hero-gradient p-5 text-white space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/85">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  Memória de Cálculo em Tempo Real
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold">
                  {formatNumber(parseNum(form.quantidade_real_produzida))} un
                </span>
              </div>
              <h3 className="text-lg font-extrabold truncate">
                {selectedRecipe?.nome ?? 'Selecione uma receita'}
              </h3>
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-white/10 border border-white/15">
                  <p className="text-[11px] text-white/80 font-semibold">
                    Custo Total Real / un
                  </p>
                  <p className="text-xl font-extrabold text-white mt-0.5">
                    {formatCurrency(memory.custoTotalUnitario)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white/10 border border-white/15">
                  <p className="text-[11px] text-amber-300 font-semibold">
                    Preço Sugerido ({form.margem_lucro_desejada || '0'}%)
                  </p>
                  <p className="text-xl font-extrabold text-amber-300 mt-0.5">
                    {formatCurrency(memory.precoSugerido)}
                  </p>
                </div>
              </div>
            </div>

            {/* Quebra Exata de Custos por Unidade */}
            <div className="p-5 space-y-4">
              <div className="space-y-2.5 text-sm">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  Detalhamento por Unidade (e Total do Lote)
                </p>

                <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                  <span className="flex items-center gap-2 text-[#54413b] font-medium">
                    <Package className="w-4 h-4 text-amber-600" />
                    Custo com Insumos
                  </span>
                  <div className="text-right">
                    <p className="font-extrabold text-[#2b1b17]">
                      {formatCurrency(memory.custoInsumoUnitario)}
                    </p>
                    <p className="text-[11px] text-[#8c766d]">
                      Lote: {formatCurrency(memory.custoTotalInsumosLote)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                  <span className="flex items-center gap-2 text-[#54413b] font-medium">
                    <Box className="w-4 h-4 text-purple-600" />
                    Custo com Embalagem
                  </span>
                  <div className="text-right">
                    <p className="font-extrabold text-[#2b1b17]">
                      {formatUnitCost(memory.custoEmbalagemUnidade)}
                    </p>
                    <p className="text-[11px] text-[#8c766d]">
                      Lote: {formatCurrency(memory.custoTotalEmbalagemLote)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                  <span className="flex items-center gap-2 text-[#54413b] font-medium">
                    <Droplets className="w-4 h-4 text-sky-600" />
                    Rateio de Água / Luz
                  </span>
                  <div className="text-right">
                    <p className="font-extrabold text-[#2b1b17]">
                      {formatUnitCost(memory.custoFixoUnitario)}
                    </p>
                    <p className="text-[11px] text-[#8c766d]">
                      Lote: {formatCurrency(memory.custoTotalFixoLote)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                  <span className="flex items-center gap-2 text-[#54413b] font-medium">
                    <Flame className="w-4 h-4 text-orange-600" />
                    Custo do Gás
                  </span>
                  <div className="text-right">
                    <p className="font-extrabold text-[#2b1b17]">
                      {formatUnitCost(memory.custoGasUnitario)}
                    </p>
                    <p className="text-[11px] text-[#8c766d]">
                      {form.requer_fogo
                        ? `Lote: ${formatCurrency(memory.custoTotalGasLote)}`
                        : 'Sem fogo'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                  <span className="flex items-center gap-2 text-[#54413b] font-medium">
                    <Briefcase className="w-4 h-4 text-brand" />
                    Custo da sua Mão de Obra
                  </span>
                  <div className="text-right">
                    <p className="font-extrabold text-[#2b1b17]">
                      {formatCurrency(memory.maoDeObraUnitaria)}
                    </p>
                    <p className="text-[11px] text-[#8c766d]">
                      Lote: {formatCurrency(memory.custoTotalMaoObraLote)}
                    </p>
                  </div>
                </div>

                {/* Linha Custo Total Real */}
                <div className="flex items-center justify-between py-2.5 px-3 rounded-xl bg-[#faf6f1] border border-[#eae0d5]">
                  <span className="font-extrabold text-[#2b1b17]">
                    Custo Total Real
                  </span>
                  <div className="text-right">
                    <p className="text-base font-extrabold text-[#2b1b17]">
                      {formatCurrency(memory.custoTotalUnitario)} / un
                    </p>
                    <p className="text-[11px] font-semibold text-[#6e5a53]">
                      Total do Lote: {formatCurrency(memory.custoTotalRealLote)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Barra Visual de Composição */}
              {memory.precoVendaConsiderado > 0 && (
                <div className="space-y-1.5">
                  <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#ede4da]">
                    <div
                      className="bg-amber-500"
                      style={{ width: `${memory.shareInsumosPct}%` }}
                      title="Insumos"
                    />
                    <div
                      className="bg-purple-500"
                      style={{ width: `${memory.shareEmbalagemPct}%` }}
                      title="Embalagem"
                    />
                    <div
                      className="bg-sky-500"
                      style={{ width: `${memory.shareFixoGasPct}%` }}
                      title="Água, Luz e Gás"
                    />
                    <div
                      className="bg-brand"
                      style={{ width: `${memory.shareMaoObraPct}%` }}
                      title="Mão de Obra"
                    />
                    <div
                      className="bg-emerald-500"
                      style={{ width: `${memory.shareLucroPct}%` }}
                      title="Lucro Líquido Real"
                    />
                  </div>
                </div>
              )}

              {/* Card Final de Lucro Líquido Real */}
              <div
                className={`p-4 rounded-2xl border ${
                  memory.lucroLiquidoRealUnidade >= 0
                    ? 'bg-emerald-50/80 border-emerald-200'
                    : 'bg-red-50 border-red-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p
                      className={`text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${
                        memory.lucroLiquidoRealUnidade >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Lucro Líquido Real
                    </p>
                    <p className="text-xs text-[#54413b] mt-0.5">
                      Vendendo a{' '}
                      <strong>
                        {formatCurrency(memory.precoVendaConsiderado)}/un
                      </strong>
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-2xl font-extrabold ${
                        memory.lucroLiquidoRealUnidade >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(memory.lucroLiquidoRealUnidade)}
                      <span className="text-xs font-bold ml-1">/un</span>
                    </p>
                    <span
                      className={`inline-block text-xs font-extrabold px-2 py-0.5 rounded-full mt-0.5 ${
                        memory.lucroLiquidoRealUnidade >= 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {formatPercent(memory.margemLucroRealPct)} de lucro real
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-black/10 text-xs">
                  <div>
                    <span className="text-[#6e5a53]">Faturamento do Lote</span>
                    <p className="font-extrabold text-[#2b1b17]">
                      {formatCurrency(memory.faturamentoTotalLote)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[#6e5a53]">Lucro Total do Lote</span>
                    <p
                      className={`font-extrabold ${
                        memory.lucroTotalRealLote >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(memory.lucroTotalRealLote)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ================================================================= */}
      {/* KPIs & HISTÓRICO DE LOTES LANÇADOS                                */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-2">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Unidades Produzidas
            </span>
            <PackageCheck className="w-5 h-5 text-brand" />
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
              Custo Total Real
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

      {/* Filtros do Histórico */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar no histórico por lote ou receita..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-brand"
        >
          <option value="todos">Todos os status</option>
          <option value="concluido">Concluído</option>
          <option value="em_producao">Em produção</option>
          <option value="planejado">Planejado</option>
          <option value="cancelado">Cancelado</option>
        </select>
      </div>

      {/* Tabela do Histórico */}
      {!loading && filteredLotes.length === 0 ? (
        <EmptyState
          icon={Factory}
          title={
            lotes.length === 0
              ? 'Nenhum lote produzido ainda'
              : 'Nenhum lote encontrado'
          }
          description={
            lotes.length === 0
              ? 'Use o formulário acima para lançar seu primeiro lote com a memória de cálculo completa.'
              : 'Tente ajustar a busca ou o filtro de status.'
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
                  <th className="py-3.5 px-4">Custo Real / un</th>
                  <th className="py-3.5 px-4">Venda / un</th>
                  <th className="py-3.5 px-4">Lucro do Lote</th>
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
                      className={`hover:bg-[#fdfaf6] transition-colors ${
                        editing?.id === item.id ? 'bg-brand-soft/60' : ''
                      }`}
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
                      <td className="py-4 px-4 font-bold text-[#2b1b17]">
                        {formatCurrency(item.custo_unitario_real)}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#2b1b17]">
                        <p>{formatCurrency(item.valor_unitario_venda)}</p>
                        <p className="text-[11px] text-[#8c766d]">
                          Fat: {formatCurrency(item.faturamento)}
                        </p>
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
                            onClick={() => handleEditBatch(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                            title="Editar lote na calculadora acima"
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
    </div>
  );
}

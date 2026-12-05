'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Factory,
  Search,
  Pencil,
  Trash2,
  TrendingUp,
  TrendingDown,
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
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  PackageMinus,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  ConfiguracaoGlobal,
  Insumo,
  Producao,
  ReceitaComCusto,
  ReceitaIngrediente,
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
  calculateGlobalCosts,
  calculateProductionBatch,
  DEFAULT_GLOBAL_CONFIG,
  getStockStatus,
  isPackagingInsumo,
  type GlobalCostInputs,
} from '@/utils/pricing';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

interface RecipeCostBreakdown {
  custoInsumosLote: number; // Somente ingredientes (sem embalagens)
  custoEmbalagemUnidade: number; // Soma do custo unitário das embalagens da receita
}

interface RecipeIngredientStockItem {
  insumo_id: string;
  nome: string;
  unidade: string;
  quantidade_usada: number;
  estoque_atual: number;
  conteudo_embalagem: number;
  isPackaging: boolean;
}

interface LoteFormState {
  data_producao: string;
  receita_id: string;
  lote: string;
  quantidade_real_produzida: string;
  // Campos derivados automaticamente da receita (ajustáveis no painel avançado se quiser)
  custo_insumos_override: string;
  custo_embalagem_override: string;
  preco_venda_override: string;
  status: StatusProducao;
  observacoes: string;
  lancar_financeiro: boolean;
  dar_baixa_estoque: boolean;
}

const emptyForm: LoteFormState = {
  data_producao: '',
  receita_id: '',
  lote: '',
  quantidade_real_produzida: '',
  custo_insumos_override: '',
  custo_embalagem_override: '',
  preco_venda_override: '',
  status: 'concluido',
  observacoes: '',
  lancar_financeiro: false,
  dar_baixa_estoque: true,
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function ProducaoPage() {
  const [lotes, setLotes] = useState<Producao[]>([]);
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [recipeCostsMap, setRecipeCostsMap] = useState<
    Record<string, RecipeCostBreakdown>
  >({});
  const [recipeIngredientsMap, setRecipeIngredientsMap] = useState<
    Record<string, RecipeIngredientStockItem[]>
  >({});
  const [fallbackPackagingUnit, setFallbackPackagingUnit] = useState<number>(0);
  const [globalConfig, setGlobalConfig] = useState<GlobalCostInputs>(
    DEFAULT_GLOBAL_CONFIG
  );

  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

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
        const [lotesRes, receitasRes, ingRes, globalRes, insRes] =
          await Promise.all([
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
              .from('receita_ingredientes')
              .select(
                'receita_id, insumo_id, quantidade_usada, insumos(id, nome, unidade, custo_unitario, estoque_atual, conteudo_embalagem)'
              ),
            supabase
              .from('configuracoes_globais')
              .select('*')
              .eq('id', 1)
              .maybeSingle(),
            supabase.from('insumos').select('nome, unidade, custo_unitario'),
          ]);

        if (lotesRes.error) throw lotesRes.error;
        if (receitasRes.error) throw receitasRes.error;
        if (ingRes.error) throw ingRes.error;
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
                valor_hora_mao_obra: Number(
                  loadedGlobal.valor_hora_mao_obra ?? 1
                ),
                lucro_minimo_percentual: Number(
                  loadedGlobal.lucro_minimo_percentual ?? 20
                ),
                taxa_cartao_percentual: Number(
                  loadedGlobal.taxa_cartao_percentual ?? 4
                ),
                margem_perdas_percentual: Number(
                  loadedGlobal.margem_perdas_percentual ?? 5
                ),
                markup_padrao_percentual: Number(
                  loadedGlobal.markup_padrao_percentual ?? 100
                ),
              }
            : DEFAULT_GLOBAL_CONFIG;
          setGlobalConfig(activeGlobal);

          // Soma padrão de embalagem cadastrada (fallback se uma receita não tiver embalagem vinculada)
          let defaultPackUnit = 0;
          for (const ins of (insRes.data as Pick<
            Insumo,
            'nome' | 'unidade' | 'custo_unitario'
          >[]) ?? []) {
            if (isPackagingInsumo(ins)) {
              defaultPackUnit += Number(ins.custo_unitario);
            }
          }
          setFallbackPackagingUnit(defaultPackUnit);

          // Separa por receita: Custo de Insumos do Lote (fixo) vs Embalagem por Unidade
          // e guarda a ficha de ingredientes com saldo de estoque para baixa automática
          const breakdownMap: Record<string, RecipeCostBreakdown> = {};
          const ingStockMap: Record<string, RecipeIngredientStockItem[]> = {};
          for (const row of (ingRes.data as unknown as ReceitaIngrediente[]) ??
            []) {
            const ins = row.insumos;
            if (!ins) continue;
            if (!breakdownMap[row.receita_id]) {
              breakdownMap[row.receita_id] = {
                custoInsumosLote: 0,
                custoEmbalagemUnidade: 0,
              };
            }
            if (!ingStockMap[row.receita_id]) {
              ingStockMap[row.receita_id] = [];
            }

            const packaging = isPackagingInsumo(ins);
            ingStockMap[row.receita_id].push({
              insumo_id: row.insumo_id || ins.id,
              nome: ins.nome,
              unidade: ins.unidade,
              quantidade_usada: Number(row.quantidade_usada),
              estoque_atual: Number(ins.estoque_atual ?? 0),
              conteudo_embalagem: Number(ins.conteudo_embalagem ?? 0),
              isPackaging: packaging,
            });

            if (packaging) {
              breakdownMap[row.receita_id].custoEmbalagemUnidade += Number(
                ins.custo_unitario
              );
            } else {
              breakdownMap[row.receita_id].custoInsumosLote +=
                Number(row.quantidade_usada) * Number(ins.custo_unitario);
            }
          }
          setRecipeCostsMap(breakdownMap);
          setRecipeIngredientsMap(ingStockMap);

          if (!formInitialized) {
            const first = loadedReceitas[0];
            const rendEsp = first
              ? Number(first.rendimento_esperado || first.rendimento || 12)
              : 12;

            setForm({
              data_producao: getTodayISO(),
              receita_id: first?.id ?? '',
              lote: generateBatchCode(loadedLotes.length),
              quantidade_real_produzida: String(rendEsp),
              custo_insumos_override: '',
              custo_embalagem_override: '',
              preco_venda_override: '',
              status: 'concluido',
              observacoes: '',
              lancar_financeiro: false,
              dar_baixa_estoque: true,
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

  const selectedRecipe = receitasMap.get(form.receita_id);
  const selectedRecipeCosts = form.receita_id
    ? recipeCostsMap[form.receita_id]
    : undefined;

  // Valores base da receita selecionada
  const baseCustoInsumosLote = selectedRecipeCosts
    ? selectedRecipeCosts.custoInsumosLote
    : Number(selectedRecipe?.custo_insumos_total ?? 0);

  const baseCustoEmbalagemUn =
    selectedRecipeCosts && selectedRecipeCosts.custoEmbalagemUnidade > 0
      ? selectedRecipeCosts.custoEmbalagemUnidade
      : fallbackPackagingUnit;

  const basePrecoVendaReal =
    selectedRecipe?.preco_venda_real !== null &&
    selectedRecipe?.preco_venda_real !== undefined &&
    Number(selectedRecipe.preco_venda_real) > 0
      ? Number(selectedRecipe.preco_venda_real)
      : Number(selectedRecipe?.preco_sugerido_venda ?? 0);

  const baseMaoDeObraUn = Number(selectedRecipe?.custo_mao_obra_unidade ?? 0);

  const rendimentoEsperado = selectedRecipe
    ? Number(selectedRecipe.rendimento_esperado || selectedRecipe.rendimento || 0)
    : 0;

  const qtdRealNum = parseNum(form.quantidade_real_produzida);
  const variacaoRendimento =
    rendimentoEsperado > 0 && qtdRealNum > 0
      ? qtdRealNum - rendimentoEsperado
      : 0;

  // Cálculo dinâmico em tempo real conforme Quantidade Real Produzida
  const batchCalc = useMemo(() => {
    const custoInsumosLote =
      form.custo_insumos_override.trim() !== ''
        ? parseNum(form.custo_insumos_override)
        : baseCustoInsumosLote;

    const custoEmbalagemUnidade =
      form.custo_embalagem_override.trim() !== ''
        ? parseNum(form.custo_embalagem_override)
        : baseCustoEmbalagemUn;

    const precoVendaRealUnitario =
      form.preco_venda_override.trim() !== ''
        ? parseNum(form.preco_venda_override)
        : basePrecoVendaReal;

    return calculateProductionBatch({
      custoInsumosLote,
      custoEmbalagemUnidade,
      custoFixoUnitario: globalSummary.custoFixoUnitario,
      requerFogo: Boolean(selectedRecipe?.requer_fogo),
      custoGasPorLote: globalSummary.custoGasPorLote,
      maoDeObraUnitaria: baseMaoDeObraUn,
      quantidadeRealProduzida: qtdRealNum,
      precoVendaRealUnitario,
    });
  }, [
    form.custo_insumos_override,
    form.custo_embalagem_override,
    form.preco_venda_override,
    baseCustoInsumosLote,
    baseCustoEmbalagemUn,
    basePrecoVendaReal,
    baseMaoDeObraUn,
    globalSummary.custoFixoUnitario,
    globalSummary.custoGasPorLote,
    selectedRecipe?.requer_fogo,
    qtdRealNum,
  ]);

  // Cálculo de referência no rendimento esperado para evidenciar o ganho/perda unitário (FASE 5)
  const expectedBatchCalc = useMemo(() => {
    if (rendimentoEsperado <= 0) return null;
    const custoInsumosLote =
      form.custo_insumos_override.trim() !== ''
        ? parseNum(form.custo_insumos_override)
        : baseCustoInsumosLote;
    const custoEmbalagemUnidade =
      form.custo_embalagem_override.trim() !== ''
        ? parseNum(form.custo_embalagem_override)
        : baseCustoEmbalagemUn;
    const precoVendaRealUnitario =
      form.preco_venda_override.trim() !== ''
        ? parseNum(form.preco_venda_override)
        : basePrecoVendaReal;

    return calculateProductionBatch({
      custoInsumosLote,
      custoEmbalagemUnidade,
      custoFixoUnitario: globalSummary.custoFixoUnitario,
      requerFogo: Boolean(selectedRecipe?.requer_fogo),
      custoGasPorLote: globalSummary.custoGasPorLote,
      maoDeObraUnitaria: baseMaoDeObraUn,
      quantidadeRealProduzida: rendimentoEsperado,
      precoVendaRealUnitario,
    });
  }, [
    rendimentoEsperado,
    form.custo_insumos_override,
    form.custo_embalagem_override,
    form.preco_venda_override,
    baseCustoInsumosLote,
    baseCustoEmbalagemUn,
    basePrecoVendaReal,
    baseMaoDeObraUn,
    globalSummary.custoFixoUnitario,
    globalSummary.custoGasPorLote,
    selectedRecipe?.requer_fogo,
  ]);

  const custoUnitarioDiff =
    expectedBatchCalc && qtdRealNum > 0
      ? batchCalc.custoUnitarioReal - expectedBatchCalc.custoUnitarioReal
      : 0;

  // Prévia em tempo real da baixa automática de estoque por ingrediente (FASE 2)
  const stockDeductionPreview = useMemo(() => {
    const items = form.receita_id
      ? recipeIngredientsMap[form.receita_id] ?? []
      : [];
    return items.map((ing) => {
      const perUnitPack =
        rendimentoEsperado > 0 ? ing.quantidade_usada / rendimentoEsperado : 1;
      const qtdDescontar = ing.isPackaging
        ? qtdRealNum > 0
          ? Math.round(perUnitPack * qtdRealNum * 10000) / 10000
          : 0
        : Math.round(ing.quantidade_usada * 10000) / 10000;

      const estoqueDepois =
        Math.round((ing.estoque_atual - qtdDescontar) * 10000) / 10000;
      const statusDepois = getStockStatus({
        estoque_atual: estoqueDepois,
        conteudo_embalagem: ing.conteudo_embalagem,
      });

      return {
        ...ing,
        qtdDescontar,
        estoqueDepois,
        statusDepois,
      };
    });
  }, [form.receita_id, recipeIngredientsMap, rendimentoEsperado, qtdRealNum]);

  const stockAlertsCount = useMemo(
    () =>
      stockDeductionPreview.filter(
        (i) => i.statusDepois.status !== 'saudavel'
      ).length,
    [stockDeductionPreview]
  );

  const filteredLotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lotes.filter((item) => {
      if (!q) return true;
      return (
        item.lote.toLowerCase().includes(q) ||
        (item.receitas?.nome ?? '').toLowerCase().includes(q) ||
        (item.observacoes ?? '').toLowerCase().includes(q)
      );
    });
  }, [lotes, search]);

  const historyTotals = useMemo(() => {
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
    const rendEsp = rec
      ? Number(rec.rendimento_esperado || rec.rendimento || 12)
      : 12;

    setForm((prev) => ({
      ...prev,
      receita_id: receitaId,
      quantidade_real_produzida: String(rendEsp),
      custo_insumos_override: '',
      custo_embalagem_override: '',
      preco_venda_override: '',
    }));
  }

  function resetToNewBatch() {
    setEditing(null);
    setShowAdvanced(false);
    const first = receitas[0];
    const rendEsp = first
      ? Number(first.rendimento_esperado || first.rendimento || 12)
      : 12;

    setForm({
      data_producao: getTodayISO(),
      receita_id: first?.id ?? '',
      lote: generateBatchCode(lotes.length),
      quantidade_real_produzida: String(rendEsp),
      custo_insumos_override: '',
      custo_embalagem_override: '',
      preco_venda_override: '',
      status: 'concluido',
      observacoes: '',
      lancar_financeiro: false,
      dar_baixa_estoque: true,
    });
  }

  function handleEditBatch(item: Producao) {
    setEditing(item);
    setShowAdvanced(true);
    setForm({
      data_producao: item.data_producao,
      receita_id: item.receita_id,
      lote: item.lote,
      quantidade_real_produzida: String(item.quantidade_real),
      custo_insumos_override: Number(
        item.custo_total_insumos_lote || 0
      ).toFixed(2),
      custo_embalagem_override: Number(
        item.custo_embalagem_unidade || 0
      ).toFixed(4),
      preco_venda_override: Number(
        item.preco_venda_definido || item.valor_unitario_venda
      ).toFixed(2),
      status: item.status,
      observacoes: item.observacoes ?? '',
      lancar_financeiro: false,
      dar_baixa_estoque: false,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!form.receita_id) {
      setFeedback({ type: 'error', message: 'Selecione o sabor produzido.' });
      return;
    }
    if (!form.lote.trim()) {
      setFeedback({ type: 'error', message: 'Informe o código do lote.' });
      return;
    }
    if (qtdRealNum <= 0) {
      setFeedback({
        type: 'error',
        message: 'A quantidade real produzida deve ser maior que zero.',
      });
      return;
    }

    const precoVendaCongelado =
      form.preco_venda_override.trim() !== ''
        ? parseNum(form.preco_venda_override)
        : basePrecoVendaReal;
    const embalagemUnCongelada =
      form.custo_embalagem_override.trim() !== ''
        ? parseNum(form.custo_embalagem_override)
        : baseCustoEmbalagemUn;

    setSaving(true);
    try {
      const supabase = createClient();

      // Todos os custos e preços são gravados como SNAPSHOT imutável na tabela `producao`
      const payload = {
        data_producao: form.data_producao || getTodayISO(),
        receita_id: form.receita_id,
        lote: form.lote.trim(),
        quantidade_real: qtdRealNum,
        custo_total_insumos_lote:
          Math.round(batchCalc.custoInsumosLote * 100) / 100,
        custo_embalagem_unidade:
          Math.round(embalagemUnCongelada * 10000) / 10000,
        custo_fixo_unitario_lote:
          Math.round(globalSummary.custoFixoUnitario * 10000) / 10000,
        custo_gas_unitario_lote:
          Math.round(batchCalc.custoGasUnitario * 10000) / 10000,
        custo_mao_obra_unitario_lote:
          Math.round(baseMaoDeObraUn * 10000) / 10000,
        tempo_preparo_horas_lote: Number(
          selectedRecipe?.tempo_preparo_horas ?? 1
        ),
        preco_sugerido_unitario:
          Math.round(Number(selectedRecipe?.preco_sugerido_venda ?? 0) * 100) /
          100,
        preco_venda_definido: Math.round(precoVendaCongelado * 100) / 100,
        custo_total_producao: Math.round(batchCalc.custoTotalLote * 100) / 100,
        valor_unitario_venda: Math.round(precoVendaCongelado * 100) / 100,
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
          const receitaNome = selectedRecipe?.nome ?? 'Produção';
          const { error: finError } = await supabase.from('financeiro').insert({
            data_lancamento: payload.data_producao,
            tipo: 'receita',
            categoria: 'Venda de Lote',
            descricao: `Lote ${payload.lote} - ${receitaNome} (${formatNumber(
              qtdRealNum
            )} un)`,
            valor: Number(inserted.faturamento),
            status: form.status === 'concluido' ? 'pago' : 'pendente',
            producao_id: inserted.id,
          });
          if (finError) throw finError;
        }

        // FASE 2: Baixa automática do estoque de insumos usados neste lote
        let baixadosCount = 0;
        let alertasPosBaixa = 0;
        if (
          form.dar_baixa_estoque &&
          form.status !== 'cancelado' &&
          stockDeductionPreview.length > 0
        ) {
          const deductionByInsumo = new Map<string, number>();
          for (const item of stockDeductionPreview) {
            if (item.qtdDescontar <= 0) continue;
            deductionByInsumo.set(
              item.insumo_id,
              (deductionByInsumo.get(item.insumo_id) ?? 0) + item.qtdDescontar
            );
          }

          const insumoIds = Array.from(deductionByInsumo.keys());
          if (insumoIds.length > 0) {
            const { data: freshInsumos, error: freshErr } = await supabase
              .from('insumos')
              .select('id, estoque_atual, conteudo_embalagem, estoque_minimo')
              .in('id', insumoIds);
            if (freshErr) throw freshErr;

            const updates = (freshInsumos ?? []).map((row) => {
              const descontar = deductionByInsumo.get(row.id) ?? 0;
              const novoEstoque =
                Math.round((Number(row.estoque_atual) - descontar) * 10000) /
                10000;
              const statusPos = getStockStatus({
                estoque_atual: novoEstoque,
                conteudo_embalagem: Number(row.conteudo_embalagem),
                estoque_minimo: Number(row.estoque_minimo),
              });
              if (statusPos.status !== 'saudavel') {
                alertasPosBaixa += 1;
              }
              return supabase
                .from('insumos')
                .update({ estoque_atual: novoEstoque })
                .eq('id', row.id);
            });

            const updateResults = await Promise.all(updates);
            const firstErr = updateResults.find((r) => r.error)?.error;
            if (firstErr) throw firstErr;
            baixadosCount = updates.length;
          }
        }

        const stockSummaryMsg =
          baixadosCount > 0
            ? ` Estoque baixado em ${baixadosCount} insumo(s)${
                alertasPosBaixa > 0
                  ? ` (${alertasPosBaixa} em alerta de reposição)`
                  : ''
              }.`
            : '';

        setFeedback({
          type: 'success',
          message: `Lote "${payload.lote}" salvo e congelado! Custo unitário real: ${formatCurrency(
            batchCalc.custoUnitarioReal
          )}/un • Lucro real: ${formatCurrency(
            batchCalc.lucroRealLote
          )} (${formatPercent(batchCalc.margemRealLotePct)}).${stockSummaryMsg}`,
        });
      }

      setShowAdvanced(false);
      setForm((prev) => ({
        ...prev,
        lote: generateBatchCode(lotes.length + 1),
        custo_insumos_override: '',
        custo_embalagem_override: '',
        preco_venda_override: '',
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

  const lucroPositivo = batchCalc.lucroRealLote >= 0;

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Lançar Lote de Produção
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Registre quantas unidades realmente saíram hoje e veja o custo real
            e o lucro do lote antes de congelar no histórico.
          </p>
        </div>

        <Link
          href="/configuracoes"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-colors self-start sm:self-auto"
        >
          <Sliders className="w-4 h-4 text-brand" />
          <span>
            Ajustes Globais ({formatUnitCost(globalSummary.custoFixoUnitario)}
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
            receita na aba Receitas.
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
      {/* ÁREA PRINCIPAL: FORMULÁRIO LIMPO (ESQ) + RESUMO DINÂMICO (DIR)    */}
      {/* ================================================================= */}
      {loading ? (
        <LoadingState message="Carregando receitas e custos globais..." />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* ESQUERDA (6/12): Formulário Direto ao Ponto */}
          <form
            onSubmit={handleSave}
            className="xl:col-span-6 bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5"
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
                      : 'Registro da Produção Real'}
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    Escolha o sabor e informe quantas unidades renderam de
                    verdade.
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

            {/* 1. Seleção da Receita */}
            <div className="space-y-2.5">
              <label className="block text-sm font-bold text-[#2b1b17]">
                Sabor / Receita Produzida *
              </label>
              <select
                required
                value={form.receita_id}
                onChange={(e) => handleSelectRecipe(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold text-[#2b1b17]"
              >
                <option value="">Selecione um sabor...</option>
                {receitas.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome} (Rendimento esperado:{' '}
                    {formatNumber(r.rendimento_esperado || r.rendimento)}{' '}
                    {r.unidade_rendimento})
                  </option>
                ))}
              </select>

              {/* Faixa de Referência da Receita */}
              {selectedRecipe && (
                <div className="p-3.5 rounded-xl bg-[#faf6f1] border border-[#efe5da] grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                      Rendimento Esperado
                    </span>
                    <span className="font-extrabold text-[#2b1b17]">
                      {formatNumber(rendimentoEsperado)}{' '}
                      {selectedRecipe.unidade_rendimento}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                      Preço de Venda Real
                    </span>
                    <span className="font-extrabold text-emerald-700">
                      {formatCurrency(basePrecoVendaReal)}/un
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                      Vai ao Fogo?
                    </span>
                    <span className="font-extrabold text-[#2b1b17]">
                      {selectedRecipe.requer_fogo
                        ? `Sim (+${formatCurrency(globalSummary.custoGasPorLote)})`
                        : 'Não'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Data + Quantidade Real Produzida */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                  Data da Produção *
                </label>
                <input
                  type="date"
                  required
                  value={form.data_producao}
                  onChange={(e) =>
                    setForm({ ...form, data_producao: e.target.value })
                  }
                  className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                  Quantidade Real Produzida *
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
                  placeholder="Ex: 10"
                  className="w-full px-4 py-3 rounded-xl border-2 border-brand/40 bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-lg font-extrabold text-[#2b1b17]"
                />
              </div>
            </div>

            {/* Indicador visual de variação de rendimento (FASE 5) */}
            {selectedRecipe && qtdRealNum > 0 && variacaoRendimento !== 0 && (
              <div
                className={`flex items-start gap-2.5 px-3.5 py-3 rounded-xl text-xs font-bold border ${
                  variacaoRendimento > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {variacaoRendimento > 0 ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                )}
                <span>
                  {variacaoRendimento > 0
                    ? `Rendeu +${formatNumber(
                        variacaoRendimento
                      )} un acima do esperado (${formatNumber(
                        rendimentoEsperado
                      )} un) — custo unitário caiu ${formatCurrency(
                        Math.abs(custoUnitarioDiff)
                      )}/un (de ${formatCurrency(
                        expectedBatchCalc?.custoUnitarioReal ?? 0
                      )} para ${formatCurrency(
                        batchCalc.custoUnitarioReal
                      )}), aumentando seu lucro!`
                    : `Rendeu ${formatNumber(
                        Math.abs(variacaoRendimento)
                      )} un abaixo do esperado (${formatNumber(
                        rendimentoEsperado
                      )} un) — custo unitário subiu ${formatCurrency(
                        Math.abs(custoUnitarioDiff)
                      )}/un (de ${formatCurrency(
                        expectedBatchCalc?.custoUnitarioReal ?? 0
                      )} para ${formatCurrency(batchCalc.custoUnitarioReal)}).`}
                </span>
              </div>
            )}

            {/* Prévia da Baixa Automática de Estoque (FASE 2) */}
            {!editing && selectedRecipe && stockDeductionPreview.length > 0 && (
              <div className="rounded-xl border border-[#e8dfd4] bg-[#fcfaf7] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-extrabold text-[#2b1b17] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.dar_baixa_estoque}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          dar_baixa_estoque: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-brand rounded"
                    />
                    <PackageMinus className="w-4 h-4 text-brand" />
                    <span>Baixa Automática de Estoque ao Salvar</span>
                  </label>
                  {form.dar_baixa_estoque && stockAlertsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold">
                      <AlertTriangle className="w-3 h-3" />
                      {stockAlertsCount} alerta(s) pós-lote
                    </span>
                  )}
                </div>

                {form.dar_baixa_estoque && (
                  <div className="max-h-44 overflow-y-auto divide-y divide-[#efe6dc] pr-1">
                    {stockDeductionPreview.map((ing) => {
                      const isUrgent = ing.statusDepois.status === 'urgente';
                      const isLow = ing.statusDepois.status === 'baixo';
                      return (
                        <div
                          key={ing.insumo_id}
                          className="py-1.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#2b1b17] truncate">
                              {ing.nome}
                              {ing.isPackaging && (
                                <span className="ml-1.5 text-[10px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded">
                                  embalagem
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-red-600">
                              −{formatNumber(ing.qtdDescontar, 2)} {ing.unidade}
                            </span>
                            <span className="text-[#8c766d] inline-flex items-center gap-1 text-[11px]">
                              <span>{formatNumber(ing.estoque_atual, 1)}</span>
                              <ArrowRight className="w-3 h-3" />
                              <span
                                className={`font-extrabold ${
                                  isUrgent
                                    ? 'text-red-700'
                                    : isLow
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {formatNumber(ing.estoqueDepois, 1)}{' '}
                                {ing.unidade}
                              </span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Código do Lote + Observação */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Código do Lote *
                </label>
                <input
                  type="text"
                  required
                  value={form.lote}
                  onChange={(e) => setForm({ ...form, lote: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  value={form.observacoes}
                  onChange={(e) =>
                    setForm({ ...form, observacoes: e.target.value })
                  }
                  placeholder="Ex: Encomenda, variação de calda..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
                />
              </div>
            </div>

            {/* Ajustes Avançados Opcionais (recolhível para manter a tela super limpa) */}
            <div className="rounded-xl border border-[#efe5da] bg-[#fcfaf7] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-bold text-[#6e5a53] hover:text-[#2b1b17] cursor-pointer"
              >
                <span>
                  Ajustes pontuais deste lote (opcional: insumos, embalagem,
                  preço)
                </span>
                {showAdvanced ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {showAdvanced && (
                <div className="px-4 pb-4 pt-2 border-t border-[#efe5da] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                        Insumos do Lote (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.custo_insumos_override}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            custo_insumos_override: e.target.value,
                          })
                        }
                        placeholder={baseCustoInsumosLote.toFixed(2)}
                        className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                        Embalagem / un (R$)
                      </label>
                      <input
                        type="number"
                        step="0.0001"
                        min="0"
                        value={form.custo_embalagem_override}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            custo_embalagem_override: e.target.value,
                          })
                        }
                        placeholder={baseCustoEmbalagemUn.toFixed(4)}
                        className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                        Preço Venda / un (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.preco_venda_override}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            preco_venda_override: e.target.value,
                          })
                        }
                        placeholder={basePrecoVendaReal.toFixed(2)}
                        className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-xs font-semibold"
                      />
                    </div>
                  </div>

                  {!editing && (
                    <label className="flex items-center gap-2.5 text-xs font-semibold text-[#54413b] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.lancar_financeiro}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            lancar_financeiro: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-brand rounded"
                      />
                      <span>
                        Lançar faturamento previsto no Financeiro ao salvar este
                        lote
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Botão Salvar Lote */}
            <div className="flex items-center justify-end gap-3 pt-1">
              {editing && (
                <button
                  type="button"
                  onClick={resetToNewBatch}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={saving || receitas.length === 0}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Salvando Lote...'
                    : editing
                    ? 'Atualizar Lote'
                    : 'Salvar Lote'}
                </span>
              </button>
            </div>
          </form>

          {/* DIREITA (6/12): CARD DE RESUMO DINÂMICO EM TEMPO REAL */}
          <aside className="xl:col-span-6 bg-white rounded-2xl border border-[#eae0d5] shadow-sm overflow-hidden xl:sticky xl:top-6">
            {/* Destaque Principal: Lucro Real do Lote + Margem Real (%) */}
            <div
              className={`p-6 border-b ${
                lucroPositivo
                  ? 'bg-emerald-50/90 border-emerald-200'
                  : 'bg-red-50/90 border-red-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#54413b]">
                  <Sparkles className="w-3.5 h-3.5 text-brand" />
                  Resumo Dinâmico • {selectedRecipe?.nome ?? 'Selecione um sabor'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-black/10 text-xs font-extrabold text-[#2b1b17]">
                  {formatNumber(qtdRealNum)} un reais
                </span>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p
                    className={`text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${
                      lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {lucroPositivo ? (
                      <TrendingUp className="w-4 h-4" />
                    ) : (
                      <TrendingDown className="w-4 h-4" />
                    )}
                    Lucro Real do Lote
                  </p>
                  <p
                    className={`text-4xl font-extrabold mt-1 ${
                      lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(batchCalc.lucroRealLote)}
                  </p>
                </div>

                <div className="text-right">
                  <p
                    className={`text-xs font-extrabold uppercase tracking-wider ${
                      lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    Margem Real do Lote
                  </p>
                  <p
                    className={`text-3xl font-extrabold mt-1 ${
                      lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatPercent(batchCalc.margemRealLotePct)}
                  </p>
                </div>
              </div>
            </div>

            {/* 3 Indicadores Chave do Lote */}
            <div className="grid grid-cols-3 divide-x divide-[#f0e7dd] border-b border-[#f0e7dd] bg-[#fcfaf7]">
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                  Custo Total Lote
                </p>
                <p className="text-lg font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(batchCalc.custoTotalLote)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                  Custo Unit. Real
                </p>
                <p className="text-lg font-extrabold text-brand mt-1">
                  {formatCurrency(batchCalc.custoUnitarioReal)}
                </p>
                <p className="text-[10px] font-semibold text-[#8c766d] mt-0.5">
                  Total ÷ {formatNumber(qtdRealNum)} un
                  {Math.abs(custoUnitarioDiff) >= 0.005 && (
                    <span
                      className={`ml-1 font-extrabold ${
                        custoUnitarioDiff < 0
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      ({custoUnitarioDiff < 0 ? '−' : '+'}
                      {formatCurrency(Math.abs(custoUnitarioDiff))})
                    </span>
                  )}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                  Faturamento Prev.
                </p>
                <p className="text-lg font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(batchCalc.faturamentoPrevistoLote)}
                </p>
              </div>
            </div>

            {/* Composição Exata do Custo Total do Lote */}
            <div className="p-5 space-y-2.5 text-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c766d] mb-1">
                Composição do Custo Total do Lote
              </p>

              <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                <span className="flex items-center gap-2 text-[#54413b] font-medium">
                  <Package className="w-4 h-4 text-amber-600" />
                  Insumos da Receita (lote)
                </span>
                <div className="text-right">
                  <p className="font-extrabold text-[#2b1b17]">
                    {formatCurrency(batchCalc.custoInsumosLote)}
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    {formatCurrency(batchCalc.custoInsumoUnitarioReal)}/un
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                <span className="flex items-center gap-2 text-[#54413b] font-medium">
                  <Box className="w-4 h-4 text-purple-600" />
                  Embalagem Real ({formatNumber(qtdRealNum)} un)
                </span>
                <div className="text-right">
                  <p className="font-extrabold text-[#2b1b17]">
                    {formatCurrency(batchCalc.custoEmbalagemTotal)}
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    {formatUnitCost(
                      form.custo_embalagem_override.trim() !== ''
                        ? parseNum(form.custo_embalagem_override)
                        : baseCustoEmbalagemUn
                    )}
                    /un
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                <span className="flex items-center gap-2 text-[#54413b] font-medium">
                  <Droplets className="w-4 h-4 text-sky-600" />
                  Custo Fixo Rateado ({formatNumber(qtdRealNum)} un)
                </span>
                <div className="text-right">
                  <p className="font-extrabold text-[#2b1b17]">
                    {formatCurrency(batchCalc.custoFixoTotal)}
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    {formatUnitCost(globalSummary.custoFixoUnitario)}/un
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                <span className="flex items-center gap-2 text-[#54413b] font-medium">
                  <Flame className="w-4 h-4 text-orange-600" />
                  Gás do Lote
                </span>
                <div className="text-right">
                  <p className="font-extrabold text-[#2b1b17]">
                    {formatCurrency(batchCalc.custoGasTotal)}
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    {selectedRecipe?.requer_fogo ? 'Receita cozida' : 'Sem fogo'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                <span className="flex items-center gap-2 text-[#54413b] font-medium">
                  <Briefcase className="w-4 h-4 text-brand" />
                  Mão de Obra ({formatNumber(qtdRealNum)} un)
                </span>
                <div className="text-right">
                  <p className="font-extrabold text-[#2b1b17]">
                    {formatCurrency(batchCalc.custoMaoObraTotal)}
                  </p>
                  <p className="text-[11px] text-[#8c766d]">
                    {formatCurrency(baseMaoDeObraUn)}/un
                  </p>
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2 text-[11px] text-[#6e5a53]">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Snapshot congelado: futuras mudanças no preço dos insumos não
                  alteram o lucro deste lote após salvar.
                </span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ================================================================= */}
      {/* HISTÓRICO DE LOTES LANÇADOS                                       */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-2">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Total Produzido
            </span>
            <PackageCheck className="w-5 h-5 text-brand" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatNumber(historyTotals.unidades)} un
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Faturamento Previsto
            </span>
            <CircleDollarSign className="w-5 h-5 text-blue-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatCurrency(historyTotals.faturamento)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Custo Total (Snapshot)
            </span>
            <Calculator className="w-5 h-5 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatCurrency(historyTotals.custo)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Lucro Acumulado
            </span>
            <TrendingUp className="w-5 h-5 text-emerald-600" />
          </div>
          <p
            className={`text-2xl font-extrabold mt-2 ${
              historyTotals.lucro >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
          >
            {formatCurrency(historyTotals.lucro)}
          </p>
        </div>
      </div>

      {/* Busca no Histórico */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-[#2b1b17]">
            Histórico de Lotes Lançados
          </h2>
          <p className="text-xs text-[#8c766d]">
            Valores congelados na data de cada produção ({filteredLotes.length}{' '}
            lote(s))
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por sabor ou lote..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
          />
        </div>
      </div>

      {/* Tabela do Histórico */}
      {!loading && filteredLotes.length === 0 ? (
        <EmptyState
          icon={Factory}
          title={
            lotes.length === 0
              ? 'Nenhum lote lançado ainda'
              : 'Nenhum lote encontrado'
          }
          description={
            lotes.length === 0
              ? 'Escolha uma receita acima, informe quantas unidades reais saíram e clique em "Salvar Lote".'
              : 'Tente alterar o termo de busca.'
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Data</th>
                  <th className="py-3.5 px-4">Sabor</th>
                  <th className="py-3.5 px-4">Qtd. Real</th>
                  <th className="py-3.5 px-4">Custo Total</th>
                  <th className="py-3.5 px-4">Faturamento</th>
                  <th className="py-3.5 px-4">Lucro do Lote</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filteredLotes.map((item) => {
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
                      <td className="py-4 px-5 whitespace-nowrap">
                        <p className="font-bold text-[#2b1b17]">
                          {formatDate(item.data_producao)}
                        </p>
                        <p className="text-[11px] font-mono text-[#8c766d]">
                          {item.lote}
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <p className="font-bold text-[#2b1b17]">
                          {item.receitas?.nome ?? 'Receita'}
                        </p>
                        {item.observacoes && (
                          <p className="text-xs text-[#8c766d] mt-0.5">
                            {item.observacoes}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4 font-bold text-[#54413b] whitespace-nowrap">
                        {formatNumber(item.quantidade_real)}{' '}
                        {item.receitas?.unidade_rendimento ?? 'un'}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <p className="font-bold text-[#2b1b17]">
                          {formatCurrency(item.custo_total_producao)}
                        </p>
                        <p className="text-[11px] text-[#8c766d]">
                          {formatCurrency(item.custo_unitario_real)}/un
                        </p>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <p className="font-semibold text-[#2b1b17]">
                          {formatCurrency(item.faturamento)}
                        </p>
                        <p className="text-[11px] text-[#8c766d]">
                          {formatCurrency(item.valor_unitario_venda)}/un
                        </p>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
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
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditBatch(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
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
    </div>
  );
}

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
  Package,
  Box,
  Sparkles,
  Sliders,
  RotateCcw,
  Save,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  PackageMinus,
  Plus,
  Recycle,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  ConfiguracaoGlobal,
  Insumo,
  Producao,
  ReceitaComCusto,
  ReceitaIngrediente,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  formatUnitCost,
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
  custoInsumosLote: number;
  custoEmbalagemUnidade: number;
}

interface RecipeIngredientStockItem {
  insumo_id: string;
  nome: string;
  unidade: string;
  quantidade_usada: number;
  custo_unitario: number;
  estoque_atual: number;
  conteudo_embalagem: number;
  isPackaging: boolean;
}

interface BatchCartRow {
  rowKey: string;
  receita_id: string;
  quantidade_real: string;
  custo_insumos: string;
  preco_venda: string;
  usou_estoque_previo: boolean;
  custo_parcial_insumos: string;
  excluded_insumo_ids: string[];
}

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildDailyBatchCode(dateISO: string, existingLotes: Producao[]): string {
  const cleanDate = (dateISO || '2026-01-01').replace(/-/g, '');
  const prefix = `LOTE-${cleanDate}-`;
  const usedSameDay = new Set(
    existingLotes
      .map((l) => l.lote)
      .filter((code) => code.startsWith(prefix))
  );
  const seq = String(usedSameDay.size + 1).padStart(2, '0');
  return `${prefix}${seq}`;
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
  const [formInitialized, setFormInitialized] = useState(false);

  // Cabeçalho do Lote Diário
  const [editing, setEditing] = useState<Producao | null>(null);
  const [dataProducao, setDataProducao] = useState<string>('');
  const [loteCode, setLoteCode] = useState<string>('');
  const [observacoes, setObservacoes] = useState<string>('');
  const [darBaixaEstoque, setDarBaixaEstoque] = useState<boolean>(true);
  const [lancarFinanceiro, setLancarFinanceiro] = useState<boolean>(false);

  // Carrinho de sabores do dia (FASE 3)
  const [rows, setRows] = useState<BatchCartRow[]>([]);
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
              custo_unitario: Number(ins.custo_unitario ?? 0),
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
            const today = getTodayISO();
            setDataProducao(today);
            setLoteCode(buildDailyBatchCode(today, loadedLotes));

            const first = loadedReceitas[0];
            if (first) {
              const bd = breakdownMap[first.id];
              const insLote = bd
                ? bd.custoInsumosLote
                : Number(first.custo_insumos_total ?? 0);
              const preco =
                first.preco_venda_real !== null &&
                Number(first.preco_venda_real) > 0
                  ? Number(first.preco_venda_real)
                  : Number(first.preco_sugerido_venda ?? 0);
              const rend = Number(
                first.rendimento_esperado || first.rendimento || 12
              );

              setRows([
                {
                  rowKey: 'row-1',
                  receita_id: first.id,
                  quantidade_real: String(rend),
                  custo_insumos: insLote.toFixed(2),
                  preco_venda: preco.toFixed(2),
                  usou_estoque_previo: false,
                  custo_parcial_insumos: insLote.toFixed(2),
                  excluded_insumo_ids: [],
                },
              ]);
            }
            setFormInitialized(true);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar produção: ${err.message}`
                : 'Erro ao carregar lotes de produção.',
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

  function buildRowForRecipe(
    recipe: ReceitaComCusto | undefined,
    rowKey: string
  ): BatchCartRow {
    if (!recipe) {
      return {
        rowKey,
        receita_id: '',
        quantidade_real: '',
        custo_insumos: '0.00',
        preco_venda: '0.00',
        usou_estoque_previo: false,
        custo_parcial_insumos: '0.00',
        excluded_insumo_ids: [],
      };
    }
    const bd = recipeCostsMap[recipe.id];
    const insLote = bd
      ? bd.custoInsumosLote
      : Number(recipe.custo_insumos_total ?? 0);
    const preco =
      recipe.preco_venda_real !== null && Number(recipe.preco_venda_real) > 0
        ? Number(recipe.preco_venda_real)
        : Number(recipe.preco_sugerido_venda ?? 0);
    const rend = Number(recipe.rendimento_esperado || recipe.rendimento || 12);

    return {
      rowKey,
      receita_id: recipe.id,
      quantidade_real: String(rend),
      custo_insumos: insLote.toFixed(2),
      preco_venda: preco.toFixed(2),
      usou_estoque_previo: false,
      custo_parcial_insumos: insLote.toFixed(2),
      excluded_insumo_ids: [],
    };
  }

  function handleAddFlavorRow() {
    const usedIds = new Set(rows.map((r) => r.receita_id));
    const nextRecipe =
      receitas.find((r) => !usedIds.has(r.id)) ?? receitas[0];
    const nextKey = `row-${rows.length + 1}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    setRows((prev) => [...prev, buildRowForRecipe(nextRecipe, nextKey)]);
  }

  function handleRemoveRow(rowKey: string) {
    setRows((prev) =>
      prev.length > 1 ? prev.filter((r) => r.rowKey !== rowKey) : prev
    );
  }

  function handleChangeRowRecipe(rowKey: string, receitaId: string) {
    const recipe = receitasMap.get(receitaId);
    setRows((prev) =>
      prev.map((row) =>
        row.rowKey === rowKey ? buildRowForRecipe(recipe, rowKey) : row
      )
    );
  }

  function handleChangeRowField(
    rowKey: string,
    field:
      | 'quantidade_real'
      | 'custo_insumos'
      | 'preco_venda'
      | 'custo_parcial_insumos',
    value: string
  ) {
    setRows((prev) =>
      prev.map((row) =>
        row.rowKey === rowKey ? { ...row, [field]: value } : row
      )
    );
  }

  function handleToggleReuse(rowKey: string, checked: boolean) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        return {
          ...row,
          usou_estoque_previo: checked,
          custo_parcial_insumos: checked ? row.custo_insumos : row.custo_insumos,
          excluded_insumo_ids: checked ? row.excluded_insumo_ids : [],
        };
      })
    );
  }

  function handleToggleExcludeInsumo(rowKey: string, insumoId: string) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        const alreadyExcluded = row.excluded_insumo_ids.includes(insumoId);
        const nextExcluded = alreadyExcluded
          ? row.excluded_insumo_ids.filter((id) => id !== insumoId)
          : [...row.excluded_insumo_ids, insumoId];

        // Recalcula automaticamente o custo parcial somando apenas os ingredientes marcados para baixa
        const recipeIngs = recipeIngredientsMap[row.receita_id] ?? [];
        const partialSum = recipeIngs
          .filter((ing) => !ing.isPackaging && !nextExcluded.includes(ing.insumo_id))
          .reduce(
            (sum, ing) => sum + ing.quantidade_usada * ing.custo_unitario,
            0
          );

        return {
          ...row,
          excluded_insumo_ids: nextExcluded,
          custo_parcial_insumos: partialSum.toFixed(2),
        };
      })
    );
  }

  // Cálculo em tempo real de cada linha do carrinho
  const computedRows = useMemo(() => {
    return rows.map((row) => {
      const recipe = receitasMap.get(row.receita_id);
      const rendimentoEsperado = recipe
        ? Number(recipe.rendimento_esperado || recipe.rendimento || 0)
        : 0;
      const qtdReal = parseNum(row.quantidade_real);
      const custoInsumosPadrao = parseNum(row.custo_insumos);
      const custoInsumosLote = row.usou_estoque_previo
        ? parseNum(row.custo_parcial_insumos)
        : custoInsumosPadrao;
      const economiaSobras = row.usou_estoque_previo
        ? Math.max(
            0,
            Math.round((custoInsumosPadrao - custoInsumosLote) * 100) / 100
          )
        : 0;
      const bd = row.receita_id ? recipeCostsMap[row.receita_id] : undefined;
      const custoEmbalagemUnidade =
        editing && editing.receita_id === row.receita_id
          ? Number(editing.custo_embalagem_unidade || 0)
          : bd && bd.custoEmbalagemUnidade > 0
          ? bd.custoEmbalagemUnidade
          : fallbackPackagingUnit;
      const precoVendaRealUnitario = parseNum(row.preco_venda);
      const maoDeObraUn = Number(recipe?.custo_mao_obra_unidade ?? 0);

      const calc = calculateProductionBatch({
        custoInsumosLote,
        custoEmbalagemUnidade,
        custoFixoUnitario: globalSummary.custoFixoUnitario,
        requerFogo: Boolean(recipe?.requer_fogo),
        custoGasPorLote: globalSummary.custoGasPorLote,
        maoDeObraUnitaria: maoDeObraUn,
        quantidadeRealProduzida: qtdReal,
        precoVendaRealUnitario,
      });

      const expectedCalc =
        rendimentoEsperado > 0
          ? calculateProductionBatch({
              custoInsumosLote,
              custoEmbalagemUnidade,
              custoFixoUnitario: globalSummary.custoFixoUnitario,
              requerFogo: Boolean(recipe?.requer_fogo),
              custoGasPorLote: globalSummary.custoGasPorLote,
              maoDeObraUnitaria: maoDeObraUn,
              quantidadeRealProduzida: rendimentoEsperado,
              precoVendaRealUnitario,
            })
          : null;

      const custoUnitarioDiff =
        expectedCalc && qtdReal > 0
          ? calc.custoUnitarioReal - expectedCalc.custoUnitarioReal
          : 0;

      return {
        row,
        recipe,
        rendimentoEsperado,
        qtdReal,
        custoInsumosPadrao,
        economiaSobras,
        custoEmbalagemUnidade,
        precoVendaRealUnitario,
        maoDeObraUn,
        calc,
        custoUnitarioDiff,
      };
    });
  }, [
    rows,
    receitasMap,
    recipeCostsMap,
    fallbackPackagingUnit,
    editing,
    globalSummary.custoFixoUnitario,
    globalSummary.custoGasPorLote,
  ]);

  // Resumo Consolidado do Lote do Dia (FASE 3)
  const daySummary = useMemo(() => {
    const totals = computedRows.reduce(
      (acc, item) => ({
        totalUnidades: acc.totalUnidades + item.qtdReal,
        custoTotalInsumos: acc.custoTotalInsumos + item.calc.custoInsumosLote,
        custoTotalEmbalagens:
          acc.custoTotalEmbalagens + item.calc.custoEmbalagemTotal,
        custoTotalFixo: acc.custoTotalFixo + item.calc.custoFixoTotal,
        custoTotalGas: acc.custoTotalGas + item.calc.custoGasTotal,
        custoTotalMaoObra: acc.custoTotalMaoObra + item.calc.custoMaoObraTotal,
        custoTotalDia: acc.custoTotalDia + item.calc.custoTotalLote,
        faturamentoTotalDia:
          acc.faturamentoTotalDia + item.calc.faturamentoPrevistoLote,
        lucroRealTotalDia: acc.lucroRealTotalDia + item.calc.lucroRealLote,
        economiaTotalSobrasDia: acc.economiaTotalSobrasDia + item.economiaSobras,
      }),
      {
        totalUnidades: 0,
        custoTotalInsumos: 0,
        custoTotalEmbalagens: 0,
        custoTotalFixo: 0,
        custoTotalGas: 0,
        custoTotalMaoObra: 0,
        custoTotalDia: 0,
        faturamentoTotalDia: 0,
        lucroRealTotalDia: 0,
        economiaTotalSobrasDia: 0,
      }
    );

    const margemMediaDiaPct =
      totals.faturamentoTotalDia > 0
        ? (totals.lucroRealTotalDia / totals.faturamentoTotalDia) * 100
        : 0;

    return {
      ...totals,
      margemMediaDiaPct,
      outrosCustosDia:
        totals.custoTotalFixo + totals.custoTotalGas + totals.custoTotalMaoObra,
    };
  }, [computedRows]);

  // Baixa Consolidada de Estoque para TODOS os sabores do carrinho
  const consolidatedStockDeduction = useMemo(() => {
    const map = new Map<
      string,
      {
        insumo_id: string;
        nome: string;
        unidade: string;
        estoque_atual: number;
        conteudo_embalagem: number;
        isPackaging: boolean;
        qtdDescontar: number;
      }
    >();

    for (const item of computedRows) {
      if (!item.row.receita_id || item.qtdReal <= 0) continue;
      const recipeIngs = recipeIngredientsMap[item.row.receita_id] ?? [];
      for (const ing of recipeIngs) {
        // FASE 3: Se marcou Aproveitamento de Sobra e desmarcou este ingrediente, não dá baixa dupla
        if (
          item.row.usou_estoque_previo &&
          !ing.isPackaging &&
          item.row.excluded_insumo_ids.includes(ing.insumo_id)
        ) {
          continue;
        }
        const perUnitPack =
          item.rendimentoEsperado > 0
            ? ing.quantidade_usada / item.rendimentoEsperado
            : 1;
        const descontar = ing.isPackaging
          ? Math.round(perUnitPack * item.qtdReal * 10000) / 10000
          : Math.round(ing.quantidade_usada * 10000) / 10000;

        const existing = map.get(ing.insumo_id);
        if (existing) {
          existing.qtdDescontar =
            Math.round((existing.qtdDescontar + descontar) * 10000) / 10000;
        } else {
          map.set(ing.insumo_id, {
            insumo_id: ing.insumo_id,
            nome: ing.nome,
            unidade: ing.unidade,
            estoque_atual: ing.estoque_atual,
            conteudo_embalagem: ing.conteudo_embalagem,
            isPackaging: ing.isPackaging,
            qtdDescontar: descontar,
          });
        }
      }
    }

    return Array.from(map.values()).map((entry) => {
      const estoqueDepois =
        Math.round((entry.estoque_atual - entry.qtdDescontar) * 10000) / 10000;
      const statusDepois = getStockStatus({
        estoque_atual: estoqueDepois,
        conteudo_embalagem: entry.conteudo_embalagem,
      });
      return { ...entry, estoqueDepois, statusDepois };
    });
  }, [computedRows, recipeIngredientsMap]);

  const stockAlertsCount = useMemo(
    () =>
      consolidatedStockDeduction.filter(
        (i) => i.statusDepois.status !== 'saudavel'
      ).length,
    [consolidatedStockDeduction]
  );

  function resetToNewBatch() {
    setEditing(null);
    const today = getTodayISO();
    setDataProducao(today);
    setLoteCode(buildDailyBatchCode(today, lotes));
    setObservacoes('');
    setDarBaixaEstoque(true);
    setLancarFinanceiro(false);
    setRows(receitas[0] ? [buildRowForRecipe(receitas[0], 'row-1')] : []);
  }

  function handleEditBatch(item: Producao) {
    setEditing(item);
    setDataProducao(item.data_producao);
    setLoteCode(item.lote);
    setObservacoes(item.observacoes ?? '');
    setDarBaixaEstoque(false);
    setLancarFinanceiro(false);
    setRows([
      {
        rowKey: `edit-${item.id}`,
        receita_id: item.receita_id,
        quantidade_real: String(item.quantidade_real),
        custo_insumos: Number(item.custo_total_insumos_lote || 0).toFixed(2),
        preco_venda: Number(
          item.preco_venda_definido || item.valor_unitario_venda
        ).toFixed(2),
        usou_estoque_previo: Boolean(item.usou_estoque_previo),
        custo_parcial_insumos: Number(item.custo_total_insumos_lote || 0).toFixed(
          2
        ),
        excluded_insumo_ids: [],
      },
    ]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!loteCode.trim()) {
      setFeedback({ type: 'error', message: 'Informe o código do lote diário.' });
      return;
    }

    const validItems = computedRows.filter(
      (item) => item.row.receita_id && item.qtdReal > 0
    );
    if (validItems.length === 0) {
      setFeedback({
        type: 'error',
        message:
          'Adicione pelo menos um sabor com Quantidade Real Produzida maior que zero.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const prodDate = dataProducao || getTodayISO();

      const buildPayload = (item: (typeof validItems)[number]) => ({
        data_producao: prodDate,
        receita_id: item.row.receita_id,
        lote: loteCode.trim(),
        quantidade_real: Math.round(item.qtdReal * 100) / 100,
        custo_total_insumos_lote:
          Math.round(item.calc.custoInsumosLote * 100) / 100,
        custo_embalagem_unidade:
          Math.round(item.custoEmbalagemUnidade * 10000) / 10000,
        custo_fixo_unitario_lote:
          Math.round(globalSummary.custoFixoUnitario * 10000) / 10000,
        custo_gas_unitario_lote:
          Math.round(item.calc.custoGasUnitario * 10000) / 10000,
        custo_mao_obra_unitario_lote:
          Math.round(item.maoDeObraUn * 10000) / 10000,
        tempo_preparo_horas_lote: Number(
          item.recipe?.tempo_preparo_horas ?? 1
        ),
        preco_sugerido_unitario:
          Math.round(Number(item.recipe?.preco_sugerido_venda ?? 0) * 100) /
          100,
        preco_venda_definido:
          Math.round(item.precoVendaRealUnitario * 100) / 100,
        custo_total_producao:
          Math.round(item.calc.custoTotalLote * 100) / 100,
        valor_unitario_venda:
          Math.round(item.precoVendaRealUnitario * 100) / 100,
        status: 'concluido' as const,
        usou_estoque_previo: item.row.usou_estoque_previo,
        economia_sobras: Math.round(item.economiaSobras * 100) / 100,
        observacoes: observacoes.trim() || null,
      });

      if (editing) {
        const { error } = await supabase
          .from('producao')
          .update(buildPayload(validItems[0]))
          .eq('id', editing.id);
        if (error) throw error;

        setFeedback({
          type: 'success',
          message: `Lote "${loteCode.trim()}" atualizado com sucesso!`,
        });
        setEditing(null);
      } else {
        const payloads = validItems.map(buildPayload);
        const { data: insertedRows, error } = await supabase
          .from('producao')
          .insert(payloads)
          .select('id, faturamento');
        if (error) throw error;

        // Baixa automática consolidada de estoque de insumos
        let baixadosCount = 0;
        let alertasPosBaixa = 0;
        if (darBaixaEstoque && consolidatedStockDeduction.length > 0) {
          const insumoIds = consolidatedStockDeduction.map((i) => i.insumo_id);
          const { data: freshInsumos, error: freshErr } = await supabase
            .from('insumos')
            .select('id, estoque_atual, conteudo_embalagem, estoque_minimo')
            .in('id', insumoIds);
          if (freshErr) throw freshErr;

          const deductionMap = new Map(
            consolidatedStockDeduction.map((i) => [i.insumo_id, i.qtdDescontar])
          );

          const updates = (freshInsumos ?? []).map((row) => {
            const descontar = deductionMap.get(row.id) ?? 0;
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

          const results = await Promise.all(updates);
          const firstErr = results.find((r) => r.error)?.error;
          if (firstErr) throw firstErr;
          baixadosCount = updates.length;
        }

        // Lançamento consolidado opcional no Financeiro
        if (
          lancarFinanceiro &&
          daySummary.faturamentoTotalDia > 0 &&
          insertedRows &&
          insertedRows.length > 0
        ) {
          const { error: finErr } = await supabase.from('financeiro').insert({
            data_lancamento: prodDate,
            tipo: 'receita',
            categoria: 'Venda de Lote',
            descricao: `${loteCode.trim()} — ${validItems.length} sabor(es), ${formatNumber(
              daySummary.totalUnidades
            )} un`,
            valor: Math.round(daySummary.faturamentoTotalDia * 100) / 100,
            status: 'pago',
            producao_id: insertedRows[0].id,
          });
          if (finErr) throw finErr;
        }

        const stockMsg =
          baixadosCount > 0
            ? ` Estoque baixado em ${baixadosCount} insumo(s)${
                alertasPosBaixa > 0
                  ? ` (${alertasPosBaixa} em alerta de reposição)`
                  : ''
              }.`
            : '';

        setFeedback({
          type: 'success',
          message: `${loteCode.trim()} salvo com ${validItems.length} sabor(es) (${formatNumber(
            daySummary.totalUnidades
          )} un)! Lucro real total do dia: ${formatCurrency(
            daySummary.lucroRealTotalDia
          )} (${formatPercent(daySummary.margemMediaDiaPct)}).${stockMsg}`,
        });

        // Prepara próximo código de lote diário
        const nextSimulated = [
          ...lotes,
          { lote: loteCode.trim() } as Producao,
        ];
        setLoteCode(buildDailyBatchCode(prodDate, nextSimulated));
        setObservacoes('');
        setRows(receitas[0] ? [buildRowForRecipe(receitas[0], 'row-1')] : []);
      }

      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar lote do dia.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: Producao) {
    const confirmed = window.confirm(
      `Deseja realmente excluir "${item.receitas?.nome ?? 'sabor'}" do lote "${item.lote}"?`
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
        message: `Registro do lote "${item.lote}" excluído.`,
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

  const lucroDiaPositivo = daySummary.lucroRealTotalDia >= 0;

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Lançar Lote de Produção (Produção do Dia)
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Adicione vários sabores no mesmo Lote Diário, ajuste a quantidade
            real produzida e veja o lucro total do dia antes de salvar.
          </p>
        </div>

        <Link
          href="/custos-fixos"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-colors self-start sm:self-auto"
        >
          <Sliders className="w-4 h-4 text-brand" />
          <span>
            Rateio Fixo ({formatUnitCost(globalSummary.custoFixoUnitario)}/un)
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

      {loading ? (
        <LoadingState message="Carregando receitas e custos globais..." />
      ) : receitas.length === 0 ? (
        <EmptyState
          icon={Factory}
          title="Cadastre suas receitas primeiro"
          description="Antes de lançar um lote de produção do dia, cadastre pelo menos um sabor na aba Receitas."
        />
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* =============================================================== */}
          {/* CARRINHO DE PRODUÇÃO DO DIA                                     */}
          {/* =============================================================== */}
          <div className="bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5">
            {/* Barra superior: Data, Código do Lote Diário e Botão + Adicionar */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#f3ebe2]">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-brand-soft text-brand shrink-0">
                  <Factory className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-[#2b1b17]">
                    {editing
                      ? `Editando Sabor do Lote ${editing.lote}`
                      : 'Carrinho de Produção do Dia'}
                  </h2>
                  <p className="text-xs text-[#8c766d]">
                    Todos os sabores abaixo serão salvos sob o mesmo código de
                    Lote Diário.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#8c766d] mb-1">
                    Data da Produção
                  </label>
                  <input
                    type="date"
                    required
                    value={dataProducao}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setDataProducao(nextDate);
                      if (!editing && nextDate) {
                        setLoteCode(buildDailyBatchCode(nextDate, lotes));
                      }
                    }}
                    className="px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#8c766d] mb-1">
                    Código Lote Diário
                  </label>
                  <input
                    type="text"
                    required
                    value={loteCode}
                    onChange={(e) => setLoteCode(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-mono font-bold w-44"
                  />
                </div>

                {editing ? (
                  <button
                    type="button"
                    onClick={resetToNewBatch}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#f5efe8] hover:bg-[#ebe1d5] text-xs font-bold text-[#54413b] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Cancelar Edição</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleAddFlavorRow}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Adicionar Sabor ao Lote</span>
                  </button>
                )}
              </div>
            </div>

            {/* Linhas de Sabores do Carrinho */}
            <div className="space-y-4">
              {computedRows.map((item, index) => {
                const variacao =
                  item.rendimentoEsperado > 0 && item.qtdReal > 0
                    ? item.qtdReal - item.rendimentoEsperado
                    : 0;
                const rowLucroPositivo = item.calc.lucroRealLote >= 0;

                return (
                  <div
                    key={item.row.rowKey}
                    className="rounded-2xl border border-[#e8dfd4] bg-[#fcfaf7] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-brand">
                        Sabor #{index + 1}
                        {item.recipe?.requer_fogo ? ' • 🔥 Vai ao fogo' : ''}
                      </span>

                      {!editing && rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(item.row.rowKey)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>

                    {/* Grid de Inputs da Linha (sem input manual de embalagem) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                      {/* Sabor */}
                      <div className="lg:col-span-4">
                        <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                          Sabor *
                        </label>
                        <select
                          required
                          value={item.row.receita_id}
                          onChange={(e) =>
                            handleChangeRowRecipe(
                              item.row.rowKey,
                              e.target.value
                            )
                          }
                          className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-white focus:outline-none focus:border-brand text-sm font-bold text-[#2b1b17]"
                        >
                          <option value="">Selecione...</option>
                          {receitas.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.nome}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Qtd Esperada (Readonly) */}
                      <div className="lg:col-span-2">
                        <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                          Qtd Esperada
                        </label>
                        <input
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={
                            item.rendimentoEsperado > 0
                              ? `${formatNumber(item.rendimentoEsperado)} un`
                              : '-'
                          }
                          className="w-full px-2.5 py-2.5 rounded-xl border border-[#ece3d9] bg-[#f3ede5] text-xs font-bold text-[#6e5a53] text-center cursor-default"
                        />
                      </div>

                      {/* Qtd Real Produzida (Input Destaque) */}
                      <div className="lg:col-span-2">
                        <label className="block text-[11px] font-extrabold text-brand mb-1">
                          Qtd Real Produzida *
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={item.row.quantidade_real}
                          onChange={(e) =>
                            handleChangeRowField(
                              item.row.rowKey,
                              'quantidade_real',
                              e.target.value
                            )
                          }
                          className="w-full px-3 py-2.5 rounded-xl border-2 border-brand/45 bg-white focus:outline-none focus:border-brand text-sm font-extrabold text-[#2b1b17]"
                        />
                      </div>

                      {/* Custo Insumos Lote */}
                      <div className="lg:col-span-2">
                        <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                          {item.row.usou_estoque_previo
                            ? 'Custo Padrão (R$)'
                            : 'Custo Insumos (R$)'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          disabled={item.row.usou_estoque_previo}
                          value={item.row.custo_insumos}
                          onChange={(e) =>
                            handleChangeRowField(
                              item.row.rowKey,
                              'custo_insumos',
                              e.target.value
                            )
                          }
                          className={`w-full px-3 py-2.5 rounded-xl border text-sm font-semibold ${
                            item.row.usou_estoque_previo
                              ? 'border-[#ece3d9] bg-[#f3ede5] text-[#9c867c] line-through cursor-not-allowed'
                              : 'border-[#e2d6c8] bg-white focus:outline-none focus:border-brand text-[#2b1b17]'
                          }`}
                        />
                      </div>

                      {/* Preço Venda / un */}
                      <div className="lg:col-span-2">
                        <label className="block text-[11px] font-bold text-emerald-700 mb-1">
                          Preço Venda / un (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={item.row.preco_venda}
                          onChange={(e) =>
                            handleChangeRowField(
                              item.row.rowKey,
                              'preco_venda',
                              e.target.value
                            )
                          }
                          className="w-full px-3 py-2.5 rounded-xl border border-emerald-300 bg-white focus:outline-none focus:border-emerald-600 text-sm font-extrabold text-emerald-800"
                        />
                      </div>
                    </div>

                    {/* FASE 2 & 3: Switch Aproveitamento de Sobra / Custo Parcial + Baixa Seletiva */}
                    <div
                      className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                        item.row.usou_estoque_previo
                          ? 'bg-emerald-50/75 border-emerald-200'
                          : 'bg-white border-[#ece3d9]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-extrabold text-[#2b1b17] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.row.usou_estoque_previo}
                            onChange={(e) =>
                              handleToggleReuse(
                                item.row.rowKey,
                                e.target.checked
                              )
                            }
                            className="w-4 h-4 accent-emerald-600 rounded"
                          />
                          <Recycle
                            className={`w-4 h-4 ${
                              item.row.usou_estoque_previo
                                ? 'text-emerald-600'
                                : 'text-[#8c766d]'
                            }`}
                          />
                          <span>
                            Aproveitamento de Sobra (Não cobrar insumos base)
                          </span>
                        </label>

                        {item.row.usou_estoque_previo &&
                          item.economiaSobras > 0 && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold">
                              Economia com sobras:{' '}
                              {formatCurrency(item.economiaSobras)}
                            </span>
                          )}
                      </div>

                      {item.row.usou_estoque_previo && (
                        <div className="space-y-3 pt-2 border-t border-emerald-200/80">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                            <div className="sm:col-span-5">
                              <label className="block text-[11px] font-extrabold text-emerald-900 mb-1">
                                Custo Parcial dos Insumos (R$) *
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                required
                                value={item.row.custo_parcial_insumos}
                                onChange={(e) =>
                                  handleChangeRowField(
                                    item.row.rowKey,
                                    'custo_parcial_insumos',
                                    e.target.value
                                  )
                                }
                                placeholder="Ex: 6.50"
                                className="w-full px-3.5 py-2.5 rounded-xl border-2 border-emerald-500 bg-white focus:outline-none focus:border-emerald-700 text-sm font-extrabold text-emerald-900"
                              />
                            </div>
                            <div className="sm:col-span-7 text-xs text-emerald-900/85">
                              Digite apenas o custo dos ingredientes{' '}
                              <strong>novos</strong> usados nesta receita (ou
                              desmarque abaixo os insumos que já estavam prontos
                              para recalcular automaticamente).
                            </div>
                          </div>

                          {/* Checklist seletiva de baixa de estoque (FASE 3) */}
                          {(recipeIngredientsMap[item.row.receita_id] ?? [])
                            .filter((ing) => !ing.isPackaging).length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] font-bold text-emerald-900">
                                Quais insumos você já tinha prontos e NÃO
                                precisa dar baixa? (Desmarque o que já estava
                                pronto):
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {(
                                  recipeIngredientsMap[item.row.receita_id] ??
                                  []
                                )
                                  .filter((ing) => !ing.isPackaging)
                                  .map((ing) => {
                                    const isExcluded =
                                      item.row.excluded_insumo_ids.includes(
                                        ing.insumo_id
                                      );
                                    const custoItem =
                                      ing.quantidade_usada * ing.custo_unitario;
                                    return (
                                      <button
                                        key={ing.insumo_id}
                                        type="button"
                                        onClick={() =>
                                          handleToggleExcludeInsumo(
                                            item.row.rowKey,
                                            ing.insumo_id
                                          )
                                        }
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                                          isExcluded
                                            ? 'bg-amber-50 border-amber-300 text-amber-900 line-through opacity-85'
                                            : 'bg-white border-emerald-300 text-emerald-900 hover:bg-emerald-50'
                                        }`}
                                      >
                                        <span>{isExcluded ? '✕' : '✓'}</span>
                                        <span>{ing.nome}</span>
                                        <span className="text-[10px] opacity-75">
                                          ({formatCurrency(custoItem)})
                                        </span>
                                      </button>
                                    );
                                  })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Mini Rodapé Calculado da Linha */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#efe6dc] text-xs">
                      <div className="flex flex-wrap items-center gap-3 text-[#6e5a53]">
                        <span>
                          Custo Unit. Real:{' '}
                          <strong className="text-brand text-sm">
                            {formatCurrency(item.calc.custoUnitarioReal)}/un
                          </strong>
                        </span>
                        <span className="text-[11px] text-[#8c766d]">
                          Embalagem (calculada na receita):{' '}
                          <strong className="text-[#54413b]">
                            {formatCurrency(item.custoEmbalagemUnidade)}/un
                          </strong>
                        </span>
                        <span>
                          Faturamento:{' '}
                          <strong className="text-[#2b1b17]">
                            {formatCurrency(item.calc.faturamentoPrevistoLote)}
                          </strong>
                        </span>
                        {variacao !== 0 && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              variacao > 0
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {variacao > 0 ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <AlertTriangle className="w-3 h-3" />
                            )}
                            {variacao > 0
                              ? `+${formatNumber(variacao)} un (−${formatCurrency(
                                  Math.abs(item.custoUnitarioDiff)
                                )}/un)`
                              : `${formatNumber(variacao)} un (+${formatCurrency(
                                  Math.abs(item.custoUnitarioDiff)
                                )}/un)`}
                          </span>
                        )}
                      </div>

                      <div
                        className={`font-extrabold ${
                          rowLucroPositivo ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        Lucro: {formatCurrency(item.calc.lucroRealLote)} (
                        {formatPercent(item.calc.margemRealLotePct)})
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Botão secundário "+ Adicionar Sabor ao Lote" + Observação */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              {!editing && (
                <button
                  type="button"
                  onClick={handleAddFlavorRow}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-brand/40 hover:border-brand text-brand hover:bg-brand-soft text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Adicionar Sabor ao Lote</span>
                </button>
              )}

              <input
                type="text"
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                placeholder="Observação geral do lote do dia (opcional)..."
                className="flex-1 max-w-md px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs"
              />
            </div>

            {/* Prévia Consolidada da Baixa Automática de Estoque */}
            {!editing && consolidatedStockDeduction.length > 0 && (
              <div className="rounded-xl border border-[#e8dfd4] bg-[#faf6f1] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-extrabold text-[#2b1b17] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={darBaixaEstoque}
                      onChange={(e) => setDarBaixaEstoque(e.target.checked)}
                      className="w-4 h-4 accent-brand rounded"
                    />
                    <PackageMinus className="w-4 h-4 text-brand" />
                    <span>
                      Baixa Automática Consolidada de Estoque (
                      {consolidatedStockDeduction.length} insumos)
                    </span>
                  </label>
                  {darBaixaEstoque && stockAlertsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold">
                      <AlertTriangle className="w-3 h-3" />
                      {stockAlertsCount} item(ns) entrarão em alerta
                    </span>
                  )}
                </div>

                {darBaixaEstoque && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
                    {consolidatedStockDeduction.map((ing) => {
                      const isUrgent = ing.statusDepois.status === 'urgente';
                      const isLow = ing.statusDepois.status === 'baixo';
                      return (
                        <div
                          key={ing.insumo_id}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#efe6dc] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="font-semibold text-[#2b1b17] truncate">
                            {ing.nome}
                          </span>
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <strong className="text-red-600">
                              −{formatNumber(ing.qtdDescontar, 1)}
                            </strong>
                            <ArrowRight className="w-3 h-3 text-[#9c867c]" />
                            <strong
                              className={
                                isUrgent
                                  ? 'text-red-700'
                                  : isLow
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }
                            >
                              {formatNumber(ing.estoqueDepois, 1)} {ing.unidade}
                            </strong>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* =============================================================== */}
          {/* RESUMO DO LOTE DO DIA (FASE 3)                                  */}
          {/* =============================================================== */}
          <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-sm overflow-hidden">
            <div
              className={`p-6 border-b ${
                lucroDiaPositivo
                  ? 'bg-emerald-50/90 border-emerald-200'
                  : 'bg-red-50/90 border-red-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#54413b]">
                  <Sparkles className="w-4 h-4 text-brand" />
                  Resumo do Lote do Dia • {loteCode || 'LOTE'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {daySummary.economiaTotalSobrasDia > 0 && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-extrabold">
                      <Recycle className="w-3.5 h-3.5" />
                      Economia c/ sobras:{' '}
                      {formatCurrency(daySummary.economiaTotalSobrasDia)}
                    </span>
                  )}
                  <span className="px-3 py-1 rounded-full bg-white border border-black/10 text-xs font-extrabold text-[#2b1b17]">
                    {rows.length} sabor(es) •{' '}
                    {formatNumber(daySummary.totalUnidades)} un totais
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p
                    className={`text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {lucroDiaPositivo ? (
                      <TrendingUp className="w-4 h-4" />
                    ) : (
                      <TrendingDown className="w-4 h-4" />
                    )}
                    Lucro Real Total do Dia
                  </p>
                  <p
                    className={`text-4xl font-extrabold mt-1 ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(daySummary.lucroRealTotalDia)}
                  </p>
                </div>

                <div className="text-right">
                  <p
                    className={`text-xs font-extrabold uppercase tracking-wider ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    Margem Real do Dia
                  </p>
                  <p
                    className={`text-3xl font-extrabold mt-1 ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatPercent(daySummary.margemMediaDiaPct)}
                  </p>
                </div>
              </div>
            </div>

            {/* 4 Blocos do Resumo do Dia */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#f0e7dd] bg-[#fcfaf7]">
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d] flex items-center gap-1">
                  <Package className="w-3.5 h-3.5 text-amber-600" />
                  Total de Insumos
                </p>
                <p className="text-lg font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(daySummary.custoTotalInsumos)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d] flex items-center gap-1">
                  <Box className="w-3.5 h-3.5 text-purple-600" />
                  Total de Embalagens
                </p>
                <p className="text-lg font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(daySummary.custoTotalEmbalagens)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                  Fixo + Gás + Mão de Obra
                </p>
                <p className="text-lg font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(daySummary.outrosCustosDia)}
                </p>
                <p className="text-[10px] text-[#8c766d]">
                  Custo total: {formatCurrency(daySummary.custoTotalDia)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                  Faturamento Previsto Total
                </p>
                <p className="text-lg font-extrabold text-emerald-700 mt-1">
                  {formatCurrency(daySummary.faturamentoTotalDia)}
                </p>
              </div>
            </div>

            {/* Rodapé de Ação */}
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[#f0e7dd]">
              <div className="space-y-1.5">
                {!editing && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#54413b] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lancarFinanceiro}
                      onChange={(e) => setLancarFinanceiro(e.target.checked)}
                      className="w-4 h-4 accent-brand rounded"
                    />
                    <span>
                      Lançar faturamento previsto no Financeiro ao salvar este
                      Lote Diário
                    </span>
                  </label>
                )}
                <p className="flex items-center gap-1.5 text-[11px] text-[#8c766d]">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Ao salvar, todas as unidades entram automaticamente no Meu
                  Freezer com snapshot de custo congelado.
                </p>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Salvando...'
                    : editing
                    ? 'Atualizar Registro'
                    : `Salvar Lote do Dia (${rows.length} ${
                        rows.length === 1 ? 'sabor' : 'sabores'
                      })`}
                </span>
              </button>
            </div>
          </div>
        </form>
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
            registro(s))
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
          description="Adicione os sabores produzidos hoje acima e clique em Salvar Lote do Dia."
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Data / Lote</th>
                  <th className="py-3.5 px-4">Sabor</th>
                  <th className="py-3.5 px-4">Qtd. Real</th>
                  <th className="py-3.5 px-4">Custo Total</th>
                  <th className="py-3.5 px-4">Faturamento</th>
                  <th className="py-3.5 px-4">Lucro</th>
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-[#2b1b17]">
                            {item.receitas?.nome ?? 'Receita'}
                          </p>
                          {item.usou_estoque_previo && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                              <Recycle className="w-3 h-3" />
                              Sobra
                              {Number(item.economia_sobras ?? 0) > 0
                                ? ` (${formatCurrency(
                                    Number(item.economia_sobras)
                                  )})`
                                : ''}
                            </span>
                          )}
                        </div>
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

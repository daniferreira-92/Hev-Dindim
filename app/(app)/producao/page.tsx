'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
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
  Save,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  PackageMinus,
  Plus,
  Recycle,
  Calendar,
  FilterX,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Car,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  ConfiguracaoGlobal,
  EstoqueCasaRow,
  Insumo,
  Producao,
  ReceitaComCusto,
  ReceitaIngrediente,
  ReceitaSubReceita,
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
import { Modal } from '@/components/Modal';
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

interface GroupedBatch {
  groupKey: string;
  lote: string;
  data_producao: string;
  items: Producao[];
  totalUnidades: number;
  custoTotal: number;
  custoTransporteTotal: number;
  faturamentoTotal: number;
  lucroBrutoTotal: number;
  lucroTotal: number;
  economiaSobrasTotal: number;
  hasSobras: boolean;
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

function getMonthDateRange(monthValue: string): {
  firstDay: string;
  lastDay: string;
} | null {
  const parts = monthValue.split('-');
  if (parts.length !== 2) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  const lastDayNum = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDayNum).padStart(2, '0');
  return {
    firstDay: `${year}-${mm}-01`,
    lastDay: `${year}-${mm}-${dd}`,
  };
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
  const [recipeSubReceitasMap, setRecipeSubReceitasMap] = useState<
    Record<string, ReceitaSubReceita[]>
  >({});
  const [estoqueCasaMap, setEstoqueCasaMap] = useState<
    Record<string, EstoqueCasaRow>
  >({});
  const [fallbackPackagingUnit, setFallbackPackagingUnit] = useState<number>(0);
  const [globalConfig, setGlobalConfig] = useState<GlobalCostInputs>(
    DEFAULT_GLOBAL_CONFIG
  );
  const [totalCustosFixosAtivos, setTotalCustosFixosAtivos] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  // ETAPA 1 & 3: Filtros de Relatório (aplicados direto no Supabase)
  const [search, setSearch] = useState('');
  const [exactDate, setExactDate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {}
  );

  // ETAPA 2: Modal do Carrinho de Produção do Dia (oculto por padrão)
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [editing, setEditing] = useState<Producao | null>(null);
  const [dataProducao, setDataProducao] = useState<string>('');
  const [loteCode, setLoteCode] = useState<string>('');
  const [observacoes, setObservacoes] = useState<string>('');
  const [custoTransporte, setCustoTransporte] = useState<string>('');
  const [darBaixaEstoque, setDarBaixaEstoque] = useState<boolean>(true);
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

        // ETAPA 3: Consulta de lotes com filtros de data aplicados no Supabase
        let lotesQuery = supabase
          .from('producao')
          .select(
            '*, receitas(id, nome, tipo, unidade_rendimento, requer_fogo, tempo_fogo_minutos, tempo_preparo_minutos, tempo_preparo_horas)'
          );

        if (exactDate) {
          lotesQuery = lotesQuery.eq('data_producao', exactDate);
        } else if (monthFilter) {
          const range = getMonthDateRange(monthFilter);
          if (range) {
            lotesQuery = lotesQuery
              .gte('data_producao', range.firstDay)
              .lte('data_producao', range.lastDay);
          }
        } else {
          if (startDate) {
            lotesQuery = lotesQuery.gte('data_producao', startDate);
          }
          if (endDate) {
            lotesQuery = lotesQuery.lte('data_producao', endDate);
          }
        }

        lotesQuery = lotesQuery
          .order('data_producao', { ascending: false })
          .order('created_at', { ascending: false });

        const [
          lotesRes,
          receitasRes,
          ingRes,
          subRes,
          estoqueRes,
          globalRes,
          insRes,
          custosFixosRes,
        ] = await Promise.all([
          lotesQuery,
          supabase
            .from('vw_receitas_custos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('receita_ingredientes')
            .select(
              'receita_id, insumo_id, quantidade_usada, insumos(id, nome, unidade, custo_unitario, estoque_atual, conteudo_embalagem)'
            ),
          supabase.from('receita_subreceitas').select('*'),
          supabase.from('vw_estoque_casa').select('*'),
          supabase
            .from('configuracoes_globais')
            .select('*')
            .eq('id', 1)
            .maybeSingle(),
          supabase.from('insumos').select('nome, unidade, custo_unitario'),
          supabase
            .from('custos_fixos')
            .select('valor_mensal')
            .eq('ativo', true),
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
          setTotalCustosFixosAtivos(
            (custosFixosRes.data ?? []).reduce(
              (acc, row) =>
                acc + Number((row as { valor_mensal: number }).valor_mensal ?? 0),
              0
            )
          );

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
                custo_gas_por_minuto: Number(
                  loadedGlobal.custo_gas_por_minuto ?? 0.03
                ),
                custo_transporte_fixo_mensal: Number(
                  loadedGlobal.custo_transporte_fixo_mensal ?? 0
                ),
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
          // Adiciona custo das sub-receitas vinculadas ao custoInsumosLote do dindin
          const loadedReceitasMap = new Map(
            loadedReceitas.map((r) => [r.id, r])
          );
          const subMap: Record<string, ReceitaSubReceita[]> = {};
          if (!subRes.error) {
            for (const sr of (subRes.data as ReceitaSubReceita[]) ?? []) {
              if (!subMap[sr.receita_id]) subMap[sr.receita_id] = [];
              subMap[sr.receita_id].push(sr);

              const subRec = loadedReceitasMap.get(sr.sub_receita_id);
              if (subRec) {
                if (!breakdownMap[sr.receita_id]) {
                  breakdownMap[sr.receita_id] = {
                    custoInsumosLote: 0,
                    custoEmbalagemUnidade: 0,
                  };
                }
                const custoPorUnidadeSub =
                  Number(subRec.rendimento) > 0
                    ? Number(subRec.custo_total) / Number(subRec.rendimento)
                    : Number(subRec.custo_total_unitario ?? 0);
                breakdownMap[sr.receita_id].custoInsumosLote +=
                  Number(sr.quantidade_usada) * custoPorUnidadeSub;
              }
            }
          }

          const casaMap: Record<string, EstoqueCasaRow> = {};
          if (!estoqueRes.error) {
            for (const row of (estoqueRes.data as EstoqueCasaRow[]) ?? []) {
              casaMap[row.receita_id] = row;
            }
          }

          setRecipeCostsMap(breakdownMap);
          setRecipeIngredientsMap(ingStockMap);
          setRecipeSubReceitasMap(subMap);
          setEstoqueCasaMap(casaMap);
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
  }, [refreshKey, exactDate, startDate, endDate, monthFilter]);

  const receitasMap = useMemo(() => {
    const map = new Map<string, ReceitaComCusto>();
    receitas.forEach((r) => map.set(r.id, r));
    return map;
  }, [receitas]);

  const globalSummary = useMemo(
    () => calculateGlobalCosts(globalConfig),
    [globalConfig]
  );

  // Custo Fixo / un = APENAS contas fixas ativas ÷ Meta Mensal (SEM ratear o salário)
  const custoFixoUnitarioReal = useMemo(() => {
    const meta = Math.max(0, Number(globalConfig.meta_vendas_mensal) || 0);
    if (meta <= 0) return 0;
    return totalCustosFixosAtivos / meta;
  }, [totalCustosFixosAtivos, globalConfig.meta_vendas_mensal]);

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
    const isSub = recipe.tipo === 'sub_receita';
    const bd = recipeCostsMap[recipe.id];
    const insLote = bd
      ? bd.custoInsumosLote
      : Number(recipe.custo_insumos_total ?? 0);
    const preco = isSub
      ? 0
      : recipe.preco_venda_real !== null && Number(recipe.preco_venda_real) > 0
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

  function openNewBatchModal() {
    setEditing(null);
    const today = getTodayISO();
    setDataProducao(today);
    setLoteCode(buildDailyBatchCode(today, lotes));
    setObservacoes('');
    setCustoTransporte('');
    setDarBaixaEstoque(true);
    setRows(receitas[0] ? [buildRowForRecipe(receitas[0], 'row-1')] : []);
    setBatchModalOpen(true);
  }

  function handleEditBatch(item: Producao) {
    setEditing(item);
    setDataProducao(item.data_producao);
    setLoteCode(item.lote);
    setObservacoes(item.observacoes ?? '');
    setCustoTransporte(
      Number(item.custo_transporte ?? 0) > 0
        ? Number(item.custo_transporte).toFixed(2)
        : ''
    );
    setDarBaixaEstoque(false);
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
        custo_parcial_insumos: Number(
          item.custo_total_insumos_lote || 0
        ).toFixed(2),
        excluded_insumo_ids: [],
      },
    ]);
    setBatchModalOpen(true);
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
          custo_parcial_insumos: row.custo_insumos,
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

        const recipeIngs = recipeIngredientsMap[row.receita_id] ?? [];
        const partialSum = recipeIngs
          .filter(
            (ing) => !ing.isPackaging && !nextExcluded.includes(ing.insumo_id)
          )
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
      const isSub = recipe?.tipo === 'sub_receita';
      const bd = row.receita_id ? recipeCostsMap[row.receita_id] : undefined;
      const custoEmbalagemUnidade = isSub
        ? 0
        : editing && editing.receita_id === row.receita_id
        ? Number(editing.custo_embalagem_unidade || 0)
        : bd && bd.custoEmbalagemUnidade > 0
        ? bd.custoEmbalagemUnidade
        : fallbackPackagingUnit;
      const precoVendaRealUnitario = isSub ? 0 : parseNum(row.preco_venda);
      const manualLaborRec = Number(
        recipe?.custo_mao_obra_unidade_manual ??
          recipe?.custo_mao_obra_unidade ??
          0
      );
      const maoDeObraUn = isSub
        ? Number(recipe?.custo_mao_obra_unidade ?? 0)
        : manualLaborRec > 0
        ? manualLaborRec
        : 1.0;
      const custoFixoUnidadeRow = isSub ? 0 : custoFixoUnitarioReal;
      const custoGasLoteRow = recipe?.requer_fogo
        ? recipe.tempo_fogo_minutos !== undefined
          ? Math.max(0, Number(recipe.tempo_fogo_minutos) || 0) *
            globalSummary.custoGasPorMinuto
          : globalSummary.custoGasPorLote
        : 0;

      const calc = calculateProductionBatch({
        custoInsumosLote,
        custoEmbalagemUnidade,
        custoFixoUnitario: custoFixoUnidadeRow,
        requerFogo: Boolean(recipe?.requer_fogo),
        custoGasPorLote: custoGasLoteRow,
        maoDeObraUnitaria: maoDeObraUn,
        quantidadeRealProduzida: qtdReal,
        precoVendaRealUnitario,
      });

      const expectedCalc =
        rendimentoEsperado > 0
          ? calculateProductionBatch({
              custoInsumosLote,
              custoEmbalagemUnidade,
              custoFixoUnitario: custoFixoUnidadeRow,
              requerFogo: Boolean(recipe?.requer_fogo),
              custoGasPorLote: custoGasLoteRow,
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
    custoFixoUnitarioReal,
    globalSummary.custoGasPorLote,
    globalSummary.custoGasPorMinuto,
  ]);

  // Resumo Consolidado do Lote do Dia (no modal)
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
        lucroBrutoTotalDia: acc.lucroBrutoTotalDia + item.calc.lucroRealLote,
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
        lucroBrutoTotalDia: 0,
        economiaTotalSobrasDia: 0,
      }
    );

    // Transporte variável NÃO entra no custo unitário do dindin — é abatido apenas do Lucro Líquido Real
    const custoTransporteDia = Math.max(0, parseNum(custoTransporte));
    const lucroRealTotalDia = totals.lucroBrutoTotalDia - custoTransporteDia;

    const margemMediaDiaPct =
      totals.faturamentoTotalDia > 0
        ? (lucroRealTotalDia / totals.faturamentoTotalDia) * 100
        : 0;

    return {
      ...totals,
      custoTransporteDia,
      lucroRealTotalDia,
      margemMediaDiaPct,
      outrosCustosDia:
        totals.custoTotalFixo + totals.custoTotalGas + totals.custoTotalMaoObra,
    };
  }, [computedRows, custoTransporte]);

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

  // Movimentação de Estoque de Sub-receitas (entradas de geleia produzida + baixas consumidas nos dindins)
  const consolidatedSubRecipeMovements = useMemo(() => {
    const map = new Map<
      string,
      {
        sub_receita_id: string;
        nome: string;
        unidade: string;
        saldoAtual: number;
        delta: number; // positivo = produzido (entrada), negativo = consumido em dindim (baixa)
      }
    >();

    for (const item of computedRows) {
      if (!item.row.receita_id || item.qtdReal <= 0) continue;
      const rec = item.recipe;
      if (!rec) continue;

      // 1. Se esta linha for uma Receita Base (Geleia), soma +qtdReal no Estoque de Sub-receitas
      if (rec.tipo === 'sub_receita') {
        const atual = Number(estoqueCasaMap[rec.id]?.estoque_casa ?? 0);
        const existing = map.get(rec.id);
        if (existing) {
          existing.delta = Math.round((existing.delta + item.qtdReal) * 10000) / 10000;
        } else {
          map.set(rec.id, {
            sub_receita_id: rec.id,
            nome: rec.nome,
            unidade: rec.unidade_rendimento || 'g',
            saldoAtual: atual,
            delta: item.qtdReal,
          });
        }
      }

      // 2. Se esta linha for um Dindim que usa Sub-receitas (Geleia), desconta proporcionalmente
      const subsUsadas = recipeSubReceitasMap[rec.id] ?? [];
      if (subsUsadas.length > 0 && !item.row.usou_estoque_previo) {
        const rendBase = Number(rec.rendimento) > 0 ? Number(rec.rendimento) : 1;
        const fator = item.qtdReal / rendBase;
        for (const sr of subsUsadas) {
          const subRec = receitasMap.get(sr.sub_receita_id);
          const descontar = Math.round(Number(sr.quantidade_usada) * fator * 10000) / 10000;
          const atual = Number(estoqueCasaMap[sr.sub_receita_id]?.estoque_casa ?? 0);
          const existing = map.get(sr.sub_receita_id);
          if (existing) {
            existing.delta = Math.round((existing.delta - descontar) * 10000) / 10000;
          } else {
            map.set(sr.sub_receita_id, {
              sub_receita_id: sr.sub_receita_id,
              nome: subRec?.nome ?? 'Sub-receita',
              unidade: subRec?.unidade_rendimento || 'g',
              saldoAtual: atual,
              delta: -descontar,
            });
          }
        }
      }
    }

    return Array.from(map.values()).map((entry) => ({
      ...entry,
      saldoDepois: Math.round((entry.saldoAtual + entry.delta) * 10000) / 10000,
    }));
  }, [computedRows, estoqueCasaMap, recipeSubReceitasMap, receitasMap]);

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

      const transporteVal =
        Math.round(Math.max(0, parseNum(custoTransporte)) * 100) / 100;

      const buildPayload = (
        item: (typeof validItems)[number],
        idx: number
      ) => ({
        data_producao: prodDate,
        receita_id: item.row.receita_id,
        lote: loteCode.trim(),
        quantidade_real: Math.round(item.qtdReal * 100) / 100,
        custo_total_insumos_lote:
          Math.round(item.calc.custoInsumosLote * 100) / 100,
        custo_embalagem_unidade:
          Math.round(item.custoEmbalagemUnidade * 10000) / 10000,
        custo_fixo_unitario_lote:
          Math.round(
            (item.recipe?.tipo === 'sub_receita' ? 0 : custoFixoUnitarioReal) *
              10000
          ) / 10000,
        custo_gas_unitario_lote:
          Math.round(item.calc.custoGasUnitario * 10000) / 10000,
        custo_mao_obra_unitario_lote:
          Math.round(item.maoDeObraUn * 10000) / 10000,
        tempo_preparo_horas_lote:
          item.recipe?.tempo_preparo_minutos !== undefined &&
          item.recipe?.tempo_preparo_minutos !== null
            ? Math.round((Number(item.recipe.tempo_preparo_minutos) / 60) * 10000) /
              10000
            : Number(item.recipe?.tempo_preparo_horas ?? 1),
        preco_sugerido_unitario:
          Math.round(Number(item.recipe?.preco_sugerido_venda ?? 0) * 100) /
          100,
        preco_venda_definido:
          Math.round(item.precoVendaRealUnitario * 100) / 100,
        custo_total_producao:
          Math.round(item.calc.custoTotalLote * 100) / 100,
        valor_unitario_venda:
          Math.round(item.precoVendaRealUnitario * 100) / 100,
        custo_transporte: idx === 0 ? transporteVal : 0,
        status: 'concluido' as const,
        usou_estoque_previo: item.row.usou_estoque_previo,
        economia_sobras: Math.round(item.economiaSobras * 100) / 100,
        observacoes: observacoes.trim() || null,
      });

      if (editing) {
        const { error } = await supabase
          .from('producao')
          .update(buildPayload(validItems[0], 0))
          .eq('id', editing.id);
        if (error) throw error;

        // Sincroniza despesa de transporte no Financeiro (sem duplicar)
        await supabase
          .from('financeiro')
          .delete()
          .eq('producao_id', editing.id)
          .eq('tipo', 'despesa')
          .eq('categoria', 'Transporte / Logística');

        if (transporteVal > 0) {
          const { error: finErr } = await supabase.from('financeiro').insert({
            data_lancamento: prodDate,
            tipo: 'despesa',
            categoria: 'Transporte / Logística',
            descricao: `Transporte / Entrega — Lote ${loteCode.trim()}`,
            valor: transporteVal,
            status: 'pago',
            producao_id: editing.id,
            observacoes:
              observacoes.trim() ||
              'Custo variável de transporte vinculado ao lote de produção',
          });
          if (finErr) throw finErr;
        }

        setFeedback({
          type: 'success',
          message: `Lote "${loteCode.trim()}" atualizado com sucesso!${
            transporteVal > 0
              ? ` Despesa de transporte (${formatCurrency(
                  transporteVal
                )}) sincronizada no Financeiro.`
              : ''
          }`,
        });
        setEditing(null);
      } else {
        const payloads = validItems.map((it, idx) => buildPayload(it, idx));
        const { data: insertedRows, error } = await supabase
          .from('producao')
          .insert(payloads)
          .select('id');
        if (error) throw error;

        // Registra automaticamente a saída de transporte variável na aba Financeiro
        const firstProducaoId = insertedRows?.[0]?.id ?? null;
        if (transporteVal > 0) {
          const { error: finErr } = await supabase.from('financeiro').insert({
            data_lancamento: prodDate,
            tipo: 'despesa',
            categoria: 'Transporte / Logística',
            descricao: `Transporte / Entrega — Lote ${loteCode.trim()}`,
            valor: transporteVal,
            status: 'pago',
            producao_id: firstProducaoId,
            observacoes:
              observacoes.trim() ||
              'Custo variável de transporte lançado no lote de produção',
          });
          if (finErr) throw finErr;
        }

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

        const stockMsg =
          baixadosCount > 0
            ? ` Estoque baixado em ${baixadosCount} insumo(s)${
                alertasPosBaixa > 0
                  ? ` (${alertasPosBaixa} em alerta de reposição)`
                  : ''
              }.`
            : '';

        const transpMsg =
          transporteVal > 0
            ? ` Despesa de transporte (${formatCurrency(
                transporteVal
              )}) lançada automaticamente no Financeiro.`
            : '';

        setFeedback({
          type: 'success',
          message: `${loteCode.trim()} salvo com ${validItems.length} sabor(es) (${formatNumber(
            daySummary.totalUnidades
          )} un)! Lucro líquido real: ${formatCurrency(
            daySummary.lucroRealTotalDia
          )} (${formatPercent(daySummary.margemMediaDiaPct)}).${stockMsg}${transpMsg}`,
        });
      }

      // ETAPA 2: Fecha o modal e recarrega o histórico no topo
      setBatchModalOpen(false);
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

  async function handleDeleteItem(item: Producao) {
    const confirmed = window.confirm(
      `Deseja realmente excluir "${item.receitas?.nome ?? 'sabor'}" do lote "${item.lote}"?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      await supabase.from('financeiro').delete().eq('producao_id', item.id);
      const { error } = await supabase
        .from('producao')
        .delete()
        .eq('id', item.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Registro do lote "${item.lote}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir registro.',
      });
    }
  }

  async function handleDeleteGroup(group: GroupedBatch) {
    const confirmed = window.confirm(
      group.items.length > 1
        ? `Deseja excluir o lote inteiro "${group.lote}" com todos os ${group.items.length} sabores (${formatNumber(
            group.totalUnidades
          )} un)?`
        : `Deseja excluir o lote "${group.lote}" (${group.items[0]?.receitas?.nome ?? 'sabor'})?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const ids = group.items.map((i) => i.id);
      await supabase.from('financeiro').delete().in('producao_id', ids);
      const { error } = await supabase.from('producao').delete().in('id', ids);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Lote "${group.lote}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao excluir lote.',
      });
    }
  }

  function handleClearFilters() {
    setSearch('');
    setExactDate('');
    setStartDate('');
    setEndDate('');
    setMonthFilter('');
  }

  const hasActiveFilters = Boolean(
    search.trim() || exactDate || startDate || endDate || monthFilter
  );

  // Busca textual client-side sobre os lotes já filtrados por data no Supabase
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

  // Agrupamento dos registros por Lote Diário (lote + data_producao)
  const groupedBatches = useMemo<GroupedBatch[]>(() => {
    const map = new Map<string, GroupedBatch>();
    for (const item of filteredLotes) {
      const key = `${item.data_producao}__${item.lote}`;
      const existing = map.get(key);
      const transpItem = Number(item.custo_transporte ?? 0);
      const lucroBrutoItem = Number(item.lucro);
      const lucroLiquidoItem =
        item.lucro_liquido !== undefined && item.lucro_liquido !== null
          ? Number(item.lucro_liquido)
          : lucroBrutoItem - transpItem;

      if (existing) {
        existing.items.push(item);
        existing.totalUnidades += Number(item.quantidade_real);
        existing.custoTotal += Number(item.custo_total_producao);
        existing.custoTransporteTotal += transpItem;
        existing.faturamentoTotal += Number(item.faturamento);
        existing.lucroBrutoTotal += lucroBrutoItem;
        existing.lucroTotal += lucroLiquidoItem;
        existing.economiaSobrasTotal += Number(item.economia_sobras ?? 0);
        if (item.usou_estoque_previo) existing.hasSobras = true;
      } else {
        map.set(key, {
          groupKey: key,
          lote: item.lote,
          data_producao: item.data_producao,
          items: [item],
          totalUnidades: Number(item.quantidade_real),
          custoTotal: Number(item.custo_total_producao),
          custoTransporteTotal: transpItem,
          faturamentoTotal: Number(item.faturamento),
          lucroBrutoTotal: lucroBrutoItem,
          lucroTotal: lucroLiquidoItem,
          economiaSobrasTotal: Number(item.economia_sobras ?? 0),
          hasSobras: Boolean(item.usou_estoque_previo),
        });
      }
    }
    return Array.from(map.values());
  }, [filteredLotes]);

  const historyTotals = useMemo(() => {
    const valid = filteredLotes.filter((l) => l.status !== 'cancelado');
    const totals = valid.reduce(
      (acc, l) => ({
        unidades: acc.unidades + Number(l.quantidade_real),
        faturamento: acc.faturamento + Number(l.faturamento),
        custo: acc.custo + Number(l.custo_total_producao),
        lucro:
          acc.lucro +
          (l.lucro_liquido !== undefined && l.lucro_liquido !== null
            ? Number(l.lucro_liquido)
            : Number(l.lucro) - Number(l.custo_transporte ?? 0)),
      }),
      { unidades: 0, faturamento: 0, custo: 0, lucro: 0 }
    );
    const margemMedia =
      totals.faturamento > 0 ? (totals.lucro / totals.faturamento) * 100 : 0;
    return { ...totals, margemMedia };
  }, [filteredLotes]);

  const lucroDiaPositivo = daySummary.lucroRealTotalDia >= 0;

  return (
    <div className="space-y-6">
      {/* Cabeçalho Principal + Botão Verde "+ Novo Lote de Produção" */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Produção &amp; Histórico de Lotes
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Acompanhe todos os lotes produzidos por data, filtre por período ou
            mês e lance novos lotes do dia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/custos-fixos"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-colors"
          >
            <Sliders className="w-4 h-4 text-brand" />
            <span>
              Rateio Fixo ({formatUnitCost(custoFixoUnitarioReal)}/un)
            </span>
          </Link>

          <button
            type="button"
            disabled={receitas.length === 0}
            onClick={openNewBatchModal}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Lote de Produção</span>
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

      {/* KPIs do Relatório Filtrado */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Total Produzido
            </span>
            <PackageCheck className="w-5 h-5 text-brand" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatNumber(historyTotals.unidades)} un
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            {groupedBatches.length} lote(s) no filtro
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Custo Total (Snapshot)
            </span>
            <Calculator className="w-5 h-5 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatCurrency(historyTotals.custo)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Média:{' '}
            {formatCurrency(
              historyTotals.unidades > 0
                ? historyTotals.custo / historyTotals.unidades
                : 0
            )}
            /un
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Faturamento Previsto
            </span>
            <CircleDollarSign className="w-5 h-5 text-blue-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
            {formatCurrency(historyTotals.faturamento)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Baseado no preço congelado do lote
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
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
          <p className="text-xs text-[#8c766d] mt-1">
            Margem média: {formatPercent(historyTotals.margemMedia)}
          </p>
        </div>
      </div>

      {/* ETAPA 1 & 3: Barra de Filtros Avançados */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#8c766d]">
            <Calendar className="w-4 h-4 text-brand" />
            <span>Filtros do Relatório de Lotes</span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f5efe8] hover:bg-[#ebe1d5] text-xs font-bold text-[#54413b] transition-colors cursor-pointer"
            >
              <FilterX className="w-3.5 h-3.5" />
              <span>Limpar Filtros</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          {/* Busca textual */}
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
              Buscar por Sabor ou Código do Lote
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#9c867c] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ex: Ninho, LOTE-20261205..."
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
              />
            </div>
          </div>

          {/* Data Exata */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
              Data Exata
            </label>
            <input
              type="date"
              value={exactDate}
              onChange={(e) => {
                setExactDate(e.target.value);
                if (e.target.value) {
                  setStartDate('');
                  setEndDate('');
                  setMonthFilter('');
                }
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-semibold"
            />
          </div>

          {/* Data Inicial */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
              Data Inicial
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value) {
                  setExactDate('');
                  setMonthFilter('');
                }
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-semibold"
            />
          </div>

          {/* Data Final */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
              Data Final
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                if (e.target.value) {
                  setExactDate('');
                  setMonthFilter('');
                }
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-semibold"
            />
          </div>

          {/* Mês */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
              Filtrar por Mês
            </label>
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                if (e.target.value) {
                  setExactDate('');
                  setStartDate('');
                  setEndDate('');
                }
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-semibold"
            />
          </div>
        </div>
      </div>

      {/* ETAPA 1: Tabela Principal (Histórico de Lotes Agrupado) */}
      {loading ? (
        <LoadingState message="Carregando histórico de lotes..." />
      ) : groupedBatches.length === 0 ? (
        <EmptyState
          icon={Factory}
          title={
            hasActiveFilters
              ? 'Nenhum lote encontrado nesse filtro'
              : 'Nenhum lote lançado ainda'
          }
          description={
            hasActiveFilters
              ? 'Tente limpar os filtros ou escolher outro período.'
              : 'Clique em "+ Novo Lote de Produção" no topo da tela para lançar a produção do dia.'
          }
          actionLabel={
            hasActiveFilters
              ? 'Limpar Filtros'
              : receitas.length > 0
              ? '+ Novo Lote de Produção'
              : undefined
          }
          onAction={
            hasActiveFilters
              ? handleClearFilters
              : receitas.length > 0
              ? openNewBatchModal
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
                  <th className="py-3.5 px-4">Código do Lote</th>
                  <th className="py-3.5 px-4">Sabores Produzidos</th>
                  <th className="py-3.5 px-4">Total Unidades</th>
                  <th className="py-3.5 px-4">Custo Total</th>
                  <th className="py-3.5 px-4">Faturamento</th>
                  <th className="py-3.5 px-4">Lucro</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {groupedBatches.map((group) => {
                  const margemLote =
                    group.faturamentoTotal > 0
                      ? (group.lucroTotal / group.faturamentoTotal) * 100
                      : 0;
                  const isMulti = group.items.length > 1;
                  const isExpanded = Boolean(expandedGroups[group.groupKey]);

                  return (
                    <Fragment key={group.groupKey}>
                      <tr className="hover:bg-[#fdfaf6] transition-colors">
                        <td className="py-4 px-5 whitespace-nowrap font-bold text-[#2b1b17]">
                          {formatDate(group.data_producao)}
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <p className="font-mono text-xs font-extrabold text-[#2b1b17]">
                            {group.lote}
                          </p>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {isMulti && (
                              <span className="px-2 py-0.5 rounded-full bg-brand-soft text-brand text-[10px] font-extrabold">
                                {group.items.length} sabores
                              </span>
                            )}
                            {group.hasSobras && (
                              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                                <Recycle className="w-2.5 h-2.5" />
                                Sobra
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex flex-wrap gap-1.5 max-w-md">
                            {group.items.map((it) => (
                              <span
                                key={it.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#faf6f1] border border-[#efe5da] text-xs font-semibold text-[#2b1b17]"
                              >
                                <span>{it.receitas?.nome ?? 'Receita'}</span>
                                <span className="text-[#8c766d] font-bold">
                                  ({formatNumber(it.quantidade_real)})
                                </span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-4 px-4 font-extrabold text-[#2b1b17] whitespace-nowrap">
                          {formatNumber(group.totalUnidades)} un
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <p className="font-bold text-[#2b1b17]">
                            {formatCurrency(group.custoTotal)}
                          </p>
                          <p className="text-[11px] text-[#8c766d]">
                            {formatCurrency(
                              group.totalUnidades > 0
                                ? group.custoTotal / group.totalUnidades
                                : 0
                            )}
                            /un
                          </p>
                        </td>
                        <td className="py-4 px-4 font-semibold text-[#2b1b17] whitespace-nowrap">
                          {formatCurrency(group.faturamentoTotal)}
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <p
                            className={`font-extrabold ${
                              group.lucroTotal >= 0
                                ? 'text-emerald-600'
                                : 'text-red-600'
                            }`}
                          >
                            {formatCurrency(group.lucroTotal)}
                          </p>
                          <p className="text-[11px] text-[#8c766d]">
                            {formatPercent(margemLote)} margem
                          </p>
                          {group.custoTransporteTotal > 0 && (
                            <p className="text-[10px] font-bold text-sky-700 mt-0.5">
                              Transp.: −{formatCurrency(group.custoTransporteTotal)}
                            </p>
                          )}
                        </td>
                        <td className="py-4 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {isMulti ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroups((prev) => ({
                                    ...prev,
                                    [group.groupKey]: !prev[group.groupKey],
                                  }))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#f5efe8] hover:bg-[#ebe1d5] text-xs font-bold text-[#54413b] cursor-pointer"
                                title="Ver sabores deste lote"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                                <span>Detalhes</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleEditBatch(group.items[0])}
                                className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                                title="Editar lote"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteGroup(group)}
                              className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Excluir lote"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Detalhes expansíveis para lotes com múltiplos sabores */}
                      {isMulti && isExpanded && (
                        <tr className="bg-[#faf6f1]/80">
                          <td colSpan={8} className="px-6 py-3">
                            <div className="space-y-1.5">
                              {group.items.map((sub) => (
                                <div
                                  key={sub.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white border border-[#efe5da] text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-bold text-[#2b1b17]">
                                      {sub.receitas?.nome ?? 'Receita'}
                                    </span>
                                    <span className="text-[#8c766d]">
                                      {formatNumber(sub.quantidade_real)} un •
                                      Custo {formatCurrency(sub.custo_total_producao)}{' '}
                                      ({formatCurrency(sub.custo_unitario_real)}/un) •
                                      Lucro{' '}
                                      <strong
                                        className={
                                          Number(sub.lucro) >= 0
                                            ? 'text-emerald-700'
                                            : 'text-red-600'
                                        }
                                      >
                                        {formatCurrency(sub.lucro)}
                                      </strong>
                                    </span>
                                  </div>
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleEditBatch(sub)}
                                      className="p-1.5 rounded-lg text-[#6e5a53] hover:text-brand hover:bg-brand-soft cursor-pointer"
                                      title="Editar este sabor"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteItem(sub)}
                                      className="p-1.5 rounded-lg text-[#6e5a53] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                                      title="Excluir este sabor"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ETAPA 2: MODAL DO CARRINHO DE PRODUÇÃO DO DIA                     */}
      {/* ================================================================= */}
      <Modal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        title={
          editing
            ? `Editar Sabor do Lote ${editing.lote}`
            : 'Novo Lote de Produção (Carrinho do Dia)'
        }
        subtitle="Adicione os sabores produzidos hoje, ajuste quantidades reais ou sobras e confira o lucro do dia."
        maxWidthClass="max-w-6xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {/* Barra superior do modal: Data, Código do Lote Diário e + Adicionar Sabor */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 pb-4 border-b border-[#f0e7dd]">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#8c766d] mb-1">
                  Data da Produção *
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
                  Código Lote Diário *
                </label>
                <input
                  type="text"
                  required
                  value={loteCode}
                  onChange={(e) => setLoteCode(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs font-mono font-bold w-44"
                />
              </div>

              <div className="flex-1 min-w-[200px]">
                <label className="block text-[11px] font-bold uppercase text-[#8c766d] mb-1">
                  Observação do Dia (opcional)
                </label>
                <input
                  type="text"
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Ex: Produção de sexta-feira..."
                  className="w-full px-3 py-2 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-xs"
                />
              </div>
            </div>

            {!editing && (
              <button
                type="button"
                onClick={handleAddFlavorRow}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Adicionar Sabor ao Lote</span>
              </button>
            )}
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

                  {/* Grid de Inputs da Linha */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                    <div className="lg:col-span-4">
                      <label className="block text-[11px] font-bold text-[#6e5a53] mb-1">
                        Sabor *
                      </label>
                      <select
                        required
                        value={item.row.receita_id}
                        onChange={(e) =>
                          handleChangeRowRecipe(item.row.rowKey, e.target.value)
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-white focus:outline-none focus:border-brand text-sm font-bold text-[#2b1b17]"
                      >
                        <option value="">Selecione...</option>
                        <optgroup label="Produtos Finais (Dindins)">
                          {receitas
                            .filter((r) => r.tipo !== 'sub_receita')
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.nome}
                              </option>
                            ))}
                        </optgroup>
                        {receitas.some((r) => r.tipo === 'sub_receita') && (
                          <optgroup label="Receitas Base (Geleias / Caldas -> Estoque de Sub-receitas)">
                            {receitas
                              .filter((r) => r.tipo === 'sub_receita')
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  [Base] {r.nome} ({formatNumber(r.rendimento)}{' '}
                                  {r.unidade_rendimento})
                                </option>
                              ))}
                          </optgroup>
                        )}
                      </select>
                    </div>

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
                            ? `${formatNumber(item.rendimentoEsperado)} ${
                                item.recipe?.unidade_rendimento || 'un'
                              }`
                            : '-'
                        }
                        className="w-full px-2.5 py-2.5 rounded-xl border border-[#ece3d9] bg-[#f3ede5] text-xs font-bold text-[#6e5a53] text-center cursor-default"
                      />
                    </div>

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

                  {/* Aproveitamento de Sobra / Custo Parcial + Baixa Seletiva */}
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
                            handleToggleReuse(item.row.rowKey, e.target.checked)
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
                            Informe apenas o valor dos ingredientes{' '}
                            <strong>novos</strong> usados nesta produção (ou
                            desmarque abaixo os insumos que já estavam prontos).
                          </div>
                        </div>

                        {(recipeIngredientsMap[item.row.receita_id] ?? [])
                          .filter((ing) => !ing.isPackaging).length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-emerald-900">
                              Quais insumos você já tinha prontos e NÃO precisa
                              dar baixa? (Desmarque o que já estava pronto):
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {(recipeIngredientsMap[item.row.receita_id] ?? [])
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

          {!editing && (
            <button
              type="button"
              onClick={handleAddFlavorRow}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-brand/40 hover:border-brand text-brand hover:bg-brand-soft text-xs font-extrabold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ Adicionar Sabor ao Lote</span>
            </button>
          )}

          {/* Prévia de Movimentação no Estoque de Sub-receitas (Geleias / Caldas) */}
          {!editing && consolidatedSubRecipeMovements.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-extrabold text-rose-900">
                  <FlaskConical className="w-4 h-4 text-rose-600" />
                  <span>
                    Estoque de Sub-receitas (Geleias &amp; Caldas) — Atualização Automática
                  </span>
                </span>
                <span className="text-[11px] text-rose-700 font-semibold">
                  Baixa automática na geleia (sem baixar fruta in natura em dobro)
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {consolidatedSubRecipeMovements.map((mov) => {
                  const isEntrada = mov.delta >= 0;
                  return (
                    <div
                      key={mov.sub_receita_id}
                      className="px-3 py-2 rounded-lg bg-white border border-rose-200 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="font-bold text-[#2b1b17] truncate">
                        {mov.nome}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <strong
                          className={
                            isEntrada ? 'text-emerald-700' : 'text-rose-700'
                          }
                        >
                          {isEntrada ? '+' : '−'}
                          {formatNumber(Math.abs(mov.delta), 1)}
                        </strong>
                        <ArrowRight className="w-3 h-3 text-[#9c867c]" />
                        <strong
                          className={
                            mov.saldoDepois < 0
                              ? 'text-red-700'
                              : 'text-emerald-700'
                          }
                        >
                          {formatNumber(mov.saldoDepois, 1)} {mov.unidade}
                        </strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto pr-1">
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

          {/* Campo Opcional: Custo de Entrega / Transporte Variável do Lote */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-sky-100 text-sky-700 shrink-0 mt-0.5">
                <Car className="w-4 h-4" />
              </div>
              <div>
                <label
                  htmlFor="custo-transporte-lote"
                  className="block text-xs font-extrabold text-sky-950"
                >
                  Custo de Entrega/Transporte (R$) — Opcional
                </label>
                <p className="text-[11px] text-sky-900/80 mt-0.5">
                  Uber, combustível, Zona Azul ou estacionamento deste lote.{' '}
                  <strong>Não inflaciona o custo unitário do dindin</strong> — é
                  abatido do Lucro Líquido Real e lançado automaticamente como
                  saída no Financeiro.
                </p>
              </div>
            </div>
            <div className="relative w-full sm:w-44 shrink-0">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-sky-700">
                R$
              </span>
              <input
                id="custo-transporte-lote"
                type="number"
                step="0.01"
                min="0"
                value={custoTransporte}
                onChange={(e) => setCustoTransporte(e.target.value)}
                placeholder="0,00"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-sky-300 bg-white focus:outline-none focus:border-sky-500 text-sm font-extrabold text-sky-950"
              />
            </div>
          </div>

          {/* Resumo do Lote do Dia */}
          <div className="rounded-2xl border border-[#eae0d5] overflow-hidden">
            <div
              className={`p-5 border-b ${
                lucroDiaPositivo
                  ? 'bg-emerald-50/90 border-emerald-200'
                  : 'bg-red-50/90 border-red-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#54413b]">
                  <Sparkles className="w-4 h-4 text-brand" />
                  Resumo do Lote do Dia • {loteCode || 'LOTE'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {daySummary.economiaTotalSobrasDia > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-extrabold">
                      <Recycle className="w-3.5 h-3.5" />
                      Economia c/ sobras:{' '}
                      {formatCurrency(daySummary.economiaTotalSobrasDia)}
                    </span>
                  )}
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-black/10 text-xs font-extrabold text-[#2b1b17]">
                    {rows.length} sabor(es) •{' '}
                    {formatNumber(daySummary.totalUnidades)} un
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
                    Lucro Líquido Real do Dia
                  </p>
                  <p
                    className={`text-3xl sm:text-4xl font-extrabold mt-1 ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(daySummary.lucroRealTotalDia)}
                  </p>
                  {daySummary.custoTransporteDia > 0 && (
                    <p className="text-xs font-bold text-[#54413b] mt-2 bg-white/80 px-3 py-1.5 rounded-lg border border-black/10">
                      Lucro Bruto do Lote:{' '}
                      <strong>
                        {formatCurrency(daySummary.lucroBrutoTotalDia)}
                      </strong>{' '}
                      − Transporte:{' '}
                      <strong className="text-sky-700">
                        {formatCurrency(daySummary.custoTransporteDia)}
                      </strong>{' '}
                      ={' '}
                      <strong
                        className={
                          lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                        }
                      >
                        Lucro Líquido Real:{' '}
                        {formatCurrency(daySummary.lucroRealTotalDia)}
                      </strong>
                    </p>
                  )}
                </div>

                <div className="text-right">
                  <p
                    className={`text-xs font-extrabold uppercase tracking-wider ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    Margem Real
                  </p>
                  <p
                    className={`text-2xl sm:text-3xl font-extrabold mt-1 ${
                      lucroDiaPositivo ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatPercent(daySummary.margemMediaDiaPct)}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#f0e7dd] bg-[#fcfaf7]">
              <div className="p-3.5">
                <p className="text-[10px] font-bold uppercase text-[#8c766d] flex items-center gap-1">
                  <Package className="w-3.5 h-3.5 text-amber-600" />
                  Total Insumos
                </p>
                <p className="text-base font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(daySummary.custoTotalInsumos)}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-[10px] font-bold uppercase text-[#8c766d] flex items-center gap-1">
                  <Box className="w-3.5 h-3.5 text-purple-600" />
                  Total Embalagens
                </p>
                <p className="text-base font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(daySummary.custoTotalEmbalagens)}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                  Fixo + Gás + Mão de Obra
                </p>
                <p className="text-base font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(daySummary.outrosCustosDia)}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                  Faturamento Previsto
                </p>
                <p className="text-base font-extrabold text-emerald-700 mt-1">
                  {formatCurrency(daySummary.faturamentoTotalDia)}
                </p>
              </div>
            </div>
          </div>

          {/* Rodapé do Modal */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-[#f0e7dd]">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Ao salvar, todas as unidades entram automaticamente no Meu
                Freezer com snapshot de custo congelado.
              </span>
            </p>

            <div className="flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Salvando...'
                    : editing
                    ? 'Salvar Alterações'
                    : `Salvar Lote (${rows.length} ${
                        rows.length === 1 ? 'sabor' : 'sabores'
                      })`}
                </span>
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}

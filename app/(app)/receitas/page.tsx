'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpenCheck,
  Plus,
  Search,
  Pencil,
  Trash2,
  TrendingUp,
  TrendingDown,
  Layers,
  X,
  Clock,
  Package,
  Briefcase,
  SlidersHorizontal,
  Flame,
  Box,
  Droplets,
  CircleDollarSign,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  FlaskConical,
  IceCream,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  ConfiguracaoGlobal,
  Insumo,
  ReceitaComCusto,
  ReceitaIngrediente,
  ReceitaSubReceita,
  TipoReceita,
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
  formatMinutesEquivalent,
  formatMinutesToLabel,
  isPackagingInsumo,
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
  'Geleias & Caldas',
  'Outros',
];

const UNIDADES_SUB_RECEITA = ['g', 'ml', 'kg', 'l'] as const;

const TEMPO_PRESETS = [
  { label: '15 min', minutes: '15' },
  { label: '30 min', minutes: '30' },
  { label: '45 min', minutes: '45' },
  { label: '60 min', minutes: '60' },
  { label: '90 min', minutes: '90' },
];

interface IngredienteDraft {
  origem: 'insumo' | 'sub_receita';
  insumo_id: string;
  quantidade_usada: string;
}

interface ReceitaFormState {
  tipo: TipoReceita;
  nome: string;
  categoria: string;
  descricao: string;
  rendimento: string;
  unidade_rendimento: string;
  requer_fogo: boolean;
  tempo_fogo_minutos: string;
  tempo_preparo_minutos: string;
  custo_mao_obra_unidade: string;
  margem_lucro_desejada: string;
  preco_venda_real: string;
  ingredientes: IngredienteDraft[];
}

const DEFAULT_SUGGESTED_MARKUP_PCT = 100;

const emptyForm: ReceitaFormState = {
  tipo: 'produto_final',
  nome: '',
  categoria: 'Gourmet',
  descricao: '',
  rendimento: '12',
  unidade_rendimento: 'un',
  requer_fogo: false,
  tempo_fogo_minutos: '0',
  tempo_preparo_minutos: '60',
  custo_mao_obra_unidade: '1.00',
  margem_lucro_desejada: String(DEFAULT_SUGGESTED_MARKUP_PCT),
  preco_venda_real: '',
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
  const [subReceitasByReceita, setSubReceitasByReceita] = useState<
    Record<string, ReceitaSubReceita[]>
  >({});
  const [globalConfig, setGlobalConfig] = useState<ConfiguracaoGlobal | null>(
    null
  );
  const [totalCustosFixosAtivos, setTotalCustosFixosAtivos] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'todos' | TipoReceita>('todos');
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
        const [receitasRes, insumosRes, ingRes, subRes, bizRes, custosFixosRes] =
          await Promise.all([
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
            supabase.from('receita_subreceitas').select('*'),
            supabase
              .from('configuracoes_globais')
              .select('*')
              .eq('id', 1)
              .maybeSingle(),
            supabase
              .from('custos_fixos')
              .select('valor_mensal')
              .eq('ativo', true),
          ]);

        if (receitasRes.error) throw receitasRes.error;
        if (insumosRes.error) throw insumosRes.error;
        if (ingRes.error) throw ingRes.error;
        if (bizRes.error) throw bizRes.error;

        if (!cancelled) {
          setReceitas((receitasRes.data as ReceitaComCusto[]) ?? []);
          setInsumos((insumosRes.data as Insumo[]) ?? []);
          setGlobalConfig((bizRes.data as ConfiguracaoGlobal | null) ?? null);
          const somaFixos = (custosFixosRes.data ?? []).reduce(
            (acc, row) => acc + Number((row as { valor_mensal: number }).valor_mensal ?? 0),
            0
          );
          setTotalCustosFixosAtivos(somaFixos);

          const grouped: Record<string, ReceitaIngrediente[]> = {};
          for (const row of (ingRes.data as ReceitaIngrediente[]) ?? []) {
            if (!grouped[row.receita_id]) grouped[row.receita_id] = [];
            grouped[row.receita_id].push(row);
          }
          setIngredientesByReceita(grouped);

          const groupedSubs: Record<string, ReceitaSubReceita[]> = {};
          if (!subRes.error) {
            for (const row of (subRes.data as ReceitaSubReceita[]) ?? []) {
              if (!groupedSubs[row.receita_id]) groupedSubs[row.receita_id] = [];
              groupedSubs[row.receita_id].push(row);
            }
          }
          setSubReceitasByReceita(groupedSubs);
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
        custo_gas_por_minuto: Number(globalConfig.custo_gas_por_minuto ?? 0.03),
        custo_transporte_fixo_mensal: Number(
          globalConfig.custo_transporte_fixo_mensal ?? 0
        ),
        salario_desejado: Number(globalConfig.salario_desejado),
        dias_trabalhados: Number(globalConfig.dias_trabalhados),
        horas_trabalhadas_dia: Number(globalConfig.horas_trabalhadas_dia),
        valor_hora_mao_obra: Number(globalConfig.valor_hora_mao_obra ?? 1),
        lucro_minimo_percentual: Number(
          globalConfig.lucro_minimo_percentual ?? 20
        ),
        taxa_cartao_percentual: Number(
          globalConfig.taxa_cartao_percentual ?? 4
        ),
        margem_perdas_percentual: Number(
          globalConfig.margem_perdas_percentual ?? 5
        ),
        markup_padrao_percentual: Number(
          globalConfig.markup_padrao_percentual ?? 100
        ),
      });
    }
    return calculateGlobalCosts(DEFAULT_GLOBAL_CONFIG);
  }, [globalConfig]);

  // Custo Fixo / un = APENAS Total Mensal Ativo (Água, Luz, Transporte fixo, etc.) / Meta Mensal (SEM salário)
  const metaMensalAtiva = Number(
    globalConfig?.meta_vendas_mensal ?? DEFAULT_GLOBAL_CONFIG.meta_vendas_mensal
  );
  const custoFixoUnitarioReal = useMemo(() => {
    if (metaMensalAtiva <= 0) return 0;
    return totalCustosFixosAtivos / metaMensalAtiva;
  }, [totalCustosFixosAtivos, metaMensalAtiva]);

  const insumosMap = useMemo(() => {
    const map = new Map<string, Insumo>();
    insumos.forEach((i) => map.set(i.id, i));
    return map;
  }, [insumos]);

  const receitasMap = useMemo(() => {
    const map = new Map<string, ReceitaComCusto>();
    receitas.forEach((r) => map.set(r.id, r));
    return map;
  }, [receitas]);

  const subReceitasDisponiveis = useMemo(
    () =>
      receitas.filter(
        (r) => r.tipo === 'sub_receita' && r.id !== editing?.id
      ),
    [receitas, editing]
  );

  const filteredReceitas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receitas.filter((r) => {
      const tipoRec: TipoReceita =
        r.tipo === 'sub_receita' ? 'sub_receita' : 'produto_final';
      const matchTipo = tipoFilter === 'todos' || tipoRec === tipoFilter;
      const matchCat =
        categoryFilter === 'todos' ||
        (r.categoria ?? 'Outros') === categoryFilter;
      const matchQ =
        !q ||
        r.nome.toLowerCase().includes(q) ||
        (r.descricao ?? '').toLowerCase().includes(q);
      return matchTipo && matchCat && matchQ;
    });
  }, [receitas, search, tipoFilter, categoryFilter]);

  const rendimentoNum = Math.max(0, parseNum(form.rendimento));
  const isFormSubReceita = form.tipo === 'sub_receita';

  // Calcula separadamente Ingredientes diretos, Sub-receitas (geleias) e Embalagens
  const { somaIngredientes, somaSubReceitas, somaEmbalagens } = useMemo(() => {
    let ingSum = 0;
    let subSum = 0;
    let packSum = 0;

    for (const row of form.ingredientes) {
      if (row.origem === 'sub_receita') {
        if (isFormSubReceita) continue;
        const subRec = receitasMap.get(row.insumo_id);
        const qtd = parseNum(row.quantidade_usada);
        if (subRec && qtd > 0) {
          const custoPorGrama =
            Number(subRec.rendimento) > 0
              ? Number(subRec.custo_total) / Number(subRec.rendimento)
              : Number(subRec.custo_total_unitario ?? 0);
          subSum += qtd * custoPorGrama;
        }
        continue;
      }

      const insumo = insumosMap.get(row.insumo_id);
      if (!insumo) continue;
      if (!isFormSubReceita && isPackagingInsumo(insumo)) {
        const effectiveQty =
          rendimentoNum > 0 ? rendimentoNum : parseNum(row.quantidade_usada);
        packSum += effectiveQty * Number(insumo.custo_unitario);
      } else {
        const qtd = parseNum(row.quantidade_usada);
        if (qtd > 0) {
          ingSum += qtd * Number(insumo.custo_unitario);
        }
      }
    }
    return {
      somaIngredientes: ingSum,
      somaSubReceitas: subSum,
      somaEmbalagens: packSum,
    };
  }, [form.ingredientes, insumosMap, receitasMap, rendimentoNum, isFormSubReceita]);

  const tempoPreparoMinutosNum = Math.max(
    0,
    Math.round(parseNum(form.tempo_preparo_minutos))
  );
  const tempoFogoMinutosNum = Math.max(
    0,
    Math.round(parseNum(form.tempo_fogo_minutos))
  );

  // Fórmula Mão de Obra: ((Valor da Hora / 60) * Tempo Total de Preparo em min) / rendimento
  const laborFromTimeEstimate = useMemo(() => {
    if (rendimentoNum <= 0) return 0;
    return (
      ((globalSummary.valorHoraMaoObra / 60) * tempoPreparoMinutosNum) /
      rendimentoNum
    );
  }, [tempoPreparoMinutosNum, globalSummary.valorHoraMaoObra, rendimentoNum]);

  const livePricing = useMemo(() => {
    const manualLaborTrim = form.custo_mao_obra_unidade.trim();
    const manualLabor =
      manualLaborTrim !== '' ? parseNum(manualLaborTrim) : 1.0;

    const realPriceTrim = form.preco_venda_real.trim();
    const realPrice = realPriceTrim !== '' ? parseNum(realPriceTrim) : null;

    return calculateRecipePricing({
      somaIngredientes,
      somaSubReceitas,
      somaEmbalagens,
      isSubReceita: isFormSubReceita,
      rendimento: rendimentoNum,
      tempoPreparoMinutos: tempoPreparoMinutosNum,
      margemLucroDesejada: globalSummary.markupPadraoPercentual,
      requerFogo: form.requer_fogo,
      tempoFogoMinutos: tempoFogoMinutosNum,
      custoFixoUnitarioGlobal: custoFixoUnitarioReal,
      custoGasPorLote: globalSummary.custoGasPorLote,
      custoGasPorMinuto: globalSummary.custoGasPorMinuto,
      custoMaoObraHora: globalSummary.valorHoraMaoObra,
      custoMaoObraUnidadeManual: isFormSubReceita ? null : manualLabor,
      precoVendaReal: isFormSubReceita ? null : realPrice,
      taxaCartaoPercentual: globalSummary.taxaCartaoPercentual,
      margemPerdasPercentual: globalSummary.margemPerdasPercentual,
      lucroMinimoPercentual: globalSummary.lucroMinimoPercentual,
    });
  }, [
    somaIngredientes,
    somaSubReceitas,
    somaEmbalagens,
    isFormSubReceita,
    rendimentoNum,
    tempoPreparoMinutosNum,
    form.requer_fogo,
    tempoFogoMinutosNum,
    form.custo_mao_obra_unidade,
    form.preco_venda_real,
    globalSummary,
    custoFixoUnitarioReal,
  ]);

  function openNewModal(initialTipo: TipoReceita = 'produto_final') {
    setEditing(null);
    const isSub = initialTipo === 'sub_receita';
    setForm({
      ...emptyForm,
      tipo: initialTipo,
      categoria: isSub ? 'Geleias & Caldas' : 'Gourmet',
      rendimento: isSub ? '500' : '12',
      unidade_rendimento: isSub ? 'g' : 'un',
      requer_fogo: isSub,
      tempo_fogo_minutos: isSub ? '15' : '0',
      tempo_preparo_minutos: isSub ? '30' : '60',
      custo_mao_obra_unidade: isSub ? '0' : '1.00',
      margem_lucro_desejada: isSub
        ? '0'
        : String(DEFAULT_SUGGESTED_MARKUP_PCT),
      ingredientes:
        insumos.length > 0
          ? [{ origem: 'insumo', insumo_id: insumos[0].id, quantidade_usada: '' }]
          : [],
    });
    setModalOpen(true);
  }

  function handleChangeTipo(nextTipo: TipoReceita) {
    setForm((prev) => {
      const isSub = nextTipo === 'sub_receita';
      return {
        ...prev,
        tipo: nextTipo,
        unidade_rendimento: isSub
          ? prev.unidade_rendimento === 'un'
            ? 'g'
            : prev.unidade_rendimento
          : 'un',
        rendimento:
          !editing && isSub && prev.rendimento === '12'
            ? '500'
            : !editing && !isSub && prev.rendimento === '500'
            ? '12'
            : prev.rendimento,
        categoria:
          isSub && prev.categoria === 'Gourmet'
            ? 'Geleias & Caldas'
            : !isSub && prev.categoria === 'Geleias & Caldas'
            ? 'Gourmet'
            : prev.categoria,
        requer_fogo: !editing && isSub ? true : prev.requer_fogo,
        tempo_fogo_minutos:
          !editing && isSub && parseNum(prev.tempo_fogo_minutos) <= 0
            ? '15'
            : prev.tempo_fogo_minutos,
        ingredientes: isSub
          ? prev.ingredientes.filter((row) => row.origem === 'insumo')
          : prev.ingredientes,
      };
    });
  }

  function openEditModal(receita: ReceitaComCusto) {
    setEditing(receita);
    const existing = ingredientesByReceita[receita.id] ?? [];
    const existingSubs = subReceitasByReceita[receita.id] ?? [];
    const rendStr = String(receita.rendimento);
    const tipoRec: TipoReceita =
      receita.tipo === 'sub_receita' ? 'sub_receita' : 'produto_final';
    const manualLabor = Number(
      receita.custo_mao_obra_unidade_manual ??
        receita.custo_mao_obra_unidade ??
        0
    );

    const ingDrafts: IngredienteDraft[] = [
      ...existing.map((ing) => {
        const insumo = insumosMap.get(ing.insumo_id);
        return {
          origem: 'insumo' as const,
          insumo_id: ing.insumo_id,
          quantidade_usada:
            tipoRec === 'produto_final' && isPackagingInsumo(insumo)
              ? rendStr
              : String(ing.quantidade_usada),
        };
      }),
      ...existingSubs.map((sr) => ({
        origem: 'sub_receita' as const,
        insumo_id: sr.sub_receita_id,
        quantidade_usada: String(sr.quantidade_usada),
      })),
    ];

    setForm({
      tipo: tipoRec,
      nome: receita.nome,
      categoria: receita.categoria ?? (tipoRec === 'sub_receita' ? 'Geleias & Caldas' : 'Gourmet'),
      descricao: receita.descricao ?? '',
      rendimento: rendStr,
      unidade_rendimento:
        receita.unidade_rendimento ?? (tipoRec === 'sub_receita' ? 'g' : 'un'),
      requer_fogo: Boolean(receita.requer_fogo),
      tempo_fogo_minutos: String(Math.round(Number(receita.tempo_fogo_minutos ?? 0))),
      tempo_preparo_minutos: String(
        receita.tempo_preparo_minutos !== undefined &&
          receita.tempo_preparo_minutos !== null
          ? Math.round(Number(receita.tempo_preparo_minutos))
          : Math.round(Number(receita.tempo_preparo_horas ?? 1) * 60)
      ),
      custo_mao_obra_unidade:
        tipoRec === 'produto_final'
          ? (manualLabor > 0 ? manualLabor : 1.0).toFixed(2)
          : '',
      margem_lucro_desejada: String(receita.margem_lucro_desejada),
      preco_venda_real:
        tipoRec === 'produto_final' &&
        receita.preco_venda_real !== null &&
        receita.preco_venda_real !== undefined
          ? Number(receita.preco_venda_real).toFixed(2)
          : '',
      ingredientes: ingDrafts,
    });
    setModalOpen(true);
  }

  function handleRendimentoChange(nextRendimento: string) {
    setForm((prev) => ({
      ...prev,
      rendimento: nextRendimento,
      // Sincroniza automaticamente a quantidade de todas as embalagens com o novo rendimento (apenas produto final)
      ingredientes: prev.ingredientes.map((row) => {
        if (prev.tipo === 'sub_receita' || row.origem === 'sub_receita') {
          return row;
        }
        const insumo = insumosMap.get(row.insumo_id);
        if (isPackagingInsumo(insumo)) {
          return { ...row, quantidade_usada: nextRendimento };
        }
        return row;
      }),
    }));
  }

  function addIngredientRow() {
    if (insumos.length === 0 && subReceitasDisponiveis.length === 0) return;
    const usedInsIds = new Set(
      form.ingredientes
        .filter((i) => i.origem === 'insumo')
        .map((i) => i.insumo_id)
    );
    const nextInsumo = insumos.find((i) => !usedInsIds.has(i.id)) ?? insumos[0];
    if (nextInsumo) {
      setForm((prev) => ({
        ...prev,
        ingredientes: [
          ...prev.ingredientes,
          {
            origem: 'insumo',
            insumo_id: nextInsumo.id,
            quantidade_usada:
              prev.tipo === 'produto_final' && isPackagingInsumo(nextInsumo)
                ? prev.rendimento
                : '',
          },
        ],
      }));
    } else if (form.tipo === 'produto_final' && subReceitasDisponiveis[0]) {
      setForm((prev) => ({
        ...prev,
        ingredientes: [
          ...prev.ingredientes,
          {
            origem: 'sub_receita',
            insumo_id: subReceitasDisponiveis[0].id,
            quantidade_usada: '',
          },
        ],
      }));
    }
  }

  function updateIngredientRow(
    index: number,
    patch: Partial<IngredienteDraft>
  ) {
    setForm((prev) => {
      const next = [...prev.ingredientes];
      const updated = { ...next[index], ...patch };
      if (updated.origem === 'insumo' && patch.insumo_id) {
        const chosen = insumosMap.get(patch.insumo_id);
        if (prev.tipo === 'produto_final' && isPackagingInsumo(chosen)) {
          updated.quantidade_usada = prev.rendimento;
        }
      }
      next[index] = updated;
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
    const tempoMinutos = Math.round(parseNum(form.tempo_preparo_minutos));
    const tempoHoras = Math.round((tempoMinutos / 60) * 10000) / 10000;
    const tempoFogoMinutos = Math.round(parseNum(form.tempo_fogo_minutos));
    const margem = parseNum(form.margem_lucro_desejada);
    const laborManual =
      form.tipo === 'sub_receita'
        ? 0
        : form.custo_mao_obra_unidade.trim() !== ''
        ? Math.max(0, parseNum(form.custo_mao_obra_unidade))
        : 1.0;
    const precoReal =
      form.preco_venda_real.trim() !== ''
        ? Math.max(0, parseNum(form.preco_venda_real))
        : null;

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

    // Agrupa insumos diretos e sub-receitas separadamente
    const aggregatedInsumos = new Map<string, number>();
    const aggregatedSubReceitas = new Map<string, number>();

    for (const row of form.ingredientes) {
      if (!row.insumo_id) continue;
      if (row.origem === 'sub_receita') {
        if (form.tipo === 'sub_receita') continue;
        const qtdSub = parseNum(row.quantidade_usada);
        if (qtdSub <= 0) continue;
        aggregatedSubReceitas.set(
          row.insumo_id,
          (aggregatedSubReceitas.get(row.insumo_id) ?? 0) + qtdSub
        );
        continue;
      }

      const insumo = insumosMap.get(row.insumo_id);
      const qtd =
        form.tipo === 'produto_final' && isPackagingInsumo(insumo)
          ? rendimento
          : parseNum(row.quantidade_usada);
      if (qtd <= 0) continue;
      aggregatedInsumos.set(
        row.insumo_id,
        (aggregatedInsumos.get(row.insumo_id) ?? 0) + qtd
      );
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const receitaPayload = {
        tipo: form.tipo,
        nome: form.nome.trim(),
        categoria: form.categoria,
        descricao: form.descricao.trim() || null,
        rendimento,
        rendimento_esperado: Math.max(1, Math.round(rendimento)),
        unidade_rendimento:
          form.unidade_rendimento.trim() ||
          (form.tipo === 'sub_receita' ? 'g' : 'un'),
        requer_fogo: form.requer_fogo,
        tempo_fogo_minutos: form.requer_fogo
          ? Math.max(0, tempoFogoMinutos)
          : 0,
        tempo_preparo_minutos: Math.max(0, tempoMinutos),
        tempo_preparo_horas: Math.max(0, tempoHoras),
        custo_mao_obra_unidade: form.tipo === 'sub_receita' ? 0 : laborManual,
        margem_lucro_desejada: form.tipo === 'sub_receita' ? 0 : margem,
        preco_venda_real: form.tipo === 'sub_receita' ? null : precoReal,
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

        const { error: delSubError } = await supabase
          .from('receita_subreceitas')
          .delete()
          .eq('receita_id', editing.id);
        if (delSubError) throw delSubError;
      } else {
        const { data, error } = await supabase
          .from('receitas')
          .insert(receitaPayload)
          .select('id')
          .single();
        if (error) throw error;
        receitaId = data.id;
      }

      if (receitaId && aggregatedInsumos.size > 0) {
        const rows = Array.from(aggregatedInsumos.entries()).map(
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

      if (
        receitaId &&
        form.tipo === 'produto_final' &&
        aggregatedSubReceitas.size > 0
      ) {
        const subRows = Array.from(aggregatedSubReceitas.entries()).map(
          ([sub_receita_id, quantidade_usada]) => ({
            receita_id: receitaId,
            sub_receita_id,
            quantidade_usada,
          })
        );
        const { error: subErr } = await supabase
          .from('receita_subreceitas')
          .insert(subRows);
        if (subErr) throw subErr;
      }

      setFeedback({
        type: 'success',
        message: editing
          ? `Receita "${receitaPayload.nome}" atualizada com sucesso!`
          : `Receita "${receitaPayload.nome}" criada com sucesso!`,
      });
      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar receita.';
      if (
        msg.toLowerCase().includes('tempo_preparo_minutos') ||
        msg.toLowerCase().includes('tempo_fogo_minutos') ||
        msg.toLowerCase().includes('custo_gas_por_minuto')
      ) {
        setFeedback({
          type: 'error',
          message:
            'Execute os scripts SQL 015/017 (tempo_preparo_minutos, tempo_fogo_minutos e custo_gas_por_minuto) no SQL Editor do Supabase e tente salvar novamente.',
        });
      } else if (
        msg.toLowerCase().includes('preco_venda_real') ||
        msg.toLowerCase().includes('custo_mao_obra_unidade')
      ) {
        setFeedback({
          type: 'error',
          message:
            'Execute primeiro o script SQL 008 (colunas preco_venda_real e custo_mao_obra_unidade) no SQL Editor do Supabase e tente salvar novamente.',
        });
      } else {
        setFeedback({ type: 'error', message: msg });
      }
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

  const lucroSaudavel =
    !livePricing.abaixoDoMinimo && livePricing.lucroLiquidoUnidade >= 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Receitas & Precificação
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Defina seu preço real de venda e acompanhe o lucro líquido real por
            unidade com embalagens proporcionais ao rendimento e rateios de
            Petrolina-PE.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openNewModal('sub_receita')}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-sm font-bold transition-all cursor-pointer"
          >
            <FlaskConical className="w-4 h-4" />
            <span>Nova Receita Base (Geleia)</span>
          </button>
          <button
            type="button"
            onClick={() => openNewModal('produto_final')}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Receita</span>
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

      {/* Faixa informativa dos Ajustes Globais ativos */}
      {!loading && (
        <div className="bg-white rounded-2xl border border-[#eae0d5] px-5 py-3.5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[#2b1b17]">
              <Clock className="w-4 h-4 text-brand" />
              Base Técnica Petrolina-PE:
            </span>
            <span className="text-[#54413b]">
              Custo Fixo / un (sem salário):{' '}
              <strong className="text-[#2b1b17]">
                {formatUnitCost(custoFixoUnitarioReal)}/un
              </strong>{' '}
              <span className="text-[10px] text-[#8c766d]">
                ({formatCurrency(totalCustosFixosAtivos)} ÷ {metaMensalAtiva} un)
              </span>
            </span>
            <span className="text-[#54413b]">
              Taxa Cartão:{' '}
              <strong className="text-red-700">
                {formatPercent(globalSummary.taxaCartaoPercentual)}
              </strong>
            </span>
            <span className="text-[#54413b]">
              Perdas:{' '}
              <strong className="text-amber-700">
                {formatPercent(globalSummary.margemPerdasPercentual)}
              </strong>
            </span>
            <span className="text-[#54413b]">
              Lucro Mín.:{' '}
              <strong className="text-emerald-700">
                {formatPercent(globalSummary.lucroMinimoPercentual)}
              </strong>
            </span>
            <span className="text-[#54413b]">
              Gás:{' '}
              <strong className="text-orange-700">
                {formatUnitCost(globalSummary.custoGasPorMinuto)}/min
              </strong>
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-brand-soft text-brand font-bold">
              Hora: {formatCurrency(globalSummary.valorHoraMaoObra)}/h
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

      {/* Abas de Tipo + Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTipoFilter('todos')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              tipoFilter === 'todos'
                ? 'bg-[#2b1b17] text-white'
                : 'bg-[#f5efe8] text-[#5c4942] hover:bg-[#ebe1d5]'
            }`}
          >
            Todas ({receitas.length})
          </button>
          <button
            type="button"
            onClick={() => setTipoFilter('produto_final')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              tipoFilter === 'produto_final'
                ? 'bg-brand text-white'
                : 'bg-brand-soft text-brand hover:opacity-90'
            }`}
          >
            <IceCream className="w-3.5 h-3.5" />
            Produtos Finais ({receitas.filter((r) => r.tipo !== 'sub_receita').length})
          </button>
          <button
            type="button"
            onClick={() => setTipoFilter('sub_receita')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              tipoFilter === 'sub_receita'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Receitas Base / Geleias (
            {receitas.filter((r) => r.tipo === 'sub_receita').length})
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar receita por sabor, geleia ou descrição..."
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
              ? 'Crie sua primeira receita informando os insumos, embalagens e o preço real de venda.'
              : 'Tente buscar por outro nome ou categoria.'
          }
          actionLabel={
            receitas.length === 0 ? 'Criar Primeira Receita' : undefined
          }
          onAction={receitas.length === 0 ? () => openNewModal('produto_final') : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredReceitas.map((receita) => {
            const isSubReceita = receita.tipo === 'sub_receita';
            const ings = ingredientesByReceita[receita.id] ?? [];
            const subs = subReceitasByReceita[receita.id] ?? [];
            const rendRec = Math.max(0.0001, Number(receita.rendimento || 1));

            // Custo Fixo / un = APENAS contas fixas ativas ÷ meta mensal (SEM salário; 0 em sub-receitas)
            const custoFixoUnidadeCard = isSubReceita ? 0 : custoFixoUnitarioReal;
            // Gás rigorosamente ZERO se Vai ao Fogo = Não
            const custoGasLoteCard = receita.requer_fogo
              ? Math.max(0, Number(receita.tempo_fogo_minutos ?? 0)) *
                globalSummary.custoGasPorMinuto
              : 0;
            const custoGasUnidadeCard = custoGasLoteCard / rendRec;
            const custoInsumosUnidadeCard = Number(
              receita.custo_insumos_unidade ?? 0
            );
            const manualLaborCard = Number(
              receita.custo_mao_obra_unidade_manual ??
                receita.custo_mao_obra_unidade ??
                0
            );
            const custoMaoObraUnidadeCard = isSubReceita
              ? Number(receita.custo_mao_obra_unidade ?? 0)
              : manualLaborCard > 0
              ? manualLaborCard
              : 1.0;
            const custoTotalUnitarioCard =
              custoInsumosUnidadeCard +
              custoFixoUnidadeCard +
              custoGasUnidadeCard +
              custoMaoObraUnidadeCard;
            const custoTotalLoteCard = custoTotalUnitarioCard * rendRec;
            const precoSugeridoCard =
              custoTotalUnitarioCard *
              (1 + globalSummary.markupPadraoPercentual / 100);

            const isRealDefined =
              receita.preco_venda_real !== null &&
              receita.preco_venda_real !== undefined &&
              Number(receita.preco_venda_real) > 0;
            const precoReal = isRealDefined
              ? Number(receita.preco_venda_real)
              : precoSugeridoCard;
            const receitaLiquidaCard =
              precoReal * (1 - globalSummary.taxaCartaoPercentual / 100);
            const lucroReal = receitaLiquidaCard - custoTotalUnitarioCard;
            const margemReal =
              receitaLiquidaCard > 0
                ? (lucroReal / receitaLiquidaCard) * 100
                : 0;
            const isHealthy =
              lucroReal >= 0 &&
              margemReal >= globalSummary.lucroMinimoPercentual;

            return (
              <div
                key={receita.id}
                className={`bg-white rounded-2xl border shadow-xs hover:shadow-md transition-shadow flex flex-col overflow-hidden ${
                  isSubReceita ? 'border-rose-200' : 'border-[#eae0d5]'
                }`}
              >
                <div className="p-5 flex-1 space-y-4">
                  {/* Topo do Card */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isSubReceita ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                            <FlaskConical className="w-3 h-3" />
                            Receita Base
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand-soft text-brand">
                            {receita.categoria ?? 'Tradicional'}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#f5efe8] text-[#5c4942]">
                          <Clock className="w-3 h-3" />
                          {formatMinutesToLabel(
                            receita.tempo_preparo_minutos ??
                              Math.round(Number(receita.tempo_preparo_horas ?? 0) * 60)
                          )}
                        </span>
                        {receita.requer_fogo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                            <Flame className="w-3 h-3" />
                            Gás
                            {Number(receita.tempo_fogo_minutos ?? 0) > 0
                              ? ` • ${formatNumber(
                                  receita.tempo_fogo_minutos ?? 0
                                )} min`
                              : ''}
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-extrabold text-[#2b1b17] mt-1.5">
                        {receita.nome}
                      </h3>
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

                  {/* FOCO PRINCIPAL: Receita Base (Custo por g/ml) OU Produto Final (Semáforo de Lucro Real) */}
                  {isSubReceita ? (
                    <div className="p-4 rounded-2xl border bg-rose-50/75 border-rose-200">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                            Custo por {receita.unidade_rendimento}
                          </p>
                          <p className="text-xl font-extrabold text-rose-900 mt-0.5">
                            {formatUnitCost(custoTotalUnitarioCard)}
                            <span className="text-xs font-semibold text-rose-600 ml-1">
                              /{receita.unidade_rendimento}
                            </span>
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#54413b]">
                            Custo Total da Base
                          </p>
                          <p className="text-xl font-extrabold text-[#2b1b17] mt-0.5">
                            {formatCurrency(custoTotalLoteCard)}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-rose-200/80 flex items-center justify-between text-[11px] text-rose-800">
                        <span>Disponível no dropdown dos dindins</span>
                        <strong className="text-rose-900">
                          Rende {formatNumber(receita.rendimento)}{' '}
                          {receita.unidade_rendimento}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`p-4 rounded-2xl border ${
                        isHealthy
                          ? 'bg-emerald-50/75 border-emerald-200'
                          : 'bg-red-50/85 border-red-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#54413b]">
                            {isRealDefined
                              ? 'Preço de Venda Real'
                              : 'Preço Base (sem real definido)'}
                          </p>
                          <p className="text-xl font-extrabold text-[#2b1b17] mt-0.5">
                            {formatCurrency(precoReal)}
                            <span className="text-xs font-semibold text-[#8c766d] ml-1">
                              /{receita.unidade_rendimento}
                            </span>
                          </p>
                        </div>
                        <div className="text-right">
                          <p
                            className={`text-[11px] font-bold uppercase tracking-wider flex items-center justify-end gap-1 ${
                              isHealthy ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {!isHealthy && (
                              <AlertTriangle className="w-3.5 h-3.5 animate-pulse" />
                            )}
                            Lucro Real
                          </p>
                          <p
                            className={`text-xl font-extrabold mt-0.5 ${
                              isHealthy ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatCurrency(lucroReal)}
                          </p>
                          <span
                            className={`inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-full ${
                              isHealthy
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {formatPercent(margemReal)}{' '}
                            {isHealthy ? 'saudável' : 'abaixo do mín.'}
                          </span>
                        </div>
                      </div>

                      {/* Preço Sugerido discreto / secundário */}
                      <div className="mt-2.5 pt-2 border-t border-black/10 flex items-center justify-between text-[11px] text-[#6e5a53]">
                        <span>
                          Custo Total Unitário:{' '}
                          <strong className="text-[#2b1b17]">
                            {formatCurrency(custoTotalUnitarioCard)}
                          </strong>
                        </span>
                        <span>
                          Sugerido:{' '}
                          <strong className="text-[#54413b]">
                            {formatCurrency(precoSugeridoCard)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Quebra compacta */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                        {isSubReceita ? 'Insumos' : 'Insumos/un'}
                      </p>
                      <p className="text-xs font-extrabold text-[#2b1b17] mt-0.5">
                        {isSubReceita
                          ? formatCurrency(receita.custo_insumos_total)
                          : formatCurrency(custoInsumosUnidadeCard)}
                      </p>
                    </div>
                    <div className="p-2 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                        {isSubReceita ? 'Gás/lote' : 'Fixo+Gás'}
                      </p>
                      <p className="text-xs font-extrabold text-[#2b1b17] mt-0.5">
                        {isSubReceita
                          ? formatCurrency(custoGasLoteCard)
                          : formatCurrency(
                              custoFixoUnidadeCard + custoGasUnidadeCard
                            )}
                      </p>
                    </div>
                    <div className="p-2 rounded-xl bg-[#faf6f1] border border-[#efe5da]">
                      <p className="text-[10px] font-bold uppercase text-[#8c766d]">
                        Mão de Obra
                      </p>
                      <p className="text-xs font-extrabold text-[#2b1b17] mt-0.5">
                        {isSubReceita
                          ? formatCurrency(custoMaoObraUnidadeCard * rendRec)
                          : formatCurrency(custoMaoObraUnidadeCard)}
                      </p>
                    </div>
                  </div>

                  {/* Ingredientes */}
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                    <span className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      {ings.length} insumo(s)
                      {subs.length > 0 && (
                        <span className="text-rose-700">
                          + {subs.length} base(s)
                        </span>
                      )}
                    </span>
                    <span>
                      Rende {formatNumber(receita.rendimento)}{' '}
                      {receita.unidade_rendimento}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openEditModal(receita)}
                  className="w-full py-2.5 px-5 bg-[#fcfaf7] hover:bg-brand-soft border-t border-[#f0e7dd] text-xs font-bold text-[#5b4740] hover:text-brand transition-colors cursor-pointer"
                >
                  {isSubReceita
                    ? 'Editar Receita Base & Custo por Grama'
                    : 'Editar Preço Real & Ficha Técnica'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Construtor de Receita */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Precificação & Edição da Receita' : 'Nova Receita'}
        subtitle="Informe o rendimento, os ingredientes, a mão de obra por unidade e o seu preço real de venda."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {/* Seletor de Tipo: Produto Final (Dindim) vs Receita Base (Sub-receita / Geleia) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleChangeTipo('produto_final')}
              className={`flex items-start gap-3 p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                !isFormSubReceita
                  ? 'border-brand bg-brand-soft/45'
                  : 'border-[#e8dfd4] bg-[#fcfaf7] hover:border-[#d5c7b8]'
              }`}
            >
              <div className="p-2 rounded-lg bg-brand-soft text-brand shrink-0">
                <IceCream className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-[#2b1b17]">
                  Produto Final (Dindim)
                </p>
                <p className="text-[11px] text-[#6e5a53] mt-0.5">
                  Vendido em unidades. Pode usar insumos e sub-receitas (geleias).
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleChangeTipo('sub_receita')}
              className={`flex items-start gap-3 p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                isFormSubReceita
                  ? 'border-rose-500 bg-rose-50/75'
                  : 'border-[#e8dfd4] bg-[#fcfaf7] hover:border-[#d5c7b8]'
              }`}
            >
              <div className="p-2 rounded-lg bg-rose-100 text-rose-700 shrink-0">
                <FlaskConical className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-[#2b1b17]">
                  Receita Base (Sub-receita / Geleia)
                </p>
                <p className="text-[11px] text-[#6e5a53] mt-0.5">
                  Rendimento em g/ml. Calcula custo por grama para usar nos dindins.
                </p>
              </div>
            </button>
          </div>

          {/* Linha 1: Nome + Categoria */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                {isFormSubReceita ? 'Nome da Receita Base *' : 'Nome da Receita *'}
              </label>
              <input
                type="text"
                required
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                placeholder={
                  isFormSubReceita
                    ? 'Ex: Geleia de Morango Artesanal'
                    : 'Ex: Dindin Gourmet de Ninho com Nutella'
                }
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

          {/* Linha 2: Rendimento + Mão de Obra/un + Tempo de Preparo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Rendimento ({form.unidade_rendimento || 'un'}) *
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={form.rendimento}
                  onChange={(e) => handleRendimentoChange(e.target.value)}
                  placeholder={isFormSubReceita ? 'Ex: 500' : 'Ex: 12'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold"
                />
                {isFormSubReceita && (
                  <select
                    value={form.unidade_rendimento}
                    onChange={(e) =>
                      setForm({ ...form, unidade_rendimento: e.target.value })
                    }
                    className="px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm font-bold focus:outline-none"
                  >
                    {UNIDADES_SUB_RECEITA.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <p className="text-[11px] text-[#8c766d] mt-1">
                {isFormSubReceita
                  ? `Custo dividido por ${formatNumber(rendimentoNum)} ${form.unidade_rendimento}`
                  : `Atualiza embalagens (× ${formatNumber(rendimentoNum)})`}
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Mão de Obra / un (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.custo_mao_obra_unidade}
                onChange={(e) =>
                  setForm({ ...form, custo_mao_obra_unidade: e.target.value })
                }
                placeholder={isFormSubReceita ? '0.00' : '1.00'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold"
              />
              {!isFormSubReceita && (
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        custo_mao_obra_unidade: '1.00',
                      })
                    }
                    className="text-[11px] font-bold text-brand hover:underline cursor-pointer"
                  >
                    Padrão: R$ 1,00/un
                  </button>
                  <span className="text-[11px] text-[#c7b8ad]">•</span>
                  <span className="text-[11px] text-[#8c766d]">
                    Soma na Meta Salarial
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Tempo de Preparo (min)
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={form.tempo_preparo_minutos}
                  onChange={(e) =>
                    setForm({ ...form, tempo_preparo_minutos: e.target.value })
                  }
                  placeholder="Ex: 60"
                  className="w-full pl-3.5 pr-11 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8c766d]">
                  min
                </span>
              </div>
              <p className="text-[11px] font-semibold text-[#8c766d] mt-1">
                {formatMinutesEquivalent(tempoPreparoMinutosNum)}
              </p>
            </div>
          </div>

          {/* Atalhos de tempo (minutos) + Toggle Vai ao Fogo */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-[#8c766d] mr-1">
                Tempo (min):
              </span>
              {TEMPO_PRESETS.map((preset) => {
                const active =
                  tempoPreparoMinutosNum === parseInt(preset.minutes, 10);
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() =>
                      setForm({ ...form, tempo_preparo_minutos: preset.minutes })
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
                setForm((prev) => {
                  const nextFogo = !prev.requer_fogo;
                  return {
                    ...prev,
                    requer_fogo: nextFogo,
                    tempo_fogo_minutos:
                      nextFogo && parseNum(prev.tempo_fogo_minutos) <= 0
                        ? '15'
                        : prev.tempo_fogo_minutos,
                  };
                })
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
                  ? `Vai ao Fogo? Sim (+${formatCurrency(
                      livePricing.custoGasTotal
                    )} / lote)`
                  : 'Vai ao Fogo? Não'}
              </span>
            </button>
          </div>

          {/* Campo condicional independente: Tempo no Fogo (min) */}
          {form.requer_fogo && (
            <div className="rounded-xl border border-orange-200 bg-orange-50/75 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-1">
                <div className="p-2 rounded-lg bg-orange-100 text-orange-700 shrink-0">
                  <Flame className="w-4 h-4" />
                </div>
                <div className="flex-1">
                  <label
                    htmlFor="tempo-fogo-minutos"
                    className="block text-xs font-extrabold text-orange-950"
                  >
                    Tempo no Fogo (min)
                  </label>
                  <p className="text-[11px] text-orange-800/90 mt-0.5">
                    {formatMinutesEquivalent(tempoFogoMinutosNum)} •{' '}
                    <strong>
                      {formatNumber(tempoFogoMinutosNum)} min ×{' '}
                      {formatUnitCost(globalSummary.custoGasPorMinuto)}/min ={' '}
                      {formatCurrency(livePricing.custoGasTotal)}
                    </strong>{' '}
                    no lote
                  </p>
                </div>
              </div>

              <div className="relative w-full sm:w-36 shrink-0">
                <input
                  id="tempo-fogo-minutos"
                  type="number"
                  step="1"
                  min="0"
                  value={form.tempo_fogo_minutos}
                  onChange={(e) =>
                    setForm({ ...form, tempo_fogo_minutos: e.target.value })
                  }
                  placeholder="Ex: 15"
                  className="w-full pl-3.5 pr-11 py-2 rounded-xl border-2 border-orange-300 bg-white focus:outline-none focus:border-orange-500 text-sm font-extrabold text-orange-950"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-orange-700">
                  min
                </span>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* BLOCO COMERCIAL (Produto Final) OU CUSTO BASE (Sub-receita)    */}
          {/* ============================================================== */}
          {isFormSubReceita ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/75 p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-white border border-rose-200">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                    Custo Total da Receita Base
                  </span>
                  <p className="text-xl font-extrabold text-[#2b1b17] mt-1">
                    {formatCurrency(livePricing.custoTotalLote)}
                  </p>
                  <p className="text-[11px] text-[#8c766d] mt-0.5">
                    Insumos + Gás + Mão de Obra
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-white border-2 border-rose-300">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-rose-700">
                    Custo por {form.unidade_rendimento || 'g'}
                  </span>
                  <p className="text-xl font-extrabold text-rose-800 mt-1">
                    {formatUnitCost(livePricing.custoTotalUnitario)}
                    <span className="text-xs font-semibold text-rose-600 ml-1">
                      /{form.unidade_rendimento || 'g'}
                    </span>
                  </p>
                  <p className="text-[11px] text-rose-700 mt-0.5">
                    Usado ao vincular esta base nos dindins
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-white border border-rose-200">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-orange-700">
                    Custo de Gás no Lote
                  </span>
                  <p className="text-xl font-extrabold text-[#2b1b17] mt-1">
                    {formatCurrency(livePricing.custoGasTotal)}
                  </p>
                  <p className="text-[11px] text-[#8c766d] mt-0.5">
                    {form.requer_fogo ? 'Vai ao fogo ativo' : 'Sem custo de gás'}
                  </p>
                </div>
              </div>
            </div>
          ) : (
          <div className="rounded-2xl border border-[#e5d9cc] bg-[#fcfaf7] p-4 space-y-4">
            {/* Linha de Custos e Preços */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              {/* Custo Total Unitário */}
              <div className="p-3 rounded-xl bg-white border border-[#e8ddd1]">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  Custo Total Unitário
                </span>
                <p className="text-xl font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(livePricing.custoTotalUnitario)}
                  <span className="text-xs font-semibold text-[#8c766d] ml-1">
                    /un
                  </span>
                </p>
                <p className="text-[11px] text-[#8c766d] mt-0.5">
                  Lote: {formatCurrency(livePricing.custoTotalLote)}
                </p>
              </div>

              {/* Preço Sugerido (Somente Leitura - Markup padrão 100%) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="preco-sugerido-readonly"
                    className="block text-xs font-bold text-[#6e5a53]"
                  >
                    Preço Sugerido (R$)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        preco_venda_real:
                          livePricing.precoVendaSugerido.toFixed(2),
                      })
                    }
                    className="text-[11px] font-bold text-brand hover:underline cursor-pointer"
                  >
                    Usar este
                  </button>
                </div>
                <input
                  id="preco-sugerido-readonly"
                  type="text"
                  readOnly
                  tabIndex={-1}
                  value={formatCurrency(livePricing.precoVendaSugerido)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#f4eee7] text-[#54413b] text-base font-extrabold cursor-default select-all"
                />
                <p className="text-[11px] text-[#8c766d] mt-1">
                  Markup padrão de{' '}
                  {formatNumber(globalSummary.markupPadraoPercentual, 0)}%
                </p>
              </div>

              {/* Preço de Venda Real (Editável) */}
              <div>
                <label
                  htmlFor="preco-venda-real"
                  className="flex items-center gap-1.5 text-xs font-extrabold text-[#2b1b17] mb-1.5"
                >
                  <CircleDollarSign className="w-3.5 h-3.5 text-brand" />
                  Preço de Venda Real (R$)
                </label>
                <input
                  id="preco-venda-real"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.preco_venda_real}
                  onChange={(e) =>
                    setForm({ ...form, preco_venda_real: e.target.value })
                  }
                  placeholder={livePricing.precoVendaSugerido.toFixed(2)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-brand/50 bg-white focus:outline-none focus:border-brand text-base font-extrabold text-[#2b1b17]"
                />
                <p className="text-[11px] text-[#8c766d] mt-1">
                  Quanto você cobra na prática
                </p>
              </div>
            </div>

            {/* SEMÁFORO DE LUCRO: Alerta Vermelho (< mínimo) ou Verde Saudável */}
            <div
              className={`rounded-xl p-4 border-2 space-y-3 ${
                lucroSaudavel
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-red-50 border-red-400 text-red-950'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`p-2.5 rounded-xl shrink-0 ${
                      lucroSaudavel
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-red-100 text-red-700 animate-pulse'
                    }`}
                  >
                    {lucroSaudavel ? (
                      <TrendingUp className="w-5 h-5" />
                    ) : (
                      <TrendingDown className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <p
                      className={`text-[11px] font-extrabold uppercase tracking-wider ${
                        lucroSaudavel ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      Lucro Unitário Real (pós-cartão)
                    </p>
                    <p
                      className={`text-2xl font-extrabold leading-tight ${
                        lucroSaudavel ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(livePricing.lucroLiquidoUnidade)}
                      <span className="text-xs font-bold ml-1">/un</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-6 sm:text-right">
                  <div>
                    <p
                      className={`text-[11px] font-extrabold uppercase tracking-wider ${
                        lucroSaudavel ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      Margem Real
                    </p>
                    <p
                      className={`text-2xl font-extrabold leading-tight ${
                        lucroSaudavel ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatPercent(livePricing.porcentagemLucroReal)}
                    </p>
                  </div>

                  <div className="pl-5 border-l border-black/10">
                    <p className="text-[11px] font-semibold opacity-75">
                      Lucro do Lote ({formatNumber(rendimentoNum)} un)
                    </p>
                    <p className="text-lg font-extrabold">
                      {formatCurrency(livePricing.lucroLiquidoLote)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Mensagem do Semáforo */}
              <div
                className={`flex items-start gap-2.5 p-3 rounded-xl text-xs font-bold ${
                  lucroSaudavel
                    ? 'bg-emerald-100/80 text-emerald-900'
                    : 'bg-red-100 text-red-900'
                }`}
              >
                {lucroSaudavel ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700 animate-pulse" />
                )}
                <span>
                  {lucroSaudavel
                    ? `Lucro saudável! A margem real (${formatPercent(
                        livePricing.porcentagemLucroReal
                      )}) está acima do mínimo de segurança (${formatPercent(
                        globalSummary.lucroMinimoPercentual
                      )}).`
                    : `CUIDADO: A margem real (${formatPercent(
                        livePricing.porcentagemLucroReal
                      )}) está abaixo do mínimo definido (${formatPercent(
                        globalSummary.lucroMinimoPercentual
                      )}). Você pode ter prejuízo com este preço.`}
                </span>
              </div>

              {/* Detalhamento dos Descontos (Taxa do Cartão + Perdas) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/10 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <CreditCard className="w-3.5 h-3.5 opacity-75" />
                  (-) Taxa do Cartão (
                  {formatNumber(globalSummary.taxaCartaoPercentual, 1)}%):{' '}
                  <strong>
                    {formatCurrency(livePricing.descontoCartaoUnidade)}
                  </strong>
                  <span className="opacity-75">
                    • Líquido: {formatCurrency(livePricing.receitaLiquidaUnidade)}
                  </span>
                </span>
                <span className="font-semibold">
                  (-) Margem de Perdas (
                  {formatNumber(globalSummary.margemPerdasPercentual, 1)}%):{' '}
                  <strong>
                    {formatCurrency(livePricing.custoPerdaInsumosUnidade)}/un
                  </strong>
                </span>
              </div>
            </div>
          </div>
          )}

          {/* Lista Dinâmica de Ingredientes, Sub-receitas & Embalagens */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <div>
                <label className="text-sm font-bold text-[#2b1b17]">
                  {isFormSubReceita
                    ? `Insumos da Receita Base (${form.ingredientes.length})`
                    : `Ingredientes, Sub-receitas & Embalagens (${form.ingredientes.length})`}
                </label>
                <p className="text-[11px] text-[#8c766d]">
                  {isFormSubReceita
                    ? 'Selecione os ingredientes comprados (ex: Morango, Açúcar) usados para fazer esta base.'
                    : `Selecione insumos comprados ou suas sub-receitas prontas (geleias). Embalagens acompanham o rendimento (${formatNumber(rendimentoNum)} un).`}
                </p>
              </div>
              <button
                type="button"
                onClick={addIngredientRow}
                disabled={
                  insumos.length === 0 && subReceitasDisponiveis.length === 0
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-soft hover:bg-brand-soft-hover text-brand text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar Item</span>
              </button>
            </div>

            {form.ingredientes.length === 0 ? (
              <p className="text-xs text-[#8c766d] bg-[#faf6f1] p-3 rounded-xl border border-[#efe5da]">
                Clique em &ldquo;Adicionar Item&rdquo; para montar a ficha
                técnica.
              </p>
            ) : (
              <div className="space-y-2">
                {form.ingredientes.map((row, index) => {
                  const isSubRow = row.origem === 'sub_receita';
                  const subRec = isSubRow
                    ? receitasMap.get(row.insumo_id)
                    : undefined;
                  const insumo = !isSubRow
                    ? insumosMap.get(row.insumo_id)
                    : undefined;
                  const isPack =
                    !isFormSubReceita && !isSubRow && isPackagingInsumo(insumo);
                  const effectiveQty = isPack
                    ? rendimentoNum
                    : parseNum(row.quantidade_usada);

                  const custoPorGramaSub = subRec
                    ? Number(subRec.rendimento) > 0
                      ? Number(subRec.custo_total) / Number(subRec.rendimento)
                      : Number(subRec.custo_total_unitario ?? 0)
                    : 0;

                  const subtotal = isSubRow
                    ? effectiveQty * custoPorGramaSub
                    : insumo
                    ? effectiveQty * Number(insumo.custo_unitario)
                    : 0;

                  const unidadeRow = isSubRow
                    ? subRec?.unidade_rendimento ?? 'g'
                    : insumo?.unidade ?? '';

                  const selectValue = `${isSubRow ? 'sub' : 'ins'}:${row.insumo_id}`;

                  return (
                    <div
                      key={index}
                      className={`grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border ${
                        isSubRow
                          ? 'bg-rose-50/60 border-rose-200'
                          : isPack
                          ? 'bg-purple-50/50 border-purple-200'
                          : 'bg-[#faf6f1] border-[#efe5da]'
                      }`}
                    >
                      <div className="col-span-12 sm:col-span-5">
                        <select
                          value={selectValue}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw.startsWith('sub:')) {
                              updateIngredientRow(index, {
                                origem: 'sub_receita',
                                insumo_id: raw.slice(4),
                              });
                            } else {
                              updateIngredientRow(index, {
                                origem: 'insumo',
                                insumo_id: raw.slice(4),
                              });
                            }
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
                        >
                          {!isFormSubReceita &&
                            subReceitasDisponiveis.length > 0 && (
                              <optgroup label="Sub-receitas Prontas (Geleias / Caldas)">
                                {subReceitasDisponiveis.map((sr) => {
                                  const cUnit =
                                    Number(sr.rendimento) > 0
                                      ? Number(sr.custo_total) /
                                        Number(sr.rendimento)
                                      : Number(sr.custo_total_unitario ?? 0);
                                  return (
                                    <option
                                      key={`sub:${sr.id}`}
                                      value={`sub:${sr.id}`}
                                    >
                                      [Base] {sr.nome} ({formatUnitCost(cUnit)}/
                                      {sr.unidade_rendimento})
                                    </option>
                                  );
                                })}
                              </optgroup>
                            )}
                          <optgroup label="Insumos Comprados">
                            {insumos.map((ins) => (
                              <option
                                key={`ins:${ins.id}`}
                                value={`ins:${ins.id}`}
                              >
                                {ins.nome} ({formatUnitCost(ins.custo_unitario)}
                                /{ins.unidade})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                        {isSubRow && subRec && (
                          <p className="text-[10px] font-bold text-rose-700 mt-1 flex items-center gap-1">
                            <FlaskConical className="w-3 h-3" />
                            Sub-receita: {formatUnitCost(custoPorGramaSub)}/
                            {subRec.unidade_rendimento} (base rende{' '}
                            {formatNumber(subRec.rendimento)}{' '}
                            {subRec.unidade_rendimento})
                          </p>
                        )}
                        {isPack && (
                          <p className="text-[10px] font-bold text-purple-700 mt-1 flex items-center gap-1">
                            <Box className="w-3 h-3" />
                            Embalagem: {formatNumber(rendimentoNum)} un ×{' '}
                            {formatUnitCost(insumo?.custo_unitario)}
                          </p>
                        )}
                      </div>

                      <div className="col-span-6 sm:col-span-3 relative">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          disabled={isPack}
                          value={
                            isPack ? form.rendimento : row.quantidade_usada
                          }
                          onChange={(e) =>
                            updateIngredientRow(index, {
                              quantidade_usada: e.target.value,
                            })
                          }
                          placeholder="Qtd."
                          className={`w-full pl-3 pr-10 py-2 rounded-lg border text-sm focus:outline-none focus:border-brand ${
                            isPack
                              ? 'border-purple-200 bg-purple-50 text-purple-900 font-bold cursor-not-allowed'
                              : 'border-[#e2d6c8] bg-white'
                          }`}
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8c766d]">
                          {unidadeRow}
                        </span>
                      </div>

                      <div className="col-span-4 sm:col-span-3 text-right">
                        <span className="text-xs font-extrabold text-[#2b1b17]">
                          {formatCurrency(subtotal)}
                        </span>
                        <span className="block text-[10px] text-[#8c766d]">
                          no lote
                        </span>
                      </div>

                      <div className="col-span-2 sm:col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => removeIngredientRow(index)}
                          className="p-1.5 rounded-lg text-[#8c766d] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Remover item"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#fcfaf7] border border-[#efe5da] text-xs text-[#54413b]">
                  <span>
                    Insumos no lote:{' '}
                    <strong>{formatCurrency(somaIngredientes)}</strong>
                  </span>
                  {somaSubReceitas > 0 && (
                    <span>
                      Sub-receitas (geleias):{' '}
                      <strong className="text-rose-700">
                        {formatCurrency(somaSubReceitas)}
                      </strong>
                    </span>
                  )}
                  {!isFormSubReceita && (
                    <span>
                      Embalagens ({formatNumber(rendimentoNum)} un):{' '}
                      <strong className="text-purple-700">
                        {formatCurrency(somaEmbalagens)}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Composição compacta dos 4 custos unitários */}
          <div className="rounded-2xl border border-[#e8ddd1] bg-[#fcfaf7] p-4 space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
              Composição do Custo Total Unitário (
              {formatCurrency(livePricing.custoTotalUnitario)}/un)
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-white border border-[#eae0d5]">
                <p className="text-[10px] font-bold uppercase text-amber-700 flex items-center gap-1">
                  <Package className="w-3.5 h-3.5" />
                  Insumos (+{formatNumber(globalSummary.margemPerdasPercentual, 0)}
                  % perda)
                </p>
                <p className="text-sm font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(livePricing.custoInsumosUnidade)}
                </p>
                <p className="text-[10px] text-[#8c766d] mt-0.5">
                  Base {formatCurrency(livePricing.custoInsumosBaseUnidade)} +{' '}
                  {formatUnitCost(livePricing.custoPerdaInsumosUnidade)}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white border border-[#eae0d5]">
                <p className="text-[10px] font-bold uppercase text-purple-700 flex items-center gap-1">
                  <Box className="w-3.5 h-3.5" />
                  Embalagem / un
                </p>
                <p className="text-sm font-extrabold text-[#2b1b17] mt-1">
                  {formatUnitCost(livePricing.custoEmbalagensUnidade)}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white border border-[#eae0d5]">
                <p className="text-[10px] font-bold uppercase text-sky-700 flex items-center gap-1">
                  <Droplets className="w-3.5 h-3.5" />
                  Fixo + Gás
                </p>
                <p className="text-sm font-extrabold text-[#2b1b17] mt-1">
                  {formatUnitCost(
                    livePricing.custoFixoUnidade + livePricing.custoGasUnidade
                  )}
                </p>
                <p className="text-[10px] text-[#8c766d] mt-0.5">
                  Fixo {formatUnitCost(livePricing.custoFixoUnidade)} • Gás{' '}
                  {formatUnitCost(livePricing.custoGasUnidade)}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white border border-[#eae0d5]">
                <p className="text-[10px] font-bold uppercase text-brand flex items-center gap-1">
                  <Briefcase className="w-3.5 h-3.5" />
                  Mão de Obra / un
                </p>
                <p className="text-sm font-extrabold text-[#2b1b17] mt-1">
                  {formatCurrency(livePricing.custoMaoObraUnidade)}
                </p>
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

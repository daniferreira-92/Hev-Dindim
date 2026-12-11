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
  Flame,
  ShieldCheck,
  Sparkles,
  Target,
  Briefcase,
  Save,
  Car,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { ConfiguracaoGlobal, CustoFixo } from '@/types/database';
import {
  formatCurrency,
  formatNumber,
  formatUnitCost,
  getTodayISO,
} from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const CATEGORIAS_CUSTO = [
  'Operacional',
  'Transporte / Logística',
  'Água',
  'Energia Elétrica',
  'Insumos de Apoio',
  'Aluguel',
  'Impostos / MEI',
  'Internet / Telefone',
  'Marketing',
  'Outros',
];

const PETROLINA_FIXED_BASE = [
  {
    nome: 'Água',
    categoria: 'Água',
    valor_mensal: 11.4,
    dia_vencimento: 10,
    ativo: true,
    observacoes: 'Rateio de 10% sobre R$ 114,00',
  },
  {
    nome: 'Energia',
    categoria: 'Energia Elétrica',
    valor_mensal: 33.8,
    dia_vencimento: 10,
    ativo: true,
    observacoes: 'Rateio do freezer (50%) + liquidificador',
  },
  {
    nome: 'Insumos de Apoio',
    categoria: 'Insumos de Apoio',
    valor_mensal: 19.17,
    dia_vencimento: 10,
    ativo: true,
    observacoes: 'Gás/GLP e apoio operacional',
  },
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
  const [applyingBase, setApplyingBase] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  // Parâmetros Globais editáveis (Pró-labore + Meta Mensal de Produção)
  const [salarioMensal, setSalarioMensal] = useState<string>('1200');
  const [metaMensal, setMetaMensal] = useState<string>('300');
  const [savingGlobal, setSavingGlobal] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchCustos() {
      try {
        const supabase = createClient();
        const [custosRes, globalRes] = await Promise.all([
          supabase
            .from('custos_fixos')
            .select('*')
            .order('ativo', { ascending: false })
            .order('dia_vencimento', { ascending: true }),
          supabase
            .from('configuracoes_globais')
            .select('salario_desejado, meta_vendas_mensal')
            .eq('id', 1)
            .maybeSingle(),
        ]);

        if (custosRes.error) throw custosRes.error;
        if (!cancelled) {
          setCustos((custosRes.data as CustoFixo[]) ?? []);
          const g = globalRes.data as Pick<
            ConfiguracaoGlobal,
            'salario_desejado' | 'meta_vendas_mensal'
          > | null;
          if (g) {
            setSalarioMensal(String(Number(g.salario_desejado ?? 1200)));
            setMetaMensal(String(Number(g.meta_vendas_mensal ?? 300)));
          }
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
    const transporteMensal = ativos
      .filter((c) => c.categoria === 'Transporte / Logística')
      .reduce((acc, c) => acc + Number(c.valor_mensal), 0);
    const metaNum = Math.max(
      0,
      parseInt(metaMensal.replace(',', '.'), 10) || 0
    );
    const salarioNum = Math.max(
      0,
      parseFloat(salarioMensal.replace(',', '.')) || 0
    );
    const totalComProLabore = mensal + salarioNum;
    const rateioContasUnidade = metaNum > 0 ? mensal / metaNum : 0;
    const proLaboreUnidade = metaNum > 0 ? salarioNum / metaNum : 0;
    const rateioFixoUnidade = metaNum > 0 ? totalComProLabore / metaNum : 0;

    return {
      ativosCount: ativos.length,
      mensal,
      transporteMensal,
      totalComProLabore,
      diario: mensal / 30,
      metaNum,
      salarioNum,
      rateioContasUnidade,
      rateioFixoUnidade,
      proLaboreUnidade,
    };
  }, [custos, metaMensal, salarioMensal]);

  async function syncTransporteFixoToGlobal() {
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from('custos_fixos')
        .select('valor_mensal')
        .eq('ativo', true)
        .eq('categoria', 'Transporte / Logística');
      const totalTransp = (data ?? []).reduce(
        (sum, row) => sum + Number(row.valor_mensal ?? 0),
        0
      );
      await supabase
        .from('configuracoes_globais')
        .update({
          custo_transporte_fixo_mensal: Math.round(totalTransp * 100) / 100,
        })
        .eq('id', 1);
    } catch {
      // Silencioso caso a coluna da migração 016 ainda não exista no banco
    }
  }

  async function handleSaveGlobalParams(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const salarioVal = parseFloat(salarioMensal.replace(',', '.'));
    const metaVal = parseInt(metaMensal.replace(',', '.'), 10);

    if (Number.isNaN(salarioVal) || salarioVal < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um valor válido para o Salário Mensal (Pró-labore).',
      });
      return;
    }
    if (Number.isNaN(metaVal) || metaVal <= 0) {
      setFeedback({
        type: 'error',
        message:
          'A Quantidade de Produção Estipulada (Meta Mensal) deve ser maior que zero.',
      });
      return;
    }

    setSavingGlobal(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from('configuracoes_globais').upsert(
        {
          id: 1,
          salario_desejado: Math.round(salarioVal * 100) / 100,
          meta_vendas_mensal: metaVal,
        },
        { onConflict: 'id' }
      );
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Parâmetros salvos! Pró-labore de ${formatCurrency(
          salarioVal
        )} e meta de ${formatNumber(
          metaVal
        )} un/mês aplicados ao cálculo de rateio por unidade.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao salvar parâmetros globais.',
      });
    } finally {
      setSavingGlobal(false);
    }
  }

  function openNewModal(defaultCategory = 'Operacional') {
    setEditing(null);
    setForm({
      ...initialForm,
      categoria: defaultCategory,
      nome:
        defaultCategory === 'Transporte / Logística' ? 'Gasolina Mensal' : '',
    });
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

      await syncTransporteFixoToGlobal();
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
      await syncTransporteFixoToGlobal();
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
        categoria:
          item.categoria === 'Transporte / Logística'
            ? 'Transporte / Logística'
            : 'Custo Fixo',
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

  async function handleApplyPetrolinaBase() {
    const confirmed = window.confirm(
      'Deseja aplicar os valores base técnicos de Petrolina-PE?\n\n• Água: R$ 11,40/mês\n• Energia: R$ 33,80/mês\n• Insumos de Apoio: R$ 19,17/mês\n\nContas antigas como Gás fixo serão pausadas (o gás variável de R$ 0,30/lote fica na tela de Receitas). Lotes históricos NÃO serão alterados.'
    );
    if (!confirmed) return;

    setApplyingBase(true);
    setFeedback(null);
    try {
      const supabase = createClient();

      // Pausa itens antigos que não pertencem aos 3 itens base (preservando histórico!)
      const baseNames = new Set(
        PETROLINA_FIXED_BASE.map((b) => b.nome.toLowerCase())
      );

      for (const existing of custos) {
        const lower = existing.nome.trim().toLowerCase();
        const isBaseMatch =
          baseNames.has(lower) ||
          lower === 'luz' ||
          lower.includes('insumos de apoio') ||
          existing.categoria === 'Transporte / Logística';
        if (!isBaseMatch && existing.ativo) {
          await supabase
            .from('custos_fixos')
            .update({ ativo: false })
            .eq('id', existing.id);
        }
      }

      // Atualiza ou insere os 3 itens técnicos base de Petrolina-PE
      for (const baseItem of PETROLINA_FIXED_BASE) {
        const match = custos.find((c) => {
          const lower = c.nome.trim().toLowerCase();
          if (baseItem.nome === 'Energia') {
            return lower === 'energia' || lower === 'luz';
          }
          if (baseItem.nome === 'Insumos de Apoio') {
            return lower.includes('insumos de apoio');
          }
          return lower === baseItem.nome.toLowerCase();
        });

        if (match) {
          const { error } = await supabase
            .from('custos_fixos')
            .update(baseItem)
            .eq('id', match.id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('custos_fixos')
            .insert(baseItem);
          if (error) throw error;
        }
      }

      setFeedback({
        type: 'success',
        message:
          'Base Petrolina-PE aplicada com sucesso (Água R$ 11,40 + Energia R$ 33,80 + Insumos de Apoio R$ 19,17 = R$ 64,37/mês)! Lotes já salvos permaneceram intactos.',
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao aplicar base Petrolina-PE.',
      });
    } finally {
      setApplyingBase(false);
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
      await syncTransporteFixoToGlobal();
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
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleApplyPetrolinaBase}
            disabled={applyingBase}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-all cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4 text-brand" />
            <span>
              {applyingBase
                ? 'Aplicando...'
                : 'Aplicar Base Petrolina-PE (R$ 64,37)'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => openNewModal('Transporte / Logística')}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold transition-all cursor-pointer"
          >
            <Car className="w-4 h-4 text-sky-600" />
            <span>+ Transporte Fixo</span>
          </button>
          <button
            type="button"
            onClick={() => openNewModal()}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Custo Fixo</span>
          </button>
        </div>
      </div>

      {/* Avisos de Regras Técnicas (Gás Variável + Imutabilidade Histórica) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-orange-50/70 border border-orange-200 flex items-start gap-3 text-xs text-orange-950">
          <Flame className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-extrabold">Gás de cozinha é custo variável por lote</p>
            <p className="text-orange-900/80 mt-0.5">
              O gás (<strong>R$ 0,30 por lote cozido</strong>) entra somente nas
              receitas com <strong>Vai ao Fogo</strong> ativo. Aqui ficam apenas
              os rateios fixos mensais (Água R$ 11,40 • Energia R$ 33,80 •
              Insumos de Apoio R$ 19,17).
            </p>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex items-start gap-3 text-xs text-emerald-950">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-extrabold">Imutabilidade Histórica garantida</p>
            <p className="text-emerald-900/80 mt-0.5">
              Alterar os custos fixos mensais nunca modifica lotes já lançados
              no passado — cada lote salva seu próprio snapshot de custo na data
              da produção.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <FeedbackBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Parâmetros Globais de Rateio: Pró-labore + Meta Mensal de Produção (FASE 2) */}
      <form
        onSubmit={handleSaveGlobalParams}
        className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#f3ebe2]">
          <div>
            <h2 className="text-base font-extrabold text-[#2b1b17]">
              Parâmetros Globais de Rateio (Pró-labore &amp; Meta Mensal)
            </h2>
            <p className="text-xs text-[#6e5a53]">
              Estes valores alimentam automaticamente o rateio do custo fixo por
              unidade em todas as suas receitas e lotes.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingGlobal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60 self-start sm:self-auto"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingGlobal ? 'Salvando...' : 'Salvar Parâmetros'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#2b1b17] mb-1.5">
              <Briefcase className="w-3.5 h-3.5 text-brand" />
              Salário Mensal Estipulado (Pró-labore) (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={salarioMensal}
              onChange={(e) => setSalarioMensal(e.target.value)}
              placeholder="Ex: 1200.00"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-extrabold text-[#2b1b17]"
            />
          </div>

          <div className="md:col-span-4">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#2b1b17] mb-1.5">
              <Target className="w-3.5 h-3.5 text-emerald-600" />
              Produção Estipulada (Meta Mensal de Unidades)
            </label>
            <input
              type="number"
              step="1"
              min="1"
              required
              value={metaMensal}
              onChange={(e) => setMetaMensal(e.target.value)}
              placeholder="Ex: 300"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-emerald-600 text-sm font-extrabold text-[#2b1b17]"
            />
          </div>

          <div className="md:col-span-4 p-3.5 rounded-xl bg-emerald-50/75 border border-emerald-200 flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                Rateio Fixo / Unidade (Total)
              </p>
              <p className="text-lg font-extrabold text-emerald-700 mt-0.5">
                {formatUnitCost(totals.rateioFixoUnidade)}/un
              </p>
              <p className="text-[10px] text-emerald-900/75">
                ({formatCurrency(totals.mensal)} +{' '}
                {formatCurrency(totals.salarioNum)}) ÷{' '}
                {formatNumber(totals.metaNum)} un
              </p>
            </div>
            <div className="text-right border-l border-emerald-200 pl-3 space-y-0.5">
              <p className="text-[10px] font-bold text-[#6e5a53]">
                Contas: {formatUnitCost(totals.rateioContasUnidade)}
              </p>
              <p className="text-[10px] font-bold text-[#2b1b17]">
                Pró-labore: {formatUnitCost(totals.proLaboreUnidade)}
              </p>
            </div>
          </div>
        </div>
      </form>

      {/* Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <Wallet className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Total Mensal Ativo
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {formatCurrency(totals.mensal)}
            </p>
            {totals.transporteMensal > 0 && (
              <p className="text-[11px] font-bold text-sky-700 mt-0.5">
                Inclui {formatCurrency(totals.transporteMensal)} em Transporte /
                Logística
              </p>
            )}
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
          onAction={() => openNewModal()}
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
                      {(item.observacoes ||
                        item.nome.trim().toLowerCase() === 'água') && (
                        <p className="text-xs text-[#8c766d] mt-0.5">
                          {item.nome.trim().toLowerCase() === 'água' &&
                          !item.observacoes
                            ? 'Rateio de 10% sobre R$ 114,00'
                            : item.observacoes}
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
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-brand-soft hover:bg-brand-soft-hover text-brand text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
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
                          className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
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
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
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
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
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
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
              className="w-4 h-4 accent-brand rounded"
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
              className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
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

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ShoppingBag,
  Plus,
  Search,
  Pencil,
  Trash2,
  CircleDollarSign,
  TrendingUp,
  ReceiptText,
  PackageCheck,
  AlertTriangle,
  Sparkles,
  Tag,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  FormaPagamentoVenda,
  Producao,
  ReceitaComCusto,
  Venda,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  getTodayISO,
} from '@/utils/format';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

type PeriodFilter = 'todos' | 'hoje' | '7d' | '30d' | 'mes';

const FORMAS_PAGAMENTO: FormaPagamentoVenda[] = [
  'Pix',
  'Dinheiro',
  'Cartão de Débito',
  'Cartão de Crédito',
  'iFood/Delivery',
];

interface VendaItemDraft {
  receita_id: string;
  valor_unitario: string;
  quantidade: string;
  custo_unitario: string;
}

interface VendaFormState {
  data_venda: string;
  forma_pagamento: FormaPagamentoVenda;
  cliente: string;
  observacoes: string;
  desconto: string;
  itens: VendaItemDraft[];
}

const initialForm: VendaFormState = {
  data_venda: '',
  forma_pagamento: 'Pix',
  cliente: '',
  observacoes: '',
  desconto: '0',
  itens: [],
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function VendasPage() {
  const [vendas, setVendas] = useState<Venda[]>([]);
  const [receitas, setReceitas] = useState<ReceitaComCusto[]>([]);
  const [producoes, setProducoes] = useState<
    Pick<Producao, 'receita_id' | 'quantidade_real' | 'status'>[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  // Filtros
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<PeriodFilter>('todos');
  const [monthFilter, setMonthFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<string>('todos');

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Venda | null>(null);
  const [form, setForm] = useState<VendaFormState>(initialForm);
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
        const [vendasRes, receitasRes, prodRes] = await Promise.all([
          supabase
            .from('vendas')
            .select('*, venda_itens(*, receitas(id, nome, unidade_rendimento))')
            .order('data_venda', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('vw_receitas_custos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('producao')
            .select('receita_id, quantidade_real, status'),
        ]);

        if (vendasRes.error) {
          if (
            vendasRes.error.code === '42P01' ||
            vendasRes.error.code === 'PGRST200' ||
            vendasRes.error.message.toLowerCase().includes('venda_itens') ||
            vendasRes.error.message.toLowerCase().includes('vendas')
          ) {
            throw new Error(
              'A tabela "venda_itens" ou a estrutura atualizada de "vendas" ainda não foi aplicada no Supabase. Execute o script SQL supabase/migrations/005_venda_itens_desconto.sql no SQL Editor do Supabase e atualize a página.'
            );
          }
          throw vendasRes.error;
        }
        if (receitasRes.error) throw receitasRes.error;
        if (prodRes.error) throw prodRes.error;

        if (!cancelled) {
          setVendas((vendasRes.data as Venda[]) ?? []);
          setReceitas((receitasRes.data as ReceitaComCusto[]) ?? []);
          setProducoes(
            (prodRes.data as Pick<
              Producao,
              'receita_id' | 'quantidade_real' | 'status'
            >[]) ?? []
          );
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : 'Erro ao carregar dados de vendas.',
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

  const receitasMap = useMemo(() => {
    const map = new Map<string, ReceitaComCusto>();
    receitas.forEach((r) => map.set(r.id, r));
    return map;
  }, [receitas]);

  // Saldo disponível por sabor: Total Produzido (não cancelado) - Total Vendido (em venda_itens)
  const stockByRecipe = useMemo(() => {
    const produced = new Map<string, number>();
    for (const p of producoes) {
      if (p.status === 'cancelado') continue;
      produced.set(
        p.receita_id,
        (produced.get(p.receita_id) ?? 0) + Number(p.quantidade_real)
      );
    }

    const sold = new Map<string, number>();
    for (const v of vendas) {
      for (const item of v.venda_itens ?? []) {
        sold.set(
          item.receita_id,
          (sold.get(item.receita_id) ?? 0) + Number(item.quantidade)
        );
      }
    }

    const map = new Map<
      string,
      { produzido: number; vendido: number; disponivel: number }
    >();
    for (const r of receitas) {
      const prod = produced.get(r.id) ?? 0;
      const vend = sold.get(r.id) ?? 0;
      map.set(r.id, {
        produzido: prod,
        vendido: vend,
        disponivel: prod - vend,
      });
    }
    return map;
  }, [receitas, producoes, vendas]);

  const flavorStockList = useMemo(() => {
    return receitas
      .map((r) => {
        const st = stockByRecipe.get(r.id) ?? {
          produzido: 0,
          vendido: 0,
          disponivel: 0,
        };
        return { receita: r, ...st };
      })
      .filter((item) => item.produzido > 0 || item.vendido > 0)
      .sort((a, b) => b.disponivel - a.disponivel);
  }, [receitas, stockByRecipe]);

  const cutoffDate = useMemo(() => {
    if (period === 'todos') return null;
    const now = new Date();
    if (period === 'hoje') {
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;
    }
    if (period === 'mes') {
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-01`;
    }
    const days = period === '7d' ? 7 : 30;
    const past = new Date(now);
    past.setDate(now.getDate() - days);
    return `${past.getFullYear()}-${String(past.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(past.getDate()).padStart(2, '0')}`;
  }, [period]);

  const filteredVendas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendas.filter((item) => {
      const matchPeriod = !cutoffDate || item.data_venda >= cutoffDate;
      const matchMonth =
        !monthFilter || item.data_venda.startsWith(monthFilter);
      const matchPayment =
        paymentFilter === 'todos' || item.forma_pagamento === paymentFilter;
      const flavorsText = (item.venda_itens ?? [])
        .map((it) => it.receitas?.nome ?? '')
        .join(' ')
        .toLowerCase();
      const matchSearch =
        !q ||
        flavorsText.includes(q) ||
        (item.cliente ?? '').toLowerCase().includes(q) ||
        (item.observacoes ?? '').toLowerCase().includes(q);
      return matchPeriod && matchMonth && matchPayment && matchSearch;
    });
  }, [vendas, search, cutoffDate, monthFilter, paymentFilter]);

  const summary = useMemo(() => {
    const count = filteredVendas.length;
    const totalVendido = filteredVendas.reduce(
      (sum, v) => sum + Number(v.valor_total),
      0
    );
    const unidadesVendidas = filteredVendas.reduce(
      (sum, v) => sum + Number(v.total_unidades),
      0
    );
    const lucroEstimado = filteredVendas.reduce(
      (sum, v) => sum + Number(v.lucro_estimado),
      0
    );
    const ticketMedio = count > 0 ? totalVendido / count : 0;
    const margemMedia =
      totalVendido > 0 ? (lucroEstimado / totalVendido) * 100 : 0;

    return {
      count,
      totalVendido,
      unidadesVendidas,
      ticketMedio,
      lucroEstimado,
      margemMedia,
    };
  }, [filteredVendas]);

  // Cálculos ao vivo do carrinho no modal
  const liveOrder = useMemo(() => {
    let subtotal = 0;
    let custoTotal = 0;
    let totalUnidades = 0;

    for (const row of form.itens) {
      const qtd = Math.max(0, parseNum(row.quantidade));
      const unit = Math.max(0, parseNum(row.valor_unitario));
      const cost = Math.max(0, parseNum(row.custo_unitario));
      subtotal += qtd * unit;
      custoTotal += qtd * cost;
      totalUnidades += qtd;
    }

    const desconto = Math.max(0, parseNum(form.desconto));
    const totalFinal = Math.max(0, subtotal - desconto);
    const lucro = totalFinal - custoTotal;
    const margem = totalFinal > 0 ? (lucro / totalFinal) * 100 : 0;

    return {
      subtotal,
      desconto,
      totalFinal,
      custoTotal,
      totalUnidades,
      lucro,
      margem,
    };
  }, [form.itens, form.desconto]);

  // Verifica se algum sabor no carrinho ultrapassa o saldo disponível produzido
  const stockWarnings = useMemo(() => {
    const requestedByRecipe = new Map<string, number>();
    for (const row of form.itens) {
      if (!row.receita_id) continue;
      const qtd = parseNum(row.quantidade);
      if (qtd <= 0) continue;
      requestedByRecipe.set(
        row.receita_id,
        (requestedByRecipe.get(row.receita_id) ?? 0) + qtd
      );
    }

    const prevByRecipe = new Map<string, number>();
    if (editing) {
      for (const oldItem of editing.venda_itens ?? []) {
        prevByRecipe.set(
          oldItem.receita_id,
          (prevByRecipe.get(oldItem.receita_id) ?? 0) + Number(oldItem.quantidade)
        );
      }
    }

    const warnings: { nome: string; disponivel: number; pedido: number }[] = [];
    for (const [receitaId, pedido] of requestedByRecipe.entries()) {
      const st = stockByRecipe.get(receitaId);
      if (!st || st.produzido <= 0) continue;
      const disponivelAjustado =
        st.disponivel + (prevByRecipe.get(receitaId) ?? 0);
      if (pedido > disponivelAjustado) {
        const nome = receitasMap.get(receitaId)?.nome ?? 'Sabor';
        warnings.push({ nome, disponivel: disponivelAjustado, pedido });
      }
    }
    return warnings;
  }, [form.itens, stockByRecipe, editing, receitasMap]);

  function makeDraftFromRecipe(receita?: ReceitaComCusto): VendaItemDraft {
    return {
      receita_id: receita?.id ?? '',
      valor_unitario: receita
        ? Number(receita.preco_sugerido_venda).toFixed(2)
        : '',
      quantidade: '1',
      custo_unitario: receita ? Number(receita.custo_unitario).toFixed(4) : '0',
    };
  }

  function openNewModal(preselectedReceitaId?: string) {
    setEditing(null);
    const target =
      (preselectedReceitaId ? receitasMap.get(preselectedReceitaId) : null) ??
      receitas[0];

    setForm({
      data_venda: getTodayISO(),
      forma_pagamento: 'Pix',
      cliente: '',
      observacoes: '',
      desconto: '0',
      itens: [makeDraftFromRecipe(target)],
    });
    setModalOpen(true);
  }

  function openEditModal(venda: Venda) {
    setEditing(venda);
    const existingItems = venda.venda_itens ?? [];
    setForm({
      data_venda: venda.data_venda,
      forma_pagamento: venda.forma_pagamento,
      cliente: venda.cliente ?? '',
      observacoes: venda.observacoes ?? '',
      desconto: String(venda.desconto ?? 0),
      itens:
        existingItems.length > 0
          ? existingItems.map((it) => ({
              receita_id: it.receita_id,
              valor_unitario: Number(it.valor_unitario).toFixed(2),
              quantidade: String(it.quantidade),
              custo_unitario: String(it.custo_unitario),
            }))
          : [makeDraftFromRecipe(receitas[0])],
    });
    setModalOpen(true);
  }

  function addItemRow() {
    if (receitas.length === 0) return;
    const usedIds = new Set(form.itens.map((i) => i.receita_id));
    const nextRecipe = receitas.find((r) => !usedIds.has(r.id)) ?? receitas[0];
    setForm((prev) => ({
      ...prev,
      itens: [...prev.itens, makeDraftFromRecipe(nextRecipe)],
    }));
  }

  function removeItemRow(index: number) {
    if (form.itens.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      itens: prev.itens.filter((_, i) => i !== index),
    }));
  }

  function handleItemRecipeChange(index: number, receitaId: string) {
    const receita = receitasMap.get(receitaId);
    setForm((prev) => {
      const next = [...prev.itens];
      next[index] = {
        ...next[index],
        receita_id: receitaId,
        valor_unitario: receita
          ? Number(receita.preco_sugerido_venda).toFixed(2)
          : next[index].valor_unitario,
        custo_unitario: receita
          ? Number(receita.custo_unitario).toFixed(4)
          : '0',
      };
      return { ...prev, itens: next };
    });
  }

  function updateItemField(
    index: number,
    field: 'valor_unitario' | 'quantidade',
    value: string
  ) {
    setForm((prev) => {
      const next = [...prev.itens];
      next[index] = { ...next[index], [field]: value };
      return { ...prev, itens: next };
    });
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (form.itens.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Adicione pelo menos um sabor ao pedido.',
      });
      return;
    }

    const validItems: {
      receita_id: string;
      quantidade: number;
      valor_unitario: number;
      custo_unitario: number;
      nome: string;
    }[] = [];

    for (let i = 0; i < form.itens.length; i++) {
      const row = form.itens[i];
      const qtd = parseNum(row.quantidade);
      const unit = parseNum(row.valor_unitario);
      const cost = Math.max(0, parseNum(row.custo_unitario));

      if (!row.receita_id) {
        setFeedback({
          type: 'error',
          message: `Selecione o sabor na linha ${i + 1}.`,
        });
        return;
      }
      if (qtd <= 0) {
        setFeedback({
          type: 'error',
          message: `A quantidade na linha ${i + 1} deve ser maior que zero.`,
        });
        return;
      }
      if (unit < 0) {
        setFeedback({
          type: 'error',
          message: `Informe um valor unitário válido na linha ${i + 1}.`,
        });
        return;
      }

      validItems.push({
        receita_id: row.receita_id,
        quantidade: qtd,
        valor_unitario: unit,
        custo_unitario: cost,
        nome: receitasMap.get(row.receita_id)?.nome ?? 'Produto',
      });
    }

    const subtotal =
      Math.round(
        validItems.reduce((s, it) => s + it.quantidade * it.valor_unitario, 0) *
          100
      ) / 100;
    const custoTotal =
      Math.round(
        validItems.reduce((s, it) => s + it.quantidade * it.custo_unitario, 0) *
          100
      ) / 100;
    const totalUnidades =
      Math.round(validItems.reduce((s, it) => s + it.quantidade, 0) * 100) /
      100;
    const desconto = Math.max(0, Math.round(parseNum(form.desconto) * 100) / 100);

    if (desconto > subtotal) {
      setFeedback({
        type: 'error',
        message: 'O desconto não pode ser maior que o subtotal dos itens.',
      });
      return;
    }

    const valorTotalFinal = Math.max(
      0,
      Math.round((subtotal - desconto) * 100) / 100
    );

    const clienteTrim = form.cliente.trim();
    const obsTrim = form.observacoes.trim();

    // Descrição resumida para o Financeiro: ex. "Venda: 3x Ninho com Nutella, 2x Morango"
    const resumoSabores = validItems
      .map((it) => `${formatNumber(it.quantidade)}x ${it.nome}`)
      .join(', ');
    const descricaoFinanceiro = `Venda: ${resumoSabores}${
      clienteTrim ? ` • ${clienteTrim}` : ''
    }${desconto > 0 ? ` (desc. ${formatCurrency(desconto)})` : ''}`;

    setSaving(true);
    try {
      const supabase = createClient();
      const vendaPayload = {
        data_venda: form.data_venda || getTodayISO(),
        subtotal,
        desconto,
        custo_total: custoTotal,
        total_unidades: totalUnidades,
        forma_pagamento: form.forma_pagamento,
        cliente: clienteTrim || null,
        observacoes: obsTrim || null,
      };

      if (editing) {
        const { error: updErr } = await supabase
          .from('vendas')
          .update(vendaPayload)
          .eq('id', editing.id);
        if (updErr) throw updErr;

        // Substitui os itens do pedido
        const { error: delItemsErr } = await supabase
          .from('venda_itens')
          .delete()
          .eq('venda_id', editing.id);
        if (delItemsErr) throw delItemsErr;

        const { error: insItemsErr } = await supabase
          .from('venda_itens')
          .insert(
            validItems.map((it) => ({
              venda_id: editing.id,
              receita_id: it.receita_id,
              quantidade: it.quantidade,
              valor_unitario: it.valor_unitario,
              custo_unitario: it.custo_unitario,
            }))
          );
        if (insItemsErr) throw insItemsErr;

        // Atualiza o lançamento correspondente no Financeiro
        if (valorTotalFinal > 0) {
          const { data: updatedFin, error: finUpdErr } = await supabase
            .from('financeiro')
            .update({
              data_lancamento: vendaPayload.data_venda,
              descricao: descricaoFinanceiro,
              valor: valorTotalFinal,
              forma_pagamento: vendaPayload.forma_pagamento,
              observacoes: vendaPayload.observacoes,
            })
            .eq('venda_id', editing.id)
            .select('id');
          if (finUpdErr) throw finUpdErr;

          // Se não existia lançamento financeiro (ex: valor anterior era 0), cria agora
          if (!updatedFin || updatedFin.length === 0) {
            const { error: finInsErr } = await supabase
              .from('financeiro')
              .insert({
                data_lancamento: vendaPayload.data_venda,
                tipo: 'receita',
                categoria: 'Venda',
                descricao: descricaoFinanceiro,
                valor: valorTotalFinal,
                status: 'pago',
                forma_pagamento: vendaPayload.forma_pagamento,
                venda_id: editing.id,
                observacoes: vendaPayload.observacoes,
              });
            if (finInsErr) throw finInsErr;
          }
        } else {
          await supabase.from('financeiro').delete().eq('venda_id', editing.id);
        }

        setFeedback({
          type: 'success',
          message: `Pedido atualizado (${formatCurrency(valorTotalFinal)}) e sincronizado com o Financeiro!`,
        });
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('vendas')
          .insert(vendaPayload)
          .select('id, valor_total')
          .single();
        if (insErr) throw insErr;

        const { error: itemsErr } = await supabase.from('venda_itens').insert(
          validItems.map((it) => ({
            venda_id: inserted.id,
            receita_id: it.receita_id,
            quantidade: it.quantidade,
            valor_unitario: it.valor_unitario,
            custo_unitario: it.custo_unitario,
          }))
        );
        if (itemsErr) throw itemsErr;

        if (Number(inserted.valor_total) > 0) {
          const { error: finErr } = await supabase.from('financeiro').insert({
            data_lancamento: vendaPayload.data_venda,
            tipo: 'receita',
            categoria: 'Venda',
            descricao: descricaoFinanceiro,
            valor: Number(inserted.valor_total),
            status: 'pago',
            forma_pagamento: vendaPayload.forma_pagamento,
            venda_id: inserted.id,
            observacoes: vendaPayload.observacoes,
          });
          if (finErr) throw finErr;
        }

        setFeedback({
          type: 'success',
          message: `Venda registrada (${formatCurrency(valorTotalFinal)}) com ${
            validItems.length
          } sabor(es) e lançada no Financeiro!`,
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar venda.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(venda: Venda) {
    const itensResumo = (venda.venda_itens ?? [])
      .map(
        (it) =>
          `${formatNumber(it.quantidade)}x ${it.receitas?.nome ?? 'Sabor'}`
      )
      .join(', ');

    const confirmed = window.confirm(
      `Deseja excluir este pedido (${
        itensResumo || 'Venda'
      } — ${formatCurrency(
        venda.valor_total
      )})? O lançamento financeiro e o saldo disponível dos sabores serão estornados automaticamente.`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      await supabase.from('financeiro').delete().eq('venda_id', venda.id);

      const { error } = await supabase
        .from('vendas')
        .delete()
        .eq('id', venda.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message:
          'Pedido excluído! O valor foi estornado do Financeiro e o saldo dos sabores foi devolvido.',
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir venda.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Vendas
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Registre pedidos com um ou vários sabores, aplique descontos e
            atualize o caixa e o saldo por sabor automaticamente.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openNewModal()}
          disabled={receitas.length === 0}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar Venda</span>
        </button>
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
            <strong>Antes de lançar uma venda:</strong> cadastre pelo menos uma
            receita para puxar automaticamente o preço sugerido e o custo.
          </p>
          <Link
            href="/receitas"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
          >
            Ir para Receitas
          </Link>
        </div>
      )}

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Total Vendido
            </span>
            <div className="p-2 rounded-xl bg-brand-soft text-brand">
              <CircleDollarSign className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatCurrency(summary.totalVendido)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            {summary.count} pedido(s) no período
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Unidades Vendidas
            </span>
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <PackageCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatNumber(summary.unidadesVendidas)} un
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Média de{' '}
            {summary.count > 0
              ? formatNumber(summary.unidadesVendidas / summary.count, 1)
              : '0'}{' '}
            un por pedido
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Ticket Médio
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <ReceiptText className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-3">
            {formatCurrency(summary.ticketMedio)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Preço médio/un:{' '}
            {formatCurrency(
              summary.unidadesVendidas > 0
                ? summary.totalVendido / summary.unidadesVendidas
                : 0
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Lucro Estimado
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <p
            className={`text-2xl font-extrabold mt-3 ${
              summary.lucroEstimado >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
          >
            {formatCurrency(summary.lucroEstimado)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Margem média: {formatPercent(summary.margemMedia)}
          </p>
        </div>
      </div>

      {/* Saldo Disponível por Sabor */}
      {!loading && flavorStockList.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs space-y-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#2b1b17] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand" />
              Saldo Disponível para Venda por Sabor
            </h2>
            <p className="text-xs text-[#8c766d]">
              Calculado automaticamente (Lotes Produzidos − Itens Vendidos).
              Clique em um sabor para iniciar um pedido com ele.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {flavorStockList.map(
              ({ receita, produzido, vendido, disponivel }) => {
                const isOut = disponivel <= 0;
                const isLow = disponivel > 0 && disponivel <= 5;
                return (
                  <button
                    key={receita.id}
                    type="button"
                    onClick={() => openNewModal(receita.id)}
                    className="text-left p-3 rounded-xl border border-[#efe5da] bg-[#fcfaf7] hover:bg-white hover:border-brand transition-all cursor-pointer group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[#2b1b17] group-hover:text-brand truncate">
                        {receita.nome}
                      </p>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                          isOut
                            ? 'bg-red-50 text-red-700'
                            : isLow
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {formatNumber(disponivel)} {receita.unidade_rendimento}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8c766d] mt-1">
                      Prod: {formatNumber(produzido)} • Vend:{' '}
                      {formatNumber(vendido)} •{' '}
                      <span className="font-semibold text-[#54413b]">
                        {formatCurrency(receita.preco_sugerido_venda)}
                      </span>
                    </p>
                  </button>
                );
              }
            )}
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por sabor, cliente ou obs..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand text-sm"
            />
          </div>

          <select
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as PeriodFilter);
              setMonthFilter('');
            }}
            className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-brand"
          >
            <option value="todos">Todo o período</option>
            <option value="hoje">Somente hoje</option>
            <option value="7d">Últimos 7 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="mes">Este mês</option>
          </select>

          <div className="flex items-center gap-2">
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                if (e.target.value) setPeriod('todos');
              }}
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
            />
            {monthFilter && (
              <button
                type="button"
                onClick={() => setMonthFilter('')}
                className="px-2.5 py-2.5 rounded-xl bg-[#f5eee6] hover:bg-[#ebe0d4] text-xs font-bold text-[#54413b] cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:border-brand"
          >
            <option value="todos">Todas as formas de pagamento</option>
            {FORMAS_PAGAMENTO.map((fp) => (
              <option key={fp} value={fp}>
                {fp}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Histórico de Pedidos */}
      {loading ? (
        <LoadingState message="Carregando histórico de vendas..." />
      ) : filteredVendas.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={
            vendas.length === 0
              ? 'Nenhuma venda registrada ainda'
              : 'Nenhuma venda encontrada com esses filtros'
          }
          description={
            vendas.length === 0
              ? 'Registre seu primeiro pedido com um ou mais sabores para atualizar o caixa, o lucro e o saldo disponível.'
              : 'Tente alterar o período, a forma de pagamento ou o termo de busca.'
          }
          actionLabel={
            vendas.length === 0 && receitas.length > 0
              ? 'Registrar Primeira Venda'
              : undefined
          }
          onAction={
            vendas.length === 0 && receitas.length > 0
              ? () => openNewModal()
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
                  <th className="py-3.5 px-4">Sabores do Pedido / Cliente</th>
                  <th className="py-3.5 px-4">Unidades</th>
                  <th className="py-3.5 px-4">Total Final</th>
                  <th className="py-3.5 px-4">Lucro Est.</th>
                  <th className="py-3.5 px-4">Pagamento</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filteredVendas.map((venda) => {
                  const itens = venda.venda_itens ?? [];
                  const margem =
                    Number(venda.valor_total) > 0
                      ? (Number(venda.lucro_estimado) /
                          Number(venda.valor_total)) *
                        100
                      : 0;
                  const temDesconto = Number(venda.desconto) > 0;

                  return (
                    <tr
                      key={venda.id}
                      className="hover:bg-[#fdfaf6] transition-colors align-top"
                    >
                      <td className="py-4 px-5 font-semibold text-[#54413b] whitespace-nowrap">
                        {formatDate(venda.data_venda)}
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {itens.length > 0 ? (
                            itens.map((it) => (
                              <span
                                key={it.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-soft text-[#2b1b17] border border-brand-border text-xs font-semibold"
                              >
                                <span className="font-extrabold text-brand">
                                  {formatNumber(it.quantidade)}x
                                </span>
                                <span>{it.receitas?.nome ?? 'Sabor'}</span>
                                <span className="text-[11px] text-[#8c766d]">
                                  ({formatCurrency(it.valor_unitario)})
                                </span>
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-[#8c766d]">
                              Pedido sem itens
                            </span>
                          )}
                        </div>
                        {(venda.cliente || venda.observacoes) && (
                          <p className="text-xs text-[#8c766d] mt-1.5">
                            {[venda.cliente, venda.observacoes]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#54413b] whitespace-nowrap">
                        {formatNumber(venda.total_unidades)} un
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <p className="font-extrabold text-[#2b1b17]">
                          {formatCurrency(venda.valor_total)}
                        </p>
                        {temDesconto && (
                          <p className="text-[11px] text-amber-700 font-semibold mt-0.5">
                            Sub {formatCurrency(venda.subtotal)} • Desc -
                            {formatCurrency(venda.desconto)}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <p
                          className={`font-extrabold ${
                            Number(venda.lucro_estimado) >= 0
                              ? 'text-emerald-600'
                              : 'text-red-600'
                          }`}
                        >
                          {formatCurrency(venda.lucro_estimado)}
                        </p>
                        <p className="text-[11px] text-[#8c766d]">
                          {formatPercent(margem)} margem
                        </p>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#f6f1eb] text-[#54413b] text-xs font-semibold">
                          {venda.forma_pagamento}
                        </span>
                      </td>
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(venda)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                            title="Editar pedido"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(venda)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Excluir pedido (estorna financeiro e saldo)"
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

      {/* Modal Carrinho / Pedido com Múltiplos Sabores */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Pedido de Venda' : 'Registrar Nova Venda'}
        subtitle="Adicione um ou vários sabores no mesmo pedido, aplique desconto se desejar e lance direto no caixa."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {/* Dados gerais do pedido */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Data da Venda *
              </label>
              <input
                type="date"
                required
                value={form.data_venda}
                onChange={(e) =>
                  setForm({ ...form, data_venda: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Pagamento *
              </label>
              <select
                value={form.forma_pagamento}
                onChange={(e) =>
                  setForm({
                    ...form,
                    forma_pagamento: e.target.value as FormaPagamentoVenda,
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              >
                {FORMAS_PAGAMENTO.map((fp) => (
                  <option key={fp} value={fp}>
                    {fp}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Cliente (opcional)
              </label>
              <input
                type="text"
                value={form.cliente}
                onChange={(e) => setForm({ ...form, cliente: e.target.value })}
                placeholder="Ex: Maria, iFood #42"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Observação
              </label>
              <input
                type="text"
                value={form.observacoes}
                onChange={(e) =>
                  setForm({ ...form, observacoes: e.target.value })
                }
                placeholder="Ex: Combo festa..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>
          </div>

          {/* Lista dinâmica de Sabores */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-extrabold text-[#2b1b17]">
                  Sabores do Pedido ({form.itens.length})
                </p>
                <p className="text-xs text-[#8c766d]">
                  Selecione cada sabor, ajuste o preço unitário se necessário e
                  informe a quantidade.
                </p>
              </div>
              <button
                type="button"
                onClick={addItemRow}
                disabled={receitas.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-soft hover:bg-brand-soft-hover text-brand border border-brand-border text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar sabor</span>
              </button>
            </div>

            {/* Cabeçalho das colunas (desktop) */}
            <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-3 text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
              <div className="col-span-5">Sabor / Receita</div>
              <div className="col-span-2">Valor Unit. (R$)</div>
              <div className="col-span-2">Qtd. (un)</div>
              <div className="col-span-2 text-right">Subtotal</div>
              <div className="col-span-1" />
            </div>

            <div className="space-y-2.5">
              {form.itens.map((row, index) => {
                const rowSubtotal =
                  Math.max(0, parseNum(row.valor_unitario)) *
                  Math.max(0, parseNum(row.quantidade));

                return (
                  <div
                    key={index}
                    className="grid grid-cols-12 gap-2 items-center p-3 rounded-xl bg-[#faf6f1] border border-[#efe5da]"
                  >
                    {/* Seletor de sabor */}
                    <div className="col-span-12 sm:col-span-5">
                      <label className="sm:hidden block text-[11px] font-bold text-[#8c766d] mb-1">
                        Sabor / Receita
                      </label>
                      <select
                        required
                        value={row.receita_id}
                        onChange={(e) =>
                          handleItemRecipeChange(index, e.target.value)
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
                      >
                        <option value="">Selecione um sabor...</option>
                        {receitas.map((r) => {
                          const st = stockByRecipe.get(r.id);
                          const saldoTxt =
                            st && st.produzido > 0
                              ? ` (Saldo: ${formatNumber(st.disponivel)})`
                              : '';
                          return (
                            <option key={r.id} value={r.id}>
                              {r.nome} — {formatCurrency(r.preco_sugerido_venda)}
                              {saldoTxt}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {/* Valor Unitário */}
                    <div className="col-span-5 sm:col-span-2">
                      <label className="sm:hidden block text-[11px] font-bold text-[#8c766d] mb-1">
                        Valor Unit. (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={row.valor_unitario}
                        onChange={(e) =>
                          updateItemField(
                            index,
                            'valor_unitario',
                            e.target.value
                          )
                        }
                        placeholder="0.00"
                        className="w-full px-2.5 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
                      />
                    </div>

                    {/* Quantidade */}
                    <div className="col-span-4 sm:col-span-2">
                      <label className="sm:hidden block text-[11px] font-bold text-[#8c766d] mb-1">
                        Qtd.
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        value={row.quantidade}
                        onChange={(e) =>
                          updateItemField(index, 'quantidade', e.target.value)
                        }
                        placeholder="1"
                        className="w-full px-2.5 py-2 rounded-lg border border-[#e2d6c8] bg-white text-sm text-[#2b1b17] focus:outline-none focus:border-brand"
                      />
                    </div>

                    {/* Subtotal da linha */}
                    <div className="col-span-2 sm:col-span-2 text-right">
                      <label className="sm:hidden block text-[11px] font-bold text-[#8c766d] mb-1">
                        Subtotal
                      </label>
                      <span className="text-sm font-extrabold text-[#2b1b17]">
                        {formatCurrency(rowSubtotal)}
                      </span>
                    </div>

                    {/* Botão remover */}
                    <div className="col-span-1 text-right">
                      {form.itens.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItemRow(index)}
                          className="p-1.5 rounded-lg text-[#8c766d] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Remover sabor"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Avisos de saldo por sabor */}
          {stockWarnings.length > 0 && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Atenção ao saldo disponível produzido:
                </p>
                {stockWarnings.map((w) => (
                  <p key={w.nome}>
                    • <strong>{w.nome}</strong>: pedido de{' '}
                    {formatNumber(w.pedido)} un (saldo disponível:{' '}
                    {formatNumber(w.disponivel)} un)
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Campo de Desconto */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#fcfaf7] border border-[#eae0d5]">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-brand-soft text-brand">
                <Tag className="w-4 h-4" />
              </div>
              <div>
                <label
                  htmlFor="venda-desconto"
                  className="block text-sm font-bold text-[#2b1b17]"
                >
                  Desconto no Pedido (R$)
                </label>
                <p className="text-xs text-[#8c766d]">
                  Opcional — abatido do total final e do lançamento no caixa.
                </p>
              </div>
            </div>
            <div className="w-full sm:w-40">
              <input
                id="venda-desconto"
                type="number"
                step="0.01"
                min="0"
                value={form.desconto}
                onChange={(e) => setForm({ ...form, desconto: e.target.value })}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold text-right"
              />
            </div>
          </div>

          {/* Resumo ao vivo da venda */}
          <div className="p-4 rounded-2xl brand-hero-gradient text-white grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <p className="text-[11px] text-white/80 font-semibold">
                Subtotal ({formatNumber(liveOrder.totalUnidades)} un)
              </p>
              <p className="text-base font-extrabold mt-0.5">
                {formatCurrency(liveOrder.subtotal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-white/80 font-semibold">
                Desconto Aplicado
              </p>
              <p className="text-base font-extrabold text-rose-200 mt-0.5">
                - {formatCurrency(liveOrder.desconto)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-amber-300 font-semibold">
                Total Final
              </p>
              <p className="text-lg font-extrabold text-amber-300 mt-0.5">
                {formatCurrency(liveOrder.totalFinal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-300 font-semibold">
                Lucro Est. ({formatPercent(liveOrder.margem)})
              </p>
              <p
                className={`text-base font-extrabold mt-0.5 ${
                  liveOrder.lucro >= 0 ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {formatCurrency(liveOrder.lucro)}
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
              className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving
                ? 'Salvando...'
                : editing
                ? 'Salvar Alterações'
                : 'Confirmar Venda'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ShoppingBag,
  Search,
  Trash2,
  CircleDollarSign,
  TrendingUp,
  TrendingDown,
  Store,
  PackageCheck,
  AlertTriangle,
  ArrowRight,
  Save,
  Sparkles,
  Send,
  Tag,
  Car,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  EstoqueComercioRow,
  FormaPagamentoVenda,
  LocalEstoque,
  Venda,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  getTodayISO,
} from '@/utils/format';
import {
  calculateShopSaleMetrics,
  validateSaleFromShop,
} from '@/utils/distribution';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

type PeriodFilter = 'todos' | 'mes' | '7d' | '30d';

const FORMAS_PAGAMENTO: FormaPagamentoVenda[] = [
  'Pix',
  'Dinheiro',
  'Cartão de Débito',
  'Cartão de Crédito',
  'iFood/Delivery',
];

interface ShopSaleFormState {
  data_venda: string;
  local_id: string;
  receita_id: string;
  quantidade_vendida: string;
  valor_unitario_venda: string;
  custo_transporte: string;
  forma_pagamento: FormaPagamentoVenda;
  observacoes: string;
  lancar_financeiro: boolean;
}

const emptyForm: ShopSaleFormState = {
  data_venda: '',
  local_id: '',
  receita_id: '',
  quantidade_vendida: '1',
  valor_unitario_venda: '',
  custo_transporte: '',
  forma_pagamento: 'Pix',
  observacoes: '',
  lancar_financeiro: true,
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function VendasPage() {
  const [vendas, setVendas] = useState<Venda[]>([]);
  const [locais, setLocais] = useState<LocalEstoque[]>([]);
  const [estoqueComercios, setEstoqueComercios] = useState<
    EstoqueComercioRow[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [formInitialized, setFormInitialized] = useState(false);

  const [form, setForm] = useState<ShopSaleFormState>(emptyForm);
  const [saving, setSaving] = useState(false);

  // Filtros do histórico
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<PeriodFilter>('todos');
  const [localFilter, setLocalFilter] = useState<string>('todos');

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchData() {
      try {
        const supabase = createClient();
        const [vendasRes, locaisRes, estComRes] = await Promise.all([
          supabase
            .from('vendas')
            .select(
              '*, locais_estoque(id, nome), receitas(id, nome, unidade_rendimento), venda_itens(*, receitas(id, nome, unidade_rendimento))'
            )
            .order('data_venda', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase
            .from('locais_estoque')
            .select('*')
            .eq('ativo', true)
            .order('nome', { ascending: true }),
          supabase
            .from('vw_estoque_comercios')
            .select('*')
            .order('estoque_comercio', { ascending: false })
            .order('nome_receita', { ascending: true }),
        ]);

        if (vendasRes.error) throw vendasRes.error;
        if (locaisRes.error) throw locaisRes.error;
        if (estComRes.error) throw estComRes.error;

        if (!cancelled) {
          const loadedVendas = (vendasRes.data as Venda[]) ?? [];
          const loadedLocais = (locaisRes.data as LocalEstoque[]) ?? [];
          const loadedEstCom = (estComRes.data as EstoqueComercioRow[]) ?? [];

          setVendas(loadedVendas);
          setLocais(loadedLocais);
          setEstoqueComercios(loadedEstCom);

          if (!formInitialized) {
            const firstWithStock = loadedEstCom.find(
              (c) => Number(c.estoque_comercio) > 0
            );
            const defaultLocalId =
              firstWithStock?.local_id ?? loadedLocais[0]?.id ?? '';
            const defaultReceitaId = firstWithStock?.receita_id ?? '';
            const defaultPrice = firstWithStock
              ? firstWithStock.preco_venda_real !== null &&
                Number(firstWithStock.preco_venda_real) > 0
                ? Number(firstWithStock.preco_venda_real)
                : Number(firstWithStock.preco_sugerido_venda ?? 0)
              : 0;

            setForm({
              data_venda: getTodayISO(),
              local_id: defaultLocalId,
              receita_id: defaultReceitaId,
              quantidade_vendida: '1',
              valor_unitario_venda:
                defaultPrice > 0 ? defaultPrice.toFixed(2) : '',
              custo_transporte: '',
              forma_pagamento: 'Pix',
              observacoes: '',
              lancar_financeiro: true,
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
                ? `Erro ao carregar vendas: ${err.message}`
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
  }, [refreshKey, formInitialized]);

  // Total em estoque por comércio (para mostrar no dropdown de comércios)
  const unitsByLocal = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of estoqueComercios) {
      map.set(
        row.local_id,
        (map.get(row.local_id) ?? 0) + Math.max(0, Number(row.estoque_comercio))
      );
    }
    return map;
  }, [estoqueComercios]);

  // Sabores presentes no comércio selecionado
  const flavorsInSelectedShop = useMemo(() => {
    if (!form.local_id) return [];
    return estoqueComercios
      .filter((row) => row.local_id === form.local_id)
      .sort((a, b) => Number(b.estoque_comercio) - Number(a.estoque_comercio));
  }, [estoqueComercios, form.local_id]);

  const selectedShopFlavor = useMemo(
    () =>
      flavorsInSelectedShop.find((r) => r.receita_id === form.receita_id) ??
      null,
    [flavorsInSelectedShop, form.receita_id]
  );

  const selectedLocal = useMemo(
    () => locais.find((l) => l.id === form.local_id) ?? null,
    [locais, form.local_id]
  );

  const estoqueDisponivelLocal = selectedShopFlavor
    ? Number(selectedShopFlavor.estoque_comercio)
    : 0;
  const custoUnitarioLote = selectedShopFlavor
    ? Number(selectedShopFlavor.custo_unitario_real)
    : 0;
  const precoPadraoReceita = selectedShopFlavor
    ? selectedShopFlavor.preco_venda_real !== null &&
      Number(selectedShopFlavor.preco_venda_real) > 0
      ? Number(selectedShopFlavor.preco_venda_real)
      : Number(selectedShopFlavor.preco_sugerido_venda ?? 0)
    : 0;

  const qtdNum = parseNum(form.quantidade_vendida);
  const valorUnitarioNum = parseNum(form.valor_unitario_venda);
  const custoTransporteNum = Math.max(0, parseNum(form.custo_transporte));

  const saleValidation = useMemo(() => {
    if (!selectedShopFlavor || form.quantidade_vendida === '') {
      return { valid: true };
    }
    return validateSaleFromShop(qtdNum, estoqueDisponivelLocal);
  }, [
    selectedShopFlavor,
    form.quantidade_vendida,
    qtdNum,
    estoqueDisponivelLocal,
  ]);

  const saleMetrics = useMemo(
    () =>
      calculateShopSaleMetrics({
        quantidadeVendida: qtdNum,
        valorUnitarioVenda: valorUnitarioNum,
        custoUnitarioLote,
        estoqueAtualComercio: estoqueDisponivelLocal,
        custoTransporte: custoTransporteNum,
      }),
    [
      qtdNum,
      valorUnitarioNum,
      custoUnitarioLote,
      estoqueDisponivelLocal,
      custoTransporteNum,
    ]
  );

  const precoDiffFromStandard =
    precoPadraoReceita > 0 && form.valor_unitario_venda.trim() !== ''
      ? valorUnitarioNum - precoPadraoReceita
      : 0;

  function handleSelectLocal(localId: string) {
    const itemsAtShop = estoqueComercios
      .filter((r) => r.local_id === localId)
      .sort((a, b) => Number(b.estoque_comercio) - Number(a.estoque_comercio));
    const best =
      itemsAtShop.find((i) => Number(i.estoque_comercio) > 0) ?? itemsAtShop[0];
    const defaultPrice = best
      ? best.preco_venda_real !== null && Number(best.preco_venda_real) > 0
        ? Number(best.preco_venda_real)
        : Number(best.preco_sugerido_venda ?? 0)
      : 0;

    setForm((prev) => ({
      ...prev,
      local_id: localId,
      receita_id: best?.receita_id ?? '',
      quantidade_vendida: '1',
      valor_unitario_venda: defaultPrice > 0 ? defaultPrice.toFixed(2) : '',
    }));
  }

  function handleSelectFlavor(receitaId: string) {
    const match = flavorsInSelectedShop.find((r) => r.receita_id === receitaId);
    const defaultPrice = match
      ? match.preco_venda_real !== null && Number(match.preco_venda_real) > 0
        ? Number(match.preco_venda_real)
        : Number(match.preco_sugerido_venda ?? 0)
      : 0;

    setForm((prev) => ({
      ...prev,
      receita_id: receitaId,
      valor_unitario_venda: defaultPrice > 0 ? defaultPrice.toFixed(2) : '',
    }));
  }

  async function handleSaveSale(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!form.local_id || !selectedLocal) {
      setFeedback({
        type: 'error',
        message: 'Selecione o comércio onde a venda foi realizada.',
      });
      return;
    }
    if (!form.receita_id || !selectedShopFlavor) {
      setFeedback({
        type: 'error',
        message: 'Selecione o sabor vendido.',
      });
      return;
    }

    const check = validateSaleFromShop(qtdNum, estoqueDisponivelLocal);
    if (!check.valid) {
      setFeedback({
        type: 'error',
        message: check.error ?? 'Quantidade indisponível neste comércio.',
      });
      return;
    }
    if (valorUnitarioNum < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um valor unitário válido.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const dataVenda = form.data_venda || getTodayISO();

      const payload = {
        data_venda: dataVenda,
        local_id: form.local_id,
        receita_id: form.receita_id,
        quantidade_vendida: Math.round(qtdNum * 100) / 100,
        valor_unitario_venda: Math.round(valorUnitarioNum * 100) / 100,
        custo_unitario_snapshot: Math.round(custoUnitarioLote * 10000) / 10000,
        subtotal: saleMetrics.valorTotal,
        desconto: 0,
        custo_total: saleMetrics.custoTotal,
        custo_transporte: saleMetrics.custoTransporte,
        total_unidades: Math.round(qtdNum * 100) / 100,
        forma_pagamento: form.forma_pagamento,
        cliente: selectedLocal.nome,
        observacoes: form.observacoes.trim() || null,
      };

      const { data: inserted, error } = await supabase
        .from('vendas')
        .insert(payload)
        .select('id, valor_total, lucro_estimado')
        .single();
      if (error) throw error;

      // Sincroniza opcionalmente com o Fluxo Financeiro
      if (form.lancar_financeiro && inserted && Number(inserted.valor_total) > 0) {
        const { error: finErr } = await supabase.from('financeiro').insert({
          data_lancamento: dataVenda,
          tipo: 'receita',
          categoria: 'Venda em Comércio',
          descricao: `Venda ${selectedLocal.nome}: ${formatNumber(qtdNum)} un ${
            selectedShopFlavor.nome_receita
          } (${form.forma_pagamento})`,
          valor: Number(inserted.valor_total),
          status: 'pago',
          venda_id: inserted.id,
          observacoes: form.observacoes.trim() || null,
        });
        if (finErr) throw finErr;
      }

      // Registra automaticamente a saída de transporte variável na aba Financeiro
      if (inserted && saleMetrics.custoTransporte > 0) {
        const { error: transpFinErr } = await supabase.from('financeiro').insert({
          data_lancamento: dataVenda,
          tipo: 'despesa',
          categoria: 'Transporte / Logística',
          descricao: `Transporte / Entrega — Venda ${selectedLocal.nome} (${selectedShopFlavor.nome_receita})`,
          valor: saleMetrics.custoTransporte,
          status: 'pago',
          forma_pagamento: form.forma_pagamento,
          venda_id: inserted.id,
          observacoes:
            form.observacoes.trim() ||
            'Custo variável de entrega/transporte lançado na venda',
        });
        if (transpFinErr) throw transpFinErr;
      }

      const transpNotice =
        saleMetrics.custoTransporte > 0
          ? ` Transporte (${formatCurrency(
              saleMetrics.custoTransporte
            )}) abatido do lucro e lançado como despesa no Financeiro.`
          : '';

      setFeedback({
        type: 'success',
        message: `Venda registrada em "${selectedLocal.nome}"! ${formatNumber(
          qtdNum
        )} un de ${selectedShopFlavor.nome_receita} por ${formatCurrency(
          saleMetrics.valorTotal
        )} — Lucro líquido real: ${formatCurrency(
          saleMetrics.lucroReal
        )} (${formatPercent(
          saleMetrics.margemRealPct
        )}).${transpNotice} Estoque do comércio atualizado!`,
      });

      setForm((prev) => ({
        ...prev,
        quantidade_vendida: '1',
        custo_transporte: '',
        observacoes: '',
      }));
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao registrar venda.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSale(v: Venda) {
    const confirmed = window.confirm(
      `Deseja excluir esta venda de ${formatCurrency(v.valor_total)}? Se ela estiver vinculada a um comércio, as unidades voltarão ao estoque do local.`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      await supabase.from('financeiro').delete().eq('venda_id', v.id);
      const { error } = await supabase.from('vendas').delete().eq('id', v.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: 'Venda excluída e estoque/financeiro estornados.',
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

  // Filtros do histórico
  const cutoffDate = useMemo(() => {
    if (period === 'todos') return null;
    const now = new Date();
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
    return vendas.filter((v) => {
      if (cutoffDate && v.data_venda < cutoffDate) return false;
      if (localFilter !== 'todos') {
        if (localFilter === 'direto' && v.local_id) return false;
        if (localFilter !== 'direto' && v.local_id !== localFilter) return false;
      }
      if (!q) return true;
      const saborNome =
        v.receitas?.nome ??
        (v.venda_itens ?? [])
          .map((i) => i.receitas?.nome ?? '')
          .join(' ');
      return (
        (v.locais_estoque?.nome ?? v.cliente ?? '').toLowerCase().includes(q) ||
        saborNome.toLowerCase().includes(q) ||
        (v.observacoes ?? '').toLowerCase().includes(q)
      );
    });
  }, [vendas, cutoffDate, localFilter, search]);

  const historyTotals = useMemo(() => {
    return filteredVendas.reduce(
      (acc, v) => ({
        unidades: acc.unidades + Number(v.quantidade_vendida ?? v.total_unidades ?? 0),
        faturamento: acc.faturamento + Number(v.valor_total ?? 0),
        custo: acc.custo + Number(v.custo_total ?? 0),
        lucro:
          acc.lucro +
          (v.lucro_liquido !== undefined && v.lucro_liquido !== null
            ? Number(v.lucro_liquido)
            : Number(v.lucro_estimado ?? 0) - Number(v.custo_transporte ?? 0)),
      }),
      { unidades: 0, faturamento: 0, custo: 0, lucro: 0 }
    );
  }, [filteredVendas]);

  const lucroPositivo = saleMetrics.lucroReal >= 0;

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Registrar Venda
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Registre vendas direto do estoque de cada comércio, edite o preço
            para descontos/acordos e veja o lucro real na hora.
          </p>
        </div>

        <Link
          href="/comercios"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-colors self-start sm:self-auto"
        >
          <Send className="w-4 h-4 text-brand" />
          <span>Enviar mais para Comércios</span>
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
        <LoadingState message="Carregando estoques nos comércios e histórico..." />
      ) : (
        <>
          {/* =============================================================== */}
          {/* ÁREA PRINCIPAL: FORMULÁRIO (ESQ) + LUCRO REAL EM TEMPO REAL     */}
          {/* =============================================================== */}
          {locais.length === 0 || estoqueComercios.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#eae0d5] p-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
                <Store className="w-7 h-7" />
              </div>
              <div className="max-w-md mx-auto">
                <h2 className="text-lg font-extrabold text-[#2b1b17]">
                  {locais.length === 0
                    ? 'Cadastre um comércio parceiro primeiro'
                    : 'Envie dindins para um comércio antes de vender'}
                </h2>
                <p className="text-sm text-[#6e5a53] mt-1">
                  {locais.length === 0
                    ? 'Na esteira Produção → Casa → Comércio → Vendas, cadastre seus pontos parceiros e transfira unidades do Meu Freezer.'
                    : 'Você já tem comércios cadastrados, mas ainda não transferiu dindins do Meu Freezer para eles.'}
                </p>
              </div>
              <Link
                href="/comercios"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md"
              >
                <Send className="w-4 h-4" />
                <span>Ir para Comércios &amp; Envios</span>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* ESQUERDA (6/12): Formulário de Venda */}
              <form
                onSubmit={handleSaveSale}
                className="xl:col-span-6 bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5"
              >
                <div className="flex items-center gap-3 pb-4 border-b border-[#f3ebe2]">
                  <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-[#2b1b17]">
                      Nova Venda no Comércio
                    </h2>
                    <p className="text-xs text-[#8c766d]">
                      Selecione o local e o sabor — a baixa do estoque do
                      comércio é automática.
                    </p>
                  </div>
                </div>

                {/* 1. Comércio Parceiro */}
                <div>
                  <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                    Comércio Parceiro *
                  </label>
                  <select
                    required
                    value={form.local_id}
                    onChange={(e) => handleSelectLocal(e.target.value)}
                    className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-bold text-[#2b1b17]"
                  >
                    <option value="">Selecione o comércio...</option>
                    {locais.map((l) => {
                      const units = unitsByLocal.get(l.id) ?? 0;
                      return (
                        <option key={l.id} value={l.id}>
                          {l.nome} — {formatNumber(units)} un no freezer
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* 2. Sabor no Comércio (Dropdown limpo apenas com o nome) */}
                <div className="space-y-2.5">
                  <label className="block text-sm font-bold text-[#2b1b17]">
                    Sabor Vendido *
                  </label>
                  <select
                    required
                    value={form.receita_id}
                    onChange={(e) => handleSelectFlavor(e.target.value)}
                    className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-bold text-[#2b1b17]"
                  >
                    <option value="">
                      {flavorsInSelectedShop.length === 0
                        ? 'Nenhum sabor enviado para este comércio'
                        : 'Selecione o sabor...'}
                    </option>
                    {flavorsInSelectedShop.map((row) => (
                      <option key={row.receita_id} value={row.receita_id}>
                        {row.nome_receita}
                      </option>
                    ))}
                  </select>

                  {/* Card destacado de Preço de Venda + Saldo no Local */}
                  {selectedShopFlavor && (
                    <div className="p-3.5 rounded-xl bg-emerald-50/75 border border-emerald-200 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="font-extrabold text-[#2b1b17]">
                          Preço de Venda:{' '}
                          <span className="text-emerald-700">
                            {formatCurrency(precoPadraoReceita)}
                          </span>
                        </span>
                        <span className="text-[#c5b9ac] hidden sm:inline">|</span>
                        <span className="font-extrabold text-[#2b1b17]">
                          Saldo no Local:{' '}
                          <span
                            className={
                              estoqueDisponivelLocal > 0
                                ? 'text-emerald-700'
                                : 'text-red-600'
                            }
                          >
                            {formatNumber(estoqueDisponivelLocal)}{' '}
                            {selectedShopFlavor.unidade_rendimento}
                          </span>
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-[#6e5a53]">
                        Custo Real do Lote:{' '}
                        <strong className="text-brand">
                          {formatCurrency(custoUnitarioLote)}/un
                        </strong>
                      </p>
                    </div>
                  )}
                </div>

                {/* 3. Quantidade + Valor Unitário Editável */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                      Quantidade Vendida *
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      max={Math.max(1, Math.floor(estoqueDisponivelLocal))}
                      required
                      value={form.quantidade_vendida}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          quantidade_vendida: e.target.value,
                        })
                      }
                      placeholder="Ex: 5"
                      className="w-full px-4 py-3 rounded-xl border-2 border-brand/40 bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-lg font-extrabold text-[#2b1b17]"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                      Valor Unitário (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={form.valor_unitario_venda}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          valor_unitario_venda: e.target.value,
                        })
                      }
                      placeholder={precoPadraoReceita.toFixed(2)}
                      className="w-full px-4 py-3 rounded-xl border-2 border-emerald-400/60 bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-emerald-600 text-lg font-extrabold text-emerald-800"
                    />
                    <p className="text-[10px] text-[#8c766d] mt-1">
                      Editável para descontos, promoções ou acordo de atacado
                    </p>
                  </div>
                </div>

                {/* Alerta de preço alterado (desconto/acordo) */}
                {Math.abs(precoDiffFromStandard) >= 0.01 && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs font-bold text-amber-900">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-amber-600" />
                      {precoDiffFromStandard < 0
                        ? `Desconto / acordo aplicado: −${formatCurrency(
                            Math.abs(precoDiffFromStandard)
                          )}/un sobre o preço padrão`
                        : `Preço acima do padrão: +${formatCurrency(
                            precoDiffFromStandard
                          )}/un`}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          valor_unitario_venda: precoPadraoReceita.toFixed(2),
                        }))
                      }
                      className="underline text-amber-800 cursor-pointer shrink-0"
                    >
                      Restaurar
                    </button>
                  </div>
                )}

                {!saleValidation.valid && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-xs font-bold text-red-800">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 animate-pulse" />
                    <span>{saleValidation.error}</span>
                  </div>
                )}

                {/* 4. Data + Forma de Pagamento */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                      Data da Venda *
                    </label>
                    <input
                      type="date"
                      required
                      value={form.data_venda}
                      onChange={(e) =>
                        setForm({ ...form, data_venda: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
                      Forma de Pagamento
                    </label>
                    <select
                      value={form.forma_pagamento}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          forma_pagamento: e.target
                            .value as FormaPagamentoVenda,
                        })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
                    >
                      {FORMAS_PAGAMENTO.map((fp) => (
                        <option key={fp} value={fp}>
                          {fp}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 4.5 Custo de Entrega/Transporte Variável (Opcional) */}
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2">
                  <label
                    htmlFor="custo-transporte-venda"
                    className="flex items-center gap-1.5 text-xs font-extrabold text-sky-950"
                  >
                    <Car className="w-4 h-4 text-sky-600" />
                    Custo de Entrega/Transporte (R$) — Opcional
                  </label>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div className="relative sm:w-44 shrink-0">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-sky-700">
                        R$
                      </span>
                      <input
                        id="custo-transporte-venda"
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.custo_transporte}
                        onChange={(e) =>
                          setForm({ ...form, custo_transporte: e.target.value })
                        }
                        placeholder="0,00"
                        className="w-full pl-9 pr-3 py-2 rounded-xl border-2 border-sky-300 bg-white focus:outline-none focus:border-sky-500 text-sm font-extrabold text-sky-950"
                      />
                    </div>
                    <p className="text-[11px] text-sky-900/80">
                      Uber, combustível, Zona Azul ou estacionamento. Abate do{' '}
                      <strong>Lucro Líquido Real</strong> e lança despesa
                      automaticamente no Financeiro.
                    </p>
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
                    placeholder="Ex: Acerto semanal, promoção fim de semana..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
                  />
                </div>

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
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <span>
                    Lançar automaticamente como Receita no fluxo Financeiro
                  </span>
                </label>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={
                      saving ||
                      !saleValidation.valid ||
                      !selectedShopFlavor ||
                      estoqueDisponivelLocal <= 0
                    }
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {saving ? 'Registrando Venda...' : 'Confirmar Venda'}
                    </span>
                  </button>
                </div>
              </form>

              {/* DIREITA (6/12): PAINEL DINÂMICO DE LUCRO REAL */}
              <aside className="xl:col-span-6 bg-white rounded-2xl border border-[#eae0d5] shadow-sm overflow-hidden xl:sticky xl:top-6">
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
                      Lucro Real da Venda •{' '}
                      {selectedLocal?.nome ?? 'Selecione o comércio'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-black/10 text-xs font-extrabold text-[#2b1b17]">
                      {formatNumber(qtdNum)} un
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
                        Lucro Real desta Venda
                      </p>
                      <p
                        className={`text-4xl font-extrabold mt-1 ${
                          lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatCurrency(saleMetrics.lucroReal)}
                      </p>
                      {saleMetrics.custoTransporte > 0 && (
                        <p className="text-xs font-bold text-[#54413b] mt-2 bg-white/80 px-2.5 py-1.5 rounded-lg border border-black/10">
                          Lucro Bruto:{' '}
                          <strong>{formatCurrency(saleMetrics.lucroBruto)}</strong>{' '}
                          − Transporte:{' '}
                          <strong className="text-sky-700">
                            {formatCurrency(saleMetrics.custoTransporte)}
                          </strong>{' '}
                          ={' '}
                          <strong
                            className={
                              lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                            }
                          >
                            Lucro Líquido Real:{' '}
                            {formatCurrency(saleMetrics.lucroReal)}
                          </strong>
                        </p>
                      )}
                    </div>

                    <div className="text-right">
                      <p
                        className={`text-xs font-extrabold uppercase tracking-wider ${
                          lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        Margem Real
                      </p>
                      <p
                        className={`text-3xl font-extrabold mt-1 ${
                          lucroPositivo ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatPercent(saleMetrics.margemRealPct)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 3 Indicadores Chave */}
                <div className="grid grid-cols-3 divide-x divide-[#f0e7dd] border-b border-[#f0e7dd] bg-[#fcfaf7]">
                  <div className="p-4">
                    <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                      Valor Total
                    </p>
                    <p className="text-lg font-extrabold text-[#2b1b17] mt-1">
                      {formatCurrency(saleMetrics.valorTotal)}
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                      Custo do Lote
                    </p>
                    <p className="text-lg font-extrabold text-amber-700 mt-1">
                      {formatCurrency(saleMetrics.custoTotal)}
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-[11px] font-bold uppercase text-[#8c766d]">
                      Restará Lá
                    </p>
                    <p className="text-lg font-extrabold text-sky-700 mt-1">
                      {formatNumber(Math.max(0, saleMetrics.estoqueAposVenda))}{' '}
                      un
                    </p>
                  </div>
                </div>

                {/* Memória da Venda */}
                <div className="p-5 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                    <span className="text-[#54413b] font-medium">
                      Valor da venda ({formatNumber(qtdNum)} ×{' '}
                      {formatCurrency(valorUnitarioNum)})
                    </span>
                    <span className="font-extrabold text-[#2b1b17]">
                      {formatCurrency(saleMetrics.valorTotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                    <span className="text-[#54413b] font-medium">
                      (-) Custo real do lote ({formatNumber(qtdNum)} ×{' '}
                      {formatCurrency(custoUnitarioLote)})
                    </span>
                    <span className="font-extrabold text-amber-700">
                      −{formatCurrency(saleMetrics.custoTotal)}
                    </span>
                  </div>

                  {saleMetrics.custoTransporte > 0 && (
                    <div className="flex items-center justify-between py-2 border-b border-[#f4ece3]">
                      <span className="text-sky-900 font-semibold flex items-center gap-1.5">
                        <Car className="w-3.5 h-3.5 text-sky-600" />
                        (-) Custo de Entrega/Transporte
                      </span>
                      <span className="font-extrabold text-sky-700">
                        −{formatCurrency(saleMetrics.custoTransporte)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between py-2">
                    <span className="text-[#54413b] font-medium">
                      Estoque no comércio após venda
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-extrabold text-sky-800">
                      <span>{formatNumber(estoqueDisponivelLocal)} un</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>
                        {formatNumber(
                          Math.max(0, saleMetrics.estoqueAposVenda)
                        )}{' '}
                        un
                      </span>
                    </span>
                  </div>
                </div>
              </aside>
            </div>
          )}

          {/* =============================================================== */}
          {/* RESUMO + HISTÓRICO DE VENDAS                                    */}
          {/* =============================================================== */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-2">
            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
                  Unidades Vendidas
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
                  Faturamento Bruto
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
                  Custo Real Vendido
                </span>
                <Store className="w-5 h-5 text-amber-600" />
              </div>
              <p className="text-2xl font-extrabold text-[#2b1b17] mt-2">
                {formatCurrency(historyTotals.custo)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-[#eae0d5] p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
                  Lucro Líquido Real
                </span>
                <TrendingUp className="w-5 h-5 text-emerald-600" />
              </div>
              <p
                className={`text-2xl font-extrabold mt-2 ${
                  historyTotals.lucro >= 0
                    ? 'text-emerald-600'
                    : 'text-red-600'
                }`}
              >
                {formatCurrency(historyTotals.lucro)}
              </p>
            </div>
          </div>

          {/* Filtros do histórico */}
          <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por comércio, sabor ou observação..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17]"
              >
                <option value="todos">Todos os locais</option>
                {locais.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
                <option value="direto">Vendas diretas anteriores</option>
              </select>

              <div className="inline-flex p-1 rounded-xl bg-[#faf6f1] border border-[#e5d9cc]">
                {(
                  [
                    { id: 'mes', label: 'Mês' },
                    { id: '7d', label: '7d' },
                    { id: '30d', label: '30d' },
                    { id: 'todos', label: 'Tudo' },
                  ] as { id: PeriodFilter; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      period === opt.id
                        ? 'bg-brand text-white'
                        : 'text-[#6e5a53] hover:text-[#2b1b17]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Tabela de Vendas */}
          {filteredVendas.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="Nenhuma venda registrada neste filtro"
              description="Selecione um comércio e um sabor acima para registrar sua primeira venda e acompanhar o lucro real."
            />
          ) : (
            <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                      <th className="py-3.5 px-5">Data</th>
                      <th className="py-3.5 px-4">Comércio / Cliente</th>
                      <th className="py-3.5 px-4">Sabor(es)</th>
                      <th className="py-3.5 px-4">Qtd.</th>
                      <th className="py-3.5 px-4">Valor Total</th>
                      <th className="py-3.5 px-4">Lucro Real</th>
                      <th className="py-3.5 px-5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f4ece3]">
                    {filteredVendas.map((v) => {
                      const localNome =
                        v.locais_estoque?.nome ?? v.cliente ?? 'Venda Direta';
                      const saborLabel =
                        v.receitas?.nome ??
                        (v.venda_itens && v.venda_itens.length > 0
                          ? v.venda_itens
                              .map(
                                (it) =>
                                  `${formatNumber(it.quantidade)}x ${
                                    it.receitas?.nome ?? 'Sabor'
                                  }`
                              )
                              .join(', ')
                          : 'Pedido');
                      const qtd = Number(
                        v.quantidade_vendida ?? v.total_unidades ?? 0
                      );
                      const transpVenda = Number(v.custo_transporte ?? 0);
                      const lucroLiquidoVenda =
                        v.lucro_liquido !== undefined && v.lucro_liquido !== null
                          ? Number(v.lucro_liquido)
                          : Number(v.lucro_estimado ?? 0) - transpVenda;
                      const margem =
                        Number(v.valor_total) > 0
                          ? (lucroLiquidoVenda / Number(v.valor_total)) * 100
                          : 0;

                      return (
                        <tr key={v.id} className="hover:bg-[#fdfaf6]">
                          <td className="py-4 px-5 whitespace-nowrap">
                            <p className="font-bold text-[#2b1b17]">
                              {formatDate(v.data_venda)}
                            </p>
                            <p className="text-[11px] text-[#8c766d]">
                              {v.forma_pagamento}
                            </p>
                          </td>
                          <td className="py-4 px-4">
                            <p className="font-bold text-[#2b1b17]">
                              {localNome}
                            </p>
                            {v.observacoes && (
                              <p className="text-xs text-[#8c766d]">
                                {v.observacoes}
                              </p>
                            )}
                          </td>
                          <td className="py-4 px-4 font-medium text-[#54413b]">
                            {saborLabel}
                          </td>
                          <td className="py-4 px-4 font-bold text-[#2b1b17] whitespace-nowrap">
                            {formatNumber(qtd)} un
                            {v.valor_unitario_venda !== null &&
                              v.valor_unitario_venda !== undefined && (
                                <span className="block text-[11px] font-normal text-[#8c766d]">
                                  {formatCurrency(v.valor_unitario_venda)}/un
                                </span>
                              )}
                          </td>
                          <td className="py-4 px-4 font-extrabold text-[#2b1b17] whitespace-nowrap">
                            {formatCurrency(v.valor_total)}
                          </td>
                          <td className="py-4 px-4 whitespace-nowrap">
                            <p
                              className={`font-extrabold ${
                                lucroLiquidoVenda >= 0
                                  ? 'text-emerald-600'
                                  : 'text-red-600'
                              }`}
                            >
                              {formatCurrency(lucroLiquidoVenda)}
                            </p>
                            <p className="text-[11px] text-[#8c766d]">
                              {formatPercent(margem)} margem
                            </p>
                            {transpVenda > 0 && (
                              <p className="text-[10px] font-bold text-sky-700 mt-0.5">
                                Transp.: −{formatCurrency(transpVenda)}
                              </p>
                            )}
                          </td>
                          <td className="py-4 px-5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleDeleteSale(v)}
                              className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Excluir venda"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

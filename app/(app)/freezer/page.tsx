'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Snowflake,
  Search,
  Send,
  Factory,
  Store,
  PackageCheck,
  CircleDollarSign,
  ArrowRight,
  AlertTriangle,
  Plus,
  Sparkles,
  FlaskConical,
  IceCream,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { EstoqueCasaRow, LocalEstoque } from '@/types/database';
import {
  formatCurrency,
  formatNumber,
  formatUnitCost,
  getTodayISO,
} from '@/utils/format';
import {
  sumHomeUnits,
  validateTransferFromHome,
} from '@/utils/distribution';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

interface QuickTransferForm {
  receita_id: string;
  local_id: string;
  data: string;
  quantidade_enviada: string;
  observacoes: string;
}

const emptyTransfer: QuickTransferForm = {
  receita_id: '',
  local_id: '',
  data: '',
  quantidade_enviada: '',
  observacoes: '',
};

export default function MeuFreezerPage() {
  const router = useRouter();
  const [estoqueCasa, setEstoqueCasa] = useState<EstoqueCasaRow[]>([]);
  const [locais, setLocais] = useState<LocalEstoque[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const [search, setSearch] = useState('');
  const [tabTipo, setTabTipo] = useState<'produto_final' | 'sub_receita'>(
    'produto_final'
  );
  const [onlyInStock, setOnlyInStock] = useState(false);

  // Modal de envio rápido direto do Meu Freezer
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] =
    useState<QuickTransferForm>(emptyTransfer);
  const [savingTransfer, setSavingTransfer] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchData() {
      try {
        const supabase = createClient();
        const [casaRes, locaisRes] = await Promise.all([
          supabase
            .from('vw_estoque_casa')
            .select('*')
            .order('estoque_casa', { ascending: false })
            .order('nome_receita', { ascending: true }),
          supabase
            .from('locais_estoque')
            .select('*')
            .eq('ativo', true)
            .order('nome', { ascending: true }),
        ]);

        if (casaRes.error) throw casaRes.error;
        if (locaisRes.error) throw locaisRes.error;

        if (!cancelled) {
          setEstoqueCasa((casaRes.data as EstoqueCasaRow[]) ?? []);
          setLocais((locaisRes.data as LocalEstoque[]) ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar Meu Freezer: ${err.message}`
                : 'Erro ao carregar estoque em casa.',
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

  const dindinsCasa = useMemo(
    () => estoqueCasa.filter((r) => r.tipo !== 'sub_receita'),
    [estoqueCasa]
  );

  const subReceitasCasa = useMemo(
    () => estoqueCasa.filter((r) => r.tipo === 'sub_receita'),
    [estoqueCasa]
  );

  const kpis = useMemo(() => {
    const totalUnidades = sumHomeUnits(dindinsCasa);
    const totalGramasSubReceitas = subReceitasCasa.reduce(
      (sum, r) => sum + Math.max(0, Number(r.estoque_casa ?? 0)),
      0
    );
    const saboresComEstoque = dindinsCasa.filter(
      (r) => Number(r.estoque_casa) > 0
    ).length;
    const valorPotencial = dindinsCasa.reduce((sum, r) => {
      const saldo = Math.max(0, Number(r.estoque_casa));
      const preco =
        r.preco_venda_real !== null && Number(r.preco_venda_real) > 0
          ? Number(r.preco_venda_real)
          : Number(r.preco_sugerido_venda ?? 0);
      return sum + saldo * preco;
    }, 0);
    const custoEstocado = estoqueCasa.reduce((sum, r) => {
      const saldo = Math.max(0, Number(r.estoque_casa));
      return sum + saldo * Number(r.custo_unitario_real ?? 0);
    }, 0);

    return {
      totalUnidades,
      totalGramasSubReceitas,
      saboresComEstoque,
      valorPotencial,
      custoEstocado,
    };
  }, [estoqueCasa, dindinsCasa, subReceitasCasa]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const source = tabTipo === 'sub_receita' ? subReceitasCasa : dindinsCasa;
    return source.filter((row) => {
      if (onlyInStock && Number(row.estoque_casa) <= 0) return false;
      if (!q) return true;
      return (
        row.nome_receita.toLowerCase().includes(q) ||
        (row.categoria ?? '').toLowerCase().includes(q)
      );
    });
  }, [tabTipo, dindinsCasa, subReceitasCasa, search, onlyInStock]);

  const selectedTransferRow = useMemo(
    () =>
      estoqueCasa.find((r) => r.receita_id === transferForm.receita_id) ?? null,
    [estoqueCasa, transferForm.receita_id]
  );

  const transferQtyNum = parseInt(transferForm.quantidade_enviada, 10) || 0;
  const transferValidation = useMemo(() => {
    if (!selectedTransferRow || transferForm.quantidade_enviada === '') {
      return { valid: true };
    }
    return validateTransferFromHome(
      transferQtyNum,
      Number(selectedTransferRow.estoque_casa)
    );
  }, [
    selectedTransferRow,
    transferForm.quantidade_enviada,
    transferQtyNum,
  ]);

  function openQuickTransfer(row?: EstoqueCasaRow) {
    const defaultRow =
      row ?? dindinsCasa.find((r) => Number(r.estoque_casa) > 0) ?? dindinsCasa[0];
    setTransferForm({
      receita_id: defaultRow?.receita_id ?? '',
      local_id: locais[0]?.id ?? '',
      data: getTodayISO(),
      quantidade_enviada: '',
      observacoes: '',
    });
    setTransferModalOpen(true);
  }

  async function handleSaveTransfer(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!selectedTransferRow) {
      setFeedback({ type: 'error', message: 'Selecione um sabor.' });
      return;
    }
    if (!transferForm.local_id) {
      setFeedback({
        type: 'error',
        message:
          'Selecione um comércio parceiro (cadastre um primeiro em Comércios & Envios).',
      });
      return;
    }

    const check = validateTransferFromHome(
      transferQtyNum,
      Number(selectedTransferRow.estoque_casa)
    );
    if (!check.valid) {
      setFeedback({
        type: 'error',
        message: check.error ?? 'Quantidade inválida.',
      });
      return;
    }

    setSavingTransfer(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from('transferencias').insert({
        data: transferForm.data || getTodayISO(),
        receita_id: selectedTransferRow.receita_id,
        local_id: transferForm.local_id,
        quantidade_enviada: transferQtyNum,
        observacoes: transferForm.observacoes.trim() || null,
      });

      if (error) throw error;

      const localNome =
        locais.find((l) => l.id === transferForm.local_id)?.nome ?? 'comércio';

      setFeedback({
        type: 'success',
        message: `Envio registrado! ${transferQtyNum} un de "${selectedTransferRow.nome_receita}" transferidas do Meu Freezer para ${localNome}.`,
      });
      setTransferModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao transferir para o comércio.',
      });
    } finally {
      setSavingTransfer(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Meu Freezer (Estoque em Casa)
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Saldo em tempo real de cada sabor na sua casa: Total Produzido menos
            Total Transferido para Comércios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/producao"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-sm font-bold transition-colors"
          >
            <Factory className="w-4 h-4 text-brand" />
            <span>Lançar Lote</span>
          </Link>
          <button
            type="button"
            onClick={() => openQuickTransfer()}
            disabled={kpis.totalUnidades <= 0}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>Enviar para Comércio</span>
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

      {/* KPIs do Meu Freezer */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Total em Casa
            </span>
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <Snowflake className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-[#2b1b17] mt-2">
            {formatNumber(kpis.totalUnidades)} un
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Prontos para distribuir aos parceiros
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Sabores Disponíveis
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <PackageCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-emerald-700 mt-2">
            {kpis.saboresComEstoque}
            <span className="text-base font-bold text-[#8c766d]">
              {' '}
              / {estoqueCasa.length}
            </span>
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Sabores com saldo positivo hoje
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Valor de Venda Estocado
            </span>
            <div className="p-2 rounded-xl bg-brand-soft text-brand">
              <CircleDollarSign className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2.5">
            {formatCurrency(kpis.valorPotencial)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Baseado no preço real de cada sabor
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8c766d]">
              Custo Real Estocado
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Sparkles className="w-5 h-5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[#2b1b17] mt-2.5">
            {formatCurrency(kpis.custoEstocado)}
          </p>
          <p className="text-xs text-[#8c766d] mt-1">
            Lucro previsto:{' '}
            <strong className="text-emerald-700">
              {formatCurrency(kpis.valorPotencial - kpis.custoEstocado)}
            </strong>
          </p>
        </div>
      </div>

      {/* Abas (Dindins Prontos vs Sub-receitas / Geleias) + Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTabTipo('produto_final')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                tabTipo === 'produto_final'
                  ? 'bg-brand text-white shadow-xs'
                  : 'bg-brand-soft text-brand hover:opacity-90'
              }`}
            >
              <IceCream className="w-4 h-4" />
              <span>Dindins Prontos ({dindinsCasa.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTabTipo('sub_receita')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                tabTipo === 'sub_receita'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
              }`}
            >
              <FlaskConical className="w-4 h-4" />
              <span>
                Estoque de Sub-receitas / Geleias ({subReceitasCasa.length})
              </span>
              {kpis.totalGramasSubReceitas > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    tabTipo === 'sub_receita'
                      ? 'bg-white/20 text-white'
                      : 'bg-rose-200/70 text-rose-900'
                  }`}
                >
                  {formatNumber(kpis.totalGramasSubReceitas)} g/ml
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                tabTipo === 'sub_receita'
                  ? 'Buscar geleia ou receita base no estoque...'
                  : 'Buscar sabor no freezer...'
              }
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand text-sm"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyInStock((v) => !v)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                onlyInStock
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-[#fcfaf7] text-[#54413b] border-[#e5d9cc] hover:bg-[#f5eee6]'
              }`}
            >
              {onlyInStock ? 'Mostrando só com estoque' : 'Mostrar só com estoque'}
            </button>
            <Link
              href="/comercios"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#fcfaf7] hover:bg-[#f5eee6] border border-[#e5d9cc] text-xs font-bold text-[#2b1b17] transition-colors"
            >
              <Store className="w-4 h-4 text-brand" />
              <span>Ver Comércios</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Grade Visual dos Sabores no Meu Freezer */}
      {loading ? (
        <LoadingState message="Verificando o estoque no seu freezer..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Snowflake}
          title="Nenhum sabor encontrado"
          description={
            estoqueCasa.length === 0
              ? 'Cadastre suas receitas e lance um lote em Produção para abastecer o Meu Freezer automaticamente.'
              : 'Nenhum sabor corresponde ao filtro atual.'
          }
          actionLabel={estoqueCasa.length === 0 ? 'Ir para Produção' : undefined}
          onAction={
            estoqueCasa.length === 0
              ? () => router.push('/producao')
              : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((row) => {
            const isSub = row.tipo === 'sub_receita';
            const saldo = Number(row.estoque_casa);
            const hasStock = saldo > 0;
            const precoAtivo =
              row.preco_venda_real !== null && Number(row.preco_venda_real) > 0
                ? Number(row.preco_venda_real)
                : Number(row.preco_sugerido_venda ?? 0);

            return (
              <div
                key={row.receita_id}
                className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all ${
                  isSub
                    ? hasStock
                      ? 'border-rose-200 hover:border-rose-400 shadow-xs'
                      : 'border-rose-100 opacity-85'
                    : hasStock
                    ? 'border-[#eae0d5] hover:border-sky-300 shadow-xs'
                    : 'border-[#efe7de] opacity-80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        isSub ? 'text-rose-700' : 'text-[#8c766d]'
                      }`}
                    >
                      {isSub
                        ? 'Receita Base (Sub-receita)'
                        : row.categoria || 'Dindin Gourmet'}
                    </span>
                    <h3 className="text-base font-extrabold text-[#2b1b17] truncate mt-0.5">
                      {row.nome_receita}
                    </h3>
                  </div>

                  <div
                    className={`px-3 py-1.5 rounded-2xl text-right shrink-0 border ${
                      hasStock
                        ? isSub
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-sky-50 border-sky-200 text-sky-800'
                        : 'bg-[#f6f1eb] border-[#e8dfd4] text-[#8c766d]'
                    }`}
                  >
                    <p className="text-xl font-extrabold leading-none">
                      {formatNumber(saldo)}
                    </p>
                    <p className="text-[10px] font-bold uppercase mt-0.5">
                      {row.unidade_rendimento} {isSub ? 'disp.' : 'casa'}
                    </p>
                  </div>
                </div>

                {/* Memória do Fluxo: Produzido - Enviado/Consumido = Saldo */}
                <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-[#faf6f1] border border-[#f0e6da] text-center text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                      Produzido
                    </span>
                    <span className="font-extrabold text-[#2b1b17]">
                      {formatNumber(row.total_produzido)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                      {isSub ? 'Usado' : 'Enviado'}
                    </span>
                    <span className="font-extrabold text-amber-700">
                      {formatNumber(
                        isSub
                          ? row.total_consumido_producao ?? 0
                          : row.total_transferido
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                      {isSub
                        ? `Custo/${row.unidade_rendimento}`
                        : 'Custo Real'}
                    </span>
                    <span className="font-extrabold text-brand">
                      {isSub
                        ? formatUnitCost(row.custo_unitario_real)
                        : formatCurrency(row.custo_unitario_real)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  {isSub ? (
                    <>
                      <div className="text-xs text-[#6e5a53]">
                        Estoque pronto para dindins
                      </div>
                      <Link
                        href="/producao"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-bold transition-colors"
                      >
                        <Factory className="w-3.5 h-3.5" />
                        <span>Produzir Base</span>
                      </Link>
                    </>
                  ) : (
                    <>
                      <div className="text-xs text-[#6e5a53]">
                        Venda:{' '}
                        <strong className="text-emerald-700">
                          {formatCurrency(precoAtivo)}/un
                        </strong>
                      </div>

                      <button
                        type="button"
                        disabled={!hasStock}
                        onClick={() => openQuickTransfer(row)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-soft hover:bg-brand text-brand hover:text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Enviar p/ Comércio</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Envio Rápido para Comércio */}
      <Modal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        title="Enviar do Meu Freezer para Comércio"
        subtitle="Transfira unidades disponíveis em casa para o freezer de um parceiro."
      >
        {locais.length === 0 ? (
          <div className="space-y-4 py-2">
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-sm text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Nenhum comércio cadastrado ainda</p>
                <p className="text-xs mt-1">
                  Cadastre primeiro seus comércios parceiros (ex: Padaria A,
                  Mercadinho B) na tela de Comércios &amp; Envios.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <Link
                href="/comercios"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold"
              >
                <Plus className="w-4 h-4" />
                <span>Cadastrar Comércio Parceiro</span>
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveTransfer} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Sabor *
              </label>
              <select
                required
                value={transferForm.receita_id}
                onChange={(e) =>
                  setTransferForm({
                    ...transferForm,
                    receita_id: e.target.value,
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
              >
                <option value="">Selecione um sabor...</option>
                {dindinsCasa.map((r) => (
                  <option
                    key={r.receita_id}
                    value={r.receita_id}
                    disabled={Number(r.estoque_casa) <= 0}
                  >
                    {r.nome_receita} — {formatNumber(r.estoque_casa)} un em casa
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Comércio de Destino *
              </label>
              <select
                required
                value={transferForm.local_id}
                onChange={(e) =>
                  setTransferForm({ ...transferForm, local_id: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
              >
                <option value="">Selecione o comércio...</option>
                {locais.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Quantidade a Enviar *
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max={
                    selectedTransferRow
                      ? Math.max(
                          1,
                          Math.floor(Number(selectedTransferRow.estoque_casa))
                        )
                      : undefined
                  }
                  required
                  value={transferForm.quantidade_enviada}
                  onChange={(e) =>
                    setTransferForm({
                      ...transferForm,
                      quantidade_enviada: e.target.value,
                    })
                  }
                  placeholder="Ex: 10"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-extrabold"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                  Data do Envio *
                </label>
                <input
                  type="date"
                  required
                  value={transferForm.data}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, data: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
                />
              </div>
            </div>

            {/* Alerta ou prévia do saldo restante em casa */}
            {selectedTransferRow && transferQtyNum > 0 && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                  transferValidation.valid
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {transferValidation.valid ? (
                  <>
                    <span>Saldo restante no Meu Freezer:</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span>
                        {formatNumber(selectedTransferRow.estoque_casa)} un
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span className="text-sm font-extrabold">
                        {formatNumber(
                          Number(selectedTransferRow.estoque_casa) -
                            transferQtyNum
                        )}{' '}
                        un
                      </span>
                    </span>
                  </>
                ) : (
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    {transferValidation.error}
                  </span>
                )}
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Observação (opcional)
              </label>
              <input
                type="text"
                value={transferForm.observacoes}
                onChange={(e) =>
                  setTransferForm({
                    ...transferForm,
                    observacoes: e.target.value,
                  })
                }
                placeholder="Ex: Reposição da semana..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#f0e7dd]">
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingTransfer || !transferValidation.valid}
                className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {savingTransfer ? 'Enviando...' : 'Confirmar Envio'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

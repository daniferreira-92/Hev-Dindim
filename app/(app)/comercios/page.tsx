'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Store,
  Send,
  Plus,
  Pencil,
  Trash2,
  Snowflake,
  ShoppingBag,
  AlertTriangle,
  ArrowRight,
  Phone,
  MapPin,
  User,
  History,
  CheckCircle2,
  Package,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type {
  EstoqueCasaRow,
  EstoqueComercioRow,
  LocalEstoque,
  Transferencia,
} from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  getTodayISO,
} from '@/utils/format';
import {
  sumHomeUnits,
  sumShopsUnits,
  validateTransferFromHome,
} from '@/utils/distribution';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

type ActiveTab = 'enviar' | 'estoque' | 'locais';

interface TransferFormState {
  data: string;
  receita_id: string;
  local_id: string;
  quantidade_enviada: string;
  observacoes: string;
}

interface LocalFormState {
  nome: string;
  responsavel: string;
  telefone: string;
  endereco: string;
  observacoes: string;
}

const emptyTransferForm: TransferFormState = {
  data: '',
  receita_id: '',
  local_id: '',
  quantidade_enviada: '',
  observacoes: '',
};

const emptyLocalForm: LocalFormState = {
  nome: '',
  responsavel: '',
  telefone: '',
  endereco: '',
  observacoes: '',
};

export default function ComerciosEnviosPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('enviar');
  const [locais, setLocais] = useState<LocalEstoque[]>([]);
  const [estoqueCasa, setEstoqueCasa] = useState<EstoqueCasaRow[]>([]);
  const [estoqueComercios, setEstoqueComercios] = useState<
    EstoqueComercioRow[]
  >([]);
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [formInitialized, setFormInitialized] = useState(false);

  // Form de Transferência (Enviar para Comércio)
  const [transferForm, setTransferForm] =
    useState<TransferFormState>(emptyTransferForm);
  const [savingTransfer, setSavingTransfer] = useState(false);

  // Modal de Cadastro/Edição de Comércio Parceiro
  const [localModalOpen, setLocalModalOpen] = useState(false);
  const [editingLocal, setEditingLocal] = useState<LocalEstoque | null>(null);
  const [localForm, setLocalForm] = useState<LocalFormState>(emptyLocalForm);
  const [savingLocal, setSavingLocal] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchData() {
      try {
        const supabase = createClient();
        const [locaisRes, casaRes, comRes, transfRes] = await Promise.all([
          supabase
            .from('locais_estoque')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('vw_estoque_casa')
            .select('*')
            .order('estoque_casa', { ascending: false })
            .order('nome_receita', { ascending: true }),
          supabase
            .from('vw_estoque_comercios')
            .select('*')
            .order('local_nome', { ascending: true })
            .order('nome_receita', { ascending: true }),
          supabase
            .from('transferencias')
            .select(
              '*, receitas(id, nome, unidade_rendimento), locais_estoque(id, nome)'
            )
            .order('data', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(40),
        ]);

        if (locaisRes.error) throw locaisRes.error;
        if (casaRes.error) throw casaRes.error;
        if (comRes.error) throw comRes.error;
        if (transfRes.error) throw transfRes.error;

        if (!cancelled) {
          const loadedLocais = (locaisRes.data as LocalEstoque[]) ?? [];
          const loadedCasa = (casaRes.data as EstoqueCasaRow[]) ?? [];
          setLocais(loadedLocais);
          setEstoqueCasa(loadedCasa);
          setEstoqueComercios((comRes.data as EstoqueComercioRow[]) ?? []);
          setTransferencias((transfRes.data as Transferencia[]) ?? []);

          if (!formInitialized) {
            const firstWithStock =
              loadedCasa.find((r) => Number(r.estoque_casa) > 0) ??
              loadedCasa[0];
            const firstActiveLocal =
              loadedLocais.find((l) => l.ativo) ?? loadedLocais[0];
            setTransferForm({
              data: getTodayISO(),
              receita_id: firstWithStock?.receita_id ?? '',
              local_id: firstActiveLocal?.id ?? '',
              quantidade_enviada: '',
              observacoes: '',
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
                ? `Erro ao carregar distribuição: ${err.message}`
                : 'Erro ao carregar dados de comércios e envios.',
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

  const activeLocais = useMemo(
    () => locais.filter((l) => l.ativo),
    [locais]
  );

  const totalCasaUnits = useMemo(
    () => sumHomeUnits(estoqueCasa),
    [estoqueCasa]
  );
  const totalComerciosUnits = useMemo(
    () => sumShopsUnits(estoqueComercios),
    [estoqueComercios]
  );

  const selectedHomeRow = useMemo(
    () =>
      estoqueCasa.find((r) => r.receita_id === transferForm.receita_id) ?? null,
    [estoqueCasa, transferForm.receita_id]
  );

  const selectedLocal = useMemo(
    () => locais.find((l) => l.id === transferForm.local_id) ?? null,
    [locais, transferForm.local_id]
  );

  const currentStockAtSelectedShop = useMemo(() => {
    if (!transferForm.local_id || !transferForm.receita_id) return 0;
    const match = estoqueComercios.find(
      (c) =>
        c.local_id === transferForm.local_id &&
        c.receita_id === transferForm.receita_id
    );
    return match ? Number(match.estoque_comercio) : 0;
  }, [estoqueComercios, transferForm.local_id, transferForm.receita_id]);

  const qtyNum = parseInt(transferForm.quantidade_enviada, 10) || 0;
  const transferCheck = useMemo(() => {
    if (!selectedHomeRow || transferForm.quantidade_enviada === '') {
      return { valid: true };
    }
    return validateTransferFromHome(qtyNum, Number(selectedHomeRow.estoque_casa));
  }, [selectedHomeRow, transferForm.quantidade_enviada, qtyNum]);

  // Agrupamento do estoque por comércio parceiro (para a aba "Estoque nos Comércios")
  const shopsGrouped = useMemo(() => {
    return activeLocais.map((local) => {
      const items = estoqueComercios.filter((c) => c.local_id === local.id);
      const totalNoLocal = items.reduce(
        (sum, i) => sum + Math.max(0, Number(i.estoque_comercio)),
        0
      );
      const totalEnviado = items.reduce(
        (sum, i) => sum + Number(i.total_transferido),
        0
      );
      const totalVendido = items.reduce(
        (sum, i) => sum + Number(i.total_vendido),
        0
      );
      const faturamento = items.reduce(
        (sum, i) => sum + Number(i.faturamento_total),
        0
      );
      const lucro = items.reduce((sum, i) => sum + Number(i.lucro_total), 0);

      return {
        local,
        items,
        totalNoLocal,
        totalEnviado,
        totalVendido,
        faturamento,
        lucro,
      };
    });
  }, [activeLocais, estoqueComercios]);

  function openNewLocalModal() {
    setEditingLocal(null);
    setLocalForm(emptyLocalForm);
    setLocalModalOpen(true);
  }

  function openEditLocalModal(local: LocalEstoque) {
    setEditingLocal(local);
    setLocalForm({
      nome: local.nome,
      responsavel: local.responsavel ?? '',
      telefone: local.telefone ?? '',
      endereco: local.endereco ?? '',
      observacoes: local.observacoes ?? '',
    });
    setLocalModalOpen(true);
  }

  async function handleSaveLocal(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!localForm.nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome do comércio.' });
      return;
    }

    setSavingLocal(true);
    try {
      const supabase = createClient();
      const payload = {
        nome: localForm.nome.trim(),
        tipo: 'comercio' as const,
        responsavel: localForm.responsavel.trim() || null,
        telefone: localForm.telefone.trim() || null,
        endereco: localForm.endereco.trim() || null,
        observacoes: localForm.observacoes.trim() || null,
      };

      if (editingLocal) {
        const { error } = await supabase
          .from('locais_estoque')
          .update(payload)
          .eq('id', editingLocal.id);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Comércio "${payload.nome}" atualizado!`,
        });
      } else {
        const { data: inserted, error } = await supabase
          .from('locais_estoque')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw error;
        if (inserted?.id) {
          setTransferForm((prev) => ({ ...prev, local_id: inserted.id }));
        }
        setFeedback({
          type: 'success',
          message: `Comércio "${payload.nome}" cadastrado e pronto para receber envios!`,
        });
      }

      setLocalModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar comércio.',
      });
    } finally {
      setSavingLocal(false);
    }
  }

  async function handleDeleteLocal(local: LocalEstoque) {
    const confirmed = window.confirm(
      `Deseja excluir o comércio "${local.nome}"?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('locais_estoque')
        .delete()
        .eq('id', local.id);
      if (error) {
        if (error.code === '23503') {
          throw new Error(
            `Não é possível excluir "${local.nome}" pois já existem transferências registradas para este local.`
          );
        }
        throw error;
      }
      setFeedback({
        type: 'success',
        message: `Comércio "${local.nome}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir comércio.',
      });
    }
  }

  async function handleSaveTransfer(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!selectedHomeRow) {
      setFeedback({ type: 'error', message: 'Selecione o sabor a enviar.' });
      return;
    }
    if (!transferForm.local_id) {
      setFeedback({
        type: 'error',
        message: 'Selecione o comércio de destino.',
      });
      return;
    }

    const check = validateTransferFromHome(
      qtyNum,
      Number(selectedHomeRow.estoque_casa)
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
        receita_id: selectedHomeRow.receita_id,
        local_id: transferForm.local_id,
        quantidade_enviada: qtyNum,
        observacoes: transferForm.observacoes.trim() || null,
      });

      if (error) throw error;

      setFeedback({
        type: 'success',
        message: `Envio confirmado! ${qtyNum} un de "${selectedHomeRow.nome_receita}" transferidas do Meu Freezer para ${
          selectedLocal?.nome ?? 'o comércio'
        }.`,
      });
      setTransferForm((prev) => ({
        ...prev,
        quantidade_enviada: '',
        observacoes: '',
      }));
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao registrar envio.',
      });
    } finally {
      setSavingTransfer(false);
    }
  }

  async function handleDeleteTransfer(t: Transferencia) {
    const confirmed = window.confirm(
      `Excluir a transferência de ${t.quantidade_enviada} un de "${
        t.receitas?.nome ?? 'Sabor'
      }" para "${
        t.locais_estoque?.nome ?? 'Comércio'
      }"? As unidades voltarão ao Meu Freezer.`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('transferencias')
        .delete()
        .eq('id', t.id);
      if (error) throw error;

      setFeedback({
        type: 'success',
        message: 'Transferência removida e saldo devolvido ao Meu Freezer.',
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir transferência.',
      });
    }
  }

  function jumpToTransferForShop(localId: string) {
    setTransferForm((prev) => ({
      ...prev,
      local_id: localId,
      data: prev.data || getTodayISO(),
    }));
    setActiveTab('enviar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Comércios &amp; Distribuição
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Envie dindins do Meu Freezer para cada comércio parceiro e acompanhe
            o que está disponível no freezer de cada cliente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/freezer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#f5eee6] text-[#2b1b17] border border-[#e5d9cc] text-xs font-bold transition-colors"
          >
            <Snowflake className="w-4 h-4 text-sky-600" />
            <span>Meu Freezer ({formatNumber(totalCasaUnits)} un)</span>
          </Link>
          <button
            type="button"
            onClick={openNewLocalModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Comércio</span>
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

      {/* Abas Principais */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-white border border-[#eae0d5] shadow-xs w-fit">
        {[
          {
            id: 'enviar' as const,
            label: 'Enviar para Comércio',
            icon: Send,
          },
          {
            id: 'estoque' as const,
            label: `Estoque nos Comércios (${formatNumber(
              totalComerciosUnits
            )} un)`,
            icon: Store,
          },
          {
            id: 'locais' as const,
            label: `Parceiros (${locais.length})`,
            icon: MapPin,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-[#6e5a53] hover:text-[#2b1b17] hover:bg-[#f8f3ec]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <LoadingState message="Carregando estoques e comércios..." />
      ) : (
        <>
          {/* =============================================================== */}
          {/* ABA 1: ENVIAR PARA COMÉRCIO                                     */}
          {/* =============================================================== */}
          {activeTab === 'enviar' && (
            <div className="space-y-6">
              {activeLocais.length === 0 ? (
                <EmptyState
                  icon={Store}
                  title="Cadastre seu primeiro comércio parceiro"
                  description="Antes de enviar dindins para a rua, cadastre os estabelecimentos (ex: Padaria A, Mercadinho B) onde você distribui seus sabores."
                  actionLabel="Cadastrar Primeiro Comércio"
                  onAction={openNewLocalModal}
                />
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* Formulário de Transferência */}
                  <form
                    onSubmit={handleSaveTransfer}
                    className="xl:col-span-7 bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-5"
                  >
                    <div className="flex items-center gap-3 pb-4 border-b border-[#f3ebe2]">
                      <div className="p-2.5 rounded-xl bg-brand-soft text-brand">
                        <Send className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-extrabold text-[#2b1b17]">
                          Transferir do Meu Freezer → Comércio
                        </h2>
                        <p className="text-xs text-[#8c766d]">
                          O sistema impede enviar mais unidades do que você tem
                          em casa.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                          Sabor (saldo disponível em casa) *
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
                          className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-bold text-[#2b1b17]"
                        >
                          <option value="">Selecione um sabor...</option>
                          {estoqueCasa.map((row) => (
                            <option
                              key={row.receita_id}
                              value={row.receita_id}
                              disabled={Number(row.estoque_casa) <= 0}
                            >
                              {row.nome_receita} —{' '}
                              {formatNumber(row.estoque_casa)} un disponíveis em
                              casa
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-sm font-bold text-[#2b1b17]">
                            Comércio de Destino *
                          </label>
                          <button
                            type="button"
                            onClick={openNewLocalModal}
                            className="text-xs font-bold text-brand hover:underline cursor-pointer"
                          >
                            + Novo comércio
                          </button>
                        </div>
                        <select
                          required
                          value={transferForm.local_id}
                          onChange={(e) =>
                            setTransferForm({
                              ...transferForm,
                              local_id: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-bold text-[#2b1b17]"
                        >
                          <option value="">Selecione o comércio...</option>
                          {activeLocais.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.nome}
                              {l.responsavel ? ` (${l.responsavel})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                            Quantidade Enviada *
                          </label>
                          <input
                            type="number"
                            step="1"
                            min="1"
                            required
                            value={transferForm.quantidade_enviada}
                            onChange={(e) =>
                              setTransferForm({
                                ...transferForm,
                                quantidade_enviada: e.target.value,
                              })
                            }
                            placeholder="Ex: 10"
                            className="w-full px-4 py-3 rounded-xl border-2 border-brand/40 bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-lg font-extrabold text-[#2b1b17]"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-bold text-[#2b1b17] mb-1.5">
                            Data do Envio *
                          </label>
                          <input
                            type="date"
                            required
                            value={transferForm.data}
                            onChange={(e) =>
                              setTransferForm({
                                ...transferForm,
                                data: e.target.value,
                              })
                            }
                            className="w-full px-3.5 py-3 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm font-semibold"
                          />
                        </div>
                      </div>

                      {!transferCheck.valid && (
                        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs font-bold text-red-800">
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 animate-pulse" />
                          <span>{transferCheck.error}</span>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-[#2b1b17] mb-1.5">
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
                          placeholder="Ex: Reposição de sexta-feira, entregue ao gerente..."
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={savingTransfer || !transferCheck.valid}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-4 h-4" />
                        <span>
                          {savingTransfer
                            ? 'Registrando Envio...'
                            : 'Confirmar Envio'}
                        </span>
                      </button>
                    </div>
                  </form>

                  {/* Painel Lateral: Movimentação em Tempo Real */}
                  <aside className="xl:col-span-5 bg-white rounded-2xl border border-[#eae0d5] p-6 shadow-xs space-y-4">
                    <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#8c766d]">
                      Prévia da Movimentação
                    </h3>

                    <div className="p-4 rounded-2xl bg-sky-50/80 border border-sky-200 space-y-1">
                      <p className="text-[11px] font-bold uppercase text-sky-800 flex items-center gap-1.5">
                        <Snowflake className="w-3.5 h-3.5" />
                        Meu Freezer (Casa)
                      </p>
                      <div className="flex items-center gap-2 text-lg font-extrabold text-sky-900">
                        <span>
                          {formatNumber(selectedHomeRow?.estoque_casa ?? 0)} un
                        </span>
                        {qtyNum > 0 && transferCheck.valid && (
                          <>
                            <ArrowRight className="w-4 h-4 text-sky-600" />
                            <span>
                              {formatNumber(
                                Number(selectedHomeRow?.estoque_casa ?? 0) -
                                  qtyNum
                              )}{' '}
                              un
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-1">
                      <p className="text-[11px] font-bold uppercase text-emerald-800 flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5" />
                        {selectedLocal?.nome ?? 'Comércio Destino'}
                      </p>
                      <div className="flex items-center gap-2 text-lg font-extrabold text-emerald-900">
                        <span>
                          {formatNumber(currentStockAtSelectedShop)} un
                        </span>
                        {qtyNum > 0 && transferCheck.valid && (
                          <>
                            <ArrowRight className="w-4 h-4 text-emerald-600" />
                            <span>
                              {formatNumber(
                                currentStockAtSelectedShop + qtyNum
                              )}{' '}
                              un
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {selectedHomeRow && qtyNum > 0 && transferCheck.valid && (
                      <div className="p-4 rounded-2xl bg-[#faf6f1] border border-[#efe5da] space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-[#6e5a53]">
                            Custo real do envio:
                          </span>
                          <span className="font-bold text-[#2b1b17]">
                            {formatCurrency(
                              qtyNum *
                                Number(selectedHomeRow.custo_unitario_real)
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#6e5a53]">
                            Faturamento previsto (preço padrão):
                          </span>
                          <span className="font-extrabold text-emerald-700">
                            {formatCurrency(
                              qtyNum *
                                (selectedHomeRow.preco_venda_real !== null &&
                                Number(selectedHomeRow.preco_venda_real) > 0
                                  ? Number(selectedHomeRow.preco_venda_real)
                                  : Number(
                                      selectedHomeRow.preco_sugerido_venda ?? 0
                                    ))
                            )}
                          </span>
                        </div>
                      </div>
                    )}
                  </aside>
                </div>
              )}

              {/* Histórico de Transferências */}
              <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
                <div className="px-5 py-4 border-b border-[#f0e7dd] bg-[#fcfaf7] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <History className="w-4 h-4 text-brand" />
                    <h3 className="text-sm font-extrabold text-[#2b1b17]">
                      Histórico de Envios para Comércios
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-[#8c766d]">
                    {transferencias.length} registro(s)
                  </span>
                </div>

                {transferencias.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#8c766d]">
                    Nenhuma transferência registrada ainda.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#f4ece3] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                          <th className="py-3 px-5">Data</th>
                          <th className="py-3 px-4">Comércio</th>
                          <th className="py-3 px-4">Sabor</th>
                          <th className="py-3 px-4">Qtd. Enviada</th>
                          <th className="py-3 px-5 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f6efe7]">
                        {transferencias.map((t) => (
                          <tr key={t.id} className="hover:bg-[#fdfaf6]">
                            <td className="py-3.5 px-5 font-semibold text-[#54413b] whitespace-nowrap">
                              {formatDate(t.data)}
                            </td>
                            <td className="py-3.5 px-4 font-bold text-[#2b1b17]">
                              {t.locais_estoque?.nome ?? 'Comércio'}
                            </td>
                            <td className="py-3.5 px-4">
                              <p className="font-semibold text-[#2b1b17]">
                                {t.receitas?.nome ?? 'Sabor'}
                              </p>
                              {t.observacoes && (
                                <p className="text-xs text-[#8c766d]">
                                  {t.observacoes}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 font-extrabold text-brand whitespace-nowrap">
                              {formatNumber(t.quantidade_enviada)}{' '}
                              {t.receitas?.unidade_rendimento ?? 'un'}
                            </td>
                            <td className="py-3.5 px-5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteTransfer(t)}
                                className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                title="Excluir transferência"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* ABA 2: ESTOQUE NOS COMÉRCIOS                                    */}
          {/* =============================================================== */}
          {activeTab === 'estoque' && (
            <div className="space-y-5">
              {shopsGrouped.length === 0 ? (
                <EmptyState
                  icon={Store}
                  title="Nenhum comércio cadastrado ainda"
                  description="Cadastre padarias, mercadinhos ou pontos parceiros para acompanhar o freezer de cada um."
                  actionLabel="Cadastrar Comércio Parceiro"
                  onAction={openNewLocalModal}
                />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {shopsGrouped.map(
                    ({
                      local,
                      items,
                      totalNoLocal,
                      totalVendido,
                      faturamento,
                      lucro,
                    }) => (
                      <div
                        key={local.id}
                        className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden flex flex-col"
                      >
                        <div className="p-5 bg-[#fcfaf7] border-b border-[#f0e7dd] flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Store className="w-5 h-5 text-brand shrink-0" />
                              <h3 className="text-lg font-extrabold text-[#2b1b17] truncate">
                                {local.nome}
                              </h3>
                            </div>
                            {(local.responsavel || local.telefone) && (
                              <p className="text-xs text-[#8c766d] mt-1">
                                {[local.responsavel, local.telefone]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </p>
                            )}
                          </div>

                          <div className="px-3.5 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-right">
                            <p className="text-xl font-extrabold text-emerald-700 leading-none">
                              {formatNumber(totalNoLocal)} un
                            </p>
                            <p className="text-[10px] font-bold uppercase text-emerald-800 mt-0.5">
                              no freezer lá
                            </p>
                          </div>
                        </div>

                        {/* Resumo financeiro do parceiro */}
                        <div className="grid grid-cols-3 divide-x divide-[#f0e7dd] border-b border-[#f0e7dd] text-center py-3 text-xs">
                          <div>
                            <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                              Já Vendido
                            </span>
                            <span className="font-extrabold text-[#2b1b17]">
                              {formatNumber(totalVendido)} un
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                              Faturamento
                            </span>
                            <span className="font-extrabold text-[#2b1b17]">
                              {formatCurrency(faturamento)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                              Lucro Real
                            </span>
                            <span className="font-extrabold text-emerald-700">
                              {formatCurrency(lucro)}
                            </span>
                          </div>
                        </div>

                        {/* Sabores no freezer desse comércio */}
                        <div className="p-5 flex-1 space-y-2.5">
                          {items.length === 0 ? (
                            <p className="text-xs text-[#8c766d] text-center py-4">
                              Nenhum dindin enviado para este comércio ainda.
                            </p>
                          ) : (
                            items.map((item) => {
                              const saldo = Number(item.estoque_comercio);
                              return (
                                <div
                                  key={`${item.local_id}-${item.receita_id}`}
                                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#faf6f1] border border-[#f0e6da] text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-bold text-[#2b1b17] truncate">
                                      {item.nome_receita}
                                    </p>
                                    <p className="text-[11px] text-[#8c766d]">
                                      Enviado:{' '}
                                      {formatNumber(item.total_transferido)} •
                                      Vendido:{' '}
                                      {formatNumber(item.total_vendido)}
                                    </p>
                                  </div>
                                  <span
                                    className={`px-2.5 py-1 rounded-lg font-extrabold shrink-0 ${
                                      saldo > 0
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-[#ebe3da] text-[#8c766d]'
                                    }`}
                                  >
                                    {formatNumber(saldo)} un
                                  </span>
                                </div>
                              );
                            })
                          )}
                        </div>

                        <div className="px-5 py-3.5 bg-[#fcfaf7] border-t border-[#f0e7dd] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => jumpToTransferForShop(local.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#f5eee6] border border-[#e5d9cc] text-xs font-bold text-[#2b1b17] cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 text-brand" />
                            <span>Enviar mais</span>
                          </button>

                          <Link
                            href="/vendas"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span>Registrar Venda</span>
                          </Link>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* ABA 3: GERENCIAR COMÉRCIOS PARCEIROS                            */}
          {/* =============================================================== */}
          {activeTab === 'locais' && (
            <div>
              {locais.length === 0 ? (
                <EmptyState
                  icon={Store}
                  title="Nenhum comércio parceiro cadastrado"
                  description='Cadastre seus pontos de venda parceiros (ex: "Padaria A", "Mercadinho B") para controlar envios e vendas.'
                  actionLabel="Cadastrar Primeiro Comércio"
                  onAction={openNewLocalModal}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {locais.map((local) => (
                    <div
                      key={local.id}
                      className="bg-white rounded-2xl border border-[#eae0d5] p-5 shadow-xs flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-xl bg-brand-soft text-brand">
                              <Store className="w-5 h-5" />
                            </div>
                            <div>
                              <h3 className="font-extrabold text-[#2b1b17]">
                                {local.nome}
                              </h3>
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" />
                                Parceiro Ativo
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1 text-xs text-[#6e5a53] pt-1">
                          {local.responsavel && (
                            <p className="flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-[#9c867c]" />
                              {local.responsavel}
                            </p>
                          )}
                          {local.telefone && (
                            <p className="flex items-center gap-1.5">
                              <Phone className="w-3.5 h-3.5 text-[#9c867c]" />
                              {local.telefone}
                            </p>
                          )}
                          {local.endereco && (
                            <p className="flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-[#9c867c]" />
                              {local.endereco}
                            </p>
                          )}
                          {local.observacoes && (
                            <p className="flex items-center gap-1.5 italic">
                              <Package className="w-3.5 h-3.5 text-[#9c867c]" />
                              {local.observacoes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1 pt-2 border-t border-[#f4ece3]">
                        <button
                          type="button"
                          onClick={() => openEditLocalModal(local)}
                          className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                          title="Editar comércio"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocal(local)}
                          className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Excluir comércio"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal Cadastro / Edição de Comércio Parceiro */}
      <Modal
        open={localModalOpen}
        onClose={() => setLocalModalOpen(false)}
        title={
          editingLocal ? 'Editar Comércio Parceiro' : 'Novo Comércio Parceiro'
        }
        subtitle="Cadastre padarias, mercadinhos ou pontos onde você distribui seus dindins."
      >
        <form onSubmit={handleSaveLocal} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Nome do Estabelecimento *
            </label>
            <input
              type="text"
              required
              value={localForm.nome}
              onChange={(e) =>
                setLocalForm({ ...localForm, nome: e.target.value })
              }
              placeholder="Ex: Padaria A, Mercadinho B, Lanchonete do Centro..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Responsável (opcional)
              </label>
              <input
                type="text"
                value={localForm.responsavel}
                onChange={(e) =>
                  setLocalForm({ ...localForm, responsavel: e.target.value })
                }
                placeholder="Ex: Seu João, Dona Maria..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                WhatsApp / Telefone (opcional)
              </label>
              <input
                type="text"
                value={localForm.telefone}
                onChange={(e) =>
                  setLocalForm({ ...localForm, telefone: e.target.value })
                }
                placeholder="Ex: (87) 99999-0000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Endereço / Bairro (opcional)
            </label>
            <input
              type="text"
              value={localForm.endereco}
              onChange={(e) =>
                setLocalForm({ ...localForm, endereco: e.target.value })
              }
              placeholder="Ex: Av. Guararapes, Centro - Petrolina"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Observações / Acordo (opcional)
            </label>
            <input
              type="text"
              value={localForm.observacoes}
              onChange={(e) =>
                setLocalForm({ ...localForm, observacoes: e.target.value })
              }
              placeholder="Ex: Acerto toda sexta-feira, preço atacado R$ 4,50..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:border-brand text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#f0e7dd]">
            <button
              type="button"
              onClick={() => setLocalModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingLocal}
              className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60"
            >
              {savingLocal
                ? 'Salvando...'
                : editingLocal
                ? 'Salvar Alterações'
                : 'Cadastrar Comércio'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

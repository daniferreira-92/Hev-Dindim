'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Package,
  Plus,
  Search,
  Pencil,
  Trash2,
  AlertTriangle,
  Calculator,
  Boxes,
  ShoppingBag,
  CheckCircle2,
  ArrowRight,
  History,
  Flame,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { CompraInsumo, Insumo, UnidadeInsumo } from '@/types/database';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatUnitCost,
  getTodayISO,
} from '@/utils/format';
import {
  calculatePurchaseAverageCost,
  getStockStatus,
  type StockTrafficLight,
} from '@/utils/pricing';
import { Modal } from '@/components/Modal';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
} from '@/components/Feedback';

const UNIDADES: { value: UnidadeInsumo; label: string }[] = [
  { value: 'g', label: 'Gramas (g)' },
  { value: 'kg', label: 'Quilos (kg)' },
  { value: 'ml', label: 'Mililitros (ml)' },
  { value: 'l', label: 'Litros (l)' },
  { value: 'un', label: 'Unidade (un)' },
];

interface InsumoFormState {
  nome: string;
  unidade: UnidadeInsumo;
  conteudo_embalagem: string;
  preco_embalagem: string;
  marca: string;
  fornecedor: string;
  estoque_atual: string;
  estoque_minimo: string;
}

interface PurchaseFormState {
  insumo_id: string;
  data_compra: string;
  quantidade_comprada: string;
  valor_pago: string;
  observacoes: string;
  lancar_financeiro: boolean;
}

const initialForm: InsumoFormState = {
  nome: '',
  unidade: 'g',
  conteudo_embalagem: '1000',
  preco_embalagem: '',
  marca: '',
  fornecedor: '',
  estoque_atual: '0',
  estoque_minimo: '0',
};

const initialPurchaseForm: PurchaseFormState = {
  insumo_id: '',
  data_compra: '',
  quantidade_comprada: '',
  valor_pago: '',
  observacoes: '',
  lancar_financeiro: false,
};

function parseNum(value: string): number {
  const parsed = parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [compras, setCompras] = useState<CompraInsumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('todos');
  const [stockFilter, setStockFilter] = useState<'todos' | StockTrafficLight>(
    'todos'
  );

  // Modal de Cadastro / Edição de Insumo
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Insumo | null>(null);
  const [form, setForm] = useState<InsumoFormState>(initialForm);
  const [saving, setSaving] = useState(false);

  // Modal de Registrar Compra (Entrada de Estoque)
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchaseForm, setPurchaseForm] =
    useState<PurchaseFormState>(initialPurchaseForm);
  const [savingPurchase, setSavingPurchase] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchInsumos() {
      try {
        const supabase = createClient();
        const [insRes, compRes] = await Promise.all([
          supabase
            .from('insumos')
            .select('*')
            .order('nome', { ascending: true }),
          supabase
            .from('compras_insumos')
            .select('*, insumos(id, nome, unidade)')
            .order('data_compra', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(12),
        ]);

        if (insRes.error) throw insRes.error;
        if (!cancelled) {
          setInsumos((insRes.data as Insumo[]) ?? []);
          if (!compRes.error) {
            setCompras((compRes.data as CompraInsumo[]) ?? []);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? `Erro ao carregar insumos: ${err.message}`
                : 'Erro ao carregar insumos.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchInsumos();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const insumosComStatus = useMemo(() => {
    return insumos.map((item) => ({
      item,
      stock: getStockStatus({
        estoque_atual: Number(item.estoque_atual),
        conteudo_embalagem: Number(item.conteudo_embalagem),
        estoque_minimo: Number(item.estoque_minimo),
      }),
    }));
  }, [insumos]);

  const stockCounts = useMemo(() => {
    let saudavel = 0;
    let baixo = 0;
    let urgente = 0;
    for (const entry of insumosComStatus) {
      if (entry.stock.status === 'urgente') urgente += 1;
      else if (entry.stock.status === 'baixo') baixo += 1;
      else saudavel += 1;
    }
    return { saudavel, baixo, urgente };
  }, [insumosComStatus]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return insumosComStatus.filter(({ item, stock }) => {
      const matchesUnit =
        unitFilter === 'todos' || item.unidade === unitFilter;
      const matchesStock =
        stockFilter === 'todos' || stock.status === stockFilter;
      const matchesQuery =
        !query ||
        item.nome.toLowerCase().includes(query) ||
        (item.marca ?? '').toLowerCase().includes(query) ||
        (item.fornecedor ?? '').toLowerCase().includes(query);
      return matchesUnit && matchesStock && matchesQuery;
    });
  }, [insumosComStatus, search, unitFilter, stockFilter]);

  const previewUnitCost = useMemo(() => {
    const conteudo = parseNum(form.conteudo_embalagem);
    const preco = parseNum(form.preco_embalagem);
    if (!conteudo || conteudo <= 0 || preco < 0) {
      return 0;
    }
    return preco / conteudo;
  }, [form.conteudo_embalagem, form.preco_embalagem]);

  // Preview dinâmico da compra (novo estoque + novo custo médio ponderado)
  const selectedPurchaseInsumo = useMemo(
    () => insumos.find((i) => i.id === purchaseForm.insumo_id) ?? null,
    [insumos, purchaseForm.insumo_id]
  );

  const purchasePreview = useMemo(() => {
    if (!selectedPurchaseInsumo) return null;
    const qtd = parseNum(purchaseForm.quantidade_comprada);
    const valor = parseNum(purchaseForm.valor_pago);
    if (qtd <= 0 || valor < 0) return null;

    const calc = calculatePurchaseAverageCost({
      estoqueAtual: Number(selectedPurchaseInsumo.estoque_atual),
      custoUnitarioAtual: Number(selectedPurchaseInsumo.custo_unitario),
      conteudoEmbalagem: Number(selectedPurchaseInsumo.conteudo_embalagem),
      quantidadeComprada: qtd,
      valorPago: valor,
    });

    const newStockStatus = getStockStatus({
      estoque_atual: calc.novoEstoque,
      conteudo_embalagem: Number(selectedPurchaseInsumo.conteudo_embalagem),
      estoque_minimo: Number(selectedPurchaseInsumo.estoque_minimo),
    });

    return { calc, newStockStatus };
  }, [
    selectedPurchaseInsumo,
    purchaseForm.quantidade_comprada,
    purchaseForm.valor_pago,
  ]);

  function openNewModal() {
    setEditing(null);
    setForm(initialForm);
    setModalOpen(true);
  }

  function openEditModal(item: Insumo) {
    setEditing(item);
    setForm({
      nome: item.nome,
      unidade: item.unidade,
      conteudo_embalagem: String(item.conteudo_embalagem),
      preco_embalagem: String(item.preco_embalagem),
      marca: item.marca ?? '',
      fornecedor: item.fornecedor ?? '',
      estoque_atual: String(item.estoque_atual ?? 0),
      estoque_minimo: String(item.estoque_minimo ?? 0),
    });
    setModalOpen(true);
  }

  function openPurchaseModal(preselected?: Insumo) {
    const target = preselected ?? insumos[0];
    setPurchaseForm({
      insumo_id: target?.id ?? '',
      data_compra: getTodayISO(),
      quantidade_comprada: target ? String(target.conteudo_embalagem) : '',
      valor_pago: target ? String(target.preco_embalagem) : '',
      observacoes: '',
      lancar_financeiro: false,
    });
    setPurchaseModalOpen(true);
  }

  function handleSelectPurchaseInsumo(insumoId: string) {
    const found = insumos.find((i) => i.id === insumoId);
    setPurchaseForm((prev) => ({
      ...prev,
      insumo_id: insumoId,
      quantidade_comprada: found ? String(found.conteudo_embalagem) : '',
      valor_pago: found ? String(found.preco_embalagem) : '',
    }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const conteudo = parseNum(form.conteudo_embalagem);
    const preco = parseNum(form.preco_embalagem);
    const estoqueAtual = parseNum(form.estoque_atual);
    const estoqueMinimo = parseNum(form.estoque_minimo);

    if (!form.nome.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome do insumo.' });
      return;
    }
    if (conteudo <= 0) {
      setFeedback({
        type: 'error',
        message: 'O conteúdo da embalagem deve ser maior que zero.',
      });
      return;
    }
    if (preco < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um preço válido para a embalagem.',
      });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        nome: form.nome.trim(),
        unidade: form.unidade,
        conteudo_embalagem: conteudo,
        preco_embalagem: preco,
        marca: form.marca.trim() || null,
        fornecedor: form.fornecedor.trim() || null,
        estoque_atual: Math.round(estoqueAtual * 10000) / 10000,
        estoque_minimo: Math.max(0, estoqueMinimo),
      };

      if (editing) {
        const { error } = await supabase
          .from('insumos')
          .update(payload)
          .eq('id', editing.id);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Insumo "${payload.nome}" atualizado! As receitas que usam este item foram recalculadas automaticamente.`,
        });
      } else {
        const { error } = await supabase.from('insumos').insert(payload);
        if (error) throw error;
        setFeedback({
          type: 'success',
          message: `Insumo "${payload.nome}" cadastrado com sucesso!`,
        });
      }

      setModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao salvar insumo.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePurchase(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (!selectedPurchaseInsumo) {
      setFeedback({ type: 'error', message: 'Selecione o insumo comprado.' });
      return;
    }

    const qtdComprada = parseNum(purchaseForm.quantidade_comprada);
    const valorPago = parseNum(purchaseForm.valor_pago);

    if (qtdComprada <= 0) {
      setFeedback({
        type: 'error',
        message: 'A quantidade comprada deve ser maior que zero.',
      });
      return;
    }
    if (valorPago < 0) {
      setFeedback({
        type: 'error',
        message: 'Informe um valor pago válido.',
      });
      return;
    }

    setSavingPurchase(true);
    try {
      const supabase = createClient();

      // Lê o registro mais recente do insumo antes de calcular para evitar saldo desatualizado
      const { data: freshInsumo, error: fetchErr } = await supabase
        .from('insumos')
        .select('*')
        .eq('id', selectedPurchaseInsumo.id)
        .single();
      if (fetchErr || !freshInsumo) {
        throw fetchErr ?? new Error('Insumo não encontrado.');
      }

      const calc = calculatePurchaseAverageCost({
        estoqueAtual: Number(freshInsumo.estoque_atual),
        custoUnitarioAtual: Number(freshInsumo.custo_unitario),
        conteudoEmbalagem: Number(freshInsumo.conteudo_embalagem),
        quantidadeComprada: qtdComprada,
        valorPago,
      });

      const dataCompra = purchaseForm.data_compra || getTodayISO();

      // 1. Grava o histórico da compra
      const { error: insertCompraErr } = await supabase
        .from('compras_insumos')
        .insert({
          insumo_id: selectedPurchaseInsumo.id,
          data_compra: dataCompra,
          quantidade_comprada: Math.round(qtdComprada * 10000) / 10000,
          valor_pago: Math.round(valorPago * 100) / 100,
          observacoes: purchaseForm.observacoes.trim() || null,
        });
      if (insertCompraErr) throw insertCompraErr;

      // 2. Atualiza estoque_atual e preco_embalagem (atualiza custo_unitario médio automaticamente)
      const { error: updateInsumoErr } = await supabase
        .from('insumos')
        .update({
          estoque_atual: calc.novoEstoque,
          preco_embalagem: calc.novoPrecoEmbalagem,
        })
        .eq('id', selectedPurchaseInsumo.id);
      if (updateInsumoErr) throw updateInsumoErr;

      // 3. Opcionalmente lança a despesa no Financeiro
      if (purchaseForm.lancar_financeiro && valorPago > 0) {
        const { error: finErr } = await supabase.from('financeiro').insert({
          data_lancamento: dataCompra,
          tipo: 'despesa',
          categoria: 'Compra de Insumos',
          descricao: `Compra: ${selectedPurchaseInsumo.nome} (${formatNumber(
            qtdComprada,
            2
          )} ${selectedPurchaseInsumo.unidade})`,
          valor: Math.round(valorPago * 100) / 100,
          status: 'pago',
          observacoes: purchaseForm.observacoes.trim() || null,
        });
        if (finErr) throw finErr;
      }

      setFeedback({
        type: 'success',
        message: `Compra registrada! "${selectedPurchaseInsumo.nome}" agora tem ${formatNumber(
          calc.novoEstoque,
          2
        )} ${selectedPurchaseInsumo.unidade} em estoque e custo médio atualizado para ${formatUnitCost(
          calc.novoCustoUnitario
        )}/${selectedPurchaseInsumo.unidade}.`,
      });

      setPurchaseModalOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao registrar compra.',
      });
    } finally {
      setSavingPurchase(false);
    }
  }

  async function handleDelete(item: Insumo) {
    const confirmed = window.confirm(
      `Tem certeza que deseja excluir o insumo "${item.nome}"?`
    );
    if (!confirmed) return;

    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('insumos')
        .delete()
        .eq('id', item.id);

      if (error) {
        if (error.code === '23503') {
          throw new Error(
            `Não é possível excluir "${item.nome}" porque ele está sendo usado em uma ou mais receitas. Remova-o das receitas primeiro.`
          );
        }
        throw error;
      }

      setFeedback({
        type: 'success',
        message: `Insumo "${item.nome}" excluído.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Erro ao excluir insumo.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2b1b17]">
            Insumos & Controle de Estoque
          </h1>
          <p className="text-sm text-[#6e5a53] mt-1">
            Registre compras, acompanhe sobras em tempo real e receba alertas de
            reposição antes de faltar ingrediente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={insumos.length === 0}
            onClick={() => openPurchaseModal()}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Registrar Compra</span>
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-md transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Insumo</span>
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

      {/* Cards do Semáforo de Estoque (clicáveis para filtrar) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStockFilter('todos')}
          className={`text-left bg-white rounded-2xl border p-5 flex items-center gap-4 transition-all cursor-pointer ${
            stockFilter === 'todos'
              ? 'border-brand ring-2 ring-brand/15 shadow-xs'
              : 'border-[#eae0d5] hover:border-brand/40'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <Boxes className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Insumos Cadastrados
            </p>
            <p className="text-2xl font-extrabold text-[#2b1b17] mt-0.5">
              {insumos.length}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter(stockFilter === 'saudavel' ? 'todos' : 'saudavel')
          }
          className={`text-left bg-white rounded-2xl border p-5 flex items-center gap-4 transition-all cursor-pointer ${
            stockFilter === 'saudavel'
              ? 'border-emerald-500 ring-2 ring-emerald-500/15 shadow-xs'
              : 'border-[#eae0d5] hover:border-emerald-300'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Estoque Saudável
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 mt-0.5">
              {stockCounts.saudavel}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter(stockFilter === 'baixo' ? 'todos' : 'baixo')
          }
          className={`text-left bg-white rounded-2xl border p-5 flex items-center gap-4 transition-all cursor-pointer ${
            stockFilter === 'baixo'
              ? 'border-amber-500 ring-2 ring-amber-500/15 shadow-xs'
              : 'border-[#eae0d5] hover:border-amber-300'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8c766d]">
              Estoque Baixo (&lt; 20%)
            </p>
            <p className="text-2xl font-extrabold text-amber-700 mt-0.5">
              {stockCounts.baixo}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter(stockFilter === 'urgente' ? 'todos' : 'urgente')
          }
          className={`text-left rounded-2xl border p-5 flex items-center gap-4 transition-all cursor-pointer ${
            stockCounts.urgente > 0
              ? stockFilter === 'urgente'
                ? 'bg-red-50 border-red-500 ring-2 ring-red-500/20 shadow-xs'
                : 'bg-red-50/50 border-red-200 hover:border-red-400'
              : stockFilter === 'urgente'
              ? 'bg-white border-red-400 ring-2 ring-red-400/15'
              : 'bg-white border-[#eae0d5] hover:border-red-200'
          }`}
        >
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              stockCounts.urgente > 0
                ? 'bg-red-100 text-red-600 animate-pulse'
                : 'bg-red-50 text-red-500'
            }`}
          >
            <Flame className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-red-700">
              Comprar Urgente (≤ 0)
            </p>
            <p className="text-2xl font-extrabold text-red-700 mt-0.5">
              {stockCounts.urgente}
            </p>
          </div>
        </button>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-[#eae0d5] p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9c867c] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, marca ou fornecedor..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
          >
            <option value="todos">Todas as unidades</option>
            {UNIDADES.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>

          <select
            value={stockFilter}
            onChange={(e) =>
              setStockFilter(e.target.value as 'todos' | StockTrafficLight)
            }
            className="px-4 py-2.5 rounded-xl border border-[#e5d9cc] bg-[#fcfaf7] text-sm font-medium text-[#2b1b17] focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
          >
            <option value="todos">Todos os status</option>
            <option value="urgente">🔴 Comprar Urgente</option>
            <option value="baixo">🟡 Estoque Baixo (&lt; 20%)</option>
            <option value="saudavel">🟢 Saudável</option>
          </select>
        </div>
      </div>

      {/* Tabela de Insumos */}
      {loading ? (
        <LoadingState message="Carregando seus insumos..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title={
            insumos.length === 0
              ? 'Nenhum insumo cadastrado ainda'
              : 'Nenhum insumo encontrado'
          }
          description={
            insumos.length === 0
              ? 'Cadastre seus ingredientes (como leite condensado, creme de leite, açúcar, saquinhos) para montar suas receitas e controlar o estoque.'
              : 'Tente alterar os filtros de semáforo ou o termo de busca.'
          }
          actionLabel={
            insumos.length === 0 ? 'Cadastrar Primeiro Insumo' : undefined
          }
          onAction={insumos.length === 0 ? openNewModal : undefined}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#f0e7dd] bg-[#fcfaf7] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3.5 px-5">Insumo</th>
                  <th className="py-3.5 px-4">Embalagem</th>
                  <th className="py-3.5 px-4">Preço Médio Emb.</th>
                  <th className="py-3.5 px-4">Custo Unitário</th>
                  <th className="py-3.5 px-4 min-w-[230px]">
                    Estoque & Semáforo
                  </th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f4ece3] text-sm">
                {filtered.map(({ item, stock }) => {
                  const pctBar = Math.max(
                    0,
                    Math.min(100, stock.percentualEmbalagem)
                  );
                  const isUrgent = stock.status === 'urgente';
                  const isLow = stock.status === 'baixo';

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isUrgent
                          ? 'bg-red-50/35 hover:bg-red-50/60'
                          : isLow
                          ? 'bg-amber-50/25 hover:bg-amber-50/50'
                          : 'hover:bg-[#fdfaf6]'
                      }`}
                    >
                      <td className="py-4 px-5">
                        <p className="font-bold text-[#2b1b17]">{item.nome}</p>
                        {(item.marca || item.fornecedor) && (
                          <p className="text-xs text-[#8c766d] mt-0.5">
                            {[item.marca, item.fornecedor]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-4 font-medium text-[#54413b] whitespace-nowrap">
                        {formatNumber(item.conteudo_embalagem, 2)}{' '}
                        {item.unidade}
                      </td>
                      <td className="py-4 px-4 font-semibold text-[#2b1b17] whitespace-nowrap">
                        {formatCurrency(item.preco_embalagem)}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-brand-soft text-brand font-bold text-xs">
                          {formatUnitCost(item.custo_unitario)} / {item.unidade}
                        </span>
                      </td>
                      <td className="py-4 px-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-extrabold text-sm ${
                                isUrgent
                                  ? 'text-red-700'
                                  : isLow
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {formatNumber(item.estoque_atual, 2)}{' '}
                              {item.unidade}
                            </span>

                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-full border ${
                                isUrgent
                                  ? 'bg-red-100 text-red-700 border-red-300'
                                  : isLow
                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {isUrgent ? (
                                <AlertTriangle className="w-3 h-3 animate-pulse" />
                              ) : isLow ? (
                                <AlertTriangle className="w-3 h-3" />
                              ) : (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              <span>{stock.label}</span>
                            </span>
                          </div>

                          {/* Barra visual do nível em relação à embalagem original */}
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[#efe7de] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isUrgent
                                    ? 'bg-red-500'
                                    : isLow
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                }`}
                                style={{ width: `${pctBar}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-bold text-[#8c766d] whitespace-nowrap">
                              {stock.percentualEmbalagem <= 0
                                ? '0% emb.'
                                : stock.percentualEmbalagem >= 100
                                ? `${formatNumber(
                                    stock.percentualEmbalagem / 100,
                                    1
                                  )} emb.`
                                : `${Math.round(stock.percentualEmbalagem)}% emb.`}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openPurchaseModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors cursor-pointer mr-1"
                            title="Registrar compra deste insumo"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">+ Compra</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-brand hover:bg-brand-soft transition-colors cursor-pointer"
                            title="Editar insumo"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="p-2 rounded-xl text-[#6e5a53] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Excluir insumo"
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

      {/* Histórico Recente de Compras */}
      {compras.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#eae0d5] shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#f0e7dd] bg-[#fcfaf7] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                <History className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-[#2b1b17]">
                  Últimas Compras Registradas
                </h2>
                <p className="text-xs text-[#8c766d]">
                  Entradas recentes que somaram ao estoque e atualizaram o custo
                  médio
                </p>
              </div>
            </div>
            <span className="text-xs font-bold text-[#8c766d]">
              {compras.length} registro(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#f4ece3] text-[11px] font-bold uppercase tracking-wider text-[#8c766d]">
                  <th className="py-3 px-5">Data</th>
                  <th className="py-3 px-4">Insumo</th>
                  <th className="py-3 px-4">Quantidade</th>
                  <th className="py-3 px-4">Valor Pago</th>
                  <th className="py-3 px-5">Custo na Compra</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f6efe7]">
                {compras.map((c) => (
                  <tr key={c.id} className="hover:bg-[#fdfaf6]">
                    <td className="py-3 px-5 font-semibold text-[#54413b] whitespace-nowrap">
                      {formatDate(c.data_compra)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-[#2b1b17]">
                        {c.insumos?.nome ?? 'Insumo'}
                      </p>
                      {c.observacoes && (
                        <p className="text-xs text-[#8c766d]">{c.observacoes}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-bold text-emerald-700 whitespace-nowrap">
                      +{formatNumber(c.quantidade_comprada, 2)}{' '}
                      {c.insumos?.unidade ?? ''}
                    </td>
                    <td className="py-3 px-4 font-bold text-[#2b1b17] whitespace-nowrap">
                      {formatCurrency(c.valor_pago)}
                    </td>
                    <td className="py-3 px-5 text-xs font-semibold text-[#6e5a53] whitespace-nowrap">
                      {formatUnitCost(c.custo_unitario_compra)} /{' '}
                      {c.insumos?.unidade ?? 'un'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Registrar Compra (FASE 3) */}
      <Modal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        title="Registrar Compra de Insumo"
        subtitle="Soma a quantidade ao estoque atual e atualiza automaticamente o custo médio ponderado."
      >
        <form onSubmit={handleSavePurchase} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Qual Insumo? *
            </label>
            <select
              required
              value={purchaseForm.insumo_id}
              onChange={(e) => handleSelectPurchaseInsumo(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-600 text-sm font-semibold text-[#2b1b17]"
            >
              <option value="">Selecione um insumo...</option>
              {insumos.map((ins) => (
                <option key={ins.id} value={ins.id}>
                  {ins.nome} — Estoque atual:{' '}
                  {formatNumber(ins.estoque_atual, 2)} {ins.unidade}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Quantidade ({selectedPurchaseInsumo?.unidade ?? 'un'}) *
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={purchaseForm.quantidade_comprada}
                onChange={(e) =>
                  setPurchaseForm({
                    ...purchaseForm,
                    quantidade_comprada: e.target.value,
                  })
                }
                placeholder="Ex: 1000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-600 text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Valor Pago (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={purchaseForm.valor_pago}
                onChange={(e) =>
                  setPurchaseForm({
                    ...purchaseForm,
                    valor_pago: e.target.value,
                  })
                }
                placeholder="Ex: 29.90"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-600 text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Data da Compra *
              </label>
              <input
                type="date"
                required
                value={purchaseForm.data_compra}
                onChange={(e) =>
                  setPurchaseForm({
                    ...purchaseForm,
                    data_compra: e.target.value,
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-600 text-sm font-semibold"
              />
            </div>
          </div>

          {/* Atalhos rápidos de quantidade por embalagem */}
          {selectedPurchaseInsumo && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#8c766d] font-semibold">
                Atalho embalagem:
              </span>
              {[1, 2, 3].map((mult) => {
                const qty =
                  Number(selectedPurchaseInsumo.conteudo_embalagem) * mult;
                return (
                  <button
                    key={mult}
                    type="button"
                    onClick={() =>
                      setPurchaseForm((prev) => ({
                        ...prev,
                        quantidade_comprada: String(qty),
                      }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#f5efe8] hover:bg-brand-soft hover:text-brand text-[#54413b] font-bold transition-colors cursor-pointer"
                  >
                    {mult}x ({formatNumber(qty, 2)}{' '}
                    {selectedPurchaseInsumo.unidade})
                  </button>
                );
              })}
            </div>
          )}

          {/* Preview em tempo real do novo estoque e custo médio */}
          {selectedPurchaseInsumo && purchasePreview && (
            <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-2.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                Prévia após registrar esta compra
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-white border border-emerald-200/80">
                  <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                    Estoque Atualizado
                  </span>
                  <div className="flex items-center gap-1.5 mt-1 font-extrabold text-[#2b1b17]">
                    <span className="text-[#8c766d]">
                      {formatNumber(selectedPurchaseInsumo.estoque_atual, 2)}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 text-sm">
                      {formatNumber(purchasePreview.calc.novoEstoque, 2)}{' '}
                      {selectedPurchaseInsumo.unidade}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-white border border-emerald-200/80">
                  <span className="text-[10px] font-bold uppercase text-[#8c766d] block">
                    Custo Médio Unitário
                  </span>
                  <div className="flex items-center gap-1.5 mt-1 font-extrabold text-[#2b1b17]">
                    <span className="text-[#8c766d]">
                      {formatUnitCost(selectedPurchaseInsumo.custo_unitario)}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-brand text-sm">
                      {formatUnitCost(purchasePreview.calc.novoCustoUnitario)}/
                      {selectedPurchaseInsumo.unidade}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#8c766d] block mt-0.5">
                    Emb. equiv.:{' '}
                    {formatCurrency(purchasePreview.calc.novoPrecoEmbalagem)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Observação / Local (opcional)
            </label>
            <input
              type="text"
              value={purchaseForm.observacoes}
              onChange={(e) =>
                setPurchaseForm({
                  ...purchaseForm,
                  observacoes: e.target.value,
                })
              }
              placeholder="Ex: Atacadão, Assaí, promoção..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-600 text-sm"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-[#54413b] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={purchaseForm.lancar_financeiro}
              onChange={(e) =>
                setPurchaseForm({
                  ...purchaseForm,
                  lancar_financeiro: e.target.checked,
                })
              }
              className="w-4 h-4 accent-emerald-600 rounded"
            />
            <span>
              Lançar também o valor pago como Despesa no fluxo Financeiro
            </span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#f0e7dd]">
            <button
              type="button"
              onClick={() => setPurchaseModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#6e5a53] hover:bg-[#f5eee6] transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingPurchase}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {savingPurchase ? 'Registrando...' : 'Confirmar Compra'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Cadastro / Edição de Insumo */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Insumo' : 'Novo Insumo'}
        subtitle="Preencha os dados da embalagem comprada para calcular o custo exato."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
              Nome do Ingrediente *
            </label>
            <input
              type="text"
              required
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Ex: Leite Condensado, Açúcar Cristal, Saquinho 5x24..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Unidade *
              </label>
              <select
                value={form.unidade}
                onChange={(e) =>
                  setForm({ ...form, unidade: e.target.value as UnidadeInsumo })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              >
                {UNIDADES.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Conteúdo ({form.unidade}) *
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={form.conteudo_embalagem}
                onChange={(e) =>
                  setForm({ ...form, conteudo_embalagem: e.target.value })
                }
                placeholder="Ex: 395 ou 1000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Preço Embalagem (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.preco_embalagem}
                onChange={(e) =>
                  setForm({ ...form, preco_embalagem: e.target.value })
                }
                placeholder="Ex: 6.50"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>
          </div>

          {/* Preview do custo unitário */}
          <div className="p-4 rounded-2xl bg-brand-soft border border-brand-border flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-white text-brand shadow-xs">
                <Calculator className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-brand">
                  Custo Calculado por Unidade
                </p>
                <p className="text-xs text-[#6e5a53]">
                  Usado automaticamente nas suas receitas
                </p>
              </div>
            </div>
            <p className="text-lg font-extrabold text-brand">
              {formatUnitCost(previewUnitCost)} / {form.unidade}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Marca (opcional)
              </label>
              <input
                type="text"
                value={form.marca}
                onChange={(e) => setForm({ ...form, marca: e.target.value })}
                placeholder="Ex: Piracanjuba, Itambé..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Fornecedor (opcional)
              </label>
              <input
                type="text"
                value={form.fornecedor}
                onChange={(e) =>
                  setForm({ ...form, fornecedor: e.target.value })
                }
                placeholder="Ex: Atacadão, Assaí..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Estoque Atual ({form.unidade})
              </label>
              <input
                type="number"
                step="any"
                value={form.estoque_atual}
                onChange={(e) =>
                  setForm({ ...form, estoque_atual: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#2b1b17] mb-1.5">
                Alerta Mínimo Extra ({form.unidade})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.estoque_minimo}
                onChange={(e) =>
                  setForm({ ...form, estoque_minimo: e.target.value })
                }
                placeholder="Padrão: 20% da embalagem"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e2d6c8] bg-[#fcfaf7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm"
              />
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
                : 'Cadastrar Insumo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

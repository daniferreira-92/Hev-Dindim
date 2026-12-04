-- ============================================================================
-- MIGRAÇÃO 004: Tabela de Vendas + Integração Automática com Financeiro
-- Cole e execute este script no SQL Editor do Supabase.
-- ============================================================================

-- 1. Criar tabela public.vendas
CREATE TABLE IF NOT EXISTS public.vendas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  data_venda DATE NOT NULL DEFAULT CURRENT_DATE,
  quantidade NUMERIC(10, 2) NOT NULL CHECK (quantidade > 0),
  valor_unitario NUMERIC(12, 2) NOT NULL CHECK (valor_unitario >= 0),
  custo_unitario NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario >= 0),
  valor_total NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade * valor_unitario)::NUMERIC, 2)
  ) STORED,
  lucro_estimado NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND(((quantidade * valor_unitario) - (quantidade * custo_unitario))::NUMERIC, 2)
  ) STORED,
  forma_pagamento TEXT NOT NULL DEFAULT 'Pix' CHECK (
    forma_pagamento IN (
      'Pix',
      'Dinheiro',
      'Cartão de Débito',
      'Cartão de Crédito',
      'iFood/Delivery'
    )
  ),
  cliente TEXT,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendas_user_id ON public.vendas(user_id);
CREATE INDEX IF NOT EXISTS idx_vendas_receita_id ON public.vendas(receita_id);
CREATE INDEX IF NOT EXISTS idx_vendas_data ON public.vendas(user_id, data_venda DESC);

DROP TRIGGER IF EXISTS set_vendas_updated_at ON public.vendas;
CREATE TRIGGER set_vendas_updated_at
  BEFORE UPDATE ON public.vendas
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- 2. Vincular lançamentos financeiros às vendas (ON DELETE CASCADE para estorno automático)
ALTER TABLE public.financeiro
  ADD COLUMN IF NOT EXISTS venda_id UUID REFERENCES public.vendas(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_financeiro_venda_id ON public.financeiro(venda_id);

-- 3. Ativar Row Level Security (RLS) na tabela vendas
ALTER TABLE public.vendas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "vendas_select_own" ON public.vendas;
CREATE POLICY "vendas_select_own" ON public.vendas
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "vendas_insert_own" ON public.vendas;
CREATE POLICY "vendas_insert_own" ON public.vendas
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "vendas_update_own" ON public.vendas;
CREATE POLICY "vendas_update_own" ON public.vendas
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "vendas_delete_own" ON public.vendas;
CREATE POLICY "vendas_delete_own" ON public.vendas
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

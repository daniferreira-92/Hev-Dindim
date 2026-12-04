-- ============================================================================
-- MIGRAÇÃO 005: Vendas com Múltiplos Sabores (venda_itens) e Desconto no Pedido
-- Seguro para rodar tanto após a Migração 004 quanto repetidamente.
-- Cole e execute este script no SQL Editor do Supabase.
-- ============================================================================

-- 1. Criar tabela venda_itens (cada linha/sabor de um pedido de venda)
CREATE TABLE IF NOT EXISTS public.venda_itens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  venda_id UUID NOT NULL REFERENCES public.vendas(id) ON DELETE CASCADE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  quantidade NUMERIC(10, 2) NOT NULL CHECK (quantidade > 0),
  valor_unitario NUMERIC(12, 2) NOT NULL CHECK (valor_unitario >= 0),
  custo_unitario NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario >= 0),
  subtotal NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade * valor_unitario)::NUMERIC, 2)
  ) STORED,
  custo_total NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade * custo_unitario)::NUMERIC, 2)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_venda_itens_user_id ON public.venda_itens(user_id);
CREATE INDEX IF NOT EXISTS idx_venda_itens_venda_id ON public.venda_itens(venda_id);
CREATE INDEX IF NOT EXISTS idx_venda_itens_receita_id ON public.venda_itens(receita_id);

DROP TRIGGER IF EXISTS set_venda_itens_updated_at ON public.venda_itens;
CREATE TRIGGER set_venda_itens_updated_at
  BEFORE UPDATE ON public.venda_itens
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- 2. Migrar estrutura de public.vendas (caso ainda esteja no formato de sabor único)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'vendas'
      AND column_name = 'receita_id'
  ) THEN
    ALTER TABLE public.vendas
      ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS desconto NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS custo_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS total_unidades NUMERIC(10, 2) NOT NULL DEFAULT 0;

    -- Preserva vendas já existentes movendo o sabor para venda_itens
    INSERT INTO public.venda_itens (
      user_id,
      venda_id,
      receita_id,
      quantidade,
      valor_unitario,
      custo_unitario
    )
    SELECT
      v.user_id,
      v.id,
      v.receita_id,
      v.quantidade,
      v.valor_unitario,
      v.custo_unitario
    FROM public.vendas v
    WHERE v.receita_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.venda_itens vi WHERE vi.venda_id = v.id
      );

    UPDATE public.vendas
    SET
      subtotal = ROUND((quantidade * valor_unitario)::NUMERIC, 2),
      custo_total = ROUND((quantidade * custo_unitario)::NUMERIC, 2),
      total_unidades = quantidade,
      desconto = COALESCE(desconto, 0)
    WHERE receita_id IS NOT NULL;

    -- Remove colunas antigas de item único para recriar totais baseados no pedido
    ALTER TABLE public.vendas
      DROP COLUMN IF EXISTS valor_total,
      DROP COLUMN IF EXISTS lucro_estimado,
      DROP COLUMN IF EXISTS receita_id,
      DROP COLUMN IF EXISTS quantidade,
      DROP COLUMN IF EXISTS valor_unitario,
      DROP COLUMN IF EXISTS custo_unitario;
  END IF;
END $$;

-- 3. Garantir colunas de resumo e colunas geradas de Total Final e Lucro Estimado em vendas
ALTER TABLE public.vendas
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  ADD COLUMN IF NOT EXISTS desconto NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
  ADD COLUMN IF NOT EXISTS custo_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (custo_total >= 0),
  ADD COLUMN IF NOT EXISTS total_unidades NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_unidades >= 0);

ALTER TABLE public.vendas
  ADD COLUMN IF NOT EXISTS valor_total NUMERIC(12, 2) GENERATED ALWAYS AS (
    GREATEST(ROUND((subtotal - desconto)::NUMERIC, 2), 0.00)
  ) STORED;

ALTER TABLE public.vendas
  ADD COLUMN IF NOT EXISTS lucro_estimado NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((GREATEST(subtotal - desconto, 0) - custo_total)::NUMERIC, 2)
  ) STORED;

-- 4. Ativar Row Level Security (RLS) em venda_itens
ALTER TABLE public.venda_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "venda_itens_select_own" ON public.venda_itens;
CREATE POLICY "venda_itens_select_own" ON public.venda_itens
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "venda_itens_insert_own" ON public.venda_itens;
CREATE POLICY "venda_itens_insert_own" ON public.venda_itens
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "venda_itens_update_own" ON public.venda_itens;
CREATE POLICY "venda_itens_update_own" ON public.venda_itens
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "venda_itens_delete_own" ON public.venda_itens;
CREATE POLICY "venda_itens_delete_own" ON public.venda_itens
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

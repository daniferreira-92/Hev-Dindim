-- ============================================================================
-- MIGRAÇÃO 011: Controle de Estoque de Insumos, Sobras e Registro de Compras
-- 1. Garante a coluna `estoque_atual` (numeric, padrão 0) em `public.insumos`
--    e remove qualquer restrição `estoque_atual >= 0` para permitir saldo
--    negativo (alerta vermelho "Comprar Urgente" ao lançar lotes sem entrada).
-- 2. Cria a tabela `public.compras_insumos` para registrar entradas de estoque,
--    valor pago, data e histórico de compras (Fase 3).
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Garantir coluna `estoque_atual` na tabela `public.insumos`
ALTER TABLE public.insumos
  ADD COLUMN IF NOT EXISTS estoque_atual NUMERIC(12, 4) NOT NULL DEFAULT 0;

-- Remover restrição CHECK que impedia estoque negativo (caso exista do schema inicial)
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.insumos'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%estoque_atual%'
  LOOP
    EXECUTE format('ALTER TABLE public.insumos DROP CONSTRAINT IF EXISTS %I', v_constraint);
  END LOOP;
END $$;

-- 2. Criar tabela de histórico de compras de insumos (Entrada de Estoque)
CREATE TABLE IF NOT EXISTS public.compras_insumos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  insumo_id UUID NOT NULL REFERENCES public.insumos(id) ON DELETE CASCADE,
  data_compra DATE NOT NULL DEFAULT CURRENT_DATE,
  quantidade_comprada NUMERIC(12, 4) NOT NULL CHECK (quantidade_comprada > 0),
  valor_pago NUMERIC(12, 2) NOT NULL CHECK (valor_pago >= 0),
  custo_unitario_compra NUMERIC(14, 6) GENERATED ALWAYS AS (
    ROUND((valor_pago / quantidade_comprada)::NUMERIC, 6)
  ) STORED,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_compras_insumos_user_id ON public.compras_insumos(user_id);
CREATE INDEX IF NOT EXISTS idx_compras_insumos_insumo_id ON public.compras_insumos(insumo_id);
CREATE INDEX IF NOT EXISTS idx_compras_insumos_data ON public.compras_insumos(user_id, data_compra DESC);

DROP TRIGGER IF EXISTS set_compras_insumos_updated_at ON public.compras_insumos;
CREATE TRIGGER set_compras_insumos_updated_at
  BEFORE UPDATE ON public.compras_insumos
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- 3. Segurança (RLS) para `public.compras_insumos`
ALTER TABLE public.compras_insumos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "compras_insumos_select_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_select_own" ON public.compras_insumos
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "compras_insumos_insert_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_insert_own" ON public.compras_insumos
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "compras_insumos_update_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_update_own" ON public.compras_insumos
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "compras_insumos_delete_own" ON public.compras_insumos;
CREATE POLICY "compras_insumos_delete_own" ON public.compras_insumos
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

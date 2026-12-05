-- ============================================================================
-- MIGRAÇÃO 009: Controle de Envios / Distribuição para Comércios +
--               Estoque Atual no Freezer (View + Trava de Estoque)
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Criar tabela public.envios
CREATE TABLE IF NOT EXISTS public.envios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data_envio DATE NOT NULL DEFAULT CURRENT_DATE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  quantidade_enviada INTEGER NOT NULL CHECK (quantidade_enviada > 0),
  destino TEXT NOT NULL,
  valor_venda_unidade NUMERIC(12, 2) NOT NULL CHECK (valor_venda_unidade >= 0),
  custo_unitario_snapshot NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario_snapshot >= 0),
  faturamento_previsto NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade_enviada * valor_venda_unidade)::NUMERIC, 2)
  ) STORED,
  custo_total_envio NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND((quantidade_enviada * custo_unitario_snapshot)::NUMERIC, 2)
  ) STORED,
  lucro_estimado NUMERIC(12, 2) GENERATED ALWAYS AS (
    ROUND(((quantidade_enviada * valor_venda_unidade) - (quantidade_enviada * custo_unitario_snapshot))::NUMERIC, 2)
  ) STORED,
  status_pagamento TEXT NOT NULL DEFAULT 'pendente' CHECK (status_pagamento IN ('pendente', 'pago')),
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_envios_user_id ON public.envios(user_id);
CREATE INDEX IF NOT EXISTS idx_envios_receita_id ON public.envios(receita_id);
CREATE INDEX IF NOT EXISTS idx_envios_data ON public.envios(user_id, data_envio DESC);
CREATE INDEX IF NOT EXISTS idx_envios_destino ON public.envios(user_id, destino);
CREATE INDEX IF NOT EXISTS idx_envios_status ON public.envios(user_id, status_pagamento);

DROP TRIGGER IF EXISTS set_envios_updated_at ON public.envios;
CREATE TRIGGER set_envios_updated_at
  BEFORE UPDATE ON public.envios
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- 2. Ativar Row Level Security (RLS) na tabela envios
ALTER TABLE public.envios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "envios_select_own" ON public.envios;
CREATE POLICY "envios_select_own" ON public.envios
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "envios_insert_own" ON public.envios;
CREATE POLICY "envios_insert_own" ON public.envios
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "envios_update_own" ON public.envios;
CREATE POLICY "envios_update_own" ON public.envios
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "envios_delete_own" ON public.envios;
CREATE POLICY "envios_delete_own" ON public.envios
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- 3. Trava de Estoque no Freezer (impede enviar mais do que o produzido disponível)
CREATE OR REPLACE FUNCTION public.validar_estoque_freezer_envio()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_produzido NUMERIC := 0;
  v_total_enviado NUMERIC := 0;
  v_disponivel NUMERIC := 0;
BEGIN
  SELECT COALESCE(SUM(p.quantidade_real), 0)
  INTO v_total_produzido
  FROM public.producao p
  WHERE p.user_id = NEW.user_id
    AND p.receita_id = NEW.receita_id
    AND p.status <> 'cancelado';

  SELECT COALESCE(SUM(e.quantidade_enviada), 0)
  INTO v_total_enviado
  FROM public.envios e
  WHERE e.user_id = NEW.user_id
    AND e.receita_id = NEW.receita_id
    AND (TG_OP = 'INSERT' OR e.id <> OLD.id);

  v_disponivel := v_total_produzido - v_total_enviado;

  IF NEW.quantidade_enviada > v_disponivel THEN
    RAISE EXCEPTION 'Estoque insuficiente no freezer para este sabor. Disponível: % unidade(s), solicitado: % unidade(s).',
      GREATEST(FLOOR(v_disponivel)::INTEGER, 0),
      NEW.quantidade_enviada;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_estoque_freezer_envio ON public.envios;
CREATE TRIGGER trg_validar_estoque_freezer_envio
  BEFORE INSERT OR UPDATE OF receita_id, quantidade_enviada ON public.envios
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_estoque_freezer_envio();

-- 4. View vw_estoque_freezer: Estoque Atual no Freezer + Custo Real Médio por Sabor
DROP VIEW IF EXISTS public.vw_estoque_freezer;

CREATE VIEW public.vw_estoque_freezer
WITH (security_invoker = TRUE) AS
WITH prod AS (
  SELECT
    p.user_id,
    p.receita_id,
    COALESCE(SUM(p.quantidade_real), 0)::NUMERIC AS total_produzido,
    CASE
      WHEN COALESCE(SUM(p.quantidade_real), 0) > 0 THEN
        ROUND((SUM(p.custo_total_producao) / SUM(p.quantidade_real))::NUMERIC, 4)
      ELSE 0.0000
    END AS custo_unitario_real_lotes
  FROM public.producao p
  WHERE p.status <> 'cancelado'
  GROUP BY p.user_id, p.receita_id
),
env AS (
  SELECT
    e.user_id,
    e.receita_id,
    COALESCE(SUM(e.quantidade_enviada), 0)::NUMERIC AS total_enviado
  FROM public.envios e
  GROUP BY e.user_id, e.receita_id
)
SELECT
  rc.id AS receita_id,
  rc.user_id,
  rc.nome AS nome_receita,
  rc.unidade_rendimento,
  rc.preco_venda_real,
  rc.preco_sugerido_venda,
  COALESCE(prod.total_produzido, 0)::NUMERIC AS total_produzido,
  COALESCE(env.total_enviado, 0)::NUMERIC AS total_enviado,
  (COALESCE(prod.total_produzido, 0) - COALESCE(env.total_enviado, 0))::NUMERIC AS estoque_freezer,
  CASE
    WHEN COALESCE(prod.custo_unitario_real_lotes, 0) > 0 THEN prod.custo_unitario_real_lotes
    ELSE rc.custo_total_unitario
  END AS custo_unitario_real
FROM public.vw_receitas_custos rc
LEFT JOIN prod ON prod.receita_id = rc.id AND prod.user_id = rc.user_id
LEFT JOIN env ON env.receita_id = rc.id AND env.user_id = rc.user_id;

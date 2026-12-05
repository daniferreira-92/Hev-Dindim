-- ============================================================================
-- MIGRAÇÃO 012: Esteira de Distribuição e Estoque
-- Fluxo: Produção -> Estoque em Casa -> Estoque no Comércio -> Vendas
--
-- 1. Cria `public.locais_estoque` (comércios parceiros: Padaria A, Mercadinho B...)
-- 2. Cria `public.transferencias` (envios de casa para cada comércio) + trava DB
-- 3. Atualiza `public.vendas` com `local_id`, `receita_id`, `quantidade_vendida`,
--    `valor_unitario_venda` e `custo_unitario_snapshot` + trava de estoque no comércio
-- 4. Cria as views em tempo real `vw_estoque_casa` e `vw_estoque_comercios`
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABELA: locais_estoque (Comércios Parceiros)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.locais_estoque (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'comercio' CHECK (tipo IN ('casa', 'comercio')),
  responsavel TEXT,
  telefone TEXT,
  endereco TEXT,
  observacoes TEXT,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locais_estoque_user_id ON public.locais_estoque(user_id);
CREATE INDEX IF NOT EXISTS idx_locais_estoque_nome ON public.locais_estoque(user_id, nome);

DROP TRIGGER IF EXISTS set_locais_estoque_updated_at ON public.locais_estoque;
CREATE TRIGGER set_locais_estoque_updated_at
  BEFORE UPDATE ON public.locais_estoque
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.locais_estoque ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "locais_estoque_select_own" ON public.locais_estoque;
CREATE POLICY "locais_estoque_select_own" ON public.locais_estoque
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "locais_estoque_insert_own" ON public.locais_estoque;
CREATE POLICY "locais_estoque_insert_own" ON public.locais_estoque
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "locais_estoque_update_own" ON public.locais_estoque;
CREATE POLICY "locais_estoque_update_own" ON public.locais_estoque
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "locais_estoque_delete_own" ON public.locais_estoque;
CREATE POLICY "locais_estoque_delete_own" ON public.locais_estoque
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. TABELA: transferencias (Envios de Casa -> Comércio)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transferencias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data DATE NOT NULL DEFAULT CURRENT_DATE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  local_id UUID NOT NULL REFERENCES public.locais_estoque(id) ON DELETE RESTRICT,
  quantidade_enviada INTEGER NOT NULL CHECK (quantidade_enviada > 0),
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transferencias_user_id ON public.transferencias(user_id);
CREATE INDEX IF NOT EXISTS idx_transferencias_receita_id ON public.transferencias(receita_id);
CREATE INDEX IF NOT EXISTS idx_transferencias_local_id ON public.transferencias(local_id);
CREATE INDEX IF NOT EXISTS idx_transferencias_data ON public.transferencias(user_id, data DESC);

DROP TRIGGER IF EXISTS set_transferencias_updated_at ON public.transferencias;
CREATE TRIGGER set_transferencias_updated_at
  BEFORE UPDATE ON public.transferencias
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.transferencias ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transferencias_select_own" ON public.transferencias;
CREATE POLICY "transferencias_select_own" ON public.transferencias
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "transferencias_insert_own" ON public.transferencias;
CREATE POLICY "transferencias_insert_own" ON public.transferencias
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "transferencias_update_own" ON public.transferencias;
CREATE POLICY "transferencias_update_own" ON public.transferencias
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "transferencias_delete_own" ON public.transferencias;
CREATE POLICY "transferencias_delete_own" ON public.transferencias
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Trava de segurança: impede transferir mais unidades do que há no Estoque em Casa
CREATE OR REPLACE FUNCTION public.validar_estoque_casa_transferencia()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_produzido NUMERIC := 0;
  v_total_transferido NUMERIC := 0;
  v_disponivel NUMERIC := 0;
BEGIN
  SELECT COALESCE(SUM(p.quantidade_real), 0)
  INTO v_total_produzido
  FROM public.producao p
  WHERE p.user_id = NEW.user_id
    AND p.receita_id = NEW.receita_id
    AND p.status = 'concluido';

  SELECT COALESCE(SUM(t.quantidade_enviada), 0)
  INTO v_total_transferido
  FROM public.transferencias t
  WHERE t.user_id = NEW.user_id
    AND t.receita_id = NEW.receita_id
    AND (TG_OP = 'INSERT' OR t.id <> OLD.id);

  v_disponivel := v_total_produzido - v_total_transferido;

  IF NEW.quantidade_enviada > v_disponivel THEN
    RAISE EXCEPTION 'Estoque insuficiente em casa para este sabor. Disponível no Meu Freezer: % unidade(s), solicitado: % unidade(s).',
      GREATEST(FLOOR(v_disponivel)::INTEGER, 0),
      NEW.quantidade_enviada;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_estoque_casa_transferencia ON public.transferencias;
CREATE TRIGGER trg_validar_estoque_casa_transferencia
  BEFORE INSERT OR UPDATE OF receita_id, quantidade_enviada ON public.transferencias
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_estoque_casa_transferencia();

-- ----------------------------------------------------------------------------
-- 3. ATUALIZAR TABELA: vendas (compatível com vendas existentes + vendas por local)
-- ----------------------------------------------------------------------------
ALTER TABLE public.vendas
  ADD COLUMN IF NOT EXISTS local_id UUID REFERENCES public.locais_estoque(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS receita_id UUID REFERENCES public.receitas(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS quantidade_vendida NUMERIC(10, 2) CHECK (quantidade_vendida IS NULL OR quantidade_vendida > 0),
  ADD COLUMN IF NOT EXISTS valor_unitario_venda NUMERIC(12, 2) CHECK (valor_unitario_venda IS NULL OR valor_unitario_venda >= 0),
  ADD COLUMN IF NOT EXISTS custo_unitario_snapshot NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (custo_unitario_snapshot >= 0);

CREATE INDEX IF NOT EXISTS idx_vendas_local_id ON public.vendas(local_id);
CREATE INDEX IF NOT EXISTS idx_vendas_receita_id ON public.vendas(receita_id);

-- Trava de segurança: impede vender mais unidades do que existem no comércio selecionado
CREATE OR REPLACE FUNCTION public.validar_estoque_comercio_venda()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_transferido NUMERIC := 0;
  v_total_vendido NUMERIC := 0;
  v_disponivel NUMERIC := 0;
BEGIN
  IF NEW.local_id IS NULL OR NEW.receita_id IS NULL OR NEW.quantidade_vendida IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(t.quantidade_enviada), 0)
  INTO v_total_transferido
  FROM public.transferencias t
  WHERE t.user_id = NEW.user_id
    AND t.local_id = NEW.local_id
    AND t.receita_id = NEW.receita_id;

  SELECT COALESCE(SUM(v.quantidade_vendida), 0)
  INTO v_total_vendido
  FROM public.vendas v
  WHERE v.user_id = NEW.user_id
    AND v.local_id = NEW.local_id
    AND v.receita_id = NEW.receita_id
    AND v.quantidade_vendida IS NOT NULL
    AND (TG_OP = 'INSERT' OR v.id <> OLD.id);

  v_disponivel := v_total_transferido - v_total_vendido;

  IF NEW.quantidade_vendida > v_disponivel THEN
    RAISE EXCEPTION 'Estoque insuficiente neste comércio para este sabor. Disponível no local: % unidade(s), solicitado: % unidade(s).',
      GREATEST(FLOOR(v_disponivel)::INTEGER, 0),
      NEW.quantidade_vendida;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_estoque_comercio_venda ON public.vendas;
CREATE TRIGGER trg_validar_estoque_comercio_venda
  BEFORE INSERT OR UPDATE OF local_id, receita_id, quantidade_vendida ON public.vendas
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_estoque_comercio_venda();

-- ----------------------------------------------------------------------------
-- 4. VIEWS EM TEMPO REAL: Estoque em Casa ("Meu Freezer") e Estoque nos Comércios
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.vw_estoque_comercios;
DROP VIEW IF EXISTS public.vw_estoque_casa;

-- 4A. Estoque em Casa = Total Produzido (lotes concluídos) - Total Transferido
CREATE VIEW public.vw_estoque_casa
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
  WHERE p.status = 'concluido'
  GROUP BY p.user_id, p.receita_id
),
transf AS (
  SELECT
    t.user_id,
    t.receita_id,
    COALESCE(SUM(t.quantidade_enviada), 0)::NUMERIC AS total_transferido
  FROM public.transferencias t
  GROUP BY t.user_id, t.receita_id
)
SELECT
  rc.id AS receita_id,
  rc.user_id,
  rc.nome AS nome_receita,
  rc.categoria,
  rc.unidade_rendimento,
  rc.preco_venda_real,
  rc.preco_sugerido_venda,
  COALESCE(prod.total_produzido, 0)::NUMERIC AS total_produzido,
  COALESCE(transf.total_transferido, 0)::NUMERIC AS total_transferido,
  (COALESCE(prod.total_produzido, 0) - COALESCE(transf.total_transferido, 0))::NUMERIC AS estoque_casa,
  CASE
    WHEN COALESCE(prod.custo_unitario_real_lotes, 0) > 0 THEN prod.custo_unitario_real_lotes
    ELSE rc.custo_total_unitario
  END AS custo_unitario_real
FROM public.vw_receitas_custos rc
LEFT JOIN prod ON prod.receita_id = rc.id AND prod.user_id = rc.user_id
LEFT JOIN transf ON transf.receita_id = rc.id AND transf.user_id = rc.user_id;

-- 4B. Estoque no Comércio = Total Transferido para o Local - Total Vendido naquele Local
CREATE VIEW public.vw_estoque_comercios
WITH (security_invoker = TRUE) AS
WITH transf AS (
  SELECT
    t.user_id,
    t.local_id,
    t.receita_id,
    COALESCE(SUM(t.quantidade_enviada), 0)::NUMERIC AS total_transferido,
    MAX(t.data) AS ultima_transferencia
  FROM public.transferencias t
  GROUP BY t.user_id, t.local_id, t.receita_id
),
vend AS (
  SELECT
    v.user_id,
    v.local_id,
    v.receita_id,
    COALESCE(SUM(v.quantidade_vendida), 0)::NUMERIC AS total_vendido,
    COALESCE(SUM(v.valor_total), 0)::NUMERIC AS faturamento_total,
    COALESCE(SUM(v.lucro_estimado), 0)::NUMERIC AS lucro_total
  FROM public.vendas v
  WHERE v.local_id IS NOT NULL
    AND v.receita_id IS NOT NULL
    AND v.quantidade_vendida IS NOT NULL
  GROUP BY v.user_id, v.local_id, v.receita_id
)
SELECT
  t.user_id,
  t.local_id,
  l.nome AS local_nome,
  t.receita_id,
  ec.nome_receita,
  ec.unidade_rendimento,
  ec.preco_venda_real,
  ec.preco_sugerido_venda,
  ec.custo_unitario_real,
  t.total_transferido,
  COALESCE(v.total_vendido, 0)::NUMERIC AS total_vendido,
  (t.total_transferido - COALESCE(v.total_vendido, 0))::NUMERIC AS estoque_comercio,
  COALESCE(v.faturamento_total, 0)::NUMERIC AS faturamento_total,
  COALESCE(v.lucro_total, 0)::NUMERIC AS lucro_total,
  t.ultima_transferencia
FROM transf t
JOIN public.locais_estoque l ON l.id = t.local_id
JOIN public.vw_estoque_casa ec ON ec.receita_id = t.receita_id AND ec.user_id = t.user_id
LEFT JOIN vend v ON v.local_id = t.local_id AND v.receita_id = t.receita_id AND v.user_id = t.user_id;

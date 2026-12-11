-- ============================================================================
-- MIGRAÇÃO 014: Sub-receitas (Produtos Intermediários / Geleias), Custo de Gás
--               em Receitas Base e Estoque de Sub-receitas no Meu Freezer
-- ============================================================================

-- 1. Adiciona coluna `tipo` em `public.receitas` ('produto_final' | 'sub_receita')
ALTER TABLE public.receitas
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'produto_final';

ALTER TABLE public.receitas
  DROP CONSTRAINT IF EXISTS receitas_tipo_check,
  ADD CONSTRAINT receitas_tipo_check CHECK (tipo IN ('produto_final', 'sub_receita'));

-- 2. Adiciona coluna `tipo` em `public.insumos` ('comprado' | 'produzido')
ALTER TABLE public.insumos
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'comprado';

ALTER TABLE public.insumos
  DROP CONSTRAINT IF EXISTS insumos_tipo_check,
  ADD CONSTRAINT insumos_tipo_check CHECK (tipo IN ('comprado', 'produzido'));

-- 3. Cria tabela `public.receita_subreceitas` (vincula dindins às geleias/caldas)
CREATE TABLE IF NOT EXISTS public.receita_subreceitas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE CASCADE,
  sub_receita_id UUID NOT NULL REFERENCES public.receitas(id) ON DELETE RESTRICT,
  quantidade_usada NUMERIC(12, 4) NOT NULL CHECK (quantidade_usada > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT receita_subreceitas_unica UNIQUE (receita_id, sub_receita_id),
  CONSTRAINT receita_subreceitas_sem_auto_referencia CHECK (receita_id <> sub_receita_id)
);

-- Compatibilidade caso tenha sido criada antes com a coluna `quantidade`
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'receita_subreceitas'
      AND column_name = 'quantidade'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'receita_subreceitas'
      AND column_name = 'quantidade_usada'
  ) THEN
    ALTER TABLE public.receita_subreceitas RENAME COLUMN quantidade TO quantidade_usada;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.validar_vinculo_sub_receita()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_tipo_sub TEXT;
BEGIN
  SELECT tipo INTO v_tipo_sub
  FROM public.receitas
  WHERE id = NEW.sub_receita_id;

  IF v_tipo_sub IS DISTINCT FROM 'sub_receita' THEN
    RAISE EXCEPTION 'A receita vinculada em sub_receita_id precisa ter tipo = ''sub_receita''.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_vinculo_sub_receita ON public.receita_subreceitas;
CREATE TRIGGER trg_validar_vinculo_sub_receita
  BEFORE INSERT OR UPDATE ON public.receita_subreceitas
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_vinculo_sub_receita();

CREATE INDEX IF NOT EXISTS idx_receitas_user_tipo ON public.receitas(user_id, tipo);
CREATE INDEX IF NOT EXISTS idx_insumos_user_tipo ON public.insumos(user_id, tipo);
CREATE INDEX IF NOT EXISTS idx_receita_subreceitas_receita_id ON public.receita_subreceitas(receita_id);
CREATE INDEX IF NOT EXISTS idx_receita_subreceitas_sub_receita_id ON public.receita_subreceitas(sub_receita_id);

ALTER TABLE public.receita_subreceitas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuários veem sub-receitas de suas receitas" ON public.receita_subreceitas;
CREATE POLICY "Usuários veem sub-receitas de suas receitas"
  ON public.receita_subreceitas FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários vinculam sub-receitas em suas receitas" ON public.receita_subreceitas;
CREATE POLICY "Usuários vinculam sub-receitas em suas receitas"
  ON public.receita_subreceitas FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.receitas r WHERE r.id = receita_id AND r.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.receitas sr WHERE sr.id = sub_receita_id AND sr.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Usuários atualizam sub-receitas de suas receitas" ON public.receita_subreceitas;
CREATE POLICY "Usuários atualizam sub-receitas de suas receitas"
  ON public.receita_subreceitas FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.receitas r WHERE r.id = receita_id AND r.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.receitas sr WHERE sr.id = sub_receita_id AND sr.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Usuários removem sub-receitas de suas receitas" ON public.receita_subreceitas;
CREATE POLICY "Usuários removem sub-receitas de suas receitas"
  ON public.receita_subreceitas FOR DELETE
  USING (auth.uid() = user_id);

-- 4. Drop seguro na ordem de dependência (evita erro 2BP01)
DROP VIEW IF EXISTS public.vw_estoque_comercios CASCADE;
DROP VIEW IF EXISTS public.vw_estoque_casa CASCADE;
DROP VIEW IF EXISTS public.vw_receitas_custos CASCADE;

-- 5. Recria `vw_receitas_custos` com custos diretos + sub-receitas + gás
CREATE VIEW public.vw_receitas_custos AS
WITH insumos_por_receita AS (
  SELECT
    ri.receita_id,
    COALESCE(SUM(ri.quantidade_usada * i.custo_unitario), 0.00) AS custo_insumos_diretos
  FROM public.receita_ingredientes ri
  LEFT JOIN public.insumos i ON i.id = ri.insumo_id
  GROUP BY ri.receita_id
),
custo_unitario_subreceitas AS (
  SELECT
    sr.id AS sub_receita_id,
    (
      COALESCE(ipr.custo_insumos_diretos, 0.00)
      + CASE
          WHEN sr.requer_fogo THEN COALESCE(cg.custo_gas_por_lote, 0.3000)
          ELSE 0.0000
        END
      + CASE
          WHEN COALESCE(sr.custo_mao_obra_unidade, 0) > 0 THEN (sr.custo_mao_obra_unidade * sr.rendimento)
          ELSE (COALESCE(sr.tempo_preparo_horas, 0) * COALESCE(cg.valor_hora_mao_obra, 1.00))
        END
    ) / NULLIF(sr.rendimento, 0) AS custo_por_unidade_sub
  FROM public.receitas sr
  LEFT JOIN insumos_por_receita ipr ON ipr.receita_id = sr.id
  LEFT JOIN public.configuracoes_globais cg ON cg.id = 1
  WHERE sr.tipo = 'sub_receita'
),
subreceitas_por_receita AS (
  SELECT
    rs.receita_id,
    COALESCE(SUM(rs.quantidade_usada * COALESCE(cus.custo_por_unidade_sub, 0.00)), 0.00) AS custo_sub_receitas_total
  FROM public.receita_subreceitas rs
  LEFT JOIN custo_unitario_subreceitas cus ON cus.sub_receita_id = rs.sub_receita_id
  GROUP BY rs.receita_id
),
base AS (
  SELECT
    r.id,
    r.user_id,
    r.nome,
    r.descricao,
    r.categoria,
    r.tipo,
    r.rendimento,
    r.rendimento_esperado,
    r.unidade_rendimento,
    r.requer_fogo,
    r.tempo_preparo_horas,
    r.margem_lucro_desejada,
    r.preco_venda_real,
    r.custo_mao_obra_unidade AS mao_obra_manual_un,
    r.ativo,
    r.created_at,
    r.updated_at,
    COALESCE(cg.custo_fixo_unitario, 0.0000) AS custo_fixo_un_global,
    COALESCE(cg.custo_gas_por_lote, 0.3000) AS custo_gas_lote_global,
    COALESCE(cg.valor_hora_mao_obra, 1.00) AS valor_hora_mao_obra,
    COALESCE(cg.lucro_minimo_percentual, 20.00) AS lucro_minimo_percentual,
    COALESCE(cg.taxa_cartao_percentual, 4.00) AS taxa_cartao_percentual,
    COALESCE(cg.margem_perdas_percentual, 5.00) AS margem_perdas_percentual,
    COALESCE(cg.markup_padrao_percentual, 100.00) AS markup_padrao_percentual,
    COALESCE(cn.custo_fixo_hora, 0.0000) AS custo_fixo_hora,
    COALESCE(ipr.custo_insumos_diretos, 0.00) AS custo_insumos_diretos,
    COALESCE(spr.custo_sub_receitas_total, 0.00) AS custo_sub_receitas_total,
    (COALESCE(ipr.custo_insumos_diretos, 0.00) + COALESCE(spr.custo_sub_receitas_total, 0.00)) AS custo_insumos_total
  FROM public.receitas r
  LEFT JOIN insumos_por_receita ipr ON ipr.receita_id = r.id
  LEFT JOIN subreceitas_por_receita spr ON spr.receita_id = r.id
  LEFT JOIN public.configuracoes_globais cg ON cg.id = 1
  LEFT JOIN public.configuracoes_negocio cn ON cn.id = 1
),
calculado AS (
  SELECT
    b.*,
    CASE
      WHEN b.tipo = 'sub_receita' THEN (b.custo_insumos_total / NULLIF(b.rendimento, 0))
      ELSE ((b.custo_insumos_total / NULLIF(b.rendimento, 0)) * (1::numeric + (b.margem_perdas_percentual / 100.0)))
    END AS custo_insumos_un_raw,
    CASE
      WHEN b.tipo = 'sub_receita' THEN 0.0000
      ELSE b.custo_fixo_un_global
    END AS custo_fixo_un_raw,
    CASE
      WHEN b.requer_fogo THEN (b.custo_gas_lote_global / NULLIF(b.rendimento, 0))
      ELSE 0.0000
    END AS custo_gas_un_raw,
    CASE
      WHEN (COALESCE(b.mao_obra_manual_un, 0) > 0::numeric) THEN b.mao_obra_manual_un
      ELSE ((COALESCE(b.tempo_preparo_horas, 0) * b.valor_hora_mao_obra) / NULLIF(b.rendimento, 0))
    END AS custo_mao_obra_un_raw
  FROM base b
),
final AS (
  SELECT
    c.*,
    (c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_tempo_un_raw,
    (c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_total_un_raw,
    ((c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) * (1::numeric + (c.markup_padrao_percentual / 100.0))) AS preco_sugerido_raw
  FROM calculado c
),
com_liquido AS (
  SELECT
    f.*,
    (COALESCE(f.preco_venda_real, f.preco_sugerido_raw) * (1::numeric - (f.taxa_cartao_percentual / 100.0))) AS receita_liquida_raw
  FROM final f
)
SELECT
  id,
  user_id,
  nome,
  descricao,
  categoria,
  tipo,
  rendimento,
  rendimento_esperado,
  unidade_rendimento,
  requer_fogo,
  tempo_preparo_horas,
  margem_lucro_desejada,
  preco_venda_real,
  mao_obra_manual_un AS custo_mao_obra_unidade_manual,
  ativo,
  ROUND(custo_fixo_hora, 4) AS custo_fixo_hora,
  ROUND(valor_hora_mao_obra, 4) AS custo_mao_obra_hora,
  ROUND(custo_insumos_diretos, 2) AS custo_insumos_diretos,
  ROUND(custo_sub_receitas_total, 2) AS custo_sub_receitas_total,
  ROUND(custo_insumos_total, 2) AS custo_insumos_total,
  ROUND((custo_total_un_raw * rendimento), 2) AS custo_total,
  ROUND(custo_insumos_un_raw, 4) AS custo_insumos_unidade,
  ROUND(custo_fixo_un_raw, 4) AS custo_fixo_unidade,
  ROUND(custo_gas_un_raw, 4) AS custo_gas_unidade,
  ROUND(custo_mao_obra_un_raw, 4) AS custo_mao_obra_unidade,
  ROUND(custo_tempo_un_raw, 4) AS custo_tempo_unidade,
  ROUND(custo_total_un_raw, 4) AS custo_total_unitario,
  ROUND(custo_total_un_raw, 4) AS custo_unitario,
  ROUND(preco_sugerido_raw, 2) AS preco_sugerido_venda,
  ROUND(receita_liquida_raw, 4) AS receita_liquida_unidade,
  ROUND((receita_liquida_raw - custo_total_un_raw), 2) AS lucro_liquido_unidade,
  CASE
    WHEN (receita_liquida_raw > 0::numeric) THEN ROUND((((receita_liquida_raw - custo_total_un_raw) / receita_liquida_raw) * 100.0), 2)
    ELSE 0.00
  END AS porcentagem_lucro_real,
  created_at,
  updated_at
FROM com_liquido;

-- 6. Recria `vw_estoque_casa` com `tipo` e baixa automática de sub-receitas consumidas
CREATE VIEW public.vw_estoque_casa AS
WITH prod AS (
  SELECT
    p.user_id,
    p.receita_id,
    COALESCE(SUM(p.quantidade_real), 0::numeric) AS total_produzido,
    CASE
      WHEN COALESCE(SUM(p.quantidade_real), 0::numeric) > 0::numeric
        THEN ROUND((SUM(p.custo_total_producao) / SUM(p.quantidade_real)), 4)
      ELSE 0.0000
    END AS custo_unitario_real_lotes
  FROM public.producao p
  WHERE p.status = 'concluido'::text
  GROUP BY p.user_id, p.receita_id
),
transf AS (
  SELECT
    t.user_id,
    t.receita_id,
    COALESCE(SUM(t.quantidade_enviada), 0::bigint)::numeric AS total_transferido
  FROM public.transferencias t
  GROUP BY t.user_id, t.receita_id
),
consumo_subreceitas AS (
  SELECT
    p.user_id,
    rs.sub_receita_id AS receita_id,
    COALESCE(
      SUM(rs.quantidade_usada * (p.quantidade_real / NULLIF(r_final.rendimento, 0))),
      0::numeric
    ) AS total_consumido_producao
  FROM public.producao p
  INNER JOIN public.receitas r_final ON r_final.id = p.receita_id
  INNER JOIN public.receita_subreceitas rs ON rs.receita_id = p.receita_id
  WHERE p.status = 'concluido'::text
  GROUP BY p.user_id, rs.sub_receita_id
)
SELECT
  rc.id AS receita_id,
  rc.user_id,
  rc.nome AS nome_receita,
  rc.categoria,
  rc.tipo,
  rc.unidade_rendimento,
  rc.preco_venda_real,
  rc.preco_sugerido_venda,
  COALESCE(prod.total_produzido, 0::numeric) AS total_produzido,
  COALESCE(transf.total_transferido, 0::numeric) AS total_transferido,
  ROUND(COALESCE(cons.total_consumido_producao, 0::numeric), 4) AS total_consumido_producao,
  ROUND(
    COALESCE(prod.total_produzido, 0::numeric)
    - COALESCE(transf.total_transferido, 0::numeric)
    - COALESCE(cons.total_consumido_producao, 0::numeric),
    4
  ) AS estoque_casa,
  CASE
    WHEN COALESCE(prod.custo_unitario_real_lotes, 0::numeric) > 0::numeric
      THEN prod.custo_unitario_real_lotes
    ELSE rc.custo_total_unitario
  END AS custo_unitario_real
FROM public.vw_receitas_custos rc
LEFT JOIN prod ON (prod.receita_id = rc.id AND prod.user_id = rc.user_id)
LEFT JOIN transf ON (transf.receita_id = rc.id AND transf.user_id = rc.user_id)
LEFT JOIN consumo_subreceitas cons ON (cons.receita_id = rc.id AND cons.user_id = rc.user_id);

-- 7. Recria `vw_estoque_comercios` dependente de `vw_estoque_casa`
CREATE VIEW public.vw_estoque_comercios AS
WITH transf AS (
  SELECT
    t_1.user_id,
    t_1.local_id,
    t_1.receita_id,
    COALESCE(SUM(t_1.quantidade_enviada), 0::bigint)::numeric AS total_transferido,
    MAX(t_1.data) AS ultima_transferencia
  FROM public.transferencias t_1
  GROUP BY t_1.user_id, t_1.local_id, t_1.receita_id
),
vend AS (
  SELECT
    v_1.user_id,
    v_1.local_id,
    v_1.receita_id,
    COALESCE(SUM(v_1.quantidade_vendida), 0::numeric) AS total_vendido,
    COALESCE(SUM(v_1.valor_total), 0::numeric) AS faturamento_total,
    COALESCE(SUM(v_1.lucro_estimado), 0::numeric) AS lucro_total
  FROM public.vendas v_1
  WHERE v_1.local_id IS NOT NULL
    AND v_1.receita_id IS NOT NULL
    AND v_1.quantidade_vendida IS NOT NULL
  GROUP BY v_1.user_id, v_1.local_id, v_1.receita_id
)
SELECT
  t.user_id,
  t.local_id,
  l.nome AS local_nome,
  t.receita_id,
  ec.nome_receita,
  ec.tipo,
  ec.unidade_rendimento,
  ec.preco_venda_real,
  ec.preco_sugerido_venda,
  ec.custo_unitario_real,
  t.total_transferido,
  COALESCE(v.total_vendido, 0::numeric) AS total_vendido,
  (t.total_transferido - COALESCE(v.total_vendido, 0::numeric)) AS estoque_comercio,
  COALESCE(v.faturamento_total, 0::numeric) AS faturamento_total,
  COALESCE(v.lucro_total, 0::numeric) AS lucro_total,
  t.ultima_transferencia
FROM transf t
JOIN public.locais_estoque l ON l.id = t.local_id
JOIN public.vw_estoque_casa ec ON (ec.receita_id = t.receita_id AND ec.user_id = t.user_id)
LEFT JOIN vend v ON (v.local_id = t.local_id AND v.receita_id = t.receita_id AND v.user_id = t.user_id);

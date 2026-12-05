-- ============================================================================
-- MIGRAÇÃO 010: Parâmetros de Segurança Financeira e Alertas de Precificação
-- Adiciona em `configuracoes_globais`:
--   - valor_hora_mao_obra (padrão 1.00)
--   - lucro_minimo_percentual (padrão 20)
--   - taxa_cartao_percentual (padrão 4)
--   - margem_perdas_percentual (padrão 5)
--   - markup_padrao_percentual (padrão 100)
-- E atualiza `vw_receitas_custos` com perdas, mão de obra e receita líquida.
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Acesse o SQL Editor no painel do Supabase
-- 2. Cole todo este script e clique em "Run"
-- ============================================================================

-- 1. Adicionar as novas colunas em public.configuracoes_globais
ALTER TABLE public.configuracoes_globais
  ADD COLUMN IF NOT EXISTS valor_hora_mao_obra NUMERIC(12, 2) NOT NULL DEFAULT 1.00 CHECK (valor_hora_mao_obra >= 0),
  ADD COLUMN IF NOT EXISTS lucro_minimo_percentual NUMERIC(6, 2) NOT NULL DEFAULT 20.00 CHECK (lucro_minimo_percentual >= 0 AND lucro_minimo_percentual <= 100),
  ADD COLUMN IF NOT EXISTS taxa_cartao_percentual NUMERIC(6, 2) NOT NULL DEFAULT 4.00 CHECK (taxa_cartao_percentual >= 0 AND taxa_cartao_percentual < 100),
  ADD COLUMN IF NOT EXISTS margem_perdas_percentual NUMERIC(6, 2) NOT NULL DEFAULT 5.00 CHECK (margem_perdas_percentual >= 0 AND margem_perdas_percentual <= 100),
  ADD COLUMN IF NOT EXISTS markup_padrao_percentual NUMERIC(6, 2) NOT NULL DEFAULT 100.00 CHECK (markup_padrao_percentual >= 0);

-- Garante que o registro único (id = 1) exista com os novos padrões
INSERT INTO public.configuracoes_globais (
  id,
  valor_hora_mao_obra,
  lucro_minimo_percentual,
  taxa_cartao_percentual,
  margem_perdas_percentual,
  markup_padrao_percentual
)
VALUES (1, 1.00, 20.00, 4.00, 5.00, 100.00)
ON CONFLICT (id) DO NOTHING;

-- 2. Atualizar view vw_receitas_custos com a lógica de segurança financeira
DROP VIEW IF EXISTS public.vw_estoque_freezer;
DROP VIEW IF EXISTS public.vw_receitas_custos;

CREATE VIEW public.vw_receitas_custos
WITH (security_invoker = TRUE) AS
WITH base AS (
  SELECT
    r.id,
    r.user_id,
    r.nome,
    r.descricao,
    r.categoria,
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
    COALESCE(cg.custo_fixo_unitario, 0.0000)::NUMERIC AS custo_fixo_un_global,
    COALESCE(cg.custo_gas_por_lote, 0.3000)::NUMERIC AS custo_gas_lote_global,
    COALESCE(cg.valor_hora_mao_obra, 1.00)::NUMERIC AS valor_hora_mao_obra,
    COALESCE(cg.lucro_minimo_percentual, 20.00)::NUMERIC AS lucro_minimo_percentual,
    COALESCE(cg.taxa_cartao_percentual, 4.00)::NUMERIC AS taxa_cartao_percentual,
    COALESCE(cg.margem_perdas_percentual, 5.00)::NUMERIC AS margem_perdas_percentual,
    COALESCE(cg.markup_padrao_percentual, 100.00)::NUMERIC AS markup_padrao_percentual,
    COALESCE(cn.custo_fixo_hora, 0.0000)::NUMERIC AS custo_fixo_hora,
    COALESCE(SUM(ri.quantidade_usada * i.custo_unitario), 0.00)::NUMERIC AS custo_insumos_total
  FROM public.receitas r
  LEFT JOIN public.receita_ingredientes ri ON ri.receita_id = r.id
  LEFT JOIN public.insumos i ON i.id = ri.insumo_id
  LEFT JOIN public.configuracoes_globais cg ON cg.id = 1
  LEFT JOIN public.configuracoes_negocio cn ON cn.id = 1
  GROUP BY
    r.id,
    cg.custo_fixo_unitario,
    cg.custo_gas_por_lote,
    cg.valor_hora_mao_obra,
    cg.lucro_minimo_percentual,
    cg.taxa_cartao_percentual,
    cg.margem_perdas_percentual,
    cg.markup_padrao_percentual,
    cn.custo_fixo_hora
),
calculado AS (
  SELECT
    b.*,
    (b.custo_insumos_total / b.rendimento) AS custo_insumos_un_base,
    ((b.custo_insumos_total / b.rendimento) * (1 + (b.margem_perdas_percentual / 100.0))) AS custo_insumos_un_raw,
    b.custo_fixo_un_global AS custo_fixo_un_raw,
    (CASE WHEN b.requer_fogo THEN b.custo_gas_lote_global / b.rendimento ELSE 0.0000 END) AS custo_gas_un_raw,
    (CASE
      WHEN b.mao_obra_manual_un > 0 THEN b.mao_obra_manual_un
      ELSE ((b.tempo_preparo_horas * b.valor_hora_mao_obra) / b.rendimento)
    END) AS custo_mao_obra_un_raw
  FROM base b
),
final AS (
  SELECT
    c.*,
    (c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_tempo_un_raw,
    (c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) AS custo_total_un_raw,
    ((c.custo_insumos_un_raw + c.custo_fixo_un_raw + c.custo_gas_un_raw + c.custo_mao_obra_un_raw) * (1 + (c.markup_padrao_percentual / 100.0))) AS preco_sugerido_raw
  FROM calculado c
),
com_liquido AS (
  SELECT
    f.*,
    COALESCE(f.preco_venda_real, f.preco_sugerido_raw) AS preco_ativo_raw,
    (COALESCE(f.preco_venda_real, f.preco_sugerido_raw) * (1 - (f.taxa_cartao_percentual / 100.0))) AS receita_liquida_raw
  FROM final f
)
SELECT
  l.id,
  l.user_id,
  l.nome,
  l.descricao,
  l.categoria,
  l.rendimento,
  l.rendimento_esperado,
  l.unidade_rendimento,
  l.requer_fogo,
  l.tempo_preparo_horas,
  l.margem_lucro_desejada,
  l.preco_venda_real,
  l.mao_obra_manual_un AS custo_mao_obra_unidade_manual,
  l.ativo,
  ROUND(l.custo_fixo_hora, 4) AS custo_fixo_hora,
  ROUND(l.valor_hora_mao_obra, 4) AS custo_mao_obra_hora,
  ROUND(l.custo_insumos_total, 2) AS custo_insumos_total,
  ROUND(l.custo_total_un_raw * l.rendimento, 2) AS custo_total,
  ROUND(l.custo_insumos_un_raw, 4) AS custo_insumos_unidade,
  ROUND(l.custo_fixo_un_raw, 4) AS custo_fixo_unidade,
  ROUND(l.custo_gas_un_raw, 4) AS custo_gas_unidade,
  ROUND(l.custo_mao_obra_un_raw, 4) AS custo_mao_obra_unidade,
  ROUND(l.custo_tempo_un_raw, 4) AS custo_tempo_unidade,
  ROUND(l.custo_total_un_raw, 4) AS custo_total_unitario,
  ROUND(l.custo_total_un_raw, 4) AS custo_unitario,
  ROUND(l.preco_sugerido_raw, 2) AS preco_sugerido_venda,
  ROUND(l.receita_liquida_raw, 4) AS receita_liquida_unidade,
  ROUND(l.receita_liquida_raw - l.custo_total_un_raw, 2) AS lucro_liquido_unidade,
  CASE
    WHEN l.receita_liquida_raw > 0 THEN
      ROUND(((l.receita_liquida_raw - l.custo_total_un_raw) / l.receita_liquida_raw) * 100.0, 2)
    ELSE 0.00
  END AS porcentagem_lucro_real,
  l.created_at,
  l.updated_at
FROM com_liquido l;

-- Recriar vw_estoque_freezer (caso a tabela envios já exista)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'envios'
  ) THEN
    EXECUTE $view$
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
    $view$;
  END IF;
END $$;

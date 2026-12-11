export type UnidadeInsumo = 'kg' | 'g' | 'l' | 'ml' | 'un';

export type TipoReceita = 'produto_final' | 'sub_receita';

export type TipoInsumo = 'comprado' | 'produzido';

export type StatusProducao = 'planejado' | 'em_producao' | 'concluido' | 'cancelado';

export type TipoFinanceiro = 'receita' | 'despesa';

export type StatusFinanceiro = 'pago' | 'pendente' | 'cancelado';

export type FormaPagamentoVenda =
  | 'Pix'
  | 'Dinheiro'
  | 'Cartão de Débito'
  | 'Cartão de Crédito'
  | 'iFood/Delivery';

export interface Insumo {
  id: string;
  user_id: string;
  nome: string;
  unidade: UnidadeInsumo;
  conteudo_embalagem: number;
  preco_embalagem: number;
  custo_unitario: number;
  marca: string | null;
  fornecedor: string | null;
  estoque_atual: number;
  estoque_minimo: number;
  tipo?: TipoInsumo;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompraInsumo {
  id: string;
  user_id: string;
  insumo_id: string;
  data_compra: string;
  quantidade_comprada: number;
  valor_pago: number;
  custo_unitario_compra: number;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  insumos?: Pick<Insumo, 'id' | 'nome' | 'unidade'> | null;
}

export interface Receita {
  id: string;
  user_id: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  tipo?: TipoReceita;
  rendimento: number;
  rendimento_esperado: number;
  unidade_rendimento: string;
  requer_fogo: boolean;
  tempo_fogo_minutos?: number;
  tempo_preparo_minutos?: number;
  tempo_preparo_horas: number;
  margem_lucro_desejada: number;
  preco_venda_real: number | null;
  custo_mao_obra_unidade?: number;
  usa_ingrediente_base_estocavel?: boolean;
  ingrediente_base_nome?: string | null;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReceitaComCusto extends Receita {
  custo_mao_obra_unidade_manual?: number;
  custo_fixo_hora: number;
  custo_mao_obra_hora: number;
  custo_insumos_diretos?: number;
  custo_sub_receitas_total?: number;
  custo_insumos_total: number;
  custo_total: number;
  custo_insumos_unidade: number;
  custo_fixo_unidade: number;
  custo_gas_unidade: number;
  custo_mao_obra_unidade: number;
  custo_tempo_unidade: number;
  custo_total_unitario: number;
  custo_unitario: number;
  preco_sugerido_venda: number;
  receita_liquida_unidade?: number;
  lucro_liquido_unidade: number;
  porcentagem_lucro_real: number;
}

export interface ReceitaIngrediente {
  id: string;
  user_id: string;
  receita_id: string;
  insumo_id: string;
  quantidade_usada: number;
  observacao: string | null;
  created_at: string;
  updated_at: string;
  insumos?: Pick<
    Insumo,
    'id' | 'nome' | 'unidade' | 'custo_unitario'
  > & {
    estoque_atual?: number;
    conteudo_embalagem?: number;
  } | null;
}

export interface ReceitaSubReceita {
  id: string;
  user_id: string;
  receita_id: string;
  sub_receita_id: string;
  quantidade_usada: number;
  created_at: string;
}

export interface Producao {
  id: string;
  user_id: string;
  receita_id: string;
  data_producao: string;
  lote: string;
  quantidade_real: number;
  custo_total_insumos_lote: number;
  custo_embalagem_unidade: number;
  custo_fixo_unitario_lote: number;
  custo_gas_unitario_lote: number;
  custo_mao_obra_unitario_lote: number;
  tempo_preparo_horas_lote: number;
  preco_sugerido_unitario: number;
  preco_venda_definido: number;
  custo_total_producao: number;
  valor_unitario_venda: number;
  custo_unitario_real: number;
  faturamento: number;
  lucro: number;
  custo_transporte?: number;
  lucro_liquido?: number;
  status: StatusProducao;
  usou_estoque_previo?: boolean;
  economia_sobras?: number;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  receitas?: Pick<
    Receita,
    | 'id'
    | 'nome'
    | 'tipo'
    | 'unidade_rendimento'
    | 'requer_fogo'
    | 'tempo_fogo_minutos'
    | 'tempo_preparo_minutos'
    | 'tempo_preparo_horas'
  > | null;
}

export interface CustoFixo {
  id: string;
  user_id: string;
  nome: string;
  categoria: string;
  valor_mensal: number;
  dia_vencimento: number | null;
  ativo: boolean;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Financeiro {
  id: string;
  user_id: string;
  data_lancamento: string;
  tipo: TipoFinanceiro;
  categoria: string;
  descricao: string;
  valor: number;
  status: StatusFinanceiro;
  forma_pagamento: string | null;
  producao_id: string | null;
  custo_fixo_id: string | null;
  venda_id?: string | null;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface VendaItem {
  id: string;
  user_id: string;
  venda_id: string;
  receita_id: string;
  quantidade: number;
  valor_unitario: number;
  custo_unitario: number;
  subtotal: number;
  custo_total: number;
  created_at: string;
  updated_at: string;
  receitas?: Pick<Receita, 'id' | 'nome' | 'unidade_rendimento'> | null;
}

export interface Venda {
  id: string;
  user_id: string;
  data_venda: string;
  subtotal: number;
  desconto: number;
  custo_total: number;
  total_unidades: number;
  valor_total: number;
  lucro_estimado: number;
  custo_transporte?: number;
  lucro_liquido?: number;
  forma_pagamento: FormaPagamentoVenda;
  cliente: string | null;
  observacoes: string | null;
  local_id?: string | null;
  receita_id?: string | null;
  quantidade_vendida?: number | null;
  valor_unitario_venda?: number | null;
  custo_unitario_snapshot?: number;
  created_at: string;
  updated_at: string;
  venda_itens?: VendaItem[];
  locais_estoque?: Pick<LocalEstoque, 'id' | 'nome'> | null;
  receitas?: Pick<Receita, 'id' | 'nome' | 'unidade_rendimento'> | null;
}

export interface LocalEstoque {
  id: string;
  user_id: string;
  nome: string;
  tipo: 'casa' | 'comercio';
  responsavel: string | null;
  telefone: string | null;
  endereco: string | null;
  observacoes: string | null;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Transferencia {
  id: string;
  user_id: string;
  data: string;
  receita_id: string;
  local_id: string;
  quantidade_enviada: number;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  receitas?: Pick<Receita, 'id' | 'nome' | 'unidade_rendimento'> | null;
  locais_estoque?: Pick<LocalEstoque, 'id' | 'nome'> | null;
}

export interface EstoqueCasaRow {
  receita_id: string;
  user_id: string;
  nome_receita: string;
  categoria: string | null;
  tipo?: TipoReceita;
  unidade_rendimento: string;
  preco_venda_real: number | null;
  preco_sugerido_venda: number;
  total_produzido: number;
  total_transferido: number;
  total_consumido_producao?: number;
  estoque_casa: number;
  custo_unitario_real: number;
}

export interface EstoqueComercioRow {
  user_id: string;
  local_id: string;
  local_nome: string;
  receita_id: string;
  nome_receita: string;
  tipo?: TipoReceita;
  unidade_rendimento: string;
  preco_venda_real: number | null;
  preco_sugerido_venda: number;
  custo_unitario_real: number;
  total_transferido: number;
  total_vendido: number;
  estoque_comercio: number;
  faturamento_total: number;
  lucro_total: number;
  ultima_transferencia: string | null;
}

export interface Configuracao {
  id: string;
  user_id: string;
  nome_site: string;
  subtitulo_menu: string;
  login_titulo: string;
  login_subtitulo: string;
  tema_id: string;
  cor_primaria: string;
  cor_destaque: string;
  logo_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConfiguracaoNegocio {
  id: number;
  custos_fixos_mensais: number;
  salario_desejado: number;
  dias_trabalhados_mes: number;
  horas_trabalhadas_dia: number;
  total_horas_mes: number;
  custo_fixo_hora: number;
  custo_mao_obra_hora: number;
  created_at: string;
  updated_at: string;
}

export interface ConfiguracaoGlobal {
  id: number;
  fatura_agua: number;
  percentual_rateio_agua: number;
  tarifa_kwh: number;
  consumo_freezer_kwh: number;
  percentual_uso_freezer: number;
  consumo_liquidificador_kwh: number;
  meta_vendas_mensal: number;
  valor_botijao_gas: number;
  custo_gas_por_lote: number;
  custo_gas_por_minuto?: number;
  custo_transporte_fixo_mensal?: number;
  salario_desejado: number;
  dias_trabalhados: number;
  horas_trabalhadas_dia: number;
  valor_hora_mao_obra: number;
  lucro_minimo_percentual: number;
  taxa_cartao_percentual: number;
  margem_perdas_percentual: number;
  markup_padrao_percentual: number;
  custo_agua_mensal: number;
  custo_energia_mensal: number;
  custo_fixo_mensal_total: number;
  custo_fixo_unitario: number;
  custo_mao_obra_hora: number;
  created_at: string;
  updated_at: string;
}

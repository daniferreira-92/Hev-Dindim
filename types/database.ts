export type UnidadeInsumo = 'kg' | 'g' | 'l' | 'ml' | 'un';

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
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Receita {
  id: string;
  user_id: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  rendimento: number;
  unidade_rendimento: string;
  tempo_preparo_horas: number;
  margem_lucro_desejada: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReceitaComCusto extends Receita {
  custo_fixo_hora: number;
  custo_mao_obra_hora: number;
  custo_insumos_total: number;
  custo_total: number;
  custo_insumos_unidade: number;
  custo_fixo_unidade: number;
  custo_mao_obra_unidade: number;
  custo_tempo_unidade: number;
  custo_total_unitario: number;
  custo_unitario: number;
  preco_sugerido_venda: number;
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
  insumos?: Pick<Insumo, 'id' | 'nome' | 'unidade' | 'custo_unitario'> | null;
}

export interface Producao {
  id: string;
  user_id: string;
  receita_id: string;
  data_producao: string;
  lote: string;
  quantidade_real: number;
  custo_total_producao: number;
  valor_unitario_venda: number;
  custo_unitario_real: number;
  faturamento: number;
  lucro: number;
  status: StatusProducao;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  receitas?: Pick<Receita, 'id' | 'nome' | 'unidade_rendimento'> | null;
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
  forma_pagamento: FormaPagamentoVenda;
  cliente: string | null;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
  venda_itens?: VendaItem[];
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

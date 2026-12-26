/**
 * Neutral educational glossary contract for AporteLab (v1.1a).
 *
 * CVM Res. 19/20 compliance: all entries use strictly educational,
 * mathematical and operational explanations without buy/sell recommendations
 * or return guarantees.
 */

export type GlossaryTermKey =
  | 'ciclo_fixo'
  | 'percentual'
  | 'subscricao'
  | 'emolumentos'
  | 'sem_backup'
  | 'yoc'
  | 'bazin'
  | 'graham'
  | 'pvp'
  | 'jcp'
  | 'data_com'
  | 'magic_number'
  | 'caixinha_deposito'
  | 'caixinha_saque'
  | 'action_patch';

export type GlossaryCategory =
  | 'planejamento'
  | 'operacoes'
  | 'indicadores'
  | 'proventos'
  | 'seguranca_ia';

export interface GlossaryEntry {
  key: GlossaryTermKey;
  term: string;
  shortDescription: string;
  detailedDescription: string;
  example?: string;
  category: GlossaryCategory;
  keywords: readonly string[];
}

export const GLOSSARY_CATEGORY_LABELS: Record<GlossaryCategory, string> = {
  planejamento: 'Planejamento e Metas',
  operacoes: 'Operações e Caixa',
  indicadores: 'Critérios e Indicadores',
  proventos: 'Proventos e Renda',
  seguranca_ia: 'Backup e Assistente de IA',
};

export const GLOSSARY_TERMS: Record<GlossaryTermKey, GlossaryEntry> = {
  ciclo_fixo: {
    key: 'ciclo_fixo',
    term: 'Ciclo Fixo (Meta por R$)',
    shortDescription:
      'Você define uma meta em reais (ex.: R$ 5.000) para cada ativo ou para o ciclo da carteira, em vez de trabalhar com porcentagens.',
    detailedDescription:
      'No modo Ciclo Fixo, o foco é preencher valores nominais em reais por ativo (por exemplo, completar R$ 1.000 em cada ativo antes de iniciar um novo ciclo). É útil para quem prefere metas concretas em dinheiro e quer acompanhar o progresso barra por barra.',
    example:
      'Ex.: Meta de R$ 1.000 por ativo em 5 ativos = ciclo total de R$ 5.000.',
    category: 'planejamento',
    keywords: ['meta', 'ciclo', 'valor fixo', 'reais', 'planejamento'],
  },
  percentual: {
    key: 'percentual',
    term: 'Percentual (Peso-Alvo %)',
    shortDescription:
      'Você define qual porcentagem da carteira cada ativo deve representar (ex.: 20% em Ações, 15% em FIIs) e o app calcula o desvio.',
    detailedDescription:
      'No modo Percentual, cada ativo da carteira recebe um peso-alvo cuja soma idealmente fecha em 100%. Conforme os preços mudam ou novos aportes entram, o AporteLab mostra quais ativos estão abaixo ou acima da faixa de tolerância configurada por você.',
    example:
      'Ex.: Peso-alvo de 10% com peso atual de 7% indica desvio de -3 pontos percentuais.',
    category: 'planejamento',
    keywords: ['peso', 'alocacao', 'rebalanceamento', 'porcentagem', 'desvio'],
  },
  subscricao: {
    key: 'subscricao',
    term: 'Subscrição',
    shortDescription:
      'Direito de adquirir novas cotas ou ações diretamente em uma oferta do emissor, normalmente por um preço definido no prospecto.',
    detailedDescription:
      'Na subscrição, o investidor que já possui o ativo na data de corte pode exercer o direito de adquirir novas cotas/ações. No AporteLab, registrar uma ordem como Subscrição mantém o cálculo exato do preço médio e separa esse lançamento das compras comuns no mercado secundário.',
    example:
      'Ex.: Exercer subscrição de 20 novas cotas de um FII a R$ 98,50 cada.',
    category: 'operacoes',
    keywords: ['oferta', 'emissao', 'direito', 'cotas', 'fii'],
  },
  emolumentos: {
    key: 'emolumentos',
    term: 'Emolumentos e Taxas',
    shortDescription:
      'Taxas operacionais cobradas pela bolsa (B3) e eventual corretagem sobre a ordem; somam-se ao custo de aquisição.',
    detailedDescription:
      'Ao comprar um ativo, emolumentos, taxa de liquidação e corretagem entram no custo total da operação, elevando ligeiramente o preço médio fiscal. Ao vender, reduzem o valor líquido apurado. Se a corretora tiver taxa zero e você não quiser detalhar centavos, pode informar 0.',
    example:
      'Ex.: Compra de 100 cotas a R$ 10,00 com R$ 0,30 de taxas gera custo total de R$ 1.000,30.',
    category: 'operacoes',
    keywords: ['taxas', 'corretagem', 'b3', 'custo', 'preco medio'],
  },
  sem_backup: {
    key: 'sem_backup',
    term: 'Selo "Sem backup"',
    shortDescription:
      'Seus dados ficam salvos apenas no navegador (Local-First). Este aviso aparece até você exportar um arquivo JSON de segurança.',
    detailedDescription:
      'O AporteLab não envia sua carteira para servidores externos. Se você limpar os dados do navegador ou trocar de dispositivo sem uma cópia de segurança, pode perder o histórico. Clique no botão Backup no topo para baixar um arquivo JSON verificado com assinatura SHA-256.',
    example:
      'Dica: exporte um backup após registrar seus aportes mensais e guarde em nuvem pessoal ou pendrive.',
    category: 'seguranca_ia',
    keywords: ['backup', 'local-first', 'indexeddb', 'json', 'sha-256', 'seguranca'],
  },
  yoc: {
    key: 'yoc',
    term: 'Yield on Cost (YoC)',
    shortDescription:
      'Percentual de proventos recebidos nos últimos 12 meses dividido pelo seu próprio preço médio de compra.',
    detailedDescription:
      'Enquanto o Dividend Yield (DY) compara o provento com a cotação atual de mercado, o Yield on Cost (YoC) mede o retorno em proventos sobre o capital que você efetivamente desembolsou. Ele reflete o histórico do seu preço médio ao longo do tempo.',
    example:
      'Ex.: Proventos líquidos de R$ 1,20/cota em 12 meses sobre preço médio de R$ 10,00 = YoC de 12,0%.',
    category: 'proventos',
    keywords: ['yield', 'dividendos', 'custo', 'preco medio', 'renda'],
  },
  bazin: {
    key: 'bazin',
    term: 'Critério de Bazin (Preço-Teto)',
    shortDescription:
      'Fórmula matemática que divide o dividendo anual por ação pelo Dividend Yield mínimo escolhido por você (ex.: 6%).',
    detailedDescription:
      'No método popularizado por Décio Bazin, o preço-teto é calculado como DPA / DY-alvo. O AporteLab usa a taxa-alvo e a base de proventos (média de 5 anos ou últimos 12 meses) configuradas por você apenas como referência matemática objetiva, sem constituir recomendação.',
    example:
      'Ex.: DPA de R$ 0,90 com DY-alvo de 6% (0,06) resulta em preço-teto matemático de R$ 15,00.',
    category: 'indicadores',
    keywords: ['preco teto', 'dpa', 'dividend yield', 'decio bazin', 'valuation'],
  },
  graham: {
    key: 'graham',
    term: 'Fórmula de Graham',
    shortDescription:
      'Cálculo clássico √(22,5 × LPA × VPA) que combina lucro por ação e valor patrimonial por ação em um valor de referência.',
    detailedDescription:
      'A fórmula de Benjamin Graham estima um valor intrínseco teórico multiplicando 22,5 pelo Lucro por Ação (LPA) e pelo Valor Patrimonial por Ação (VPA) e extraindo a raiz quadrada. Por segurança matemática, o AporteLab não calcula o valor quando LPA ou VPA são negativos ou zero.',
    example:
      'Ex.: LPA de R$ 2,00 e VPA de R$ 20,00 → √(22,5 × 2 × 20) = √900 = R$ 30,00.',
    category: 'indicadores',
    keywords: ['benjamin graham', 'lpa', 'vpa', 'valor intrinseco', 'valuation'],
  },
  pvp: {
    key: 'pvp',
    term: 'P/VP (Preço sobre Valor Patrimonial)',
    shortDescription:
      'Razão entre a cotação atual do ativo e o seu Valor Patrimonial por cota ou ação (VP).',
    detailedDescription:
      'Um P/VP igual a 1,00 indica que a cotação está igual ao valor contábil patrimonial informado. Abaixo de 1,00 indica negociação abaixo do valor patrimonial; acima de 1,00 indica ágio sobre o patrimônio. Muito usado em FIIs e bancos. Se o VP for menor ou igual a zero, o indicador é exibido como indisponível.',
    example:
      'Ex.: Cota a R$ 95,00 e VP de R$ 100,00 → P/VP = 0,95.',
    category: 'indicadores',
    keywords: ['valor patrimonial', 'vp', 'fii', 'multiplo', 'valuation'],
  },
  jcp: {
    key: 'jcp',
    term: 'JCP (Juros sobre Capital Próprio)',
    shortDescription:
      'Tipo de provento pago por empresas brasileiras sujeito a Imposto de Renda retido na fonte.',
    detailedDescription:
      'Diferente dos dividendos isentos, o JCP sofre retenção de IR na fonte na data de pagamento. Seguindo a legislação brasileira (LC 224/2025), o AporteLab aplica automaticamente 15% de IRRF para pagamentos até 31/12/2025 e 17,5% a partir de 01/01/2026 para apurar o valor líquido.',
    example:
      'Ex.: R$ 100,00 brutos de JCP em 2026 têm R$ 17,50 de IRRF e R$ 82,50 líquidos.',
    category: 'proventos',
    keywords: ['imposto', 'irrf', 'proventos', 'lc 224', 'liquido'],
  },
  data_com: {
    key: 'data_com',
    term: 'Data-Com (e Data-Ex)',
    shortDescription:
      'Último dia de pregão em que você precisa ter o ativo em carteira para ter direito ao provento anunciado.',
    detailedDescription:
      'Quem encerra o pregão da Data-Com com o ativo em custódia garante o recebimento daquele dividendo, JCP ou rendimento de FII. No pregão seguinte (Data-Ex), o ativo passa a negociar sem direito àquele provento específico.',
    example:
      'Ex.: Se a Data-Com é dia 10, compras feitas no dia 11 (Data-Ex) já não recebem esse provento.',
    category: 'proventos',
    keywords: ['data ex', 'corte', 'direito', 'proventos', 'calendario'],
  },
  magic_number: {
    key: 'magic_number',
    term: 'Magic Number (Número Mágico)',
    shortDescription:
      'Quantidade estimada de cotas necessária para que o provento mensal do ativo adquira 1 nova cota dele mesmo.',
    detailedDescription:
      'Calculado dividindo a cotação atual pelo último provento por cota (arredondado para cima). É uma métrica educativa popular entre investidores de FIIs para visualizar o efeito de reinvestimento de proventos. Quando o provento é zero, o cálculo fica indisponível.',
    example:
      'Ex.: Cota a R$ 10,00 pagando R$ 0,10/mês → Magic Number = 100 cotas.',
    category: 'proventos',
    keywords: ['bola de neve', 'cotas', 'reinvestimento', 'fii', 'renda passiva'],
  },
  caixinha_deposito: {
    key: 'caixinha_deposito',
    term: 'Depósito na Caixinha (Caixa)',
    shortDescription:
      'Entrada de dinheiro novo na sua reserva de caixa da carteira, disponível para futuras compras.',
    detailedDescription:
      'Registrar um depósito aumenta o saldo de caixa da carteira sem comprar um ativo imediatamente. Esse valor pode ser usado depois para financiar ordens de compra (evitando duplicidade com novos aportes) e manter o livro-caixa reconciliado.',
    example:
      'Ex.: Transferir R$ 500,00 para a corretora e deixar na caixinha aguardando oportunidade.',
    category: 'operacoes',
    keywords: ['caixa', 'deposito', 'aporte', 'saldo', 'reserva'],
  },
  caixinha_saque: {
    key: 'caixinha_saque',
    term: 'Saque da Caixinha (Caixa)',
    shortDescription:
      'Retirada de dinheiro do saldo de caixa da carteira para sua conta bancária ou uso externo.',
    detailedDescription:
      'Registrar um saque reduz o saldo disponível na caixinha sem alterar suas posições em ações ou FIIs. Serve para manter o saldo de caixa do AporteLab sincronizado com o dinheiro que realmente permanece na corretora.',
    example:
      'Ex.: Resgatar R$ 200,00 de dividendos acumulados no caixa para uso pessoal.',
    category: 'operacoes',
    keywords: ['caixa', 'saque', 'retirada', 'saldo', 'livro-caixa'],
  },
  action_patch: {
    key: 'action_patch',
    term: 'Action Patch (JSON da IA)',
    shortDescription:
      'Pacote JSON estruturado e validado que um assistente de IA gera para sugerir alterações na sua carteira com prévia e Desfazer.',
    detailedDescription:
      'Em vez de dar acesso direto ao seu banco de dados, você exporta o AI Context Pack (inclusive no Modo Zen sem valores em R$), conversa com a IA de sua preferência e importa o Action Patch retornado. O AporteLab valida todas as operações contra o schema oficial, exibe o diff completo antes de aplicar e permite desfazer.',
    example:
      'Ex.: Pedir à IA para ajustar pesos-alvo ou cadastrar 3 novos ativos via JSON validado.',
    category: 'seguranca_ia',
    keywords: ['ia', 'json', 'patch', 'automacao', 'diff', 'undo'],
  },
};

export const GLOSSARY_LIST: readonly GlossaryEntry[] = Object.values(
  GLOSSARY_TERMS,
);

export function getGlossaryEntry(key: GlossaryTermKey): GlossaryEntry {
  return GLOSSARY_TERMS[key];
}

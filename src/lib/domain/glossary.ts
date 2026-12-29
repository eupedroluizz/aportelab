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
  | 'action_patch'
  | 'carteira_vs_radar'
  | 'adicionar_vs_aportar'
  | 'ritmo_meta'
  | 'renda_mensal_estimada'
  | 'cofrinhos'
  | 'custody_pool'
  | 'twr'
  | 'mwr_xirr'
  | 'retorno_real_ipca'
  | 'drip'
  | 'run_rate_renda_passiva'
  | 'cascata_prioridade'
  | 'blindagem_antecedencia'
  | 'darf_6015'
  | 'darf_4600'
  | 'isencao_20k'
  | 'prejuizo_compensavel'
  | 'lei_14754_offshore'
  | 'bens_e_direitos'
  | 'dividendo_50k_alerta'
  | 'irrf_fonte'
  | 'marcacao_na_curva'
  | 'tesouro_direto'
  | 'come_cotas'
  | 'importacao_b3'
  | 'cnpj_fundo'
  | 'max_drawdown'
  | 'concentracao_carteira'
  | 'custodia_cripto'
  | 'lei_14754'
  | 'withholding_tax_eua'
  | 'cambio_ptax';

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
      'Você define um valor em reais para alcançar em cada ativo (por exemplo, R$ 1.000 por papel), em vez de trabalhar com porcentagens.',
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
      'Você escolhe qual fatia da carteira cada ativo deve ter (por exemplo, 20% em Ações) e o painel mostra o que está abaixo ou acima do combinado.',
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
      'Quando um fundo ou empresa oferece novas cotas ou ações diretamente para quem já é investidor, normalmente por um preço definido no aviso.',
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
      'Pequenas taxas cobradas pela bolsa (B3) e pela corretora em cada ordem; elas entram no custo total da compra.',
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
      'Seus dados ficam guardados só neste navegador. Esse aviso lembra você de baixar uma cópia de segurança em arquivo JSON.',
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
      'Mostra quanto você recebeu em proventos nos últimos 12 meses comparado ao preço médio que pagou na compra.',
    detailedDescription:
      'Enquanto o Dividend Yield (DY) compara o provento com a cotação atual de mercado, o Yield on Cost (YoC) mede o retorno em proventos sobre o capital que você efetivamente desembolsou. Ele reflete o histórico do seu preço médio ao longo do tempo.',
    example:
      'Ex.: Proventos líquidos de R$ 1,20/cota nos últimos 12 meses sobre preço médio de R$ 10,00 = YoC de 12,0%.',
    category: 'proventos',
    keywords: ['yield', 'dividendos', 'custo', 'preco medio', 'renda'],
  },
  bazin: {
    key: 'bazin',
    term: 'Critério de Bazin (Preço-Teto)',
    shortDescription:
      'Conta matemática que divide o dividendo anual pago por ação pela taxa de dividendos mínima que você escolheu (por exemplo, 6% ao ano).',
    detailedDescription:
      'No método popularizado por Décio Bazin, o preço-teto é calculado como DPA / DY-alvo. O AporteLab usa a taxa-alvo e a base de proventos (média de 5 anos ou últimos 12 meses) configuradas por você apenas como referência matemática objetiva, sem constituir recomendação.',
    example:
      'Ex.: Dividendo anual de R$ 0,90 com meta de 6% (0,06) resulta em preço-teto matemático de R$ 15,00.',
    category: 'indicadores',
    keywords: ['preco teto', 'dpa', 'dividend yield', 'decio bazin', 'valuation'],
  },
  graham: {
    key: 'graham',
    term: 'Fórmula de Graham',
    shortDescription:
      'Cálculo clássico que combina lucro por ação e valor patrimonial por ação para estimar um preço de referência matemático.',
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
      'Compara o preço atual na bolsa com o valor contábil do patrimônio por cota ou ação. Abaixo de 1,00 está abaixo do valor patrimonial.',
    detailedDescription:
      'Um P/VP igual a 1,00 indica que a cotação está igual ao valor contábil patrimonial informado. Abaixo de 1,00 indica negociação abaixo do valor patrimonial; acima de 1,00 indica ágio sobre o patrimônio. Muito usado em FIIs e bancos. Se o VP for menor ou igual a zero, o indicador é exibido como indisponível.',
    example:
      'Ex.: Cota a R$ 95,00 e valor patrimonial de R$ 100,00 → P/VP = 0,95.',
    category: 'indicadores',
    keywords: ['valor patrimonial', 'vp', 'fii', 'multiplo', 'valuation'],
  },
  jcp: {
    key: 'jcp',
    term: 'JCP (Juros sobre Capital Próprio)',
    shortDescription:
      'Tipo de provento pago por empresas brasileiras que já vem com Imposto de Renda descontado na fonte antes de cair na conta.',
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
      'Último dia de pregão em que você precisa terminar com o ativo em carteira para receber aquele provento anunciado.',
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
      'Quantas cotas você precisaria ter para que o rendimento mensal do próprio ativo pague o preço de 1 nova cota.',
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
      'Dinheiro novo que você guarda na reserva da carteira para usar em compras futuras, sem comprar nenhum ativo agora.',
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
      'Retirada de dinheiro do saldo livre da carteira para sua conta bancária, sem mexer nas ações ou FIIs que você já tem.',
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
      'Arquivo JSON estruturado que um assistente de IA gera para propor ajustes na carteira; você revisa a prévia e pode desfazer depois.',
    detailedDescription:
      'Em vez de dar acesso direto ao seu banco de dados, você exporta o AI Context Pack (inclusive no Modo Zen sem valores em R$), conversa com a IA de sua preferência e importa o Action Patch retornado. O AporteLab valida todas as operações contra o schema oficial, exibe o diff completo antes de aplicar e permite desfazer.',
    example:
      'Ex.: Pedir à IA para ajustar pesos-alvo ou cadastrar 3 novos ativos via JSON validado.',
    category: 'seguranca_ia',
    keywords: ['ia', 'json', 'patch', 'automacao', 'diff', 'undo'],
  },
  carteira_vs_radar: {
    key: 'carteira_vs_radar',
    term: 'Carteira-Alvo vs. Radar (Favoritos)',
    shortDescription:
      'Carteira-Alvo entra nas suas metas e porcentagens planejadas; Radar serve apenas para acompanhar o preço sem mexer nas metas.',
    detailedDescription:
      'Ao cadastrar um ativo, você escolhe se ele faz parte da Carteira-Alvo (contabilizado na soma de 100% dos pesos-alvo ou no Ciclo Fixo) ou se fica no Radar / Favoritos (lista de observação). Você pode mover um ativo do Radar para a Carteira-Alvo quando quiser.',
    example:
      'Ex.: Deixar um ETF novo no Radar para acompanhar a cotação antes de dar um peso-alvo a ele.',
    category: 'planejamento',
    keywords: ['carteira', 'radar', 'watchlist', 'favoritos', 'metas', 'peso'],
  },
  adicionar_vs_aportar: {
    key: 'adicionar_vs_aportar',
    term: 'Adicionar Ativo vs. Registrar Aporte',
    shortDescription:
      'Adicionar Ativo só cadastra o papel para acompanhar e definir metas; para registrar uma compra real com quantidade e preço, use "+ Novo Aporte".',
    detailedDescription:
      'Cadastrar um ativo cria a ficha dele na carteira ou no radar com quantidade zero até você lançar uma operação. Quando você efetivamente compra ou vende cotas na corretora, o registro é feito em "+ Novo Aporte" (Lançamentos), o que atualiza quantidade, preço médio e saldo da caixinha.',
    example:
      'Ex.: Primeiro cadastre PETR4 como ativo; depois registre a compra de 10 ações em "+ Novo Aporte".',
    category: 'operacoes',
    keywords: ['adicionar', 'aportar', 'compra', 'cadastro', 'lancamento'],
  },
  ritmo_meta: {
    key: 'ritmo_meta',
    term: 'Ritmo da Meta',
    shortDescription:
      'Mostra quanto você precisa juntar por mês ou por semana, em média, para atingir o valor da meta até a data escolhida.',
    detailedDescription:
      'O cálculo pega o valor que ainda falta para completar a sua meta personalizada e divide de forma linear pelos meses ou semanas restantes até a data-alvo informada. É uma conta puramente matemática para ajudar no seu planejamento mensal, sem considerar rentabilidade futura.',
    example:
      'Ex.: Faltando R$ 1.200 para uma meta daqui a 6 meses → ritmo estimado de R$ 200 por mês.',
    category: 'planejamento',
    keywords: ['ritmo', 'meta', 'prazo', 'mensal', 'semanal', 'planejamento'],
  },
  renda_mensal_estimada: {
    key: 'renda_mensal_estimada',
    term: 'Renda Mensal Estimada',
    shortDescription:
      'Estimativa matemática de quanto um ativo pode pagar por mês multiplicando suas cotas pelo valor típico pago por cota nos últimos 12 meses.',
    detailedDescription:
      'Para calcular o valor típico por cota, o AporteLab ordena os pagamentos dos últimos 12 meses e usa o valor central (o que evita distorções por um mês fora do padrão). Quando ainda não há pagamentos manuais registrados, o app pode usar a média mensal de dados públicos de mercado. Trata-se apenas de referência histórica, sem garantia de pagamentos futuros.',
    example:
      'Ex.: 50 cotas × R$ 0,80 típicos por cota = estimativa matemática de R$ 40,00 por mês.',
    category: 'proventos',
    keywords: ['renda', 'mensal', 'estimada', 'valor tipico', 'mediana', 'fii', 'proventos'],
  },
  cofrinhos: {
    key: 'cofrinhos',
    term: 'Cofrinhos (Caixas Isolados)',
    shortDescription:
      'Reservas separadas para organizar objetivos pessoais (como reserva de emergência ou viagem) sem misturar com o saldo de investimentos.',
    detailedDescription:
      'No AporteLab, o cofrinho de Caixa de Investimentos alimenta suas compras na bolsa, enquanto os Cofrinhos de Objetivo Pessoal ficam matematicamente isolados da carteira de investimentos para não distorcer rentabilidade, pesos-alvo ou metas de ativos.',
    example:
      'Ex.: Manter um cofrinho "Reserva de Emergência" separado do "Saldo p/ Aporte" da corretora.',
    category: 'operacoes',
    keywords: ['cofrinhos', 'caixinha', 'reserva', 'objetivo pessoal', 'caixa'],
  },
  custody_pool: {
    key: 'custody_pool',
    term: 'Pool de Custódia (Conta Compartilhada)',
    shortDescription:
      'Quando vários cofrinhos ficam guardados juntos na mesma conta ou CDB do banco e você concilia o saldo real para apurar o rendimento.',
    detailedDescription:
      'Um Pool de Custódia agrupa dois ou mais cofrinhos pessoais que compartilham a mesma aplicação no banco. Ao informar o saldo real exibido no extrato, o AporteLab calcula a diferença em relação à soma dos depósitos (rendimento livre) para você distribuir entre os cofrinhos participantes.',
    example:
      'Ex.: Dois cofrinhos de R$ 500 cada no mesmo CDB com saldo real de R$ 1.015 → R$ 15 de rendimento livre para alocar.',
    category: 'operacoes',
    keywords: ['pool', 'custodia', 'conciliacao', 'cdb', 'rendimento livre', 'cofrinhos'],
  },
  twr: {
    key: 'twr',
    term: 'TWR (Retorno Ponderado pelo Tempo)',
    shortDescription:
      'Mede o desempenho da carteira eliminando o efeito do tamanho e da data dos seus aportes e saques, permitindo comparar com CDI e Ibovespa.',
    detailedDescription:
      'O Time-Weighted Return (TWR) encadeia o retorno percentual de cada período entre movimentações de caixa. Assim, um aporte grande no fim do período não distorce a porcentagem de retorno, tornando justa a comparação matemática contra índices como CDI, IPCA e Ibovespa.',
    example:
      'Ex.: Comparar a curva Base 100 da carteira (TWR) contra o CDI no mesmo intervalo de datas.',
    category: 'indicadores',
    keywords: ['twr', 'rentabilidade', 'benchmark', 'base 100', 'cdi', 'tempo'],
  },
  mwr_xirr: {
    key: 'mwr_xirr',
    term: 'MWR / XIRR (Taxa Interna de Retorno)',
    shortDescription:
      'Mede o retorno efetivo do seu dinheiro levando em conta exatamente quanto e em quais datas você depositou ou sacou.',
    detailedDescription:
      'O Money-Weighted Return (calculado via XIRR anualizado) reflete a experiência real do investidor considerando o calendário exato de aportes e resgates. Se você aportou mais antes de uma alta, o MWR tende a ser maior que o TWR; se aportou antes de uma queda, tende a ser menor.',
    example:
      'Ex.: Avaliar o retorno anualizado efetivo sobre todos os aportes feitos ao longo do ano.',
    category: 'indicadores',
    keywords: ['mwr', 'xirr', 'tir', 'retorno', 'aportes', 'anualizado'],
  },
  retorno_real_ipca: {
    key: 'retorno_real_ipca',
    term: 'Retorno Real (Acima do IPCA)',
    shortDescription:
      'Mostra quanto a carteira cresceu acima da inflação oficial (IPCA), indicando ganho ou perda real de poder de compra.',
    detailedDescription:
      'O retorno real desconta a inflação acumulada no período usando a fórmula de Fisher: ((1 + retorno nominal) / (1 + IPCA)) - 1. Um retorno nominal positivo pode ainda ser negativo em termos reais se ficar abaixo do IPCA do mesmo intervalo.',
    example:
      'Ex.: Retorno nominal de 10% com IPCA de 4,5% resulta em retorno real aproximado de 5,26%.',
    category: 'indicadores',
    keywords: ['ipca', 'inflacao', 'retorno real', 'fisher', 'poder de compra'],
  },
  drip: {
    key: 'drip',
    term: 'DRIP (Simulador de Reinvestimento)',
    shortDescription:
      'Projeção matemática hipotética de como o patrimônio e a renda podem evoluir ao reinvestir proventos e manter aportes regulares.',
    detailedDescription:
      'O simulador DRIP (Dividend Reinvestment Plan) aplica juros compostos mês a mês sobre um capital inicial, aportes mensais e taxas hipotéticas de proventos e valorização escolhidas por você. Trata-se de exercício matemático ilustrativo, sem garantia de rentabilidade futura.',
    example:
      'Ex.: Simular R$ 10.000 iniciais + R$ 500/mês reinvestindo proventos por 10 anos.',
    category: 'planejamento',
    keywords: ['drip', 'reinvestimento', 'juros compostos', 'simulador', 'projecao'],
  },
  run_rate_renda_passiva: {
    key: 'run_rate_renda_passiva',
    term: 'Ritmo Anualizado de Renda Passiva (Run-Rate)',
    shortDescription:
      'Estimativa mensal ou anual de proventos da carteira inteira, somando o ritmo típico de pagamento de cada ativo que você possui.',
    detailedDescription:
      'O run-rate soma a renda mensal estimada de todos os ativos da carteira (usando a mediana dos últimos 12 meses ou média disponível) para mostrar o ritmo atual de geração de proventos. Serve para acompanhar metas livres de renda passiva de forma objetiva, sem promessa de pagamentos futuros.',
    example:
      'Ex.: Carteira com run-rate mensal de R$ 250 equivale a uma meta de 50% de um objetivo de R$ 500/mês.',
    category: 'proventos',
    keywords: ['run rate', 'renda passiva', 'proventos', 'meta livre', 'dividendos'],
  },
  cascata_prioridade: {
    key: 'cascata_prioridade',
    term: 'Cascata de Prioridades (Waterfall)',
    shortDescription:
      'Regra que distribui uma receita recebida em ordem fixa de prioridade entre seus cofrinhos até preencher cada degrau.',
    detailedDescription:
      'Ao receber um salário ou renda extra, a cascata preenche primeiro o cofrinho de prioridade 1 até a meta do mês, depois o 2, e envia qualquer sobra ao degrau restante. Isso evita esquecer compromissos essenciais antes de investir.',
    example:
      'Ex.: Recebeu R$ 2.500 → R$ 400 para despesas recorrentes, R$ 600 para reserva de emergência e o restante (R$ 1.500) para aportes.',
    category: 'planejamento',
    keywords: ['cascata', 'waterfall', 'prioridade', 'distribuicao', 'receita', 'cofrinhos'],
  },
  blindagem_antecedencia: {
    key: 'blindagem_antecedencia',
    term: 'Blindagem de Antecedência (Lead Time)',
    shortDescription:
      'Verifica se cada cofrinho terá saldo suficiente antes do início do mês em que um compromisso vence.',
    detailedDescription:
      'Quando uma despesa tem antecedência configurada (ex.: 1 mês), o planejador checa mês a mês se o dinheiro já estará guardado antes do vencimento. Se faltar saldo antecipado, um alerta aparece na auditoria do plano.',
    example:
      'Ex.: Renovação anual prevista para julho com 1 mês de antecedência precisa estar coberta até o fim de junho.',
    category: 'planejamento',
    keywords: ['blindagem', 'antecedencia', 'lead time', 'cobertura', 'auditoria'],
  },
  darf_6015: {
    key: 'darf_6015',
    term: 'DARF 6015 (Renda Variável B3)',
    shortDescription:
      'Guia usada para recolher imposto de renda sobre lucros tributáveis em ações, FIIs, ETFs, BDRs e Day Trade na B3.',
    detailedDescription:
      'O código 6015 reúne a apuração mensal de renda variável na bolsa brasileira, mantendo separadas as gavetas de operações comuns (15%), Day Trade (20%) e FIIs (20%). Valores abaixo de R$ 10 acumulam para o mês seguinte sem multa.',
    example:
      'Ex.: Lucro tributável em venda de FII gera 20% de imposto apurado no DARF 6015 até o último dia útil do mês seguinte.',
    category: 'operacoes',
    keywords: ['darf', '6015', 'imposto', 'b3', 'renda variavel', 'irpf'],
  },
  darf_4600: {
    key: 'darf_4600',
    term: 'DARF 4600 (Criptoativos no Brasil)',
    shortDescription:
      'Guia de ganho de capital usada para criptoativos mantidos em corretoras brasileiras ou autocustódia quando as vendas passam de R$ 35 mil no mês.',
    detailedDescription:
      'Alienações de criptoativos fora de corretoras estrangeiras seguem apuração mensal isolada da B3, com isenção até R$ 35.000 em vendas no mês e alíquota inicial de 15% sobre o ganho acima desse limite. Prejuízos de cripto não compensam lucros de ações ou FIIs.',
    example:
      'Ex.: Venda mensal de R$ 40.000 em cripto no Brasil com ganho de R$ 5.000 apura 15% via DARF 4600.',
    category: 'operacoes',
    keywords: ['darf', '4600', 'cripto', 'bitcoin', 'ganho de capital', '35k'],
  },
  isencao_20k: {
    key: 'isencao_20k',
    term: 'Isenção de R$ 20 mil/mês em Ações',
    shortDescription:
      'Vendas de ações em operações comuns (swing trade) que somam até R$ 20.000 no mês têm lucro isento de IR.',
    detailedDescription:
      'A isenção mensal de R$ 20.000 vale apenas para ações brasileiras em swing trade — não se aplica a FIIs, ETFs, BDRs nem Day Trade. Lucro isento nesse limite não consome seu saldo de prejuízo acumulado para compensações futuras.',
    example:
      'Ex.: Vender R$ 18.000 em ações no mês com lucro de R$ 2.000 não gera DARF e mantém seu prejuízo anterior intacto.',
    category: 'operacoes',
    keywords: ['isencao', '20k', '20000', 'acoes', 'swing trade', 'darf'],
  },
  prejuizo_compensavel: {
    key: 'prejuizo_compensavel',
    term: 'Prejuízo Acumulado Compensável',
    shortDescription:
      'Perdas realizadas em vendas podem abater lucros futuros dentro da mesma gaveta tributária, reduzindo o imposto devido.',
    detailedDescription:
      'A compensação respeita estritamente cada gaveta: swing trade comum compensa apenas swing trade comum; Day Trade compensa apenas Day Trade; FIIs compensam apenas FIIs. Renda fixa e cripto no Brasil nunca se misturam com o DARF 6015.',
    example:
      'Ex.: Prejuízo de R$ 500 em FII em janeiro abate R$ 500 de lucro em FII em março.',
    category: 'operacoes',
    keywords: ['prejuizo', 'compensacao', 'gaveta', 'abater', 'lucro', 'irpf'],
  },
  lei_14754_offshore: {
    key: 'lei_14754_offshore',
    term: 'Lei 14.754/2023 (Exterior & Offshore)',
    shortDescription:
      'Regra de tributação anual de 15% sobre ganhos e rendimentos de ativos no exterior e criptoativos em corretoras estrangeiras.',
    detailedDescription:
      'Pela Lei nº 14.754/2023, investimentos no exterior (como ações/ETFs nos EUA e cripto em exchanges estrangeiras) são apurados anualmente na Declaração de Ajuste Anual à alíquota fixa de 15%, sem a isenção mensal de R$ 35 mil e com compensação restrita ao próprio domínio offshore.',
    example:
      'Ex.: Ganho líquido de R$ 2.000 em ETFs nos EUA no ano apura R$ 300 (15%) na declaração anual.',
    category: 'operacoes',
    keywords: ['14754', 'offshore', 'exterior', 'dolar', 'anual', '15%'],
  },
  bens_e_direitos: {
    key: 'bens_e_direitos',
    term: 'Bens e Direitos (Posição em 31/12)',
    shortDescription:
      'Foto do custo de aquisição dos ativos que você possuía em 31 de dezembro de cada ano, usada na declaração anual do IRPF.',
    detailedDescription:
      'Na ficha de Bens e Direitos da Receita Federal, os investimentos são informados pelo custo fiscal de aquisição (quantidade × preço médio em reais na data-base 31/12), e não pela cotação de mercado do dia.',
    example:
      'Ex.: 100 cotas compradas a PM de R$ 10,50 resultam em custo fiscal de R$ 1.050,00 em 31/12.',
    category: 'operacoes',
    keywords: ['bens e direitos', '31/12', 'custo fiscal', 'declaracao', 'irpf', 'discriminacao'],
  },
  dividendo_50k_alerta: {
    key: 'dividendo_50k_alerta',
    term: 'Alerta de Dividendos > R$ 50 mil/mês',
    shortDescription:
      'Sinaliza quando dividendos recebidos de uma mesma empresa no mesmo mês ultrapassam R$ 50.000 (Lei 15.270/2025).',
    detailedDescription:
      'A partir de 2026, a Lei nº 15.270/2025 prevê retenção de 10% na fonte sobre o total de dividendos pagos por uma mesma pessoa jurídica que excederem R$ 50.000 no mesmo mês calendário. O alerta é informativo para conferência nos informes oficiais.',
    example:
      'Ex.: Receber R$ 55.000 em dividendos de uma única empresa no mês dispara o alerta de retenção de 10%.',
    category: 'proventos',
    keywords: ['dividendo', '50k', '50000', '15270', 'retencao', 'alerta'],
  },
  irrf_fonte: {
    key: 'irrf_fonte',
    term: 'IRRF Retido na Fonte (Renda Fixa e Fundos)',
    shortDescription:
      'Imposto descontado automaticamente pela instituição financeira no resgate, vencimento ou come-cotas, sem gerar DARF 6015.',
    detailedDescription:
      'Títulos de renda fixa tributáveis e fundos de investimento têm o imposto retido diretamente na fonte (tabela regressiva ou come-cotas semestral). Por isso, ficam isolados na seção de IRRF na fonte e nunca entram na apuração mensal de bolsa.',
    example:
      'Ex.: Resgate de CDB ou recolhimento de come-cotas de fundo já desconta o imposto direto na corretora.',
    category: 'operacoes',
    keywords: ['irrf', 'fonte', 'renda fixa', 'fundos', 'come-cotas', 'cdb'],
  },
  marcacao_na_curva: {
    key: 'marcacao_na_curva',
    term: 'Marcação na Curva (Renda Fixa)',
    shortDescription:
      'Atualizar o valor de um título de renda fixa usando a curva de juros oficial de mercado, em vez de mantê-lo no preço de compra.',
    detailedDescription:
      'Em títulos públicos, a marcação na curva significa ajustar o valor do ativo ao preço de mercado indicado pela curva de juros — equivalente ao PU oficial da Receita/Tesouro. No AporteLab essa marcação é informativa e matemática: ela reflete o preço de mercado do papel, sem prever rentabilidade futura nem recomendar compra ou venda.',
    example:
      'Ex.: Um título IPCA+ com vencimento em 2035 pode ter valor de mercado diferente do preço médio de compra, refletindo a curva de juros do dia.',
    category: 'indicadores',
    keywords: ['curva', 'tesouro', 'renda fixa', 'pu', 'marcacao a mercado'],
  },
  tesouro_direto: {
    key: 'tesouro_direto',
    term: 'Tesouro Direto (PU Oficial e Marcação a Mercado)',
    shortDescription:
      'Programa do Tesouro Nacional para compra direta de títulos públicos; o PU (preço unitário) é a referência oficial de mercado.',
    detailedDescription:
      'No Tesouro Direto, cada papel é cotado pelo PU (preço unitário), publicado pela plataforma oficial diariamente. O AporteLab exibe esses dados (PU de compra e venda, taxa de retorno e vencimento) como referência matemática, e marca o título a mercado/na curva quando a fonte está disponível — tudo offline ou com degradação graciosa, sem recomendação.',
    example:
      'Ex.: O PU de compra de um Tesouro Selic é o valor de mercado oficial usado como referência de marcação na curva.',
    category: 'operacoes',
    keywords: ['tesouro', 'tesouro direto', 'pu', 'renda fixa', 'referencia'],
  },
  come_cotas: {
    key: 'come_cotas',
    term: 'Come-Cotas',
    shortDescription:
      'Antecipação semestral de Imposto de Renda sobre fundos: a corretora desconta o imposto na fonte antes de cair na sua conta.',
    detailedDescription:
      'Fundos de investimento tributados (fundos de renda fixa) podem antecipar o imposto de renda na fonte semestralmente — o come-cotas. No AporteLab, essa antecipação é registrada como fato realizado sem contaminar o DARF 6015 ou o cálculo de preço médio; a base fiscal de custo (fiscalCostBasis) é preservada intacta.',
    example:
      'Ex.: Um fundo paga come-cotas de IR no meio do ano; o valor já está descontado na fonte antes de ser creditado.',
    category: 'proventos',
    keywords: ['come-cotas', 'fundos', 'irrf', 'fonte', 'antecipação'],
  },
  importacao_b3: {
    key: 'importacao_b3',
    term: 'Importação B3 (.xlsx)',
    shortDescription:
      'Leitura de planilhas de Negociação e Movimentação do site da B3, 100% local no seu navegador.',
    detailedDescription:
      'Na área do investidor da B3, exporte as planilhas de Negociação e de Movimentação em .xlsx e importe-as na aba Importação do AporteLab (/lancamentos?tab=import). O arquivo é lido no navegador; nenhum dado sai do seu dispositivo.',
    example:
      'Ex.: Baixe a planilha de Negociação da B3, abra o AporteLab e importe o .xlsx na aba Importação.',
    category: 'operacoes',
    keywords: ['b3', 'xlsx', 'importacao', 'negociação', 'movimentacao'],
  },
  cnpj_fundo: {
    key: 'cnpj_fundo',
    term: 'CNPJ do Fundo',
    shortDescription:
      'Identificador fiscal de um fundo de investimento; usado para consultar suas cotas na CVM.',
    detailedDescription:
      'Cada fundo tem um CNPJ próprio (14 dígitos), que serve como chave para consultar suas informações e cotas via CVM. No AporteLab, esse identificador é salvo mascarado e usado para consultas públicas — nunca exibido em texto completo na nota ou nos relatórios sensíveis.',
    example:
      'Ex.: O CNPJ do fundo (00.000.000/0001-91) é a chave para a consulta de cota na CVM.',
    category: 'operacoes',
    keywords: ['cnpj', 'fundo', 'cvm', 'cotas', 'investimento'],
  },
  max_drawdown: {
    key: 'max_drawdown',
    term: 'Drawdown Máximo (Max Drawdown)',
    shortDescription:
      'Maior queda percentual entre um pico e o vale seguinte de uma carteira ou ativo em um período.',
    detailedDescription:
      'O drawdown mede, em porcentagem, a distância entre o valor mais alto atingido até determinado momento (pico) e o valor mais baixo registrado depois dele (vale). O drawdown máximo é a maior dessas quedas dentro do período observado. É uma descrição matemática do histórico registrado, sem prever movimentos futuros.',
    example:
      'Ex.: Se um valor sobe a 100 e depois cai a 82 antes de se recuperar, o drawdown desse trecho até o vale é de -18%.',
    category: 'indicadores',
    keywords: ['drawdown', 'maximo', 'queda', 'pico', 'vale', 'risco historico'],
  },
  concentracao_carteira: {
    key: 'concentracao_carteira',
    term: 'Concentração da Carteira',
    shortDescription:
      'Quanto do total da carteira está reunido em um único ativo ou em poucos ativos.',
    detailedDescription:
      'A concentração é descrita matematicamente pela parcela do total que cada ativo representa e, quando se somam os maiores pesos, pela parcela reunida nesses ativos. Peso atual e peso-alvo configurado podem ser comparados apenas como referência aritmética da composição registrada, sem indicar qual composição adotar.',
    example:
      'Ex.: Se a maior posição representa 40% do total, a concentração nesse ativo é de 40% no período observado.',
    category: 'indicadores',
    keywords: ['concentracao', 'peso', 'alocacao', 'maior posicao', 'carteira'],
  },
  custodia_cripto: {
    key: 'custodia_cripto',
    term: 'Custódia de Criptoativos',
    shortDescription:
      'Onde o criptoativo fica guardado: em corretora no Brasil, em corretora no exterior ou em autocustódia (carteira própria).',
    detailedDescription:
      'A custódia define onde as chaves de acesso ficam e qual regra fiscal se aplica ao domínio: corretora brasileira e autocustódia seguem a apuração mensal isolada (DARF 4600), enquanto corretora estrangeira segue a Lei 14.754/2023. Na autocustódia, a responsabilidade pelas chaves e pela guarda dos registros é exclusivamente do titular. Como criptoativos são fracionáveis, as quantidades usam até 8 casas decimais.',
    example:
      'Ex.: 0,0025 unidade de um criptoativo em autocustódia, registrada com 8 casas decimais (0.00250000).',
    category: 'operacoes',
    keywords: ['custodia', 'cripto', 'autocustodia', 'corretora', 'carteira propria', '8 casas decimais'],
  },
  lei_14754: {
    key: 'lei_14754',
    term: 'Lei 14.754/2023 (Tributação Anual no Exterior)',
    shortDescription:
      'Apuração anual de 15% sobre rendimentos e ganhos de ativos no exterior e de criptoativos em corretoras estrangeiras.',
    detailedDescription:
      'Pela Lei nº 14.754/2023, os resultados no exterior são apurados uma vez por ano na Declaração de Ajuste Anual, à alíquota fixa de 15%, sem a isenção mensal de R$ 35 mil aplicável aos criptoativos no Brasil. A compensação de perdas fica restrita ao próprio domínio exterior e não se mistura com o DARF 6015 (bolsa brasileira) nem com o DARF 4600 (cripto no Brasil).',
    example:
      'Ex.: Rendimento líquido anual de R$ 2.000 no exterior apura 15% (R$ 300) na declaração anual.',
    category: 'operacoes',
    keywords: ['14754', 'exterior', 'offshore', 'anual', '15%', 'cripto estrangeiro'],
  },
  withholding_tax_eua: {
    key: 'withholding_tax_eua',
    term: 'Retenção na Fonte nos EUA (30% sobre Dividendos)',
    shortDescription:
      'Imposto de 30% descontado automaticamente na fonte sobre dividendos de ações e ETFs listados nos Estados Unidos.',
    detailedDescription:
      'Dividendos pagos por empresas e ETFs domiciliados nos EUA sofrem retenção de 30% no momento do crédito, de modo que apenas o valor líquido entra na conta. Essa retenção é distinta do imposto anual de 15% da Lei 14.754/2023 sobre ganhos de capital no exterior: são dois fatos geradores diferentes, registrados em domínios separados na apuração informativa.',
    example:
      'Ex.: Dividendo bruto de US$ 10,00 com retenção de 30% resulta em crédito líquido de US$ 7,00.',
    category: 'operacoes',
    keywords: ['withholding', '30%', 'eua', 'dividendos', 'retencao', 'fonte'],
  },
  cambio_ptax: {
    key: 'cambio_ptax',
    term: 'Câmbio PTAX (USD/BRL de Referência)',
    shortDescription:
      'Taxa de referência diária do Banco Central para conversão entre dólar (USD) e real (BRL).',
    detailedDescription:
      'A PTAX é a taxa média diária calculada pelo Banco Central a partir das operações do mercado de câmbio. Ela serve como referência para converter valores em USD para BRL nas datas definidas pela regra fiscal de cada domínio (por exemplo, a data do evento ou do encerramento do período). A conversão é uma operação aritmética sobre uma taxa pública de referência.',
    example:
      'Ex.: US$ 100,00 convertidos a uma PTAX de 5,40 equivalem a R$ 540,00.',
    category: 'operacoes',
    keywords: ['ptax', 'cambio', 'usd brl', 'dolar', 'conversao', 'banco central'],
  },
};

export const GLOSSARY_LIST: readonly GlossaryEntry[] = Object.values(
  GLOSSARY_TERMS,
);

export function getGlossaryEntry(key: GlossaryTermKey): GlossaryEntry {
  return GLOSSARY_TERMS[key];
}

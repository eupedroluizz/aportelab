/**
 * Tax, fixed-income, crypto and international entries for the AporteLab glossary.
 * Split from `glossary.ts` to keep domain modules well below the 600-line budget.
 */

import type { GlossaryEntry } from './glossary';

export type FiscalGlossaryTermKey =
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

export const FISCAL_GLOSSARY_TERMS: Record<FiscalGlossaryTermKey, GlossaryEntry> = {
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

/**
 * Offline curated seed of popular B3, Crypto, and US International assets.
 * Guarantees 0ms autocomplete even offline, in Demo mode, or when CDN is unavailable.
 */

import type { AssetCurrency } from '@/lib/domain/types';

export type B3CatalogAssetClass =
  | 'STOCK'
  | 'FII'
  | 'ETF'
  | 'BDR'
  | 'CRYPTO'
  | 'INTERNATIONAL';

export interface B3CatalogEntry {
  ticker: string;
  name: string;
  assetClass: B3CatalogAssetClass;
  sector: string;
  currency?: AssetCurrency;
  coingeckoId?: string;
}

export interface B3CatalogFile {
  generatedAt: string;
  source: 'cdn' | 'seed';
  count: number;
  items: B3CatalogEntry[];
}

export const B3_CATALOG_SEED_UPDATED_AT = '2026-12-29T00:00:00.000Z';

const RAW_STOCKS: ReadonlyArray<readonly [string, string, string]> = [
  ['PETR4', 'Petrobras PN', 'Petróleo, Gás e Biocombustíveis'],
  ['PETR3', 'Petrobras ON', 'Petróleo, Gás e Biocombustíveis'],
  ['VALE3', 'Vale ON', 'Mineração'],
  ['ITUB4', 'Itaú Unibanco PN', 'Bancos'],
  ['ITUB3', 'Itaú Unibanco ON', 'Bancos'],
  ['ITSA4', 'Itaúsa PN', 'Holdings Financeiras'],
  ['ITSA3', 'Itaúsa ON', 'Holdings Financeiras'],
  ['BBAS3', 'Banco do Brasil ON', 'Bancos'],
  ['BBDC4', 'Bradesco PN', 'Bancos'],
  ['BBDC3', 'Bradesco ON', 'Bancos'],
  ['SANB11', 'Santander Brasil Unit', 'Bancos'],
  ['SANB4', 'Santander Brasil PN', 'Bancos'],
  ['SANB3', 'Santander Brasil ON', 'Bancos'],
  ['BPAC11', 'BTG Pactual Unit', 'Bancos'],
  ['BBSE3', 'BB Seguridade ON', 'Seguros'],
  ['CXSE3', 'Caixa Seguridade ON', 'Seguros'],
  ['PSSA3', 'Porto Seguro ON', 'Seguros'],
  ['IRBR3', 'IRB(Re) ON', 'Seguros'],
  ['B3SA3', 'B3 ON', 'Serviços Financeiros'],
  ['ABCB4', 'Banco ABC Brasil PN', 'Bancos'],
  ['BRSR6', 'Banrisul PNB', 'Bancos'],
  ['BMGB4', 'Banco BMG PN', 'Bancos'],
  ['BPAN4', 'Banco Pan PN', 'Bancos'],
  ['PINE4', 'Banco Pine PN', 'Bancos'],
  ['WEGE3', 'WEG ON', 'Bens Industriais'],
  ['EMBR3', 'Embraer ON', 'Aeroespacial e Defesa'],
  ['ELET3', 'Eletrobras ON', 'Energia Elétrica'],
  ['ELET6', 'Eletrobras PNB', 'Energia Elétrica'],
  ['EQTL3', 'Equatorial Energia ON', 'Energia Elétrica'],
  ['ENGI11', 'Energisa Unit', 'Energia Elétrica'],
  ['EGIE3', 'Engie Brasil ON', 'Energia Elétrica'],
  ['TAEE11', 'Taesa Unit', 'Energia Elétrica'],
  ['TAEE4', 'Taesa PN', 'Energia Elétrica'],
  ['TAEE3', 'Taesa ON', 'Energia Elétrica'],
  ['CPLE6', 'Copel PNB', 'Energia Elétrica'],
  ['CPLE3', 'Copel ON', 'Energia Elétrica'],
  ['CMIG4', 'Cemig PN', 'Energia Elétrica'],
  ['CMIG3', 'Cemig ON', 'Energia Elétrica'],
  ['CPFE3', 'CPFL Energia ON', 'Energia Elétrica'],
  ['ISAE4', 'ISA Energia Brasil PN', 'Energia Elétrica'],
  ['ISAE3', 'ISA Energia Brasil ON', 'Energia Elétrica'],
  ['ALUP11', 'Alupar Unit', 'Energia Elétrica'],
  ['AURE3', 'Auren Energia ON', 'Energia Elétrica'],
  ['NEOE3', 'Neoenergia ON', 'Energia Elétrica'],
  ['ENEV3', 'Eneva ON', 'Energia Elétrica'],
  ['SRNA3', 'Serena Energia ON', 'Energia Elétrica'],
  ['SBSP3', 'Sabesp ON', 'Saneamento'],
  ['SAPR11', 'Sanepar Unit', 'Saneamento'],
  ['SAPR4', 'Sanepar PN', 'Saneamento'],
  ['SAPR3', 'Sanepar ON', 'Saneamento'],
  ['CSMG3', 'Copasa ON', 'Saneamento'],
  ['ORVR3', 'Orizon ON', 'Saneamento'],
  ['PRIO3', 'PRIO ON', 'Petróleo, Gás e Biocombustíveis'],
  ['BRAV3', 'Brava Energia ON', 'Petróleo, Gás e Biocombustíveis'],
  ['RECV3', 'PetroReconcavo ON', 'Petróleo, Gás e Biocombustíveis'],
  ['CSAN3', 'Cosan ON', 'Energia e Logística'],
  ['RAIZ4', 'Raízen PN', 'Energia e Biocombustíveis'],
  ['UGPA3', 'Ultrapar ON', 'Distribuição de Combustíveis'],
  ['VBBR3', 'Vibra Energia ON', 'Distribuição de Combustíveis'],
  ['GGBR4', 'Gerdau PN', 'Siderurgia e Metalurgia'],
  ['GGBR3', 'Gerdau ON', 'Siderurgia e Metalurgia'],
  ['GOAU4', 'Metalúrgica Gerdau PN', 'Siderurgia e Metalurgia'],
  ['CSNA3', 'CSN ON', 'Siderurgia e Metalurgia'],
  ['CMIN3', 'CSN Mineração ON', 'Mineração'],
  ['USIM5', 'Usiminas PNA', 'Siderurgia e Metalurgia'],
  ['FESA4', 'Ferbasa PN', 'Siderurgia e Metalurgia'],
  ['CBAV3', 'CBA ON', 'Mineração e Metalurgia'],
  ['AURA33', 'Aura Minerals BDR', 'Mineração'],
  ['SUZB3', 'Suzano ON', 'Papel e Celulose'],
  ['KLBN11', 'Klabin Unit', 'Papel e Celulose'],
  ['KLBN4', 'Klabin PN', 'Papel e Celulose'],
  ['KLBN3', 'Klabin ON', 'Papel e Celulose'],
  ['DXCO3', 'Dexco ON', 'Madeira e Materiais'],
  ['RANI3', 'Irani Papel e Embalagem ON', 'Papel e Celulose'],
  ['UNIP6', 'Unipar PNB', 'Químicos'],
  ['BRKM5', 'Braskem PNA', 'Petroquímicos'],
  ['ABEV3', 'Ambev ON', 'Bebidas'],
  ['JBSS3', 'JBS ON', 'Alimentos'],
  ['BRFS3', 'BRF ON', 'Alimentos'],
  ['MRFG3', 'Marfrig ON', 'Alimentos'],
  ['BEEF3', 'Minerva Foods ON', 'Alimentos'],
  ['MDIA3', 'M. Dias Branco ON', 'Alimentos'],
  ['CAML3', 'Camil Alimentos ON', 'Alimentos'],
  ['SMTO3', 'São Martinho ON', 'Agronegócio'],
  ['SLCE3', 'SLC Agrícola ON', 'Agronegócio'],
  ['AGRO3', 'BrasilAgro ON', 'Agronegócio'],
  ['TTEN3', '3tentos ON', 'Agronegócio'],
  ['SOJA3', 'Boa Safra ON', 'Agronegócio'],
  ['JALL3', 'Jalles Machado ON', 'Agronegócio'],
  ['LREN3', 'Lojas Renner ON', 'Varejo'],
  ['MGLU3', 'Magazine Luiza ON', 'Varejo'],
  ['BHIA3', 'Casas Bahia ON', 'Varejo'],
  ['CEAB3', 'C&A Modas ON', 'Varejo'],
  ['GUAR3', 'Guararapes Riachuelo ON', 'Varejo'],
  ['AZZA3', 'Azzas 2154 ON', 'Varejo'],
  ['VIVA3', 'Vivara ON', 'Varejo'],
  ['ALPA4', 'Alpargatas PN', 'Calçados e Vestuário'],
  ['GRND3', 'Grendene ON', 'Calçados e Vestuário'],
  ['VULC3', 'Vulcabras ON', 'Calçados e Vestuário'],
  ['TFCO4', 'Track&Field PN', 'Varejo'],
  ['PETZ3', 'Petz ON', 'Varejo'],
  ['ASAI3', 'Assaí Atacadista ON', 'Varejo Alimentar'],
  ['CRFB3', 'Carrefour Brasil ON', 'Varejo Alimentar'],
  ['PCAR3', 'Pão de Açúcar ON', 'Varejo Alimentar'],
  ['GMAT3', 'Grupo Mateus ON', 'Varejo Alimentar'],
  ['RADL3', 'Raia Drogasil ON', 'Saúde e Farmácias'],
  ['PNVL3', 'Dimed Panvel ON', 'Saúde e Farmácias'],
  ['PGMN3', 'Pague Menos ON', 'Saúde e Farmácias'],
  ['HYPE3', 'Hypera Pharma ON', 'Saúde'],
  ['RDOR3', 'Rede D\'Or ON', 'Saúde'],
  ['HAPV3', 'Hapvida ON', 'Saúde'],
  ['FLRY3', 'Fleury ON', 'Saúde'],
  ['ODPV3', 'Odontoprev ON', 'Saúde'],
  ['QUAL3', 'Qualicorp ON', 'Saúde'],
  ['MATD3', 'Mater Dei ON', 'Saúde'],
  ['ONCO3', 'Oncoclínicas ON', 'Saúde'],
  ['BLAU3', 'Blau Farmacêutica ON', 'Saúde'],
  ['VIVT3', 'Telefônica Brasil Vivo ON', 'Telecomunicações'],
  ['TIMS3', 'TIM Brasil ON', 'Telecomunicações'],
  ['DESK3', 'Desktop ON', 'Telecomunicações'],
  ['FIQE3', 'Unifique ON', 'Telecomunicações'],
  ['INTB3', 'Intelbras ON', 'Tecnologia'],
  ['TOTS3', 'TOTVS ON', 'Tecnologia'],
  ['LWSA3', 'LWSA Locaweb ON', 'Tecnologia'],
  ['POSI3', 'Positivo Tecnologia ON', 'Tecnologia'],
  ['CASH3', 'Méliuz ON', 'Tecnologia'],
  ['BMOB3', 'Bemobi Tech ON', 'Tecnologia'],
  ['MLAS3', 'Multilaser ON', 'Tecnologia'],
  ['RENT3', 'Localiza ON', 'Locação de Veículos'],
  ['MOVI3', 'Movida ON', 'Locação de Veículos'],
  ['VAMO3', 'Vamos Locação ON', 'Logística e Locação'],
  ['RAIL3', 'Rumo Logística ON', 'Logística'],
  ['CCRO3', 'CCR ON', 'Concessões Rodoviárias'],
  ['ECOR3', 'EcoRodovias ON', 'Concessões Rodoviárias'],
  ['STBP3', 'Santos Brasil ON', 'Portos e Logística'],
  ['HBSA3', 'Hidrovias do Brasil ON', 'Logística'],
  ['JSLG3', 'JSL ON', 'Logística'],
  ['SIMH3', 'Simpar ON', 'Holdings e Logística'],
  ['AZUL4', 'Azul PN', 'Transporte Aéreo'],
  ['POMO4', 'Marcopolo PN', 'Material de Transporte'],
  ['RAPT4', 'Randoncorp PN', 'Autopeças'],
  ['FRAS3', 'Frasle Mobility ON', 'Autopeças'],
  ['TUPY3', 'Tupy ON', 'Autopeças'],
  ['MYPK3', 'Iochpe-Maxion ON', 'Autopeças'],
  ['LEVE3', 'Mahle Metal Leve ON', 'Autopeças'],
  ['KEPL3', 'Kepler Weber ON', 'Bens Industriais'],
  ['ROMI3', 'Indústrias Romi ON', 'Bens Industriais'],
  ['SHUL4', 'Schulz PN', 'Bens Industriais'],
  ['TASA4', 'Taurus Armas PN', 'Bens Industriais'],
  ['MULT3', 'Multiplan ON', 'Shoppings e Imóveis'],
  ['IGTI11', 'Iguatemi Unit', 'Shoppings e Imóveis'],
  ['ALOS3', 'Allos ON', 'Shoppings e Imóveis'],
  ['CYRE3', 'Cyrela ON', 'Construção Civil'],
  ['EZTC3', 'EZTEC ON', 'Construção Civil'],
  ['MRVE3', 'MRV Engenharia ON', 'Construção Civil'],
  ['DIRR3', 'Direcional ON', 'Construção Civil'],
  ['CURY3', 'Cury Construtora ON', 'Construção Civil'],
  ['PLPL3', 'Plano & Plano ON', 'Construção Civil'],
  ['TEND3', 'Construtora Tenda ON', 'Construção Civil'],
  ['EVEN3', 'Even Construtora ON', 'Construção Civil'],
  ['LAVV3', 'Lavvi ON', 'Construção Civil'],
  ['JHSF3', 'JHSF ON', 'Construção e Renda'],
  ['TRIS3', 'Trisul ON', 'Construção Civil'],
  ['MDNE3', 'Moura Dubeux ON', 'Construção Civil'],
  ['YDUQ3', 'Yduqs ON', 'Educação'],
  ['COGN3', 'Cogna Educação ON', 'Educação'],
  ['ANIM3', 'Ânima Educação ON', 'Educação'],
  ['SEER3', 'Ser Educacional ON', 'Educação'],
  ['CVCB3', 'CVC Brasil ON', 'Turismo'],
  ['SMFT3', 'Smart Fit ON', 'Serviços e Lazer'],
  ['NTCO3', 'Natura &Co ON', 'Consumo e Cosméticos'],
  ['ZAMP3', 'Zamp ON', 'Restaurantes'],
  ['GGPS3', 'GPS Participações ON', 'Serviços'],
  ['MILS3', 'Mills ON', 'Locação de Equipamentos'],
  ['ARML3', 'Armac ON', 'Locação de Equipamentos'],
  ['WIZC3', 'Wiz Co ON', 'Seguros e Serviços'],
  ['CLSA3', 'ClearSale ON', 'Tecnologia'],
];

const RAW_FIIS: ReadonlyArray<readonly [string, string, string]> = [
  ['MXRF11', 'Maxi Renda FII', 'FII Papel (CRI)'],
  ['KNCR11', 'Kinea Rendimentos Imobiliários FII', 'FII Papel (CRI)'],
  ['KNIP11', 'Kinea Índices de Preços FII', 'FII Papel (CRI)'],
  ['KNSC11', 'Kinea Securities FII', 'FII Papel (CRI)'],
  ['KNHY11', 'Kinea High Yield CRI FII', 'FII Papel (CRI)'],
  ['CPTS11', 'Capitânia Securities II FII', 'FII Papel (CRI)'],
  ['IRDM11', 'Iridium Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['RECR11', 'REC Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['VGIR11', 'Valora RE III FII', 'FII Papel (CRI)'],
  ['VGIP11', 'Valora CRI Índice de Preço FII', 'FII Papel (CRI)'],
  ['MCCI11', 'Mauá Capital Recebíveis FII', 'FII Papel (CRI)'],
  ['RBRR11', 'RBR Rendimento High Grade FII', 'FII Papel (CRI)'],
  ['RBRY11', 'RBR Crédito Imobiliário Estruturado FII', 'FII Papel (CRI)'],
  ['VRTA11', 'Fator Verità FII', 'FII Papel (CRI)'],
  ['CVBI11', 'VBI CRI FII', 'FII Papel (CRI)'],
  ['BTCI11', 'BTG Pactual Crédito Imobiliário FII', 'FII Papel (CRI)'],
  ['BCRI11', 'Banestes Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['DEVA11', 'Devant Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['HCTR11', 'Hectare CE FII', 'FII Papel (CRI)'],
  ['VSLH11', 'Versalhes Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['XPCI11', 'XP Crédito Imobiliário FII', 'FII Papel (CRI)'],
  ['HABT11', 'Habitat II FII', 'FII Papel (CRI)'],
  ['KCRE11', 'Kinea Creditas FII', 'FII Papel (CRI)'],
  ['CLIN11', 'Clave Índices de Preços FII', 'FII Papel (CRI)'],
  ['AFHI11', 'AF Invest CRI FII', 'FII Papel (CRI)'],
  ['ARRI11', 'Átrio Reit Recebíveis FII', 'FII Papel (CRI)'],
  ['BARI11', 'Barigui Rendimentos Imobiliários FII', 'FII Papel (CRI)'],
  ['CACR11', 'Cartesia Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['HGLG11', 'Pátria Log (CSHG Logística) FII', 'FII Logística'],
  ['BTLG11', 'BTG Pactual Logística FII', 'FII Logística'],
  ['XPLG11', 'XP Log FII', 'FII Logística'],
  ['VILG11', 'Vinci Logística FII', 'FII Logística'],
  ['BRCO11', 'Bresco Logística FII', 'FII Logística'],
  ['LVBI11', 'VBI Logístico FII', 'FII Logística'],
  ['GGRC11', 'GGR Covepi Renda FII', 'FII Logística'],
  ['GARE11', 'Guardian Real Estate FII', 'FII Logística e Renda Urbana'],
  ['ALZR11', 'Alianza Trust Renda Imobiliária FII', 'FII Híbrido / Renda Urbana'],
  ['TRXF11', 'TRX Real Estate FII', 'FII Renda Urbana'],
  ['HGRU11', 'Pátria Renda Urbana (CSHG) FII', 'FII Renda Urbana'],
  ['RBVA11', 'Rio Bravo Renda Varejo FII', 'FII Renda Urbana'],
  ['RZTR11', 'Riza Terrax FII', 'FII Terras Agrícolas'],
  ['SNAG11', 'Suno Agro Fiagro', 'Fiagro'],
  ['KNCA11', 'Kinea Crédito Agro Fiagro', 'Fiagro'],
  ['RURA11', 'Itaú Asset Rural Fiagro', 'Fiagro'],
  ['VGIA11', 'Valora CRA Fiagro', 'Fiagro'],
  ['XPCA11', 'XP Crédito Agrícola Fiagro', 'Fiagro'],
  ['RZAG11', 'Riza Agro Fiagro', 'Fiagro'],
  ['FGAA11', 'FG/Agro Fiagro', 'Fiagro'],
  ['BBGO11', 'BB Crédito Fiagro', 'Fiagro'],
  ['XPML11', 'XP Malls FII', 'FII Shoppings'],
  ['VISC11', 'Vinci Shopping Centers FII', 'FII Shoppings'],
  ['HSML11', 'HSI Malls FII', 'FII Shoppings'],
  ['HGBS11', 'Hedge Brasil Shopping FII', 'FII Shoppings'],
  ['MALL11', 'Genial Malls FII', 'FII Shoppings'],
  ['CPSH11', 'Capitânia Shoppings FII', 'FII Shoppings'],
  ['AJFI11', 'AJ Malls FII', 'FII Shoppings'],
  ['PMLL11', 'Pátria Malls FII', 'FII Shoppings'],
  ['KNRI11', 'Kinea Renda Imobiliária FII', 'FII Híbrido'],
  ['HGRE11', 'Pátria Escritórios (CSHG) FII', 'FII Lajes Corporativas'],
  ['PVBI11', 'VBI Prime Properties FII', 'FII Lajes Corporativas'],
  ['BRCR11', 'BTG Pactual Corporate Office FII', 'FII Lajes Corporativas'],
  ['JSRE11', 'JS Real Estate Multigestão FII', 'FII Lajes Corporativas'],
  ['RCRB11', 'Rio Bravo Renda Corporativa FII', 'FII Lajes Corporativas'],
  ['VINO11', 'Vinci Offices FII', 'FII Lajes Corporativas'],
  ['TEPP11', 'Tellus Properties FII', 'FII Lajes Corporativas'],
  ['RECT11', 'REC Renda Imobiliária FII', 'FII Lajes Corporativas'],
  ['GTWR11', 'Green Towers FII', 'FII Lajes Corporativas'],
  ['BCFF11', 'BTG Pactual Fundo de Fundos FII', 'FII FoF'],
  ['KFOF11', 'Kinea Fundo de Fundos FII', 'FII FoF'],
  ['HFOF11', 'Hedge TOP FOFII 3 FII', 'FII FoF'],
  ['RBRF11', 'RBR Alpha Multiestratégia FII', 'FII FoF'],
  ['KISU11', 'Kilima SUNO 30 FII', 'FII FoF'],
  ['SNFF11', 'Suno Fundo de Fundos FII', 'FII FoF'],
  ['BPFF11', 'Brasil Plural Absoluto FOF FII', 'FII FoF'],
  ['XPSF11', 'XP Selection FOF FII', 'FII FoF'],
  ['VGHF11', 'Valora Hedge Fund FII', 'FII Hedge Fund'],
  ['MANA11', 'Manatí Capital Hedge Fund FII', 'FII Hedge Fund'],
  ['RBRX11', 'RBR Plus Multiestratégia FII', 'FII Hedge Fund'],
  ['SNCI11', 'Suno Recebíveis Imobiliários FII', 'FII Papel (CRI)'],
  ['KNUQ11', 'Kinea Unique HY FII', 'FII Papel (CRI)'],
  ['JURO11', 'Sparta Infra FI-Infra', 'FI-Infra'],
  ['KDIF11', 'Kinea Infra FI-Infra', 'FI-Infra'],
  ['BDIF11', 'BTG Pactual Dívida Infra FI-Infra', 'FI-Infra'],
  ['IFRA11', 'Itaú FIC FI-Infra', 'FI-Infra'],
  ['CDII11', 'Sparta Infra CDI FI-Infra', 'FI-Infra'],
  ['CPTI11', 'Capitânia Infra FI-Infra', 'FI-Infra'],
  ['BODB11', 'Bocaina Infra FI-Infra', 'FI-Infra'],
  ['TGAR11', 'TG Ativo Real FII', 'FII Desenvolvimento'],
  ['MFII11', 'Mérito Desenvolvimento Imobiliário FII', 'FII Desenvolvimento'],
  ['HSLG11', 'HSI Logística FII', 'FII Logística'],
  ['SDIL11', 'SDI Rio Bravo Renda Logística FII', 'FII Logística'],
  ['VIUR11', 'Vinci Imóveis Urbanos FII', 'FII Renda Urbana'],
  ['XPIN11', 'XP Industrial FII', 'FII Logística'],
  ['RBRP11', 'RBR Properties FII', 'FII Híbrido'],
  ['PATL11', 'Pátria Logística FII', 'FII Logística'],
];

const RAW_ETFS: ReadonlyArray<readonly [string, string, string]> = [
  ['BOVA11', 'iShares Ibovespa Fundo de Índice', 'ETF Ações Brasil'],
  ['BOVV11', 'It Now Ibovespa Fundo de Índice', 'ETF Ações Brasil'],
  ['BOVB11', 'Bradesco Ibovespa Fundo de Índice', 'ETF Ações Brasil'],
  ['SMAL11', 'iShares BM&FBOVESPA Small Cap', 'ETF Small Caps Brasil'],
  ['SMAC11', 'It Now Small Caps', 'ETF Small Caps Brasil'],
  ['DIVO11', 'It Now IDIV Fundo de Índice', 'ETF Dividendos Brasil'],
  ['NDIV11', 'Nu Renda Ibov Smart Dividendos', 'ETF Dividendos Brasil'],
  ['DIVD11', 'It Now IDIV Renda', 'ETF Dividendos Brasil'],
  ['PIBB11', 'It Now PIBB IBrX-50', 'ETF Ações Brasil'],
  ['BRAX11', 'iShares IBrX-100', 'ETF Ações Brasil'],
  ['FIND11', 'It Now IFNC Financeiro', 'ETF Setorial Brasil'],
  ['MATB11', 'It Now IMAT Materiais Básicos', 'ETF Setorial Brasil'],
  ['IVVB11', 'iShares S&P 500 FIC FI IE', 'ETF Internacional (EUA)'],
  ['SPXI11', 'It Now S&P 500 TRN', 'ETF Internacional (EUA)'],
  ['NASD11', 'Trend ETF Nasdaq 100', 'ETF Internacional (EUA)'],
  ['QQQQ11', 'Buena Vista US Tech', 'ETF Internacional (EUA)'],
  ['WRLD11', 'Investo FTSE Global Equities (VT)', 'ETF Global'],
  ['ACWI11', 'Trend ETF MSCI ACWI', 'ETF Global'],
  ['BDRX11', 'It Now BDRX', 'ETF Internacional'],
  ['EURP11', 'Trend ETF MSCI Europa', 'ETF Internacional'],
  ['XINA11', 'Trend ETF MSCI China', 'ETF Internacional'],
  ['CHIP11', 'Trend ETF Semicondutores', 'ETF Temático'],
  ['TECK11', 'It Now NYSE FANG+', 'ETF Temático'],
  ['GOLD11', 'Trend ETF LBMA Ouro', 'ETF Commodities'],
  ['HASH11', 'Hashdex Nasdaq Crypto Index', 'ETF Cripto'],
  ['BITH11', 'Hashdex Nasdaq Bitcoin', 'ETF Cripto'],
  ['ETHE11', 'Hashdex Nasdaq Ethereum', 'ETF Cripto'],
  ['QBTC11', 'QR CME CF Bitcoin', 'ETF Cripto'],
  ['IMAB11', 'It Now IMA-B Fundo de Índice', 'ETF Renda Fixa IPCA'],
  ['B5P211', 'It Now IMA-B5 P2', 'ETF Renda Fixa IPCA Curto'],
  ['IB5M11', 'It Now IMA-B5+', 'ETF Renda Fixa IPCA Longo'],
  ['IRFM11', 'It Now IRF-M P2', 'ETF Renda Fixa Prefixado'],
  ['FIXA11', 'Mirae Asset Renda Fixa Pré', 'ETF Renda Fixa Prefixado'],
  ['LFTS11', 'Investo Teva Tesouro Selic', 'ETF Renda Fixa Selic'],
  ['LFTB11', 'Investo Teva Tesouro Selic Longo', 'ETF Renda Fixa Selic'],
  ['DEBB11', 'BTG Pactual Teva Debêntures DI', 'ETF Crédito Privado'],
  ['USDB11', 'Investo US Bonds', 'ETF Renda Fixa EUA'],
  ['XFIX11', 'Trend ETF IFIX', 'ETF FIIs Brasil'],
  ['NSDV11', 'Nu Ibov Smart Dividendos (Acumulação)', 'ETF Dividendos Brasil'],
  ['HIGH11', 'Nu Ibov Smart High Beta', 'ETF Ações Brasil'],
  ['NUIF11', 'Nu IFIX Smart', 'ETF FIIs Brasil'],
  ['NBOV11', 'Nu Ibovespa B3', 'ETF Ações Brasil'],
  ['NBIT11', 'Nu Nasdaq Bitcoin', 'ETF Cripto'],
  ['SPXR11', 'Buena Vista S&P 500 Renda', 'ETF Internacional (EUA)'],
  ['USAL11', 'Investo US Small Caps', 'ETF Internacional (EUA)'],
  ['SVAL11', 'Investo S&P 600 Small Cap Value', 'ETF Internacional (EUA)'],
  ['GPUS11', 'Investo S&P 500 Equal Weight', 'ETF Internacional (EUA)'],
  ['BOVX11', 'Trend ETF Ibovespa', 'ETF Ações Brasil'],
  ['NTNS11', 'Investo Teva Tesouro IPCA+ 0 a 4 Anos', 'ETF Renda Fixa IPCA Curto'],
  ['TRIG11', 'Trígono Teva Ações Micro Cap', 'ETF Small Caps Brasil'],
  ['QSOL11', 'QR CME CF Solana', 'ETF Cripto'],
  ['SOLH11', 'Hashdex Nasdaq Solana', 'ETF Cripto'],
  ['CRPT11', 'Empiricus Teva Criptomoedas Top 20', 'ETF Cripto'],
  ['USTK11', 'Investo US Tech', 'ETF Internacional (EUA)'],
  ['MILL11', 'Investo US Millennials', 'ETF Temático'],
  ['AUVP11', 'BTG Teva AUVP Fundamentos', 'ETF Ações Brasil'],
  ['AUPO11', 'BTG Teva AUVP Renda Fixa', 'ETF Renda Fixa'],
];

const RAW_BDRS: ReadonlyArray<readonly [string, string, string]> = [
  ['AAPL34', 'Apple Inc. BDR', 'Tecnologia (EUA)'],
  ['MSFT34', 'Microsoft Corp. BDR', 'Tecnologia (EUA)'],
  ['NVDC34', 'NVIDIA Corp. BDR', 'Semicondutores (EUA)'],
  ['GOGL34', 'Alphabet (Google) Class A BDR', 'Tecnologia (EUA)'],
  ['GOGL35', 'Alphabet (Google) Class C BDR', 'Tecnologia (EUA)'],
  ['AMZO34', 'Amazon.com Inc. BDR', 'Consumo e Nuvem (EUA)'],
  ['M1TA34', 'Meta Platforms Inc. BDR', 'Tecnologia (EUA)'],
  ['TSLA34', 'Tesla Inc. BDR', 'Automotivo e Energia (EUA)'],
  ['BERK34', 'Berkshire Hathaway BDR', 'Holdings Financeiras (EUA)'],
  ['JPMC34', 'JPMorgan Chase BDR', 'Bancos (EUA)'],
  ['BOAC34', 'Bank of America BDR', 'Bancos (EUA)'],
  ['VISA34', 'Visa Inc. BDR', 'Serviços Financeiros (EUA)'],
  ['MSCD34', 'Mastercard Inc. BDR', 'Serviços Financeiros (EUA)'],
  ['COCA34', 'The Coca-Cola Company BDR', 'Bebidas (EUA)'],
  ['PEPB34', 'PepsiCo Inc. BDR', 'Alimentos e Bebidas (EUA)'],
  ['JNJB34', 'Johnson & Johnson BDR', 'Saúde (EUA)'],
  ['PGCO34', 'Procter & Gamble BDR', 'Consumo (EUA)'],
  ['WALM34', 'Walmart Inc. BDR', 'Varejo (EUA)'],
  ['MCDC34', 'McDonald\'s Corp. BDR', 'Restaurantes (EUA)'],
  ['DISB34', 'The Walt Disney Company BDR', 'Entretenimento (EUA)'],
  ['NFLX34', 'Netflix Inc. BDR', 'Entretenimento (EUA)'],
  ['AVGO34', 'Broadcom Inc. BDR', 'Semicondutores (EUA)'],
  ['TSMC34', 'Taiwan Semiconductor (TSMC) BDR', 'Semicondutores (Global)'],
  ['A1MD34', 'AMD Inc. BDR', 'Semicondutores (EUA)'],
  ['ITLC34', 'Intel Corp. BDR', 'Semicondutores (EUA)'],
  ['ORCL34', 'Oracle Corp. BDR', 'Tecnologia (EUA)'],
  ['SSFO34', 'Salesforce Inc. BDR', 'Tecnologia (EUA)'],
  ['MELI34', 'MercadoLibre Inc. BDR', 'E-commerce (LatAm)'],
  ['ROXO34', 'Nu Holdings (Nubank) BDR', 'Bancos Digitais'],
  ['INBR32', 'Inter & Co BDR', 'Bancos Digitais'],
  ['XPBR31', 'XP Inc. BDR', 'Serviços Financeiros'],
  ['STOC31', 'StoneCo Ltd. BDR', 'Serviços Financeiros'],
  ['PAGS34', 'PagSeguro Digital BDR', 'Serviços Financeiros'],
  ['EXXO34', 'Exxon Mobil Corp. BDR', 'Petróleo e Gás (EUA)'],
  ['CHVX34', 'Chevron Corp. BDR', 'Petróleo e Gás (EUA)'],
  ['LILY34', 'Eli Lilly and Company BDR', 'Saúde (EUA)'],
  ['UNHH34', 'UnitedHealth Group BDR', 'Saúde (EUA)'],
  ['COST34', 'Costco Wholesale BDR', 'Varejo (EUA)'],
  ['HOME34', 'The Home Depot BDR', 'Varejo (EUA)'],
  ['BABA34', 'Alibaba Group BDR', 'E-commerce (China)'],
];

const RAW_CRYPTO: ReadonlyArray<readonly [string, string, string]> = [
  ['BTC', 'Bitcoin', 'bitcoin'],
  ['ETH', 'Ethereum', 'ethereum'],
  ['SOL', 'Solana', 'solana'],
  ['USDC', 'USD Coin', 'usd-coin'],
  ['USDT', 'Tether USDt', 'tether'],
  ['BNB', 'BNB', 'binancecoin'],
  ['XRP', 'XRP', 'ripple'],
  ['ADA', 'Cardano', 'cardano'],
  ['LINK', 'Chainlink', 'chainlink'],
  ['AVAX', 'Avalanche', 'avalanche-2'],
  ['DOGE', 'Dogecoin', 'dogecoin'],
  ['POL', 'Polygon (POL)', 'polygon-ecosystem-token'],
  ['LTC', 'Litecoin', 'litecoin'],
  ['DOT', 'Polkadot', 'polkadot'],
  ['AAVE', 'Aave', 'aave'],
  ['UNI', 'Uniswap', 'uniswap'],
  ['TON', 'Toncoin', 'the-open-network'],
  ['SUI', 'Sui', 'sui'],
];

/**
 * Shared symbol -> CoinGecko ID lookup for popular cryptocurrencies.
 */
export const COINGECKO_SYMBOL_MAP: Readonly<Record<string, string>> =
  Object.freeze(
    Object.fromEntries(RAW_CRYPTO.map(([symbol, , cgId]) => [symbol, cgId])),
  );

const RAW_INTERNATIONAL: ReadonlyArray<readonly [string, string, string]> = [
  ['VOO', 'Vanguard S&P 500 ETF', 'ETF EUA (S&P 500)'],
  ['VT', 'Vanguard Total World Stock ETF', 'ETF Global (EUA)'],
  ['QQQ', 'Invesco QQQ Trust (Nasdaq-100)', 'ETF EUA (Nasdaq-100)'],
  ['QQQM', 'Invesco NASDAQ 100 ETF', 'ETF EUA (Nasdaq-100)'],
  ['SCHD', 'Schwab U.S. Dividend Equity ETF', 'ETF EUA (Dividendos)'],
  ['IVV', 'iShares Core S&P 500 ETF', 'ETF EUA (S&P 500)'],
  ['VTI', 'Vanguard Total Stock Market ETF', 'ETF EUA (Mercado Total)'],
  ['VXUS', 'Vanguard Total International Stock ETF', 'ETF Internacional (Ex-EUA)'],
  ['SGOV', 'iShares 0-3 Month Treasury Bond ETF', 'ETF Renda Fixa EUA (Treasuries)'],
  ['VNQ', 'Vanguard Real Estate ETF', 'ETF REITs (EUA)'],
  ['O', 'Realty Income Corporation', 'REIT (EUA)'],
  ['AAPL', 'Apple Inc.', 'Tecnologia (EUA)'],
  ['MSFT', 'Microsoft Corporation', 'Tecnologia (EUA)'],
  ['NVDA', 'NVIDIA Corporation', 'Semicondutores (EUA)'],
  ['GOOGL', 'Alphabet Inc. (Class A)', 'Tecnologia (EUA)'],
  ['AMZN', 'Amazon.com Inc.', 'Consumo e Nuvem (EUA)'],
  ['META', 'Meta Platforms Inc.', 'Tecnologia (EUA)'],
  ['BRK-B', 'Berkshire Hathaway Inc. (Class B)', 'Holdings Financeiras (EUA)'],
  ['TSLA', 'Tesla Inc.', 'Automotivo e Energia (EUA)'],
  ['JNJ', 'Johnson & Johnson', 'Saúde (EUA)'],
  ['KO', 'The Coca-Cola Company', 'Bebidas (EUA)'],
  ['PG', 'The Procter & Gamble Company', 'Consumo Básico (EUA)'],
  ['COST', 'Costco Wholesale Corporation', 'Varejo (EUA)'],
  ['JPM', 'JPMorgan Chase & Co.', 'Bancos (EUA)'],
  ['AVGO', 'Broadcom Inc.', 'Semicondutores (EUA)'],
  ['TSM', 'Taiwan Semiconductor Manufacturing (ADR)', 'Semicondutores (Global)'],
];

function buildCatalogList(): B3CatalogEntry[] {
  const seen = new Set<string>();
  const result: B3CatalogEntry[] = [];

  const pushGroup = (
    rows: ReadonlyArray<readonly [string, string, string]>,
    assetClass: B3CatalogAssetClass,
    currency: AssetCurrency = 'BRL',
  ) => {
    for (const [ticker, name, sector] of rows) {
      const normalized = ticker.trim().toUpperCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      result.push({
        ticker: normalized,
        name,
        assetClass,
        sector,
        currency,
      });
    }
  };

  pushGroup(RAW_STOCKS, 'STOCK', 'BRL');
  pushGroup(RAW_FIIS, 'FII', 'BRL');
  pushGroup(RAW_ETFS, 'ETF', 'BRL');
  pushGroup(RAW_BDRS, 'BDR', 'BRL');

  for (const [ticker, name, coingeckoId] of RAW_CRYPTO) {
    const normalized = ticker.trim().toUpperCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push({
      ticker: normalized,
      name,
      assetClass: 'CRYPTO',
      sector: 'Criptoativos',
      currency: 'BRL',
      coingeckoId,
    });
  }

  pushGroup(RAW_INTERNATIONAL, 'INTERNATIONAL', 'USD');

  return result;
}

export const B3_CATALOG_SEED: readonly B3CatalogEntry[] = buildCatalogList();

export const GLOBAL_SEED_ENTRIES: readonly B3CatalogEntry[] =
  B3_CATALOG_SEED.filter(
    (entry) =>
      entry.assetClass === 'CRYPTO' || entry.assetClass === 'INTERNATIONAL',
  );

/**
 * Merges a remote B3 CDN catalog with curated CRYPTO and INTERNATIONAL seed entries
 * without duplicating any ticker.
 */
export function mergeCatalogWithGlobalSeed(
  cdnCatalog: B3CatalogFile,
): B3CatalogFile {
  const seen = new Set<string>();
  const merged: B3CatalogEntry[] = [];

  for (const item of cdnCatalog.items) {
    const normalized = item.ticker.trim().toUpperCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    merged.push({
      ...item,
      ticker: normalized,
      currency:
        item.currency ??
        (item.assetClass === 'INTERNATIONAL' ? 'USD' : 'BRL'),
    });
  }

  for (const item of GLOBAL_SEED_ENTRIES) {
    if (seen.has(item.ticker)) continue;
    seen.add(item.ticker);
    merged.push(item);
  }

  return {
    ...cdnCatalog,
    count: merged.length,
    items: merged,
  };
}

export function getSeedB3Catalog(): B3CatalogFile {
  return {
    generatedAt: B3_CATALOG_SEED_UPDATED_AT,
    source: 'seed',
    count: B3_CATALOG_SEED.length,
    items: [...B3_CATALOG_SEED],
  };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Fast, deterministic 0ms in-memory search ranking:
 * 1. Exact ticker match
 * 2. Ticker prefix match
 * 3. Ticker substring match
 * 4. Company/FII name or sector match
 */
export function searchB3Catalog(
  items: readonly B3CatalogEntry[],
  rawQuery: string,
  limit = 12,
): B3CatalogEntry[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) {
    return items.slice(0, limit);
  }

  const scored: Array<{ entry: B3CatalogEntry; rank: number }> = [];

  for (const entry of items) {
    const tickerNorm = normalizeSearchText(entry.ticker);
    const nameNorm = normalizeSearchText(entry.name);
    const sectorNorm = normalizeSearchText(entry.sector);

    let rank = 99;
    if (tickerNorm === query) {
      rank = 0;
    } else if (tickerNorm.startsWith(query)) {
      rank = 1;
    } else if (tickerNorm.includes(query)) {
      rank = 2;
    } else if (nameNorm.startsWith(query)) {
      rank = 3;
    } else if (nameNorm.includes(query)) {
      rank = 4;
    } else if (sectorNorm.includes(query)) {
      rank = 5;
    }

    if (rank < 99) {
      scored.push({ entry, rank });
    }
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.entry.ticker.localeCompare(b.entry.ticker);
  });

  return scored.slice(0, limit).map((item) => item.entry);
}

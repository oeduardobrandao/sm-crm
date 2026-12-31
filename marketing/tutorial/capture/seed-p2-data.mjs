// Fictional Instagram history for part 2 (Aurora Café), older than part 1's last 30 days.
//   when: { month: 'P', day, hour }         day of the previous calendar month, São Paulo hour
//         { weeksBack, weekday, hour }        weekday (0 = Mon) about 61 + 7*weeksBack days ago
//   art:  [template, kicker, title, sub, price] for tools/render-assets-p2.mjs
//   m:    [likes, comments, reach, views, saved, shares]
// Previous month (the report month): steady, a bit below part 1's engagement, so the
// metrics page compares upwards. Two months back: weekend and early-morning posts that
// engage the most, which is what the best-times heatmap picks up.
export const P2_POSTS = [
  // ---- previous month
  { key: 'pm-01', when: { month: 'P', day: 3, hour: 9 }, type: 'VIDEO',
    art: ['p3', 'Ao vivo no balcão', 'Latte <em>art</em>'],
    caption: 'Latte art ao vivo: nosso barista desenhando um cisne em 20 segundos.',
    m: [640, 48, 6200, 9800, 70, 79] },
  { key: 'pm-02', when: { month: 'P', day: 5, hour: 18 }, type: 'CAROUSEL_ALBUM',
    art: ['p2', 'Guia rápido', 'Qual <em>preparo</em> é o seu?', 'Coado, prensa francesa ou espresso.'],
    caption: 'Guia rápido: qual método de preparo combina com você? Coado, prensa francesa ou espresso.',
    m: [360, 42, 3600, 5200, 72, 48] },
  { key: 'pm-03', when: { month: 'P', day: 8, hour: 7 }, type: 'IMAGE',
    art: ['p1', 'Saindo do forno', 'Croissant de <em>amêndoas</em>', null, 'R$ 11,90'],
    caption: 'Croissant de amêndoas saindo do forno. Chegue cedo, ele acaba rápido!',
    m: [262, 22, 2400, 3300, 18, 10] },
  { key: 'pm-04', when: { month: 'P', day: 11, hour: 12 }, type: 'VIDEO',
    art: ['p3', 'Bastidores', 'Cold brew de <em>18 horas</em>'],
    caption: 'Como fazemos o nosso cold brew: 18 horas de paciência em 30 segundos.',
    m: [540, 40, 5600, 8900, 58, 62] },
  { key: 'pm-05', when: { month: 'P', day: 13, hour: 16 }, type: 'IMAGE',
    art: ['p2', 'Café da tarde', 'Bolo de <em>fubá</em> e coado', 'Com pão de queijo quentinho.'],
    caption: 'Mesa pronta para o seu café da tarde: bolo de fubá, pão de queijo e um coado quentinho.',
    m: [290, 28, 2600, 3700, 27, 14] },
  { key: 'pm-06', when: { month: 'P', day: 16, hour: 19 }, type: 'CAROUSEL_ALBUM',
    art: ['p1', 'Cardápio de inverno', 'Chocolate <em>quente</em>', null, 'R$ 16,90'],
    caption: 'Nosso cardápio de inverno chegou! Arrasta para conhecer as cinco novidades.',
    m: [420, 58, 3900, 5600, 71, 36] },
  { key: 'pm-07', when: { month: 'P', day: 19, hour: 8 }, type: 'IMAGE',
    art: ['p2', 'Para começar a semana', 'Café <em>duplo</em>', 'Qual é o seu pedido?'],
    caption: 'Café duplo para começar a semana. Qual é o seu pedido?',
    m: [200, 49, 2000, 2800, 12, 9] },
  { key: 'pm-08', when: { month: 'P', day: 22, hour: 18 }, type: 'VIDEO',
    art: ['p3', 'Um dia na Aurora', 'Das 7h ao <em>último espresso</em>'],
    caption: 'Um dia na Aurora: da abertura às 7h até o último espresso.',
    m: [510, 38, 5200, 8300, 52, 66] },
  { key: 'pm-09', when: { month: 'P', day: 25, hour: 11 }, type: 'IMAGE',
    art: ['p2', 'Encomendas', 'Bolos <em>inteiros</em>', 'Peça com 48h de antecedência.'],
    caption: 'Agora aceitamos encomendas de bolos inteiros. Peça com 48h de antecedência.',
    m: [240, 36, 2300, 3200, 32, 14] },
  { key: 'pm-10', when: { month: 'P', day: 28, hour: 17 }, type: 'CAROUSEL_ALBUM',
    art: ['p2', 'Obrigado!', '<em>8 mil</em> seguidores', 'Arrasta para ver os bastidores deste ano.'],
    caption: 'Obrigado pelos 8 mil seguidores! Arrasta para ver os bastidores deste ano.',
    m: [560, 96, 4800, 7100, 52, 60] },
  // ---- two months back
  { key: 'pp-01', when: { weeksBack: 0, weekday: 5, hour: 9 }, type: 'IMAGE',
    art: ['p2', 'Sábado de sol', 'Croissant na <em>calçada</em>', 'Mesa lá fora e café quentinho.'],
    caption: 'Sábado de sol, mesa na calçada e croissant quentinho.',
    m: [560, 49, 3020, 4310, 71, 24] },
  { key: 'pp-02', when: { weeksBack: 0, weekday: 4, hour: 8 }, type: 'IMAGE',
    art: ['p1', 'Bom dia', 'Pão na chapa e <em>média</em>', null, 'R$ 9,90'],
    caption: 'Sexta começa aqui: pão na chapa, média e aquele bom dia da equipe.',
    m: [512, 43, 3050, 4260, 58, 43] },
  { key: 'pp-03', when: { weeksBack: 0, weekday: 2, hour: 18 }, type: 'CAROUSEL_ALBUM',
    art: ['p2', 'Guia rápido', 'Como escolher o <em>grão</em>', 'Seis dicas para achar o seu café.'],
    caption: 'Como escolher o grão certo para o seu gosto: guia rápido em 6 cards.',
    m: [488, 57, 3410, 5030, 95, 30] },
  { key: 'pp-04', when: { weeksBack: 1, weekday: 5, hour: 9 }, type: 'VIDEO',
    art: ['p3', 'Reels', 'Latte art: <em>coração</em>'],
    caption: 'Latte art ao vivo: a Ju desenhando um coração no seu cappuccino.',
    m: [1020, 88, 7480, 12940, 164, 471] },
  { key: 'pp-05', when: { weeksBack: 1, weekday: 4, hour: 8 }, type: 'VIDEO',
    art: ['p3', 'Primeiro café', 'O primeiro <em>café do dia</em>'],
    caption: 'O primeiro café do dia, do moedor à xícara.',
    m: [734, 51, 5860, 9420, 102, 356] },
  { key: 'pp-06', when: { weeksBack: 2, weekday: 2, hour: 18 }, type: 'VIDEO',
    art: ['p3', 'Happy hour', 'Espresso <em>tônica</em>'],
    caption: 'Drinks de café para o happy hour: tônica com espresso.',
    m: [698, 34, 5720, 9310, 88, 290] },
  { key: 'pp-07', when: { weeksBack: 2, weekday: 4, hour: 8 }, type: 'CAROUSEL_ALBUM',
    art: ['p1', 'Café da manhã completo', 'Bandeja da <em>manhã</em>', null, 'R$ 29,90'],
    caption: 'Café da manhã completo por R$ 29,90. Veja tudo o que vem na bandeja.',
    m: [470, 63, 3120, 4480, 104, 38] },
  { key: 'pp-08', when: { weeksBack: 2, weekday: 5, hour: 9 }, type: 'CAROUSEL_ALBUM',
    art: ['p2', 'Brunch de sábado', 'Panqueca de <em>banana</em>', 'Com mel e café coado.'],
    caption: 'Brunch de sábado: panqueca de banana com mel e café coado. Chega cedo que a mesa da janela é disputada!',
    m: [690, 74, 3980, 5720, 118, 46] },
  { key: 'pp-09', when: { weeksBack: 3, weekday: 5, hour: 9 }, type: 'CAROUSEL_ALBUM',
    art: ['p1', 'Novo cardápio', 'Brunch em <em>4 pratos</em>', null, 'R$ 34,90'],
    caption: 'Novo cardápio de brunch: 4 pratos, 1 sábado. Qual você pede primeiro?',
    m: [612, 96, 3540, 5180, 97, 31] },
];

// Tags on part 1's posts (instagram_post_id suffix -> tag).
export const P2_TAGS = {
  tags: [
    ['Cardápio', '#f5a342'],
    ['Bastidores', '#42c8f5'],
    ['Promoção', '#f542c8'],
    ['Equipe', '#3ecf8e'],
  ],
  assign: {
    '001': 'Promoção', '007': 'Promoção',
    '002': 'Bastidores', '005': 'Bastidores', '010': 'Bastidores',
    '003': 'Cardápio', '004': 'Cardápio', '006': 'Cardápio', '009': 'Cardápio',
    '008': 'Equipe',
  },
};

// Audience (same numbers for the metrics page mock and the report's cache row).
export const DEMOGRAPHICS = {
  age_gender: [
    { age_range: '13-17', male: 18, female: 31 },
    { age_range: '18-24', male: 402, female: 812 },
    { age_range: '25-34', male: 1184, female: 2146 },
    { age_range: '35-44', male: 736, female: 1298 },
    { age_range: '45-54', male: 318, female: 562 },
    { age_range: '55-64', male: 121, female: 208 },
    { age_range: '65+', male: 44, female: 79 },
  ],
  cities: [
    { name: 'São Paulo', count: 4812 },
    { name: 'Guarulhos', count: 386 },
    { name: 'Osasco', count: 247 },
    { name: 'Santo André', count: 198 },
    { name: 'São Bernardo do Campo', count: 176 },
    { name: 'Campinas', count: 121 },
  ],
  countries: [
    { code: 'BR', count: 7812 },
    { code: 'PT', count: 41 },
    { code: 'US', count: 29 },
    { code: 'AR', count: 12 },
  ],
  gender_split: { male: 35, female: 65 },
};

// Two more agency clients, so the portfolio compares accounts. No post images: their
// posts stay out of the filmed rows (views between Aurora's 5th best and 5th worst).
export const EXTRA_CLIENTS = [
  {
    nome: 'Padaria Trigo Dourado', sigla: 'TD', cor: '#d97706', especialidade: 'Padaria',
    ig: { user_id: '17841400000000071', username: 'trigodourado', followers: 5320, following: 610,
      media: 402, reach: 9870, views: 18340, engaged: 640, clicks: 58, growth: 95 },
    // [days ago, SP hour, type, likes, comments, reach, views, saved, shares]
    posts: [
      [11, 8, 'IMAGE', 212, 14, 2480, 5040, 9, 6],
      [15, 7, 'VIDEO', 268, 19, 3120, 5180, 12, 14],
      [19, 17, 'IMAGE', 190, 11, 2310, 5020, 8, 5],
      [23, 8, 'CAROUSEL_ALBUM', 240, 22, 2640, 5110, 16, 9],
      [27, 12, 'IMAGE', 176, 9, 2200, 5060, 6, 4],
    ],
  },
  {
    nome: 'Studio Pilates Equilíbrio', sigla: 'PE', cor: '#7c3aed', especialidade: 'Bem-estar',
    ig: { user_id: '17841400000000088', username: 'pilatesequilibrio', followers: 12870, following: 344,
      media: 688, reach: 21040, views: 41200, engaged: 1310, clicks: 121, growth: 188 },
    posts: [
      [3, 7, 'VIDEO', 402, 31, 4020, 5210, 38, 22],
      [6, 19, 'CAROUSEL_ALBUM', 356, 28, 3610, 5140, 44, 18],
      [10, 7, 'IMAGE', 298, 17, 3380, 5080, 21, 9],
      [14, 12, 'VIDEO', 377, 25, 3890, 5190, 29, 26],
      [18, 19, 'IMAGE', 262, 14, 3150, 5030, 17, 7],
      [22, 7, 'CAROUSEL_ALBUM', 331, 29, 3470, 5120, 41, 15],
    ],
  },
];

// Tutorial, part 5: TikTok no Mesaas (pt-BR, no voice-over).
// Same Film builder (director.js) as parts 1-4; stills from capture/chapters/p5ch*.mjs.
// Caption copy rules: no em-dashes; nothing that depends on the capture date (months, dates,
// counts read off the screen); no plan-availability claims. The Hub shows only the Instagram
// caption and approval does not schedule by itself (auto-publish off), so no caption says the
// client approves the TikTok caption or that approval publishes. Geral is never published.
(function () {
  const F = window.Film;
  const film = window.__film;

  const plain = (s) => s.replace(/\*\*|`/g, '');
  const D = (s) => Math.max(2.6, plain(s).length / 16 + 0.8);

  function step(text, fn, { min = 0, tail = 0.45, kind = 'step', pos = 'bottom' } = {}) {
    const t0 = F.T;
    F.cap(text, 1, { kind, pos });
    const cap = film.caps[film.caps.length - 1];
    if (fn) fn();
    const need = Math.max(D(text), min);
    const took = F.T - t0;
    F.wait(took < need ? need - took : tail);
    cap.t1 = F.T;
    return F;
  }
  const tip = (text, { kind = 'tip', dur } = {}) => F.cap(text, dur ?? D(text) + 0.8, { kind, pos: 'top' });
  const rule = (text) => {
    tip(text, { kind: 'rule', dur: D(text) + 0.4 });
    F.wait(D(text) + 0.4);
  };
  const press = (ref, o = {}) => F.move(ref, o).click({ after: o.after ?? 0.3 });
  const go = (key, fade = 0.2) => F.shot(key, { fade });
  const chapterCard = (n, title, sub) => {
    F.cursor(false);
    F.card('chapter', { n, title, sub }, 3.4);
  };
  const open = (key) => {
    const card = film.cards[film.cards.length - 1];
    if (card && Math.abs(card.t1 - F.T) < 1e-6) {
      const now = F.T;
      F.at(card.t1 - 0.65);
      F.cam('home', { dur: 0.01 });
      F.shot(key, { fade: 0.05 });
      F.at(now).wait(0.3).cursor(true);
      return;
    }
    F.cam('home', { dur: 0.01 });
    F.shot(key, { fade: 0.5 }).wait(0.55).cursor(true);
  };
  const clickThen = (text, ref, key, { pre, after, fade = 0.3, pos = 'bottom' } = {}) =>
    step(
      text,
      () => {
        const t0 = F.T;
        if (pre) pre();
        const lead = D(text) - 1.3 - (F.T - t0);
        if (lead > 0) F.wait(lead);
        press(ref);
        go(key, fade);
        if (after) after();
      },
      { pos, tail: 0.5 },
    );
  const cut = (key) => {
    F.cam('home', { dur: 0.5, wait: true });
    F.shot(key, { fade: 0.4 }).wait(0.4);
  };
  const away = () => F.move({ x: 1400, y: 780 }, { dur: 0.5 });

  // ------------------------------------------------------------------ intro
  F.chapter(0, 'Intro', () => {
    F.card(
      'intro',
      {
        kicker: 'Tutorial · TikTok',
        title: 'O **TikTok** no Mesaas',
        sub: 'Um post, duas plataformas: do planejamento às métricas.',
      },
      7,
    );
  });

  // ------------------------------------------------------------------ 1. conectar
  F.chapter(1, 'Conectando o TikTok do cliente', () => {
    chapterCard(1, 'Conectando o TikTok', 'Uma conta do TikTok por cliente.');
    open('p5ch1/clientes');
    clickThen('Em **Clientes**, abra o cliente.', 'aurora', 'p5ch1/redes', {
      pre: () => F.hl('aurora', 1.6, { pad: 3 }),
    });
    F.cursor(false);
    step('Em **Redes sociais** ficam as contas do cliente. O Instagram aparece primeiro.', () => {
      F.hl('tabs', 2, { pad: 4 }).wait(0.6);
    });
    cut('p5ch1/conectar');
    F.cursor(true);
    step('Logo abaixo, no cartão do TikTok, clique em `Conectar com o TikTok`.', () => {
      F.cam('connectCard', { dur: 0.7, maxZ: 1.4, pad: 120 });
      F.hl('connectCard', 1.8, { pad: 4 }).wait(0.4);
      press('connectBtn');
    });
    F.cursor(false);
    rule('O TikTok pede login e autorização. Quem entra é o dono da conta, ou alguém com a senha dela.');
    go('p5ch1/conectado', 0.4);
    F.cam('home', { dur: 0.6 });
    step('Pronto: a conta está conectada.', () => {
      F.hl('toast', 1.8, { pad: 4 }).wait(0.6);
    });
    go('p5ch1/conta', 0.3);
    step('O cartão mostra seguidores, curtidas e vídeos da conta...', () => {
      F.hl('seguidores', 1.4, { pad: 3 }).wait(0.3);
      F.hl('curtidas', 1.4, { pad: 3 }).wait(0.3);
      F.hl('videosKpi', 1.4, { pad: 3 }).wait(0.3);
    });
    step('... e o crescimento de seguidores.', () => {
      F.hl('chart', 2, { pad: 3 }).wait(0.6);
    });
    cut('p5ch1/videos');
    step('Os vídeos mais recentes aparecem logo embaixo.', () => {
      F.hl('videos', 2.2, { pad: 3 }).wait(0.8);
    });
    tip('Os dados atualizam sozinhos. `Sincronizar` busca na hora.');
    F.wait(3.4);
  });

  // ------------------------------------------------------------------ 2. fluxo
  F.chapter(2, 'Um fluxo para Instagram e TikTok', () => {
    chapterCard(2, 'Um fluxo para as duas', 'As plataformas do fluxo valem para todos os posts.');
    open('p5ch2/entregas');
    clickThen('Em **Entregas**, clique em `Novo`...', 'novo', 'p5ch2/novo-menu', {
      pre: () => F.hl('entregas', 1.4, { pad: 4 }),
    });
    clickThen('... e em **Novo fluxo**.', 'fluxo', 'p5ch2/wiz-1');
    step('Escolha um modelo, o cliente e dê um nome ao fluxo.', () => {
      press('padrao');
      go('p5ch2/basico', 0.3);
      F.type('p5ch2/type-nome', { cps: 16 });
      F.cursor(false);
      F.hl('cliente', 1.4, { pad: 3 });
    });
    go('p5ch2/basico', 0.1);
    F.cam('plat', { dur: 0.7, maxZ: 1.4, pad: 120 });
    F.cursor(true);
    step('Em **Plataformas deste fluxo**, ligue o **TikTok** junto com o Instagram.', () => {
      F.hl('ig', 1.2, { pad: 3 }).wait(0.2);
      press('tt');
      go('p5ch2/basico-tt', 0.2);
      F.hl('tt', 1.4, { pad: 3 });
    });
    F.cursor(false);
    step('Cada post do fluxo nasce com essas plataformas.', () => {
      F.hl('hint', 2, { pad: 3 }).wait(0.6);
    });
    step('**Geral** é para conteúdo que não vai para nenhuma rede. Ele tem um episódio só dele.', () => {
      F.hl('geral', 2, { pad: 3 }).wait(0.6);
    });
    F.cam('home', { dur: 0.5, wait: true });
    go('p5ch2/revisar', 0.3);
    F.cursor(true);
    clickThen('Siga os passos e crie o fluxo.', 'criar', 'p5ch2/criado', { after: () => away() });
    F.cursor(false);
    F.hl('card', 1.8, { pad: 4 });
    F.wait(1);
    open('p5ch2/kebab');
    clickThen('Fluxo já criado? No menu do cartão, `Editar`.', 'editar', 'p5ch2/editar');
    F.cursor(false);
    step('O mesmo campo de plataformas está aqui. Mudar vale para os próximos posts.', () => {
      F.hl('label', 1.4, { pad: 3 }).wait(0.4);
      F.hl('edHint', 2, { pad: 3 }).wait(0.6);
    });
    open('p5ch2/cliente-padrao');
    F.cursor(false);
    step('Posts avulsos, fora de um fluxo, usam as plataformas do cliente. Ajuste em `Editar`, no cliente.', () => {
      F.hl('label', 2, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    step('Ligue o TikTok e salve.', () => {
      press('tt');
      go('p5ch2/cliente-padrao-tt', 0.2);
      F.wait(0.3);
      F.move('salvar');
      F.hl('salvar', 1.4, { pad: 3 });
    });
  });

  // ------------------------------------------------------------------ 3. o post
  F.chapter(3, 'O post nas duas plataformas', () => {
    chapterCard(3, 'O post nas duas plataformas', 'Uma mídia, uma legenda para cada rede.');
    open('p5ch3/novo');
    F.cursor(false);
    step('Num post novo, os destinos já vêm do fluxo: Instagram e TikTok.', () => {
      F.cam('row', { dur: 0.7, maxZ: 1.3, pad: 60 });
      F.hl('destinos', 2, { pad: 3 }).wait(0.6);
    });
    step('Dê um título...', () => {
      F.type('p5ch3/type-titulo', { cps: 16 });
    });
    F.cursor(true);
    step('... e escolha **Vídeo**.', () => {
      press('tipoVideo');
      go('p5ch3/tipo-video', 0.2);
    });
    go('p5ch3/video', 0.4);
    F.cursor(false);
    step('Envie o vídeo vertical. A mesma mídia vai para as duas plataformas.', () => {
      F.hl('tile', 2, { pad: 3 }).wait(0.6);
    });
    go('p5ch3/tabs', 0.3);
    step('Cada plataforma tem a sua aba, com a própria legenda.', () => {
      F.hl('tabIg', 1.4, { pad: 3 }).wait(0.3);
      F.hl('tabTt', 1.4, { pad: 3 }).wait(0.3);
    });
    step('Escreva a legenda do Instagram.', () => {
      F.type('p5ch3/type-ig', { cps: 30 });
    });
    go('p5ch3/ig-ok', 0.1);
    F.cursor(true);
    clickThen('Agora a aba **TikTok**.', 'tabTt', 'p5ch3/tt-tab', { after: () => away() });
    F.cursor(false);
    step('Enquanto você não edita, o TikTok usa a legenda do Instagram.', () => {
      F.hl('caption', 1.6, { pad: 3 }).wait(0.3);
      F.hl('fallback', 1.8, { pad: 3 }).wait(0.4);
    });
    step('Escreva uma legenda própria para o TikTok.', () => {
      F.type('p5ch3/type-tt', { cps: 30 });
    });
    go('p5ch3/tt-ok', 0.1);
    go('p5ch3/limites', 0.3);
    F.cam('publicando', { dur: 0.7, maxZ: 1.35, pad: 100 });
    step('**Publicando como** mostra a conta e os **limites** que o TikTok dá a ela.', () => {
      F.hl('publicando', 1.4, { pad: 3 }).wait(0.3);
      F.hl('limites', 2, { pad: 3 }).wait(0.6);
    });
    step('A prévia mostra o vídeo com a legenda.', () => {
      F.hl('previa', 1.8, { pad: 3 }).wait(0.4);
    });
    F.cursor(true);
    clickThen('Para escolher a capa, `Editar miniatura`.', 'editarMini', 'p5ch3/mini', {
      pre: () => F.hl('capa', 1.4, { pad: 3 }),
    });
    F.cam('home', { dur: 0.5 });
    F.cursor(false);
    step('Avance o vídeo até o quadro que quer como capa.', () => {
      F.hl('video', 1.6, { pad: 3 });
      go('p5ch3/mini-frame', 0.5);
      F.wait(0.4);
    });
    F.cursor(true);
    step('`Usar este frame`, depois `Salvar miniatura`.', () => {
      press('usar');
      go('p5ch3/mini-usado', 0.2);
      F.wait(0.3);
      press('salvar');
      go('p5ch3/capa-ok', 0.3);
    });
    F.cursor(false);
    F.cam('capa', { dur: 0.7, maxZ: 1.4, pad: 140 });
    step('A capa do TikTok passa a usar esse quadro.', () => {
      F.hl('capa', 2, { pad: 3 }).wait(0.6);
    });
    F.cam('home', { dur: 0.5 });
    go('p5ch3/priv', 0.3);
    F.cam('privacidade', { dur: 0.7, maxZ: 1.35, pad: 120 });
    step('Em **Privacidade**, o TikTok exige que você escolha quem vê o vídeo.', () => {
      F.hl('privacidade', 1.8, { pad: 3 }).wait(0.4);
    });
    F.cursor(true);
    step('Escolha **Todos** para um post público.', () => {
      press('privSelect');
      go('p5ch3/priv-open', 0.2);
      F.wait(0.3);
      F.hl('todos', 1.2, { pad: 3 });
      press('todos');
      go('p5ch3/priv-ok', 0.2);
      away();
    });
    F.cursor(false);
    step('Marque o que o público pode fazer: comentar, dueto, stitch.', () => {
      F.hl('comentarios', 1.4, { pad: 3 }).wait(0.2);
      F.hl('dueto', 1.2, { pad: 3 }).wait(0.2);
      F.hl('stitch', 1.2, { pad: 3 }).wait(0.2);
    });
    go('p5ch3/disclosure', 0.3);
    F.cam('disclosure', { dur: 0.7, maxZ: 1.35, pad: 120 });
    step('Post patrocinado ou de marca? Ligue **Divulgação de conteúdo comercial**.', () => {
      F.hl('disclosure', 1.8, { pad: 3 }).wait(0.4);
    });
    step('O TikTok mostra o rótulo certo no vídeo.', () => {
      F.hl('suaMarca', 1.4, { pad: 3 }).wait(0.3);
      F.hl('rotulo', 1.8, { pad: 3 }).wait(0.4);
    });
    open('p5ch3/carrossel');
    F.cursor(false);
    step('Carrossel também vai para as duas. No TikTok ele vira um post de fotos.', () => {
      F.cam('row', { dur: 0.7, maxZ: 1.3, pad: 60 });
      F.hl('tabTt', 1.4, { pad: 3 }).wait(0.4);
    });
    step('Quando um limite do TikTok não cabe, o post avisa antes de você agendar.', () => {
      F.hl('cap', 2.2, { pad: 3 }).wait(0.8);
    });
  });

  // ------------------------------------------------------------------ 4. geral
  F.chapter(4, 'Geral: conteúdo para baixar', () => {
    chapterCard(4, 'Geral', 'Conteúdo que não vai para uma rede social.');
    open('p5ch4/editar');
    F.cursor(false);
    step('Peça do cliente para WhatsApp, site ou impressão? Use **Geral**.', () => {
      F.hl('geral', 2, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    step('Ligue Geral nas plataformas do fluxo e salve.', () => {
      press('geral');
      go('p5ch4/editar-geral', 0.2);
      F.wait(0.3);
      F.move('salvar');
      F.hl('salvar', 1.2, { pad: 3 });
    });
    open('p5ch4/post');
    F.cursor(false);
    F.cam('row', { dur: 0.7, maxZ: 1.3, pad: 60 });
    step('Agora os posts do fluxo têm o destino **Geral**.', () => {
      F.hl('dGeral', 1.8, { pad: 3 }).wait(0.4);
    });
    F.cursor(true);
    step('Ligue Geral neste post.', () => {
      press('dGeral');
      go('p5ch4/geral-on', 0.2);
      away();
    });
    go('p5ch4/imagem-ig', 0.4);
    F.cursor(false);
    step('Esta imagem é bem vertical. Com o Instagram ligado, a proporção não passa.', () => {
      F.hl('tile', 1.4, { pad: 3 }).wait(0.3);
      F.hl('aviso', 2.2, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    step('Deixe só o **Geral**: desligue Instagram e TikTok.', () => {
      press('dIg');
      F.wait(0.2);
      press('dTt');
      go('p5ch4/so-geral', 0.3);
      away();
    });
    F.cursor(false);
    step('O aviso some. Geral não tem limite de tamanho nem de proporção.', () => {
      F.hl('tile', 2, { pad: 3 }).wait(0.6);
    });
    step('O arquivo fica pronto para baixar.', () => {
      F.hl('baixar', 1.8, { pad: 3 }).wait(0.4);
    });
    go('p5ch4/geral-tab', 0.3);
    step('A aba **Geral** tem a sua legenda.', () => {
      F.hl('label', 1.4, { pad: 3 }).wait(0.3);
      F.type('p5ch4/type-geral', { cps: 30 });
    });
    go('p5ch4/geral-ok', 0.1);
    step('`Copiar legenda` leva o texto junto com o arquivo.', () => {
      F.hl('copiar', 1.8, { pad: 3 }).wait(0.4);
    });
    rule('Geral nunca é publicado automaticamente. O conteúdo fica disponível para baixar.');
  });

  // ------------------------------------------------------------------ 5. aprovação e publicação
  F.chapter(5, 'Aprovação e publicação', () => {
    chapterCard(5, 'Aprovação e publicação', 'Uma aprovação, duas publicações.');
    open('p5ch5/enviar');
    clickThen('Posts prontos? `Enviar ao cliente`.', 'send', 'p5ch5/enviado', {
      pre: () => F.hl('send', 1.4, { pad: 4 }),
      after: () => away(),
    });
    F.cursor(false);
    F.hl('toast', 1.6, { pad: 4 });
    F.wait(1);
    open('p5ch5/hub-lista');
    F.cursor(false);
    step('No portal, o cliente vê os posts em **Aprovações**.', () => {
      F.hl('tileV', 1.6, { pad: 3 }).wait(0.3);
      F.hl('tileG', 1.6, { pad: 3 }).wait(0.3);
    });
    F.cursor(true);
    clickThen('Ele abre o post...', 'tileV', 'p5ch5/hub-v');
    F.cursor(false);
    step('... vê o vídeo e as plataformas de destino.', () => {
      F.hl('dialog', 1.8, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    clickThen('E aprova.', 'aprovar', 'p5ch5/hub-aprovado', { after: () => away() });
    F.cursor(false);
    F.wait(0.8);
    go('p5ch5/hub-g', 0.3);
    step('O conteúdo Geral também passa pela aprovação.', () => {
      F.hl('aprovar', 1.6, { pad: 3 }).wait(0.4);
    });
    open('p5ch5/agendar');
    F.cursor(false);
    F.cam('agendar', { dur: 0.7, maxZ: 1.35, pad: 200 });
    step('De volta ao CRM, o post aprovado pode ser agendado.', () => {
      F.hl('agendar', 1.6, { pad: 3 }).wait(0.3);
    });
    step('Ao agendar para o TikTok, você confirma a declaração de uso de música.', () => {
      F.hl('decl', 2, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    clickThen('`Agendar publicação` agenda as duas plataformas de uma vez.', 'agendar', 'p5ch5/agendado', {
      after: () => away(),
    });
    F.cursor(false);
    F.cam('home', { dur: 0.5 });
    F.hl('toast', 1.8, { pad: 4 });
    F.wait(1);
    go('p5ch5/agendado-tabs', 0.3);
    F.cam('tabs', { dur: 0.7, maxZ: 1.5, pad: 160 });
    step('Cada aba mostra o estado da sua plataforma.', () => {
      F.hl('tabIg', 1.4, { pad: 3 }).wait(0.3);
      F.hl('tabTt', 1.4, { pad: 3 }).wait(0.3);
    });
    F.cam('home', { dur: 0.5 });
    go('p5ch5/geral-disponivel', 0.3);
    step('O Geral não é agendado. Ele fica **Disponível**.', () => {
      F.hl('pill', 1.8, { pad: 3 }).wait(0.6);
    });
    open('p5ch5/falha');
    F.cursor(false);
    F.cam('erro', { dur: 0.7, maxZ: 1.35, pad: 200 });
    step('Se uma plataforma falhar, a outra segue normal. O motivo aparece no post.', () => {
      F.hl('tabIg', 1.4, { pad: 3 }).wait(0.3);
      F.hl('erro', 2.2, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    clickThen('`Tentar novamente` reenvia só a que falhou.', 'retry', 'p5ch5/reenviado', { after: () => away() });
    F.cursor(false);
    F.cam('home', { dur: 0.5 });
    F.wait(0.8);
    go('p5ch5/publicado', 0.4);
    F.cam('tabs', { dur: 0.7, maxZ: 1.4, pad: 200 });
    step('Publicado nas duas. `Ver no TikTok` abre o vídeo.', () => {
      F.hl('tabs', 1.6, { pad: 3 }).wait(0.3);
      F.hl('ver', 1.8, { pad: 3 }).wait(0.4);
    });
  });

  // ------------------------------------------------------------------ 6. métricas
  F.chapter(6, 'Métricas do TikTok', () => {
    chapterCard(6, 'Métricas do TikTok', 'Todas as contas e cada cliente.');
    open('p5ch6/nav');
    clickThen('As métricas ficam em **Analytics**, no item **TikTok**.', 'nav', 'p5ch6/carteira', {
      pre: () => F.hl('nav', 1.4, { pad: 4 }),
      after: () => away(),
    });
    F.cursor(false);
    step('Aqui está a soma de todos os clientes com TikTok conectado.', () => {
      F.hl('contas', 1.4, { pad: 3 }).wait(0.3);
      F.hl('seguidores', 1.4, { pad: 3 }).wait(0.3);
    });
    step('Visualizações somam os vídeos publicados no período.', () => {
      F.hl('views', 2, { pad: 3 }).wait(0.4);
    });
    step('O engajamento é por visualização, porque o TikTok não informa alcance.', () => {
      F.hl('eng', 2.2, { pad: 3 }).wait(0.6);
    });
    go('p5ch6/destaques', 0.4);
    step('**Melhores vídeos** e **Precisam de atenção** mostram o que repetir e o que rever.', () => {
      F.hl('melhores', 1.8, { pad: 3 }).wait(0.3);
      F.hl('atencao', 1.8, { pad: 3 }).wait(0.4);
    });
    go('p5ch6/contas', 0.4);
    step('**Todas as contas** compara os clientes lado a lado.', () => {
      F.hl('tabela', 2, { pad: 3 }).wait(0.6);
    });
    open('p5ch6/cliente');
    F.cursor(false);
    step('Cada cliente tem a sua aba **TikTok**, ao lado do Instagram.', () => {
      F.hl('tabTt', 1.6, { pad: 3 }).wait(0.4);
    });
    step('Seguidores, novos seguidores, visualizações e engajamento do período.', () => {
      F.hl('seguidores', 1.2, { pad: 3 }).wait(0.2);
      F.hl('novos', 1.2, { pad: 3 }).wait(0.2);
      F.hl('views', 1.2, { pad: 3 }).wait(0.2);
      F.hl('eng', 1.2, { pad: 3 }).wait(0.2);
    });
    go('p5ch6/tip-views', 0.2);
    step('Na dúvida, passe o mouse no **?** para ver como cada número é calculado.', () => {
      F.hl('tip', 2.2, { pad: 3 }).wait(0.8);
    });
    F.cursor(true);
    step('Mude o período no alto: 7, 30 ou 90 dias.', () => {
      press('p90');
      go('p5ch6/cliente-90', 0.3);
      away();
    });
    F.cursor(false);
    go('p5ch6/melhores', 0.4);
    step('Os melhores vídeos do cliente, com visualizações e engajamento.', () => {
      F.hl('melhores', 2, { pad: 3 }).wait(0.6);
    });
    go('p5ch6/crescimento', 0.4);
    step('O crescimento de seguidores, dia a dia.', () => {
      F.hl('chart', 2, { pad: 3 }).wait(0.6);
    });
    go('p5ch6/tabela', 0.4);
    step('E todos os vídeos numa tabela, com link para abrir no TikTok.', () => {
      F.hl('tabela', 1.4, { pad: 3 }).wait(0.3);
      F.hl('thAbrir', 1.6, { pad: 3 }).wait(0.4);
    });
    go('p5ch6/horario', 0.4);
    step('No fim, o melhor horário para postar, no horário de Brasília.', () => {
      F.hl('best', 2, { pad: 3 }).wait(0.6);
    });
  });

  // ------------------------------------------------------------------ 7. relatórios
  F.chapter(7, 'TikTok nos relatórios', () => {
    chapterCard(7, 'TikTok nos relatórios', 'Instagram e TikTok no mesmo relatório.');
    open('p5ch7/relatorios');
    clickThen('Na aba **Relatórios** do cliente, clique em `Gerar`.', 'novo', 'p5ch7/novo', {
      pre: () => F.hl('novo', 1.4, { pad: 4 }),
    });
    F.cursor(false);
    step('Com as duas contas conectadas, escolha as **Plataformas** do relatório.', () => {
      F.hl('plataformas', 1.8, { pad: 3 }).wait(0.4);
    });
    F.cursor(true);
    step('Marque o **TikTok**. Cada plataforma ganha a sua seção.', () => {
      press('tt');
      go('p5ch7/novo-tt', 0.2);
      F.hl('ajuda', 1.8, { pad: 3 });
    });
    clickThen('Gere o relatório.', 'gerar', 'p5ch7/editor', { after: () => away() });
    F.cursor(false);
    F.wait(1.2);
    go('p5ch7/sec-ig', 0.4);
    step('Primeiro a seção do **Instagram**...', () => {
      F.hl('item', 1.6, { pad: 3 }).wait(0.6);
    });
    go('p5ch7/sec-tt', 0.4);
    step('... depois a do **TikTok**, com os números do mês.', () => {
      F.hl('item', 1.6, { pad: 3 }).wait(0.6);
    });
    go('p5ch7/sec-tt-videos', 0.4);
    step('Os vídeos em destaque e os melhores horários entram junto.', () => {
      F.wait(1);
    });
    go('p5ch7/add-secao', 0.4);
    step('`Adicionar seção` > **Geral** abre espaço para texto, imagens e análises da IA.', () => {
      F.hl('menu', 1.6, { pad: 3 }).wait(0.3);
      F.hl('geral', 1.8, { pad: 3 }).wait(0.6);
    });
  });

  // ------------------------------------------------------------------ outro
  F.cursor(false);
  F.card(
    'outro',
    {
      title: 'Agora é com você',
      recap: [
        'Conecte o TikTok de cada cliente',
        'Um fluxo, um post, duas plataformas',
        'Geral para o que é só para baixar',
        'Métricas e relatórios com o TikTok',
      ],
      next: 'Comece em **Clientes** > **Redes sociais**.',
      help: 'Dúvidas? Veja os **Artigos relacionados** em cada página do Mesaas.',
    },
    9,
  );
})();

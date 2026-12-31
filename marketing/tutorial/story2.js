// Tutorial, part 2: indo além no Mesaas (pt-BR, no voice-over).
// Same Film builder (director.js) as part 1; stills from capture/chapters/p2ch*.mjs.
// Caption copy rules: no em-dashes; nothing that depends on the capture date (months, dates,
// hours, numbers read off the screen); Instagram: "API oficial" yes, never approved/verified/
// partner of Meta; AI assistants: describe what the connection does, never "oficial"/"parceiro".
(function () {
  const F = window.Film;
  const film = window.__film;

  // Reading time for a caption: ~16 chars/s, never under 2.6 s.
  const plain = (s) => s.replace(/\*\*|`/g, '');
  const D = (s) => Math.max(2.6, plain(s).length / 16 + 0.8);

  // A caption that stays up while `fn` plays the actions, and at least long enough to read.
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
  // A side note (Dica / Importante) at the top, running over whatever happens next.
  const tip = (text, { kind = 'tip', dur } = {}) =>
    F.cap(text, dur ?? D(text) + 0.8, { kind, pos: 'top' });
  // Moves the cursor to a rect and clicks it.
  const press = (ref, o = {}) => F.move(ref, o).click({ after: o.after ?? 0.3 });
  // Cuts to a shot after a click (short crossfade, as the app updates).
  const go = (key, fade = 0.2) => F.shot(key, { fade });
  const chapterCard = (n, title, sub) => {
    F.cursor(false);
    F.card('chapter', { n, title, sub }, 3.4);
  };
  const open = (key) => {
    F.cam('home', { dur: 0.01 });
    F.shot(key, { fade: 0.5 }).wait(0.55).cursor(true);
  };
  // Scrolling down the same page: a slower crossfade reads as movement, not a new screen.
  const scroll = (key) => {
    F.cam('home', { dur: 0.35 });
    F.shot(key, { fade: 0.45 }).wait(0.45);
  };

  // ------------------------------------------------------------------ intro
  F.chapter(0, 'Intro', () => {
    F.card(
      'intro',
      {
        kicker: 'Tutorial · Parte 2',
        title: 'Indo além no **Mesaas**',
        sub: 'Métricas, relatórios, automações e agente de IA.',
      },
      7,
    );
  });

  // ------------------------------------------------------------------ 1. métricas
  F.chapter(1, 'Métricas do Instagram', () => {
    chapterCard(1, 'Métricas do Instagram', 'Os números de todos os clientes e de cada um.');
    open('p2ch1/nav');
    step('As métricas ficam em **Analytics > Instagram**, no menu.', () => {
      F.wait(0.5);
      F.hl('instagram', 2.2, { pad: 4 }).wait(0.6);
      press('instagram');
    });
    go('p2ch1/portfolio', 0.3);
    step('A primeira tela junta **todos os clientes** com Instagram conectado.', () => {
      F.wait(0.6);
      F.hl('totals', 3.2, { pad: 6 }).wait(1.8);
    });
    step('Filtre por cliente e escolha o período: 7, 28 ou 90 dias.', () => {
      F.hl('cliente', 1.8, { pad: 4 }).wait(1);
      F.hl('periodo', 1.8, { pad: 4 }).wait(1.2);
    });
    step('Na segunda linha, os destaques: quem mais engaja, cresce, é visto e posta.', () => {
      F.hl('leaders', 3.6, { pad: 6 }).wait(1.4);
    });
    F.cam('silenciosas', { dur: 0.8, maxZ: 1.6 });
    step(
      '**Contas silenciosas** avisa quando um cliente está há mais de 7 dias sem postar.',
      () => {
        F.wait(0.8);
        F.hl('chip', 2.6, { pad: 4, radius: 20 }).wait(1);
      },
      { pos: 'top' },
    );
    F.cam('home', { dur: 0.5 });
    F.cursor(false);
    scroll('p2ch1/portfolio-posts');
    step(
      '**Melhores Posts** mostra o que mais foi visto. **Precisam de Atenção**, o que ficou para trás.',
      () => {
        F.wait(0.4);
        F.hl('melhores', 2.6, { pad: 4 }).wait(1.6);
        F.hl('precisam', 2.4, { pad: 4 }).wait(0.8);
      },
    );
    scroll('p2ch1/portfolio-contas');
    F.cursor(true);
    step('Em **Todas as Contas**, compare os clientes lado a lado.', () => {
      F.wait(0.3);
      F.hl('contas', 2.6, { pad: 4 }).wait(1.2);
      F.hl('bench', 2.2, { pad: 4 }).wait(0.8);
    });
    step('Clique no nome de um cliente para ver os detalhes.', () => {
      F.wait(0.3);
      press('aurora');
    });

    go('p2ch1/conta', 0.35);
    step('Cada cliente tem sua página. Escolha o período e veja os números principais.', () => {
      F.wait(0.5);
      F.hl('tabs', 2, { pad: 4 }).wait(1.2);
      F.hl('kpis', 2.6, { pad: 4 }).wait(1);
    });
    F.cam('views', { dur: 0.8, maxZ: 1.7, pad: 40 });
    step(
      'Cada cartão compara com o **período anterior**: a seta mostra se o número subiu ou caiu.',
      () => {
        F.wait(0.8);
        F.hl('views', 3, { pad: 4 }).wait(0.6);
      },
      { pos: 'top' },
    );
    F.cam('home', { dur: 0.5 });
    F.cursor(false);
    scroll('p2ch1/conta-chart');
    step('Acompanhe o **crescimento de seguidores** e a **performance de cada post**.', () => {
      F.wait(0.3);
      F.hl('chart', 2.4, { pad: 4 }).wait(1.6);
      F.hl('perf', 2.2, { pad: 4 }).wait(0.8);
    });
    scroll('p2ch1/conta-ia');
    step('Em **Análise Inteligente**, a IA resume os números e sugere um plano de ação.', () => {
      F.wait(0.3);
      F.hl('ia', 3, { pad: 4 }).wait(0.8);
    });
    tip(
      'Análise com IA, melhores horários e dados do público não estão no plano **Free**.',
      { kind: 'rule' },
    );
    scroll('p2ch1/conta-tipo');
    step(
      'Veja qual **formato** e qual **tema** engajam mais. Os temas vêm das tags que você põe nos posts.',
      () => {
        F.wait(0.3);
        F.hl('tipo', 2.6, { pad: 4 }).wait(1.6);
        F.hl('topico', 2.6, { pad: 4 }).wait(1);
      },
    );
    scroll('p2ch1/conta-publico');
    step('Conheça o **público** do cliente: gênero, idade e cidades.', () => {
      F.wait(0.3);
      F.hl('demo', 2.8, { pad: 4 }).wait(0.8);
    });
    step(
      'E descubra o **melhor horário para postar**. É esse dado que aparece em `Sugerir horário`, na hora de agendar.',
      () => {
        F.hl('horario', 2.6, { pad: 4 }).wait(1.6);
        F.hl('slot1', 2.4, { pad: 3 }).wait(0.8);
      },
    );
    scroll('p2ch1/conta-stories');
    step('Os **Stories** também têm seus números: alcance, retenção e respostas.', () => {
      F.wait(0.3);
      F.hl('skpis', 3, { pad: 4 }).wait(0.8);
    });
    F.wait(0.4);
  });

  // ------------------------------------------------------------------ outro
  F.cursor(false);
  F.card(
    'outro',
    {
      title: 'Agora é com você',
      recap: ['Métricas de todos os clientes', 'Relatório mensal no portal', 'DMs automáticas', 'Agente de IA conectado'],
      next: 'Reveja o **primeiro vídeo** para o passo a passo do dia a dia.',
      help: 'Dúvidas? Veja os **Artigos relacionados** no topo das páginas do Mesaas.',
    },
    9,
  );
})();

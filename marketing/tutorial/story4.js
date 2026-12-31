// Tutorial, part 4: a Linha editorial (pt-BR, no voice-over).
// Same Film builder (director.js) as parts 1-3; stills from capture/chapters/p4ch*.mjs.
// Caption copy rules: no em-dashes; nothing that depends on the capture date (months, dates,
// counts read off the screen); no plan-availability claims (the feature's plans are not
// decided). After "Enviar ao cliente" again, the Hub no longer shows the previous round's
// comments, so no caption promises the client sees the team's reply in the next round.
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
  const scroll = (key) => {
    F.cam('home', { dur: 0.35 });
    F.shot(key, { fade: 0.45 }).wait(0.45);
  };
  // A cut to another state of the page with the camera at rest (no double exposure).
  const cut = (key) => {
    F.cam('home', { dur: 0.5, wait: true });
    F.shot(key, { fade: 0.4 }).wait(0.4);
  };
  // Pointer away from what just changed.
  const away = () => F.move({ x: 1400, y: 780 }, { dur: 0.5 });

  // ------------------------------------------------------------------ intro
  F.chapter(0, 'Intro', () => {
    F.card(
      'intro',
      {
        kicker: 'Tutorial · Linha editorial',
        title: 'A **Linha editorial** do Mesaas',
        sub: 'Planeje o mês com o cliente antes de produzir.',
      },
      7,
    );
  });

  // ------------------------------------------------------------------ 1. montando
  F.chapter(1, 'Montando a linha', () => {
    chapterCard(1, 'Montando a linha', 'O plano do mês, cliente por cliente.');
    open('p4ch1/nav');
    clickThen('A Linha editorial fica em **Entregas**.', 'entregas', 'p4ch1/entregas', {
      pre: () => F.wait(0.3).hl('entregas', 2, { pad: 4 }),
    });
    step('No seletor de visão, escolha **Linha editorial**.', () => {
      press('picker');
      go('p4ch1/views', 0.2);
      F.wait(0.3);
      F.hl('opt', 1.4, { pad: 3 });
      press('opt');
      go('p4ch1/rail', 0.3);
      away();
    });
    F.cursor(false);
    step('À esquerda, escolha o **mês** e veja os seus clientes.', () => {
      F.hl('mes', 1.8, { pad: 4 }).wait(1);
      F.hl('rail', 2, { pad: 4 }).wait(0.6);
    });
    step('Cada cliente mostra como está a linha do mês: **Rascunho**, **Enviada**, **Aprovada**.', () => {
      F.hl('vitta', 2.6, { pad: 3 }).wait(1.2);
    });
    F.cursor(true);
    clickThen('Escolha um cliente sem linha e clique em `Criar linha`.', 'p4ch1/aurora:criar', 'p4ch1/criada', {
      pre: () => {
        press('aurora');
        go('p4ch1/aurora', 0.25);
        F.wait(0.4);
      },
    });
    F.wait(0.3);
    step('A linha nasce como **Rascunho**. Só a sua equipe vê.', () => {
      F.cursor(false);
      F.hl('header', 2.4, { pad: 4 }).wait(0.8);
    });
    F.cursor(true);
    step('Clique em `Nova linha` para planejar um post.', () => {
      press('nova');
      go('p4ch1/nova', 0.2);
    });
    step('Escreva o **Título** e a **Direção do conteúdo**: gancho, roteiro, referência.', () => {
      F.cursor(false);
      F.cam('row', { dur: 0.7, maxZ: 1.35 });
      F.type('p4ch1/type-titulo', { cps: 16 });
      F.type('p4ch1/type-direcao', { cps: 26 });
    });
    go('p4ch1/texto', 0.1);
    F.cursor(true);
    step('Escolha a **Data**...', () => {
      press('data', { dx: -30 });
      go('p4ch1/data', 0.2);
    });
    step('... e o **Formato**.', () => {
      press('formato');
      go('p4ch1/formato-menu', 0.2);
      F.wait(0.3);
      press('reels');
      go('p4ch1/linha1', 0.2);
    });
    F.cam('home', { dur: 0.6, wait: true });
    step('Em `Colunas`, escolha o que aparece na tabela.', () => {
      press('colunas');
      go('p4ch1/colunas', 0.2);
      F.cam('pop', { dur: 0.7, maxZ: 1.3 });
      F.wait(0.4);
    });
    step('**Pilar**, **CTA** e **Referência** já vêm prontas. Desligue as que não usar.', () => {
      F.hl('extras', 1.8, { pad: 3 }).wait(0.6);
      press('refSw');
      go('p4ch1/sem-ref', 0.2);
      F.wait(0.3);
    });
    step('Em `Nova coluna`, crie as suas. Elas valem para todas as linhas da agência.', () => {
      F.hl('novaCol', 1.8, { pad: 3 }).wait(0.4);
      F.hl('nota', 1.8, { pad: 3 }).wait(0.6);
    });
    F.cursor(false);
    cut('p4ch1/preenchida');
    step('Assim fica o mês planejado.', () => {
      F.hl('tabela', 2.2, { pad: 2 }).wait(0.8);
    });
    scroll('p4ch1/direita');
    step('As colunas extras ficam à direita. Role a tabela para o lado.', () => {
      F.hl('pilarCol', 2, { pad: 2 }).wait(0.8);
    });
    scroll('p4ch1/preenchida');
    F.cursor(true);
    step('`Ordenar por data` coloca os posts em ordem.', () => {
      press('ordenar');
      go('p4ch1/ordenada', 0.3);
      away();
      F.wait(0.3);
    });
    tip('Também dá para arrastar uma linha pela alça, à esquerda.');
    F.wait(D('Também dá para arrastar uma linha pela alça, à esquerda.') + 0.3);
  });

  // ------------------------------------------------------------------ 2. enviar
  F.chapter(2, 'Enviando ao cliente', () => {
    chapterCard(2, 'Enviando ao cliente', 'O cliente aprova pelo portal.');
    open('p4ch2/pronta');
    clickThen('Plano pronto? Clique em `Enviar ao cliente`.', 'enviar', 'p4ch2/enviada', {
      pre: () => F.hl('enviar', 1.6, { pad: 4 }),
      after: () => away(),
    });
    F.cursor(false);
    step('A linha aparece no portal do cliente, em **Aprovações**.', () => {
      F.hl('sub', 2.2, { pad: 4 }).wait(0.8);
    });
    go('p4ch2/enviada-limpa', 0.3);
    step('Ainda dá para editar: o cliente vê as alterações ao abrir o portal.', () => {
      F.hl('banner', 2.4, { pad: 3 }).wait(0.8);
    });
    F.cursor(true);
    step('`Link do Hub` copia o link direto para a linha. Mande para o cliente.', () => {
      press('hub');
      go('p4ch2/copiado', 0.2);
      F.wait(0.3);
      F.hl('toast', 1.6, { pad: 4 });
    });
    step('Mudou de ideia? `Recolher` volta a linha para rascunho.', () => {
      F.move('recolher');
      F.hl('recolher', 1.8, { pad: 4 }).wait(0.6);
    });
  });

  // ------------------------------------------------------------------ 3. o cliente
  F.chapter(3, 'O cliente aprova', () => {
    chapterCard(3, 'O cliente aprova', 'Post por post, no portal do cliente.');
    open('p4ch3/home');
    clickThen('No portal, o cliente abre **Aprovações**...', 'navAprov', 'p4ch3/aprovacoes', {
      pre: () => F.hl('navAprov', 1.6, { pad: 4 }),
    });
    clickThen('... e a aba **Linha editorial**.', 'tabLinha', 'p4ch3/linha', { after: () => away() });
    F.cursor(false);
    step('Ele vê o plano do mês: formato, colunas visíveis e direção de cada post.', () => {
      F.hl('titulo', 1.6, { pad: 4 }).wait(0.8);
      F.hl('r1', 2.4, { pad: 4 }).wait(1);
    });
    scroll('p4ch3/semana');
    step('Os posts vêm agrupados **por semana**.', () => {
      F.hl('semana2', 2, { pad: 4 }).wait(0.8);
    }, { pos: 'top' });
    F.cursor(true);
    step('Em cada post, o cliente clica em `Aprovar`.', () => {
      press('r1Aprovar');
      go('p4ch3/r1-ok', 0.2);
      F.hl('r1Chip', 1.6, { pad: 3 });
    }, { pos: 'top' });
    step('Errou? `Desfazer` volta o post para pendente.', () => {
      press('r2Aprovar');
      go('p4ch3/r2-ok', 0.2);
      F.wait(0.4);
      press('r2Desfazer');
      go('p4ch3/r2-desfeito', 0.2);
    }, { pos: 'top' });
    scroll('p4ch3/r3');
    step('`Pedir ajuste` abre um campo para dizer o que precisa mudar.', () => {
      press('r3Ajuste');
      go('p4ch3/ajuste-form', 0.2);
      F.hl('r3Label', 1.6, { pad: 3 });
    }, { pos: 'top' });
    step('O comentário é obrigatório.', () => {
      press('r3Enviar');
      go('p4ch3/ajuste-vazio', 0.2);
      F.hl('r3Erro', 1.8, { pad: 3 });
    }, { pos: 'top' });
    step('O cliente escreve e envia.', () => {
      F.cursor(false);
      F.type('p4ch3/type-ajuste', { cps: 24 });
      go('p4ch3/ajuste-pronto', 0.1);
      F.cursor(true);
      press('r3Enviar');
      go('p4ch3/ajuste-ok', 0.2);
      F.hl('r3Chip', 1.8, { pad: 3 });
    }, { pos: 'top' });
    F.cursor(false);
    scroll('p4ch3/comentar');
    step('`Comentar` deixa uma observação sem aprovar nem pedir ajuste.', () => {
      F.type('p4ch3/type-comentario', { cps: 20 });
      go('p4ch3/comentado', 0.2);
      F.hl('r4Thread', 1.8, { pad: 3 });
    }, { pos: 'top' });
    scroll('p4ch3/barra');
    step('A barra embaixo mostra o andamento: aprovados e ajustes.', () => {
      F.hl('progresso', 2.2, { pad: 4 }).wait(0.8);
    }, { pos: 'top' });
    F.cursor(true);
    clickThen('Com algum ajuste, o cliente termina em `Enviar ajustes`.', 'enviarAjustes', 'p4ch3/enviado', {
      pre: () => F.hl('enviarAjustes', 1.6, { pad: 4 }),
      pos: 'top',
      after: () => away(),
    });
    F.cursor(false);
    const RULE = 'Sem ajustes, o botão é `Aprovar linha editorial`. Os posts sem resposta são aprovados junto.';
    tip(RULE, { kind: 'rule' });
    F.wait(D(RULE) + 0.4);
  });

  // ------------------------------------------------------------------ 4. de volta ao CRM
  F.chapter(4, 'De volta ao CRM', () => {
    chapterCard(4, 'De volta ao CRM', 'Respostas, ajustes e uma nova rodada.');
    open('p4ch4/dash');
    clickThen('A equipe recebe uma **notificação**.', 'bell', 'p4ch4/notif', { pos: 'bottom' });
    F.hl('item', 1.8, { pad: 3 });
    clickThen('Clique nela para abrir a linha.', 'item', 'p4ch4/ajustes', { after: () => away() });
    F.cursor(false);
    step('Cada post mostra a resposta do cliente: **Aprovado**, **Ajuste pedido** ou **Pendente**.', () => {
      F.hl('aprovado', 1.6, { pad: 3 }).wait(0.6);
      F.hl('ajusteChip', 2, { pad: 3 }).wait(0.8);
    });
    step('O andamento aparece no resumo e na lista de clientes.', () => {
      F.hl('resumo', 1.8, { pad: 3 }).wait(0.6);
      F.hl('auroraMeta', 1.8, { pad: 3 }).wait(0.6);
    });
    F.cursor(true);
    clickThen('Clique em **Ajuste pedido** para ver os comentários do post.', 'ajusteChip', 'p4ch4/painel');
    F.cursor(false);
    step('Responda ao cliente por aqui.', () => {
      F.hl('doPost', 1.8, { pad: 3 }).wait(0.4);
      F.type('p4ch4/type-resposta', { cps: 20 });
      F.cursor(true);
      press('responder');
      go('p4ch4/respondido', 0.2);
      F.hl('resposta', 1.8, { pad: 3 });
    });
    cut('p4ch4/formato');
    step('Ajuste o post na própria tabela.', () => {
      press('reels');
      go('p4ch4/editado', 0.2);
      away();
      F.hl('ajusteRow', 2, { pad: 2 });
    });
    F.cursor(true);
    step('Depois, clique em `Enviar ao cliente` de novo.', () => {
      press('enviar');
      go('p4ch4/reenviada', 0.2);
      away();
    });
    F.cursor(false);
    step('Os aprovados continuam aprovados. O post com ajuste volta como **Pendente**.', () => {
      F.hl('aprovado', 1.6, { pad: 3 }).wait(0.5);
      F.hl('pendente', 2, { pad: 3 }).wait(0.6);
    });
    open('p4ch4/hub2');
    step('No portal, o cliente revisa o post e aprova.', () => {
      press('r3Aprovar');
      go('p4ch4/hub2-ok', 0.2);
    }, { pos: 'top' });
    clickThen('Tudo certo: `Aprovar linha editorial`.', 'aprovarLinha', 'p4ch4/hub2-aprovada', {
      pos: 'top',
      after: () => away(),
    });
    F.cursor(false);
    F.hl('estado', 1.8, { pad: 3 });
    F.wait(1);
    open('p4ch4/aprovada');
    F.cursor(false);
    step('No CRM, a linha fica **Aprovada**.', () => {
      F.hl('sub', 2, { pad: 4 }).wait(0.8);
    });
    F.cursor(true);
    step('Precisa mudar depois? `Enviar de novo` fica neste menu.', () => {
      press('mais');
      go('p4ch4/mais', 0.2);
      F.hl('deNovo', 1.8, { pad: 3 });
    });
  });

  // ------------------------------------------------------------------ 5. converter
  F.chapter(5, 'Da linha aos posts', () => {
    chapterCard(5, 'Da linha aos posts', 'O plano aprovado vira produção.');
    open('p4ch5/inicio');
    step('Marque os posts que quer produzir.', () => {
      press('check1');
      go('p4ch5/selecao', 0.2);
      away();
    });
    F.cursor(false);
    step('A barra de seleção conta o que você marcou.', () => {
      F.hl('count', 1.8, { pad: 4 }).wait(0.6);
    }, { pos: 'top' });
    F.cursor(true);
    clickThen('`Criar fluxo` abre o assistente de fluxo com esses posts.', 'criarFluxo', 'p4ch5/wiz-1', { pos: 'top' });
    F.cursor(false);
    F.hl('seedNote', 2, { pad: 3 });
    F.wait(1);
    F.cursor(true);
    step('Escolha o modelo. O cliente e o nome já vêm preenchidos.', () => {
      press('padrao');
      go('p4ch5/wiz-2', 0.2);
      F.wait(0.2);
      F.hl('cliente', 1.4, { pad: 3 }).wait(0.4);
      F.hl('nome', 1.4, { pad: 3 }).wait(0.4);
    });
    step('Siga os passos como em qualquer fluxo.', () => {
      press('cont');
      go('p4ch5/wiz-3', 0.2);
      F.wait(0.5);
    });
    go('p4ch5/wiz-5', 0.3);
    F.cursor(false);
    step('Na revisão, os posts da linha aparecem com data e formato.', () => {
      F.hl('seedPosts', 2.4, { pad: 3 }).wait(0.8);
    });
    F.cursor(true);
    clickThen('Clique para criar o fluxo.', 'criar', 'p4ch5/fluxo-ok', { after: () => away() });
    F.cursor(false);
    scroll('p4ch5/producao');
    step('Na linha, a coluna **Produção** mostra o post criado, com o link.', () => {
      F.hl('producao', 2, { pad: 3 }).wait(0.8);
    });
    open('p4ch5/selecao2');
    clickThen('Para posts avulsos, use `Criar posts individuais`.', 'criarPosts', 'p4ch5/posts-dialog', { pos: 'top' });
    step('Escolha um processo de produção, se quiser, e confirme.', () => {
      F.hl('processo', 1.6, { pad: 3 }).wait(0.4);
      press('pdCriar');
      go('p4ch5/tudo', 0.3);
      away();
    });
    F.cursor(true);
    clickThen('Abra um post criado pela linha.', 'p4ch5/abrir:link', 'p4ch5/post', {
      pre: () => go('p4ch5/abrir', 0.2),
    });
    F.cursor(false);
    step('O post mostra de qual linha editorial veio...', () => {
      F.hl('chip', 1.8, { pad: 3 }).wait(0.6);
    });
    step('... e os comentários do cliente sobre ele.', () => {
      F.hl('comentarios', 2, { pad: 3 }).wait(0.8);
    });
    if (window.SHOTS.p4ch5?.shots['post-conteudo']) {
      scroll('p4ch5/post-conteudo');
      step('A direção e as colunas da linha entram no conteúdo do post.', () => {
        F.hl('conteudo', 2, { pad: 3 }).wait(0.8);
      });
    }
    F.wait(0.4);
  });

  // ------------------------------------------------------------------ outro
  F.cursor(false);
  F.card(
    'outro',
    {
      title: 'Agora é com você',
      recap: [
        'O plano do mês numa tabela',
        'O cliente aprova post por post',
        'Ajustes e respostas no mesmo lugar',
        'Do plano aprovado ao fluxo em um clique',
      ],
      next: 'Comece em **Entregas**, na visão **Linha editorial**.',
      help: 'Dúvidas? Veja os **Artigos relacionados** em cada página do Mesaas.',
    },
    9,
  );
})();

// Tutorial, part 3: a Agenda (pt-BR, no voice-over).
// Same Film builder (director.js) as parts 1 and 2; stills from capture/chapters/p3ch*.mjs.
// Caption copy rules: no em-dashes; nothing that depends on the capture date (months, dates,
// hours, counts read off the screen); the menu item is still "Calendário", the page "Agenda";
// no plan-availability claims (the Agenda's launch plans are not decided).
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
  const tip = (text, { kind = 'tip', dur } = {}) =>
    F.cap(text, dur ?? D(text) + 0.8, { kind, pos: 'top' });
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
  // A point between two rects (cursor path of a drag).
  const between = (a, b, k) => {
    const A = F.R(a);
    const B = F.R(b);
    return {
      x: A.x + A.w / 2 + (B.x + B.w / 2 - A.x - A.w / 2) * k,
      y: A.y + A.h / 2 + (B.y + B.h / 2 - A.y - A.h / 2) * k,
      w: 0,
      h: 0,
    };
  };
  // Right end of a row (where its switch sits).
  const rightOf = (ref, inset = 34) => {
    const r = F.R(ref);
    return { x: r.x + r.w - inset, y: r.y + r.h / 2, w: 0, h: 0 };
  };

  // ------------------------------------------------------------------ intro
  F.chapter(0, 'Intro', () => {
    F.card(
      'intro',
      {
        kicker: 'Tutorial · Agenda',
        title: 'A nova **Agenda** do Mesaas',
        sub: 'Os eventos da equipe, dos clientes e dos convidados no mesmo calendário.',
      },
      7,
    );
  });

  // ------------------------------------------------------------------ 1. conhecendo
  F.chapter(1, 'Conhecendo a Agenda', () => {
    chapterCard(1, 'Conhecendo a Agenda', 'Onde fica e como navegar.');
    open('p3ch1/nav');
    clickThen('A Agenda fica em **Calendário**, no menu lateral.', 'calendario', 'p3ch1/top', {
      pre: () => F.wait(0.4).hl('calendario', 2.2, { pad: 4 }),
      after: () => F.cursor(false),
    });
    step('Ela reúne os **eventos da equipe**: reuniões, gravações, captações e apresentações.', () => {
      F.wait(0.4);
      F.hl('titulo', 2.2, { pad: 6 }).wait(1.2);
    });
    scroll('p3ch1/week');
    F.cursor(true);
    step('Avance e volte pelas semanas nas setas. `Hoje` traz de volta para a data atual.', () => {
      F.move('prev');
      F.hl('prev', 1.4, { pad: 4 }).wait(0.6);
      F.move('next');
      F.hl('next', 1.4, { pad: 4 }).wait(0.6);
      F.move('hoje');
      F.hl('hoje', 1.6, { pad: 4 }).wait(0.8);
    });
    step(
      'Troque a visão entre **Mês**, **Semana**, **Dia** e **Lista**.',
      () => {
        F.hl('visao', 1.4, { pad: 4 }).wait(0.4);
        press('mes');
        go('p3ch1/month', 0.25);
        F.wait(1.3);
        press('dia');
        go('p3ch1/day', 0.25);
        F.wait(1.3);
        press('lista');
        go('p3ch1/list', 0.25);
        F.wait(1.5);
        press('semana');
        go('p3ch1/week', 0.25);
        F.wait(0.4);
      },
      { pos: 'top' },
    );
    F.cursor(false);
    step('Cada cor é um tipo de evento. Borda tracejada é convite **aguardando sua resposta**.', () => {
      F.wait(0.3);
      F.hl('pauta', 1.6, { pad: 4 }).wait(0.4);
      F.hl('relatorio', 1.6, { pad: 4 }).wait(0.4);
      F.hl('captacao', 1.6, { pad: 4 }).wait(0.6);
      F.hl('alinhamento', 2, { pad: 4 }).wait(0.8);
    });
    step('O evento **privado** de um colega aparece só como **Ocupado**.', () => {
      F.wait(0.3);
      F.hl('ocupado', 2.4, { pad: 4 }).wait(1);
    });
    F.cursor(true);
    step('No painel ao lado, alterne entre **Minha agenda** e **Toda a equipe**.', () => {
      F.hl('mostrar', 1.4, { pad: 4 }).wait(0.3);
      press('minha');
      go('p3ch1/minha', 0.25);
      F.wait(1.6);
      press('equipe');
      go('p3ch1/equipe', 0.25);
      F.wait(0.5);
    });
    step('Em **Pessoas**, escolha de quem ver os eventos.', () => {
      press('p3ch1/sem-bianca:bianca', { dx: -60 });
      go('p3ch1/sem-bianca', 0.25);
      F.wait(1.4);
      press('p3ch1/sem-bianca:bianca', { dx: -60 });
      go('p3ch1/equipe', 0.25);
      F.wait(0.4);
    });
    F.wait(0.3);
  });

  // ------------------------------------------------------------------ 2. criar
  F.chapter(2, 'Criando um evento', () => {
    chapterCard(2, 'Criando um evento', 'Clique na grade e preencha o essencial.');
    open('p3ch2/start');
    step('Para criar um evento, clique num horário livre. Ou arraste para escolher a duração.', () => {
      F.move('slotA', { dy: -12 });
      F.click({ after: 0.05 });
      go('p3ch2/drag', 0.15);
      F.move('p3ch2/start:slotB', { dy: 12, dur: 0.8 });
      F.wait(0.3);
    });
    go('p3ch2/rapido', 0.25);
    F.cam('card', { dur: 0.7, maxZ: 1.3 });
    step('Um **cartão rápido** abre ao lado. Dê um título.', () => {
      F.wait(0.3);
      F.cursor(false);
      F.type('p3ch2/type-titulo', { cps: 16 });
    });
    go('p3ch2/titulo', 0.1);
    F.cursor(true);
    step('Escolha o **tipo**. A cor do evento muda junto.', () => {
      press('gravacao');
      go('p3ch2/tipo', 0.2);
      F.hl('rascunho', 1.8, { pad: 4 }).wait(0.6);
    });
    step('Chame **pessoas da equipe**.', () => {
      press('pessoa');
      go('p3ch2/pessoas', 0.2);
      F.wait(0.4);
      press('rafael');
      go('p3ch2/pessoa-ok', 0.2);
      F.wait(0.3);
    });
    step('Em **Local**, digite o endereço e escolha uma sugestão.', () => {
      press('local', { after: 0.15 });
      F.cursor(false);
      F.type('p3ch2/type-local', { cps: 14 });
      go('p3ch2/sugestoes', 0.2);
      F.cursor(true);
      F.wait(0.4);
      press('primeira');
      go('p3ch2/local-ok', 0.2);
      F.wait(0.2);
    });
    step('Clique em `Salvar`.', () => {
      press('salvar', { after: 0.2 });
      F.cam('home', { dur: 0.6 });
      go('p3ch2/salvo', 0.3);
      F.cursor(false);
      F.wait(0.5);
      F.hl('novo', 2, { pad: 4 }).wait(0.8);
    });
    tip('Quem você chamou recebe o convite no app e por e-mail.');
    F.wait(D('Quem você chamou recebe o convite no app e por e-mail.') + 0.4);
  });

  // ------------------------------------------------------------------ 3. mais opções
  F.chapter(3, 'Mais opções', () => {
    chapterCard(3, 'Mais opções', 'Repetição, cliente, lembretes e convidados.');
    open('p3ch3/start');
    step('Agora, uma reunião com um cliente que se repete.', () => {
      press('slot', { after: 0.1 });
      F.cursor(false);
      F.type('p3ch3/type-titulo', { cps: 18 });
    });
    go('p3ch3/rapido', 0.1);
    F.cursor(true);
    clickThen('Para o resto, clique em `Mais opções`.', 'mais', 'p3ch3/form', { fade: 0.3 });
    step('O formulário completo abre com o que você já preencheu.', () => {
      F.cursor(false);
      F.hl('titulo', 1.6, { pad: 4 }).wait(0.5);
      F.hl('quando', 1.6, { pad: 4 }).wait(0.6);
    });
    F.cursor(true);
    step('Em **Repetir**, use uma repetição pronta ou `Personalizar…`.', () => {
      press('repetir');
      go('p3ch3/repetir-lista', 0.2);
      F.hl('lista', 1.8, { pad: 2 }).wait(1);
      press('personalizar');
      go('p3ch3/custom', 0.25);
      F.wait(0.2);
    });
    F.cam('rp', { dur: 0.6, maxZ: 1.4 });
    step('Aqui, a cada **2 semanas**, terminando depois de **6** reuniões.', () => {
      press('cada', { after: 0.1 });
      go('p3ch3/custom-2', 0.15);
      F.wait(0.4);
      press('apos', { after: 0.1 });
      go('p3ch3/custom-ok', 0.15);
      F.wait(0.3);
      F.hl('resumo', 1.8, { pad: 4 }).wait(0.6);
    });
    step('Clique em `Concluir`.', () => {
      press('concluir', { after: 0.2 });
      F.cam('home', { dur: 0.5 });
      go('p3ch3/repete', 0.25);
      F.hl('repetir', 1.8, { pad: 4 }).wait(0.6);
    });
    step('Ligue o evento a um **cliente**.', () => {
      press('cliente');
      go('p3ch3/cliente-lista', 0.2);
      F.wait(0.4);
      press('aurora');
      go('p3ch3/cliente', 0.2);
      F.wait(0.3);
    });
    step(
      'Com **Compartilhar com o cliente**, ele vê o evento no portal e recebe o convite por e-mail.',
      () => {
        F.move(rightOf('compartilhar')).click({ after: 0.2 });
        go('p3ch3/compartilhar', 0.2);
        F.hl('compartilhar', 2.6, { pad: 4 }).wait(1);
      },
    );
    step('Cole o **link da reunião**.', () => {
      press('link', { after: 0.1 });
      F.cursor(false);
      F.type('p3ch3/type-link', { cps: 30 });
    });
    F.cursor(true);
    step('Adicione **lembretes** para avisar antes do evento.', () => {
      press('addLembrete');
      go('p3ch3/lembrete-menu', 0.2);
      F.wait(0.4);
      press('umDia');
      go('p3ch3/lembretes', 0.2);
      F.hl('lembretes', 1.6, { pad: 4 }).wait(0.4);
    });
    step('**Evento privado** esconde os detalhes: os colegas veem só **Ocupado**.', () => {
      F.move(rightOf('privado'));
      F.hl('privado', 2.4, { pad: 4 }).wait(1);
    });
    step('Em **Participantes**, chame a equipe.', () => {
      press('addPessoa');
      go('p3ch3/pessoas', 0.2);
      F.wait(0.4);
      press('bianca');
      go('p3ch3/participante', 0.2);
      F.wait(0.3);
    });
    step('Em **Convidados externos**, o e-mail de quem não usa o Mesaas.', () => {
      press('email', { after: 0.1 });
      F.cursor(false);
      F.type('p3ch3/type-email', { cps: 22 });
      go('p3ch3/convidado', 0.15);
      F.hl('chipRenata', 1.6, { pad: 4 }).wait(0.5);
    });
    tip('Convidados externos recebem o convite por e-mail e respondem por um link, sem criar conta.');
    F.wait(1.2);
    F.cursor(true);
    step('Clique em `Salvar`.', () => {
      press('salvar', { after: 0.2 });
      go('p3ch3/salvo', 0.35);
      F.wait(0.5);
      F.hl('novo', 2, { pad: 4 }).wait(0.6);
    });
    step('As próximas datas já estão no calendário.', () => {
      press('next', { after: 0.15 });
      press('next', { after: 0.15 });
      go('p3ch3/proxima', 0.25);
      F.cursor(false);
      F.hl('novo', 2, { pad: 4 }).wait(0.8);
    });
  });

  // ------------------------------------------------------------------ 4. dia a dia
  F.chapter(4, 'No dia a dia', () => {
    chapterCard(4, 'No dia a dia', 'Responder, mover e editar eventos.');
    open('p3ch4/start');
    step('Um colega te convidou: o evento está **tracejado**. Clique nele.', () => {
      F.hl('alinhamento', 2, { pad: 4 }).wait(0.6);
      press('alinhamento');
      go('p3ch4/convite', 0.25);
    });
    F.cam('pop', { dur: 0.6, maxZ: 1.3 });
    step('Veja quem vai, o link da reunião e os lembretes.', () => {
      F.cursor(false);
      F.wait(0.3);
      F.hl('participantes', 2, { pad: 4 }).wait(1.2);
    });
    F.cursor(true);
    step('Responda em **Vai participar?**', () => {
      F.hl('resposta', 1.6, { pad: 4 }).wait(0.4);
      press('sim');
      go('p3ch4/convite-sim', 0.2);
      F.wait(0.6);
    });
    F.cam('home', { dur: 0.5 });
    go('p3ch4/respondido', 0.3);
    F.cursor(false);
    step('Pronto: a borda tracejada some.', () => {
      F.wait(0.3);
      F.hl('alinhamento', 2, { pad: 4 }).wait(0.6);
    });
    go('p3ch4/arrastar', 0.01);
    F.cursor(true);
    step('Para mudar o horário, **arraste** o evento.', () => {
      F.move('grab');
      F.click({ after: 0.05 });
      go('p3ch4/arrastando', 0.25);
      F.move(between('p3ch4/arrastar:grab', 'p3ch4/arrastar:destino', 0.5), { dur: 0.5 });
      go('p3ch4/arrastando2', 0.25);
      F.move(between('p3ch4/arrastar:grab', 'p3ch4/arrastar:destino', 1), { dur: 0.5 });
      F.wait(0.2);
      go('p3ch4/movido', 0.2);
      F.wait(0.3);
    });
    F.move('desfazer', { dx: -260, dy: -60 });
    step('Mudou de ideia? `Desfazer` põe o evento de volta.', () => {
      F.hl('toast', 2.4, { pad: 4 }).wait(1);
    });
    step('Num evento que se repete, abra o evento e clique no **lápis** para editar.', () => {
      press('planejamento');
      go('p3ch4/recorrente', 0.25);
      F.wait(0.3);
      F.hl('regra', 1.6, { pad: 4 }).wait(0.4);
      press('editar');
      go('p3ch4/editar', 0.3);
    });
    step('Aqui, só o horário desta semana muda.', () => {
      press('inicio');
      go('p3ch4/hora-lista', 0.2);
      F.wait(0.4);
      press('op');
      go('p3ch4/hora-ok', 0.2);
      F.wait(0.3);
    });
    step(
      'Ao salvar, escolha onde vale a mudança: **este evento**, **este e os seguintes** ou **todos**.',
      () => {
        press('salvar');
        go('p3ch4/escopo', 0.2);
        F.cam('esc', { dur: 0.6, maxZ: 1.4 });
        F.wait(0.5);
        F.hl('opcoes', 2.6, { pad: 6 }).wait(0.6);
      },
    );
    step('Clique em `Salvar`.', () => {
      press('salvar', { after: 0.2 });
      F.cam('home', { dur: 0.5 });
      go('p3ch4/atualizado', 0.3);
      F.cursor(false);
      F.wait(0.4);
      F.hl('planejamento', 1.8, { pad: 4 }).wait(0.6);
    });
    tip('Para excluir, use a **lixeira** do evento. Os participantes recebem o aviso de cancelamento.');
    F.wait(D('Para excluir, use a lixeira do evento. Os participantes recebem o aviso de cancelamento.') + 0.4);
  });

  // ------------------------------------------------------------------ 5. camadas
  F.chapter(5, 'Camadas', () => {
    chapterCard(5, 'Camadas', 'Posts, prazos e datas no mesmo calendário.');
    open('p3ch5/week');
    F.cursor(false);
    step('As **camadas** trazem para a Agenda o que já existe no Mesaas.', () => {
      F.wait(0.3);
      F.hl('post', 1.6, { pad: 4 }).wait(0.5);
      F.hl('prazo', 1.6, { pad: 4 }).wait(0.5);
      F.hl('aniversario', 1.6, { pad: 4 }).wait(0.5);
    });
    step('**Posts agendados**, **prazos de entrega** e **datas dos clientes**, cada um com seu ícone.', () => {
      F.hl('post2', 1.6, { pad: 4 }).wait(0.6);
      F.hl('prazo2', 1.6, { pad: 4 }).wait(0.8);
    });
    scroll('p3ch5/camadas');
    F.cursor(true);
    step('Ligue e desligue cada camada no painel.', () => {
      F.hl('grupo', 2.4, { pad: 6 }).wait(1);
    });
    tip('**Recebimentos** e **Pagamentos da equipe** só aparecem para quem tem acesso ao financeiro.');
    step('Ligue **Datas comemorativas** e escolha o **nicho**.', () => {
      press('comemorativas', { dx: -70 });
      go('p3ch5/comemorativas', 0.2);
      F.wait(0.4);
      press('nicho');
      go('p3ch5/nicho-lista', 0.2);
      F.wait(0.5);
      press('gastro');
      go('p3ch5/nicho', 0.2);
      F.wait(0.3);
    });
    F.cursor(false);
    scroll('p3ch5/week-datas');
    step('As datas do nicho aparecem no topo de cada dia.', () => {
      F.wait(0.3);
      F.hl('alimentacao', 2.2, { pad: 4 }).wait(0.8);
    });
    F.cursor(true);
    step('Clique num post agendado para ver os detalhes e abrir o post.', () => {
      press('p3ch5/week:post');
      go('p3ch5/post', 0.25);
      F.wait(0.3);
      F.hl('abrir', 1.8, { pad: 4 }).wait(0.6);
    });
    step('Num prazo, veja quanto falta e abra a entrega.', () => {
      press('p3ch5/week:prazo');
      go('p3ch5/prazo', 0.25);
      F.wait(0.3);
      F.hl('faltam', 1.6, { pad: 4 }).wait(0.4);
      F.hl('abrir', 1.6, { pad: 4 }).wait(0.4);
    });
  });

  // ------------------------------------------------------------------ 6. portal do cliente
  F.chapter(6, 'O cliente no portal', () => {
    chapterCard(6, 'O cliente no portal', 'Confirmações e pedidos de remarcação.');
    open('p3ch6/home');
    F.cursor(false);
    step('No portal do cliente, um aviso mostra os eventos **aguardando resposta**.', () => {
      F.wait(0.3);
      F.hl('banner', 2.4, { pad: 4 }).wait(1);
    });
    step('Logo abaixo, os **próximos eventos** que a equipe compartilhou.', () => {
      F.hl('proximos', 2.4, { pad: 4 }).wait(0.8);
    });
    scroll('p3ch6/home-cal');
    step('No calendário da página inicial, os dias com evento ganham uma marca.', () => {
      F.wait(0.3);
      F.hl('pill', 2, { pad: 4 }).wait(0.8);
    });
    F.cursor(true);
    clickThen('Em **Agenda**, o cliente vê todos os eventos compartilhados.', 'p3ch6/home:navAgenda', 'p3ch6/agenda');
    step('Para confirmar presença, um clique.', () => {
      press('q_confirmar');
      go('p3ch6/confirmado', 0.2);
      F.wait(0.3);
      F.hl('q_status', 1.6, { pad: 4 }).wait(0.4);
    });
    step('Outro horário? No menu do evento, **Pedir para remarcar**.', () => {
      press('p_mais');
      go('p3ch6/menu', 0.2);
      F.wait(0.3);
      F.hl('remarcar', 1.4, { pad: 3 }).wait(0.2);
      press('remarcar');
      go('p3ch6/remarcar', 0.25);
    });
    F.cam('dlg', { dur: 0.6, maxZ: 1.45 });
    step('Ele sugere a nova data e o horário, e pode deixar um recado.', () => {
      press('data', { after: 0.1 });
      go('p3ch6/remarcar-data', 0.2);
      F.wait(0.5);
      press('msg', { after: 0.1 });
      F.cursor(false);
      F.type('p3ch6/type-msg', { cps: 22 });
      go('p3ch6/remarcar-ok', 0.1);
    });
    F.cursor(true);
    step('Clique em `Enviar pedido`.', () => {
      press('enviar', { after: 0.2 });
      F.cam('home', { dur: 0.5 });
      go('p3ch6/pedido', 0.3);
      F.wait(0.3);
      F.hl('pedido', 2, { pad: 4 }).wait(0.6);
    });
    open('p3ch6/crm');
    step('Na Agenda da equipe, o pedido aparece dentro do evento.', () => {
      press('pauta');
      go('p3ch6/crm-pedido', 0.25);
      F.wait(0.3);
      F.hl('pedido', 2.2, { pad: 4 }).wait(0.6);
    });
    step('`Aceitar` muda o evento para o novo horário. `Recusar` deixa enviar uma mensagem.', () => {
      F.hl('recusar', 1.4, { pad: 3 }).wait(0.4);
      press('aceitar', { after: 0.2 });
      go('p3ch6/crm-aceito', 0.3);
      F.cursor(false);
      F.wait(0.3);
      F.hl('pauta', 2, { pad: 4 }).wait(0.6);
    });
  });

  // ------------------------------------------------------------------ 7. convidados externos
  F.chapter(7, 'Convidados externos', () => {
    chapterCard(7, 'Convidados externos', 'Quem não usa o Mesaas responde por um link.');
    open('p3ch7/convite');
    F.cursor(false);
    step('O convidado externo recebe um e-mail com o link para esta página.', () => {
      F.wait(0.3);
      F.hl('titulo', 2.2, { pad: 6 }).wait(1);
    });
    F.cursor(true);
    step('Ele confirma ou recusa **cada data**, sem criar conta.', () => {
      F.hl('card', 1.6, { pad: 4 }).wait(0.4);
      press('confirmar');
      go('p3ch7/confirmou', 0.2);
      F.wait(0.3);
      F.hl('status', 1.6, { pad: 4 }).wait(0.4);
    });
    open('p3ch7/crm');
    F.cursor(false);
    step('No evento, a resposta aparece em **Convidados**.', () => {
      F.wait(0.3);
      F.hl('bloco', 2.4, { pad: 4 }).wait(1);
    });
    step('E a do cliente, ao lado do nome dele.', () => {
      F.hl('cliente', 2.2, { pad: 4 }).wait(0.8);
    });
  });

  // ------------------------------------------------------------------ 8. sincronizar
  F.chapter(8, 'Sincronizar', () => {
    chapterCard(8, 'Sincronizar', 'Seus eventos no Google Agenda, Apple ou Outlook.');
    open('p3ch8/botao');
    clickThen(
      'Para ver seus eventos no celular, use **Sincronizar com seu calendário**.',
      'btn',
      'p3ch8/dialog',
      { pre: () => F.hl('btn', 2, { pad: 4 }), fade: 0.25 },
    );
    F.cam('dlg', { dur: 0.6, maxZ: 1.45 });
    step('Clique em `Gerar link`.', () => {
      press('gerar', { after: 0.2 });
      go('p3ch8/link', 0.25);
      F.wait(0.3);
    });
    step('Copie o link e assine no **Google Agenda**, no **Apple Calendar** ou no **Outlook**.', () => {
      press('copiar', { after: 0.2 });
      go('p3ch8/copiado', 0.15);
      F.wait(0.2);
      F.hl('google', 1.4, { pad: 3 }).wait(0.4);
      F.hl('apple', 1.4, { pad: 3 }).wait(0.4);
      F.hl('outlook', 1.6, { pad: 3 }).wait(0.4);
    });
    tip('O link é pessoal: quem tiver o link vê seus eventos. Se ele vazar, gere um novo.', { kind: 'rule' });
    step('Aparecem os eventos que você organiza ou em que foi convidado.', () => {
      F.hl('aviso', 2.2, { pad: 4 }).wait(0.8);
    });
    F.cam('home', { dur: 0.5, wait: true });
    open('p3ch8/pop');
    step('Para um evento só, abra o menu do evento.', () => {
      press('mais');
      go('p3ch8/menu', 0.2);
      F.wait(0.3);
    });
    step('Adicione ao **Google Agenda** ou baixe o arquivo **.ics**.', () => {
      F.cursor(false);
      F.hl('google', 1.6, { pad: 3 }).wait(0.5);
      F.hl('ics', 1.6, { pad: 3 }).wait(0.6);
    });
    F.wait(0.4);
  });

  // ------------------------------------------------------------------ outro
  F.cursor(false);
  F.card(
    'outro',
    {
      title: 'Agora é com você',
      recap: [
        'Eventos da equipe num só lugar',
        'Repetição, lembretes e convidados',
        'Posts, prazos e datas em camadas',
        'Clientes respondem pelo portal',
      ],
      next: 'Comece em **Calendário**, no menu lateral.',
      help: 'Dúvidas? Veja os **Artigos relacionados** no topo das páginas do Mesaas.',
    },
    9,
  );
})();

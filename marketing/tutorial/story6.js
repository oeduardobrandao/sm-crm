// Tutorial, stories episode: "Resposta a story vira DM" (pt-BR, no voice-over). One clip,
// published whole. Same Film builder (director.js); stills from capture/chapters/p6.mjs.
// Caption copy rules: no em-dashes; nothing that depends on the capture date; "API oficial"
// yes, never approved/verified by Meta. Only "todos os stories" exists: never promise a
// specific story, a scheduled one, live stories or mentions.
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

  F.chapter(0, 'Intro', () => {
    F.card(
      'intro',
      {
        kicker: 'Tutorial · Automações',
        title: 'Resposta a story vira **DM**',
        sub: 'Quem responde ao story do seu cliente recebe a mensagem na hora.',
      },
      6,
    );
  });

  F.chapter(1, 'Como funciona', () => {
    F.cursor(false);
    F.card(
      'phone',
      {
        kicker: 'Como funciona',
        initials: 'AC',
        account: 'auroracafe.exemplo',
        reply: 'quero',
        dm: 'Oi! Que bom que você quer provar ☕ Aqui está o seu cupom de 10% no latte de doce de leite:',
        button: 'Pegar meu cupom',
        lines: ['O story convida a **responder**', 'A pessoa responde com a **palavra**', 'A **DM automática** chega com o link'],
      },
      13,
    );
  });

  F.chapter(2, 'Antes de começar', () => {
    F.card(
      'path',
      {
        kicker: 'Antes de começar',
        title: 'No app do **Instagram do cliente**',
        steps: ['Configurações', 'Mensagens e respostas a stories', 'Ferramentas conectadas', 'Permitir acesso às mensagens'],
        foot: 'Outra ferramenta já responde stories nessa conta? **Desligue lá**, para a pessoa não receber duas DMs.',
      },
      11.5,
    );
  });

  F.chapter(3, 'Criando a automação', () => {
    open('p6/pagina');
    clickThen('No Mesaas, abra **Automações** e clique em `Nova automação`.', 'nova', 'p6/form', {
      pre: () => F.hl('menu', 1.6, { pad: 3 }),
    });
    step('Dê um nome e escolha o cliente.', () => {
      press('nome');
      F.type('p6/type-nome', { cps: 16 });
      press('cliente', { dur: 0.5 });
      go('p6/cliente-lista', 0.15);
      F.wait(0.25);
      press('opcao', { dur: 0.45 });
      go('p6/gatilho', 0.25);
    });
    F.cam('gatilho', { dur: 0.7, maxZ: 1.4, pad: 120 });
    step('Em **Quando alguém…**, escolha **Responder a um story**.', () => {
      F.wait(0.8);
      F.hl('story', 1.8, { pad: 3 }).wait(0.9);
      press('story');
      go('p6/story', 0.25);
    });
    F.cursor(false);
    F.cam('home', { dur: 0.6 });
    step('O aviso lembra o caminho para liberar as mensagens.', () => {
      F.wait(0.4);
      F.hl('aviso', 2.2, { pad: 3 });
    });
    go('p6/alvo', 0.4);
    step('A automação vale para **todos os stories** do cliente.', () => {
      F.wait(0.4);
      F.hl('todos', 2.2, { pad: 8 });
    });
    F.cursor(true);
    step('Digite a palavra-chave e aperte `Enter` para incluir. Maiúsculas e acentos não importam.', () => {
      press('kw');
      F.type('p6/type-kw', { cps: 9 });
      go('p6/kw-ok', 0.15);
      F.hl('tag', 1.6, { pad: 6 });
    });
    F.cursor(false);
    F.cap('Sem palavra-chave, **qualquer resposta** ao story recebe a DM.', 4.4, { kind: 'tip', pos: 'top' });
    F.hl('ajuda', 2.4, { pad: 5 }).wait(4.6);
    go('p6/dm', 0.4);
    F.cursor(true);
    step('Escreva a mensagem. A prévia mostra como ela chega.', () => {
      F.wait(0.3);
      press('dm');
      F.type('p6/type-dm', { cps: 30 });
      go('p6/dm-ok', 0.15);
      F.hl('bolha', 1.6, { pad: 5 });
    });
    go('p6/botoes', 0.4);
    step('Quer mandar um link? Adicione até **3 botões**.', () => {
      F.wait(0.4);
      press('add');
      go('p6/botao-novo', 0.2);
      F.wait(0.2);
      press('titulo');
      F.type('p6/type-botao', { cps: 16 });
      F.type('p6/type-url', { cps: 30 });
    });
    go('p6/pronto', 0.2);
    clickThen('Confira a prévia e clique em `Salvar`.', 'salvar', 'p6/criada', {
      pre: () => F.hl('bolha', 1.8, { pad: 5 }),
    });
    F.cursor(false);
    step('Pronto: a automação já nasce **ativa**.', () => {
      F.hl('row', 2.2, { pad: 2 });
    });
    rule('É a primeira automação de story do cliente? Espere uns **10 minutos** antes de testar.');
  });

  F.chapter(4, 'Acompanhando os envios', () => {
    cut('p6/lista');
    F.cursor(true);
    clickThen('A lista mostra quantas DMs saíram. Clique na automação para ver **cada resposta**.', 'nome', 'p6/historico', {
      pre: () => F.hl('dms', 1.8, { pad: 3 }),
    });
    F.cursor(false);
    step('**Ignorado**: a pessoa já tinha recebido essa DM nas últimas 24 horas.', () => {
      F.wait(0.3);
      F.hl('ignorado', 2.6, { pad: 5 });
    });
    F.cap('Cada pessoa recebe no máximo **uma DM a cada 24 horas** por automação.', 4.6, { kind: 'rule', pos: 'top' });
    F.wait(4.8);
    F.cursor(true);
    clickThen('Em **Contatos** fica a lista de quem respondeu.', 'aba', 'p6/contatos');
    F.cursor(false);
    step('Filtre por origem **Story** e exporte em CSV.', () => {
      F.hl('origem', 1.6, { pad: 4 }).wait(1.2);
      F.hl('exportar', 1.6, { pad: 4 });
    });
    F.wait(0.3);
  });

  F.cursor(false);
  F.card(
    'outro',
    {
      title: 'Agora é com você',
      recap: ['Libere as mensagens no Instagram do cliente', 'Crie a automação de story', 'Diga no story qual palavra responder', 'Acompanhe os envios e os contatos'],
      next: '',
      help: 'O passo a passo por escrito está na **Central de Ajuda**.',
    },
    7.5,
  );
})();

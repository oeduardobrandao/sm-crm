// Tutorial: primeiros passos no Mesaas (pt-BR, no voice-over).
// Written against the Film builder (director.js) and the stills captured by capture/*.mjs.
// Caption copy rules: no em-dashes; nothing that depends on the capture date (dates, hours,
// "Nd restantes"); Instagram: "API oficial" yes, never approved/verified/partner of Meta.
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
  const tip = (text, { kind = 'tip', dur } = {}) => F.cap(text, dur ?? D(text) + 0.8, { kind, pos: 'top' });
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

  // ------------------------------------------------------------------ intro
  F.chapter(0, 'Intro', () => {
    F.card(
      'intro',
      { kicker: 'Tutorial', title: 'Primeiros passos no **Mesaas**', sub: 'Da equipe ao primeiro post agendado.' },
      7,
    );
  });

  // ------------------------------------------------------------------ 1. primeiro acesso
  F.chapter(1, 'Primeiro acesso', () => {
    chapterCard(1, 'Primeiro acesso', 'Teste grátis, guia e menu principal.');
    open('ch0/comecar');
    step('Logo depois de criar a conta, escolha o plano do seu **teste grátis de 30 dias**.', () => {
      F.hl('pro', 3.4, { spot: true, radius: 14 }).wait(1.2);
    });
    step('O cartão é pedido agora, mas **nada é cobrado nos primeiros 30 dias**.', () => {
      F.hl('note', 3.2, { pad: 8 }).wait(0.4);
    });
    tip('Este vídeo usa o teste do plano **Pro**. No plano Free não dá para convidar a equipe nem gerar o link do portal do cliente.', {
      kind: 'rule',
    });
    step('Clique em `Começar teste` no plano que preferir.', () => {
      F.wait(0.6);
      press('cta');
    }, { min: 5.2 });
    F.cursor(false);
    go('ch0/trial-toast', 0.45);
    step('Depois de cadastrar o cartão, você volta para o Mesaas com o teste ativo.', () => {
      F.hl('toast', 3, { pad: 8 }).wait(0.3);
    });

    go('ch0/guide', 0.4);
    F.cam('dialog', { dur: 1, maxZ: 1.3 });
    step('Na primeira visita, o **guia de primeiros passos** mostra o caminho em três trilhas.', () => {
      F.wait(1);
      F.hl('t1', 1.3, { pad: 4 }).wait(1.1);
      F.hl('t2', 1.3, { pad: 4 }).wait(1.1);
      F.hl('t3', 1.3, { pad: 4 }).wait(1.1);
    });
    F.cursor(true);
    step('Siga o guia agora ou feche e volte depois: o **progresso fica salvo**.', () => {
      F.wait(0.4);
      press('close');
    });

    go('ch0/dashboard', 0.35);
    F.cam('home', { dur: 1 });
    step('Este é o **painel**. O menu à esquerda leva a todas as áreas do Mesaas.', () => {
      F.wait(0.8);
      F.hl('sidebar', 3, { spot: true, pad: 2 }).wait(0.5);
    });
    step('Neste vídeo você vai usar **Equipe**, **Clientes** e **Entregas**.', () => {
      F.hl('equipe', 1.6, { pad: 4 }).wait(0.9);
      F.hl('clientes', 1.6, { pad: 4 }).wait(0.9);
      F.hl('entregas', 1.6, { pad: 4 }).wait(1.2);
    });
    step('O botão **Guia**, no canto da tela, reabre o guia quando quiser.', () => {
      F.hl('pill', 3, { pad: 6, radius: 20 }).wait(0.3);
    });
  });

  // ------------------------------------------------------------------ 2. equipe
  F.chapter(2, 'Equipe', () => {
    chapterCard(2, 'Equipe', 'Cadastre quem trabalha com você e dê acesso ao Mesaas.');
    open('ch1/nav');
    step('Abra **Equipe** no menu.', () => {
      F.wait(0.3);
      press('equipe');
    });
    go('ch1/equipe-empty');
    step('Clique em `Adicionar Membro`.', () => {
      F.wait(0.3);
      press('add');
    });
    go('ch1/dlg-open', 0.25);
    F.cam('dialog', { dur: 0.9, maxZ: 1.35 });
    step('Preencha o **nome** e o **cargo** da pessoa. Os dois são obrigatórios.', () => {
      F.wait(0.5);
      press('nome');
      F.type('ch1/type-nome', { cps: 11 });
      press('cargo');
      F.type('ch1/type-cargo', { cps: 11 });
    });

    go('ch1/dlg-access', 0.3);
    F.cam('section', { dur: 0.9, maxZ: 1.4, pad: 90 });
    step('Em **Acesso ao CRM**, ligue `Convidar para o workspace` para a pessoa poder entrar no Mesaas.', () => {
      F.wait(0.8);
      F.hl('switch', 2.2, { pad: 6, radius: 20 });
      press('switch', { after: 0.2 });
    });
    tip('Sem convite, o membro serve para custos e atribuições, mas não faz login.');
    go('ch1/dlg-invite-on', 0.2);
    step('Informe o **e-mail**. A pessoa recebe o convite por lá.', () => {
      F.wait(0.3);
      press('email');
      F.type('ch1/type-email', { cps: 15 });
    });
    step('Cada convite ocupa uma **vaga do plano**. O contador mostra quantas restam.', () => {
      F.hl('ch1/dlg-invite-on:meter', 3, { pad: 6 }).wait(0.3);
    });
    step('Escolha a **função**: Admin gerencia clientes, equipe e entregas. Agente trabalha nas entregas e tarefas.', () => {
      press('ch1/dlg-invite-on:funcao');
      go('ch1/funcao-open', 0.15);
      F.wait(0.6);
      F.hl('agente', 2.2, { pad: 3 });
      F.wait(1.2);
      press('agente');
      go('ch1/dlg-ready', 0.15);
    });
    step('Clique em `Salvar e convidar`.', () => {
      F.wait(0.2);
      press('submit');
    });
    go('ch1/saved', 0.3);
    F.cam('home', { dur: 0.9 });
    step('A pessoa aparece na Equipe como **convite pendente** até aceitar.', () => {
      F.wait(0.6);
      F.hl('row', 3, { spot: true, pad: 4 }).wait(0.4);
    });
    tip('O convite vale por **7 dias**. Quando a pessoa aceitar, você recebe uma notificação.');
    go('ch1/saved-clean', 0.4);
    F.wait(1.2);
    F.cursor(false);
    go('ch1/config-membros', 0.45);
    step('Em **Configurações > Membros** você acompanha os convites, reenvia ou cancela.', () => {
      F.wait(0.5);
      F.hl('invite', 2.4, { pad: 6 }).wait(1.4);
      F.hl('reenviar', 2, { pad: 6 }).wait(0.4);
    });
  });

  // ------------------------------------------------------------------ 3. cliente
  F.chapter(3, 'Cliente', () => {
    chapterCard(3, 'Cliente', 'Cadastre a empresa que você atende.');
    open('ch2/nav');
    step('Abra **Clientes** no menu.', () => {
      F.wait(0.3);
      press('clientes');
    });
    go('ch2/clientes-empty');
    step('Clique em `Novo Cliente`. O contador mostra quantos clientes o seu plano permite.', () => {
      F.hl('meter', 2.4, { pad: 6 }).wait(1.4);
      press('novo');
    });
    go('ch2/dlg-open', 0.25);
    F.cam('dialog', { dur: 0.9, maxZ: 1.35 });
    step('Só o **nome** é obrigatório. Com o e-mail, fica mais fácil enviar links ao cliente depois.', () => {
      F.wait(0.5);
      press('nome');
      F.type('ch2/type-nome', { cps: 10 });
      press('email');
      F.type('ch2/type-email', { cps: 15 });
    });
    go('ch2/dlg-filled', 0.25);
    step('Valor mensal e dia de pagamento aparecem na aba **Financeiro** do cliente.', () => {
      F.hl('valor', 3, { pad: 5 });
      F.hl('dia', 3, { pad: 5 }).wait(1.6);
    });
    step('Clique em `Salvar`.', () => {
      press('salvar');
    });
    go('ch2/saved', 0.3);
    F.cam('home', { dur: 0.9 });
    step('Cliente criado. Clique no nome para abrir a **ficha do cliente**.', () => {
      F.wait(0.5);
      F.hl('row', 2.2, { pad: 4 }).wait(1);
      press('link');
    });
    go('ch2/detalhe', 0.35);
    step('Na ficha, as abas da esquerda reúnem tudo sobre o cliente.', () => {
      F.wait(0.5);
      F.hl('tabs', 3, { spot: true, pad: 6 }).wait(0.5);
    });
    step('Em **Canais e análise** você conecta o Instagram. Em **Portal do cliente**, prepara o que o cliente vê.', () => {
      F.hl('gCanais', 2.4, { pad: 5 }).wait(1.6);
      F.hl('gPortal', 2.4, { pad: 5 }).wait(0.8);
    });
    step('Clique na foto para enviar o **logo** do cliente.', () => {
      press('avatar', { after: 0.6 });
      go('ch2/foto', 0.3);
      F.hl('avatar', 2, { pad: 4, radius: 40 }).wait(0.6);
    });
  });

  // ------------------------------------------------------------------ 4. instagram
  F.chapter(4, 'Instagram', () => {
    chapterCard(4, 'Instagram', 'Conecte a conta do cliente pela API oficial do Instagram.');
    open('ch3/tab');
    step('Na ficha do cliente, abra **Redes sociais**.', () => {
      F.wait(0.3);
      press('redes');
    });
    go('ch3/redes-empty', 0.3);
    step('Se você tem o login do cliente, clique em `Conectar com o Instagram` e autorize.', () => {
      F.wait(0.4);
      F.hl('connect', 3, { pad: 6 }).wait(0.4);
    });
    step('Se não tem, gere um **link seguro** para o próprio cliente conectar.', () => {
      F.hl('gerar', 2.6, { pad: 6 }).wait(1.2);
      press('gerar');
    });
    tip('A conta do cliente precisa ser **comercial ou de criador** no Instagram.', { kind: 'rule' });
    go('ch3/link-dlg', 0.25);
    F.cam('dialog', { dur: 0.9, maxZ: 1.45 });
    step('O link vale por **30 dias** e o cliente não precisa de login no Mesaas.', () => {
      F.wait(0.5);
      F.hl('link', 2.6, { pad: 5 }).wait(0.4);
    });
    step('Copie o link ou envie direto por **e-mail**.', () => {
      press('copiar');
      go('ch3/link-copied', 0.1);
      F.wait(0.9);
      press('ch3/link-sent:enviar');
      go('ch3/link-sent', 0.1);
      F.wait(0.8);
    });
    go('ch3/link-row', 0.3);
    F.cam('home', { dur: 0.9 });
    step('O link fica aqui, com a validade. Dá para **revogar** a qualquer momento.', () => {
      F.wait(0.5);
      F.hl('row', 2.4, { pad: 5 }).wait(1.2);
      F.hl('revogar', 1.6, { pad: 5 }).wait(0.4);
    });

    F.cursor(false);
    open('ch3/conectar');
    step('O cliente abre o link e vê esta página, com o nome da sua agência.', () => {
      F.wait(0.3);
      F.hl('pedido', 3, { pad: 6 }).wait(0.4);
    });
    step('A senha do Instagram **não passa** pelo Mesaas nem pela agência.', () => {
      F.hl('senha', 3, { pad: 6 }).wait(1.2);
      press('cta');
    });
    go('ch3/conectar-abrindo', 0.1);
    step('O Instagram abre na tela dele. O cliente entra na conta e autoriza o acesso.', () => {
      F.wait(0.3);
    }, { min: 4.6 });
    F.cursor(false);
    go('ch3/conectar-ok', 0.4);
    step('Pronto: conta conectada. O cliente já pode fechar a página.', () => {
      F.hl('h1', 2.6, { pad: 10 }).wait(0.3);
    });

    open('ch3/bell');
    step('No Mesaas, você recebe uma **notificação** assim que o cliente conecta.', () => {
      F.hl('bell', 2, { pad: 4, radius: 20 }).wait(1);
      press('bell');
      go('ch3/notif', 0.15);
      F.hl('notif', 2, { pad: 5 }).wait(0.6);
    });
    F.cursor(false);
    go('ch3/ig-profile', 0.35);
    step('Em Redes sociais aparecem os **seguidores** e as métricas dos últimos 28 dias.', () => {
      F.wait(0.4);
      F.hl('kpis', 2.2, { pad: 4 }).wait(1.6);
      F.hl('metrics', 2.2, { pad: 4 }).wait(0.4);
    });
    go('ch3/ig-chart', 0.35);
    step('O gráfico mostra o **crescimento de seguidores**.', () => {
      F.hl('chart', 2.4, { pad: 4 }).wait(0.4);
    });
    go('ch3/ig-posts', 0.35);
    step('E as **últimas publicações**, com curtidas, comentários e alcance.', () => {
      F.hl('first', 2.6, { pad: 4 }).wait(0.4);
    });
    go('ch3/ig-auto', 0.35);
    step('**Publicar automaticamente após aprovação**: quando o cliente aprovar, o post é agendado sozinho se tiver data e legenda.', () => {
      F.hl('auto', 3.6, { pad: 8, radius: 20 }).wait(0.4);
    });
    tip('Neste vídeo a opção fica desligada e o agendamento é feito à mão, no último capítulo.');
    F.wait(2.2);
  });

  // ------------------------------------------------------------------ 5. fluxo
  F.chapter(5, 'Fluxo', () => {
    chapterCard(5, 'Fluxo', 'Organize as entregas do cliente em etapas.');
    open('ch4/nav');
    step('Abra **Entregas** no menu.', () => {
      F.wait(0.3);
      press('entregas');
    });
    go('ch4/entregas-empty');
    step('Aqui ficam os **fluxos**. Um fluxo é um ciclo de trabalho de um cliente, como os posts do mês.', () => {
      F.wait(0.6);
    });
    step('Clique em `Novo` e depois em `Novo fluxo`.', () => {
      press('novo');
      go('ch4/novo-menu', 0.12);
      F.wait(0.4);
      press('fluxo');
    });
    go('ch4/wiz-1', 0.25);
    F.cam('dialog', { dur: 0.9, maxZ: 1.3 });
    step('Todo workspace já vem com o modelo **Padrão**: copy, aprovação da copy, mídia, aprovação da mídia e agendamento.', () => {
      F.wait(0.4);
      F.hl('padrao', 3.6, { pad: 4 }).wait(0.4);
    });
    step('Também há **modelos sugeridos**, ou você começa do zero. Vamos usar o Padrão.', () => {
      F.hl('mensais', 1.8, { pad: 4 }).wait(1.2);
      press('padrao');
    });
    go('ch4/wiz-2', 0.2);
    step('Escolha o **cliente**.', () => {
      F.wait(0.3);
      press('cliente');
      go('ch4/wiz-2-cliente', 0.1);
      F.wait(0.4);
      press('opt');
      go('ch4/wiz-2-sel', 0.1);
    });
    step('Dê um **nome** ao fluxo.', () => {
      press('nome');
      F.type('ch4/type-nome', { cps: 12 });
    });
    step('Ligue **Fluxo recorrente** e o Mesaas oferece criar o próximo ciclo quando este terminar.', () => {
      press('rec', { after: 0.15 });
      go('ch4/wiz-2-ok', 0.1);
      F.hl('recText', 2.6, { pad: 4 }).wait(0.6);
    });
    press('cont');
    go('ch4/wiz-3', 0.2);
    step('Estas são as **etapas**. As azuis são aprovações do cliente, feitas pelo portal.', () => {
      F.wait(0.5);
      F.hl('aprov', 3, { pad: 4 }).wait(0.4);
    });
    step('Toda etapa precisa de um **responsável**. Use `Atribuir todas a…` para definir de uma vez.', () => {
      press('bulk');
      go('ch4/wiz-3-bulk', 0.1);
      F.wait(0.5);
      press('opt');
      go('ch4/wiz-3-ok', 0.15);
      F.hl('resp1', 1.8, { pad: 3 }).wait(0.6);
    });
    step('Ajuste o **prazo** de cada etapa, em dias corridos ou úteis.', () => {
      F.hl('prazo1', 2.6, { pad: 4 });
      F.hl('tipo1', 2.6, { pad: 4 }).wait(1.4);
    });
    press('cont');
    go('ch4/wiz-4', 0.2);
    step('Escolha como calcular os prazos. `Duração por etapa` conta a partir do início de cada etapa.', () => {
      F.wait(0.3);
      F.hl('duracao', 3, { pad: 4 }).wait(1.4);
      press('cont');
    });
    go('ch4/wiz-5', 0.2);
    step('Revise e clique em `✓ Criar Fluxo`.', () => {
      F.wait(0.6);
      press('criar');
    });
    go('ch4/criado', 0.35);
    F.cam('home', { dur: 0.9 });
    step('O fluxo entra no quadro, na primeira etapa.', () => {
      F.wait(0.5);
      F.hl('card', 2.4, { pad: 4 }).wait(0.4);
    });
    go('ch4/kanban', 0.35);
    step('Cada coluna é uma **etapa** do modelo. Só uma etapa fica ativa por vez.', () => {
      F.hl('col1', 1.4, { pad: 3 }).wait(0.8);
      F.hl('col2', 1.4, { pad: 3 }).wait(0.8);
      F.hl('col3', 1.4, { pad: 3 }).wait(0.8);
      F.hl('col4', 1.4, { pad: 3 }).wait(0.4);
    });
    go('ch4/kanban-card', 0.3);
    F.cam('card', { dur: 1, maxZ: 1.6, pad: 80 });
    step('O card mostra o cliente, o **prazo** da etapa e o **responsável**.', () => {
      F.wait(0.8);
      F.hl('prazo', 1.8, { pad: 4 }).wait(1.1);
      F.hl('resp', 1.8, { pad: 4 }).wait(0.4);
    });
    step('Quando a etapa terminar, clique no **✓** para avançar o fluxo.', () => {
      F.hl('avancar', 2.6, { pad: 5, radius: 10 }).wait(0.4);
    });
    F.cam('home', { dur: 0.8 });
    F.wait(0.6);
  });

  // ------------------------------------------------------------------ 6. post
  F.chapter(6, 'Post', () => {
    chapterCard(6, 'Post', 'Imagem, texto, legenda e data em um só lugar.');
    open('ch5/board');
    step('Clique no card do fluxo para abrir os **posts**.', () => {
      F.wait(0.3);
      press('titulo');
    });
    go('ch5/drawer', 0.25);
    step('Clique em `Novo Post`.', () => {
      F.wait(0.4);
      press('novo');
    });
    go('ch5/post-new', 0.25);
    F.cam('fields', { dur: 0.9, maxZ: 1.4, pad: 40 });
    step('O post nasce como **Rascunho**. Dê um título.', () => {
      F.wait(0.4);
      press('titulo');
      F.type('ch5/type-titulo', { cps: 13 });
    });
    go('ch5/post-campos', 0.15);
    step('Escolha o **tipo** (Feed, Reels, Stories ou Carrossel) e o **responsável** pelo post.', () => {
      F.hl('tipo', 2.6, { pad: 4 });
      F.hl('resp', 2.6, { pad: 4 }).wait(1);
    });
    tip('Tudo é **salvo automaticamente**. Não existe botão de salvar.');
    F.wait(1.2);

    F.cam('home', { dur: 0.6 });
    go('ch5/media-before', 0.3);
    step('Arraste a imagem para `Adicionar` ou clique para escolher do computador.', () => {
      F.wait(0.4);
      press('adicionar', { after: 0.5 });
      go('ch5/media-uploading', 0.15);
      F.wait(1.3);
      go('ch5/media-ok', 0.25);
      F.wait(0.3);
    });
    step('A primeira imagem vira a **capa** do post.', () => {
      F.hl('tile', 2.6, { pad: 4 }).wait(0.4);
    });
    tip('Para o Instagram: imagem JPEG ou PNG, até 8 MB, proporção entre 3:4 e 1.91:1. O Mesaas avisa se algo estiver fora.', {
      kind: 'rule',
    });
    F.wait(2.4);

    go('ch5/content-before', 0.3);
    step('No editor fica o **texto do post**, como o roteiro ou a copy da arte.', () => {
      F.wait(0.3);
      press('editor');
      F.type('ch5/type-conteudo', { cps: 26 });
    });
    go('ch5/content-ok', 0.1);
    go('ch5/caption-before', 0.3);
    step('Em **Legenda do Instagram** vai o texto exato que será publicado, com emojis e hashtags.', () => {
      F.wait(0.3);
      press('caption');
      F.type('ch5/type-legenda', { cps: 24 });
    });
    go('ch5/caption-ok', 0.1);
    step('A legenda aceita até **2.200 caracteres**, o limite do Instagram.', () => {
      F.hl('counter', 2.4, { pad: 4 }).wait(0.3);
    });

    go('ch5/date-before', 0.3);
    step('`Sugerir horário` mostra os melhores horários com base no Instagram do cliente.', () => {
      F.wait(0.3);
      press('suggest');
      go('ch5/suggest-open', 0.12);
      F.hl('pop', 2.6, { pad: 4 }).wait(1.4);
    });
    step('Ou escolha a **data de postagem** você mesmo: o dia e o horário.', () => {
      go('ch5/date-before', 0.1);
      press('data');
      go('ch5/date-open', 0.12);
      F.wait(0.5);
      press('day');
      go('ch5/date-picked', 0.12);
      F.hl('hora', 1.8, { pad: 3 }).wait(1.2);
    });
    F.cursor(false);
    go('ch5/date-ok', 0.2);
    F.hl('data', 1.8, { pad: 4 }).wait(1.2);
    F.cursor(true);

    go('ch5/status-before', 0.3);
    step('Com o post pronto, mude o **Status** para `Aprovado internamente`.', () => {
      F.wait(0.3);
      press('status', { after: 0.5 });
      go('ch5/status-ok', 0.15);
      F.hl('status', 2, { pad: 4 }).wait(0.4);
    });
    step('Agora clique em `Enviar ao cliente`.', () => {
      F.hl('send', 2, { pad: 5 }).wait(0.8);
      press('send');
    });
    go('ch5/sent', 0.3);
    step('O post vai para o **portal do cliente** com o status `Enviado ao cliente`.', () => {
      F.wait(0.3);
      F.hl('status', 3, { pad: 4 }).wait(0.3);
    });
    tip('Rascunho, Em revisão e Aprovado internamente são **internos**. A partir de Enviado ao cliente, o cliente vê o post.', {
      kind: 'rule',
    });
    F.wait(4.4);
  });

  // ------------------------------------------------------------------ 7. portal do cliente
  F.chapter(7, 'Portal do cliente', () => {
    chapterCard(7, 'Portal do cliente', 'O cliente aprova os posts sem precisar de login.');
    open('ch6/tab');
    step('Na ficha do cliente, abra **Portal do cliente > Acesso**.', () => {
      F.hl('gPortal', 1.6, { pad: 4 }).wait(0.8);
      press('acesso');
    });
    go('ch6/acesso-empty', 0.3);
    step('Clique em `Gerar link`.', () => {
      F.wait(0.4);
      press('gerar');
    });
    go('ch6/acesso-link', 0.3);
    step('Este é o **link do portal** deste cliente. Copie e envie: não precisa de login nem senha.', () => {
      F.wait(0.4);
      F.hl('url', 2.8, { pad: 5 }).wait(1.6);
      press('copiar');
      go('ch6/acesso-copiado', 0.1);
      F.wait(0.6);
    });
    step('Ao lado, **O que o cliente vê** mostra o que já está preenchido no portal.', () => {
      F.hl('ch6/acesso-link:ve', 2.6, { pad: 6 }).wait(0.4);
    });
    F.cursor(false);
    go('ch6/config-hub', 0.4);
    step('Em **Configurações > Hub** você personaliza a aparência do portal.', () => {
      F.wait(0.4);
      F.hl('title', 2.2, { pad: 6 }).wait(0.6);
    });

    open('ch6/hub-home');
    step('Isto é o que o cliente vê ao abrir o link.', () => {
      F.wait(0.8);
    });
    step('O Início mostra o que está **pendente** e o próximo post.', () => {
      F.hl('kpis', 2.6, { pad: 5 }).wait(1.4);
      F.hl('banner', 2, { pad: 5 }).wait(0.4);
    });
    step('Em **Aprovações** ficam os posts esperando o cliente.', () => {
      press('navAprov');
      go('ch6/hub-aprovacoes', 0.25);
      F.wait(0.5);
      F.hl('tile', 2, { pad: 5 }).wait(0.8);
      press('tile');
    });
    go('ch6/hub-post', 0.3);
    step('O cliente vê a imagem e a legenda do post.', () => {
      F.wait(0.4);
      F.hl('caption', 2.6, { pad: 6 }).wait(0.4);
    });
    step('Se algo precisar mudar, ele clica em `Corrigir`, escolhe o motivo e descreve o ajuste.', () => {
      press('corrigir');
      go('ch6/hub-corrigir', 0.2);
      F.hl('motivos', 2.4, { pad: 5 }).wait(1.2);
    });
    tip('A correção volta para você no Mesaas, com a mensagem do cliente.');
    go('ch6/hub-post', 0.25);
    step('Tudo certo? Ele clica em `Aprovar`.', () => {
      F.wait(0.6);
      press('aprovar');
    });
    go('ch6/hub-aprovado', 0.15);
    F.hl('ok', 2, { pad: 6 }).wait(2);
    F.cursor(false);
    go('ch6/hub-postagens', 0.4);
    step('Em **Postagens** o cliente acompanha todos os posts e seus status.', () => {
      F.wait(0.3);
      F.hl('tile', 2.4, { pad: 5 }).wait(0.4);
    });
  });

  // ------------------------------------------------------------------ 8. agendamento
  F.chapter(8, 'Agendamento', () => {
    chapterCard(8, 'Agendamento', 'Com a aprovação do cliente, é só agendar.');
    open('ch7/bell');
    step('A aprovação do cliente chega como **notificação**.', () => {
      F.hl('bell', 1.8, { pad: 4, radius: 20 }).wait(0.9);
      press('bell');
      go('ch7/notif', 0.15);
      F.hl('item', 2, { pad: 5 }).wait(1);
      press('item');
    });
    go('ch7/drawer-aprovado', 0.35);
    step('O post agora está `Aprovado pelo cliente`.', () => {
      F.wait(0.3);
      F.hl('row', 2.6, { pad: 3 }).wait(0.4);
    });
    tip('Para agendar, o post precisa da **aprovação do cliente**, de data e de legenda.', { kind: 'rule' });
    go('ch7/agendar', 0.35);
    step('Clique em `Agendar publicação`.', () => {
      F.wait(0.6);
      F.hl('agendar', 2, { pad: 5 }).wait(1);
      press('agendar');
    });
    tip('`Publicar agora` publica na hora, sem esperar a data.');
    go('ch7/agendado', 0.3);
    step('Pronto: o post está **agendado** e será publicado sozinho no Instagram, na data escolhida.', () => {
      F.wait(0.4);
      F.hl('toast', 2.4, { pad: 5 }).wait(0.4);
    });
    go('ch7/agendado-row', 0.35);
    step('Para mudar algo depois, **cancele o agendamento**, edite e agende de novo.', () => {
      F.hl('row', 2.6, { pad: 3 }).wait(0.4);
    });
    F.cursor(false);
    go('ch7/calendario', 0.4);
    step('No **calendário** do fluxo você vê cada post no seu dia.', () => {
      F.wait(0.4);
      F.hl('post', 2.6, { pad: 6 }).wait(0.4);
    });
    F.wait(0.6);
  });

  // ------------------------------------------------------------------ outro
  F.chapter(9, 'Fim', () => {
    F.cursor(false);
    F.card(
      'outro',
      {
        title: 'Tudo pronto para começar',
        recap: ['Equipe convidada', 'Cliente cadastrado', 'Instagram conectado', 'Fluxo criado', 'Post aprovado pelo cliente', 'Primeiro post agendado'],
        next: 'No próximo vídeo: **relatórios**, **automações** e **agente de IA**.',
        help: 'Dúvidas? Veja os **Artigos relacionados** no topo de cada página.',
      },
      9,
    );
  });
})();

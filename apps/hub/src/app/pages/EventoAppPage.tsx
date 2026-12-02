import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  CalendarClock,
  CalendarPlus,
  Clock,
  ExternalLink,
  MapPin,
  MoreHorizontal,
  Video,
} from 'lucide-react';
import {
  ActionSheet,
  BottomActionBar,
  Cell,
  GroupedList,
  PhoneIconButton,
  type ActionSheetAction,
} from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { useHub } from '../../HubContext';
import { useReadOnly } from '../../shell/useReadOnly';
import { useAgendaActions } from '../../hooks/useAgendaActions';
import { useAgendaList } from '../../hooks/useAgendaList';
import { compactHubToken } from '../../lib/hubLinks';
import { sanitizeExternalUrl } from '../../lib/security';
import { localeDe, textoQuando } from '../../pages/agenda/agendaTexto';
import { formatarSugestao, linkGoogleAgenda, quando } from '../../pages/agenda/formatar';
import type { HubAgendaItem } from '../../types';
import { addToCalendar, calendarErrorKey } from '../calendar';
import { useAppChrome } from '../ui/AppChromeContext';
import { openInNewTab } from '../ui/openExternal';
import { scrollToY } from '../ui/scroller';
import { badgeClass, badgeOf } from './agenda/agendaRow';
import { RemarcarSheet } from './agenda/RemarcarSheet';

/**
 * The Evento screen: `agenda?ocorrencia=<id>` (ruling 2), pushed from a list row, Início or a
 * push. Renders from the list cache, else from `hubAgendaItemQuery` (an event beyond the
 * loaded pages or in the past).
 */
export function EventoAppPage({ alvo }: { alvo: number }) {
  const { t } = useTranslation('hubApp');
  const { t: tA } = useTranslation('hubAgenda');
  const { t: tm } = useTranslation('hubMessages');
  const { token, workspace } = useHub();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const listPath = `${base}/agenda`;
  const [moreOpen, setMoreOpen] = useState(false);
  const agora = Date.now();
  const lista = useAgendaList(token, { enabled: true, alvo, agora });

  // Nothing in the app resets scroll between list and Evento (same pathname): start at the top.
  useLayoutEffect(() => {
    scrollToY(0);
  }, []);

  // A failed refetch of an item that came only from its own query keeps the stale data next to
  // the error: "indisponível" wins, as it does for an item that left the list.
  const item = lista.alvoIndisponivel ? null : lista.alvoItem;

  const hasItem = item !== null;
  useEffect(() => {
    if (!hasItem && moreOpen) setMoreOpen(false);
  }, [hasItem, moreOpen]);
  const trailing = useMemo(
    () =>
      hasItem ? (
        <PhoneIconButton label={t('agenda.more')} onClick={() => setMoreOpen(true)}>
          <MoreHorizontal aria-hidden="true" />
        </PhoneIconButton>
      ) : undefined,
    [hasItem, t],
  );
  // One caller per screen (ruling 3 and 4): every state is a pushed screen without tab bar.
  useAppChrome({ title: t('agenda.event'), hideTabBar: true, backTo: listPath, trailing });

  if (item) {
    return (
      <EventoBody
        item={item}
        token={token}
        agora={agora}
        moreOpen={moreOpen}
        onMoreOpenChange={setMoreOpen}
      />
    );
  }
  if (lista.alvoPendente || lista.isLoading) {
    return (
      <p role="status" className="hub-app-event__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  }
  if (lista.isError) {
    return (
      <GroupedList aria-label={tA('loadError.title', 'Erro ao carregar a agenda')}>
        <Cell
          label={tA('loadError.title', 'Erro ao carregar a agenda')}
          subtitle={lista.error?.message || undefined}
        />
        <Cell label={tA('loadError.retry', 'Tentar novamente')} onClick={lista.retry} />
      </GroupedList>
    );
  }
  return (
    <GroupedList aria-label={tA('deepLink.indisponivel', 'Este evento não está mais disponível.')}>
      <Cell label={tA('deepLink.indisponivel', 'Este evento não está mais disponível.')} />
      <Cell label={t('agenda.backToList')} to={listPath} />
    </GroupedList>
  );
}

type Pendente = 'sim' | 'nao' | 'cancelar' | 'ics' | null;

function EventoBody({
  item,
  token,
  agora,
  moreOpen,
  onMoreOpenChange,
}: {
  item: HubAgendaItem;
  token: string;
  agora: number;
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('hubApp');
  const { t: tA, i18n } = useTranslation('hubAgenda');
  const locale = localeDe(i18n.language);
  const readOnly = useReadOnly();
  const { responder, cancelarPedido, baixarIcs, recarregar } = useAgendaActions(item, token);
  const [pendente, setPendente] = useState<Pendente>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [remarcarOpen, setRemarcarOpen] = useState(false);
  // Ruling 8 and the unsaved-work rule: an answer or a cancel in flight holds the silent update.
  useUnsavedWork(pendente === 'sim' || pendente === 'nao' || pendente === 'cancelar');

  const encerrado = Date.parse(item.fim) <= agora;
  const comecou = Date.parse(item.inicio) <= agora;
  const pedido = item.remarcacao;
  const podeRemarcar = !readOnly && !comecou && !pedido;
  // The event started or got a request (a reload after a refusal): the sheet closes by prop, and
  // must not come back on its own if the request is cancelled later.
  useEffect(() => {
    if (!podeRemarcar && remarcarOpen) setRemarcarOpen(false);
  }, [podeRemarcar, remarcarOpen]);
  const badge = badgeOf(item, agora, tA);
  const linkReuniao = item.link_reuniao ? sanitizeExternalUrl(item.link_reuniao) : '#';
  const generico = tA('erros.generico', 'Não foi possível salvar. Tente novamente.');

  async function executar(tipo: Exclude<Pendente, null>, acao: () => Promise<void>) {
    setErro(null);
    setPendente(tipo);
    try {
      await acao();
    } catch (e) {
      // The hook already reloaded the agenda (moved, ended or already resolved).
      const texto = (e as Error | undefined)?.message || generico;
      setErro(texto);
      toast.error(texto);
    } finally {
      setPendente(null);
    }
  }

  // In the shell, the system "New Event" screen; outside it, the .ics download (ruling 12). A
  // native refusal or failure becomes the calendar copy; the download keeps its own message.
  async function adicionarAoCalendario() {
    let viaDownload = false;
    const download = () => {
      viaDownload = true;
      return baixarIcs();
    };
    try {
      await addToCalendar(item, download, tA('google.linkReuniao', 'Link da reunião'));
    } catch (e) {
      if (viaDownload) throw e;
      throw new Error(t(calendarErrorKey(e)));
    }
  }

  const ocupado = pendente !== null;

  const actions: ActionSheetAction[] = [];
  if (podeRemarcar) {
    actions.push({
      label: tA('menu.remarcar', 'Pedir para remarcar'),
      icon: <CalendarClock />,
      // Not immediate: the action sheet's history entry goes before the sheet pushes its own.
      onSelect: () => setRemarcarOpen(true),
    });
  }
  actions.push(
    {
      label: t('agenda.addToCalendar'),
      icon: <CalendarPlus />,
      // App mode always sends a session, so the plain .ics link never authenticates (ruling 5).
      disabled: ocupado,
      onSelect: () => void executar('ics', adicionarAoCalendario),
    },
    {
      label: t('agenda.openGoogle'),
      icon: <ExternalLink />,
      // Inside the tap: a popup opened after the history pop is no longer a user gesture.
      immediate: true,
      onSelect: () =>
        openInNewTab(linkGoogleAgenda(item, tA('google.linkReuniao', 'Link da reunião'))),
    },
  );
  if (pedido && !readOnly) {
    actions.push({
      label: tA('pedido.cancelar', 'Cancelar pedido'),
      destructive: true,
      disabled: ocupado,
      onSelect: () => void executar('cancelar', () => cancelarPedido(pedido.id)),
    });
  }

  return (
    <div>
      <h2 className="hub-app-event__title">{item.titulo}</h2>
      <p className="hub-app-event__note">
        <span className={badgeClass(badge.tone)}>{badge.text}</span>
      </p>

      <GroupedList aria-label={t('agenda.event')}>
        <Cell
          icon={<Clock />}
          label={t('agenda.when')}
          subtitle={textoQuando(quando(item, locale), tA, true)}
        />
        {item.local && <Cell icon={<MapPin />} label={t('agenda.where')} subtitle={item.local} />}
        {/* Mirrors the web card: the meeting link only while the event has not ended. */}
        {!encerrado && linkReuniao !== '#' && (
          <Cell
            icon={<Video />}
            label={tA('acoes.entrar', 'Entrar na reunião')}
            chevron
            onClick={() => openInNewTab(linkReuniao)}
          />
        )}
      </GroupedList>

      {item.descricao && (
        <GroupedList header={t('agenda.description')}>
          <li className="phone-cell">
            <p className="hub-app-post__caption">{item.descricao}</p>
          </li>
        </GroupedList>
      )}

      {pedido && (
        <div data-testid="evento-pedido">
          <p className="hub-app-event__note">
            {tA(
              'pedido.pendente',
              'Você pediu para remarcar para {{quando}}. Aguardando a equipe.',
              {
                quando: formatarSugestao(pedido.inicio_sugerido, item, locale),
              },
            )}
          </p>
          {pedido.mensagem && <p className="hub-app-event__note">“{pedido.mensagem}”</p>}
        </div>
      )}

      {erro && (
        <p role="alert" className="hub-app-event__error">
          {erro}
        </p>
      )}

      {!encerrado && !readOnly && (
        <BottomActionBar>
          <button
            type="button"
            className={`hub-app-post__btn${item.resposta === 'nao' ? ' hub-app-post__btn--primary' : ''}`}
            aria-pressed={item.resposta === 'nao'}
            disabled={ocupado || item.resposta === 'nao'}
            onClick={() => void executar('nao', () => responder('nao'))}
          >
            {tA('acoes.naoVou', 'Não vou')}
          </button>
          <button
            type="button"
            className={`hub-app-post__btn${item.resposta === 'nao' ? '' : ' hub-app-post__btn--primary'}`}
            aria-pressed={item.resposta === 'sim'}
            disabled={ocupado || item.resposta === 'sim'}
            onClick={() => void executar('sim', () => responder('sim'))}
          >
            {tA('acoes.confirmar', 'Confirmar')}
          </button>
        </BottomActionBar>
      )}

      <ActionSheet
        open={moreOpen}
        onOpenChange={onMoreOpenChange}
        title={item.titulo}
        actions={actions}
        cancelLabel={t('approvals.cancel')}
      />

      {!readOnly && (
        <RemarcarSheet
          open={remarcarOpen && podeRemarcar}
          onOpenChange={setRemarcarOpen}
          item={item}
          token={token}
          onErro={recarregar}
        />
      )}
    </div>
  );
}

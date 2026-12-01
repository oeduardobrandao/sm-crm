import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { useAgendaList } from '../../hooks/useAgendaList';
import { compactHubToken } from '../../lib/hubLinks';
import { localeDe, textoQuando } from '../../pages/agenda/agendaTexto';
import { agruparPorDia, formatarDiaTitulo, quando } from '../../pages/agenda/formatar';
import type { HubAgendaItem } from '../../types';
import { badgeClass, badgeOf } from './agenda/agendaRow';

interface Props {
  /** Owned by AgendaRoute so it survives a trip to Evento and back (ruling 14). */
  anterioresAbertos: boolean;
  onToggleAnteriores: () => void;
  /** A row was tapped: the route saves the scroll offset before Evento replaces the list. */
  onOpenEvento: () => void;
}

/** The native Agenda list (ruling 10). Title in the nav bar only (ruling 1). */
export function AgendaAppPage({ anterioresAbertos, onToggleAnteriores, onOpenEvento }: Props) {
  const { t, i18n } = useTranslation('hubAgenda');
  const { t: tm } = useTranslation('hubMessages');
  const locale = localeDe(i18n.language);
  const { token, workspace } = useHub();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const proximosId = useId();
  // One "now" per render pass so every row and both sections agree on past/future.
  const agora = Date.now();
  const lista = useAgendaList(token, { enabled: true, alvo: null, agora });

  if (lista.isLoading) {
    return (
      <p role="status" className="hub-app-event__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  }

  if (lista.isError) {
    return (
      <GroupedList aria-label={t('loadError.title', 'Erro ao carregar a agenda')}>
        <Cell
          label={t('loadError.title', 'Erro ao carregar a agenda')}
          subtitle={lista.error?.message || undefined}
        />
        <Cell label={t('loadError.retry', 'Tentar novamente')} onClick={lista.retry} />
      </GroupedList>
    );
  }

  if (lista.itens.length === 0) {
    return (
      <GroupedList aria-label={t('empty.title', 'Nenhum evento por aqui ainda.')}>
        <Cell
          label={t('empty.title', 'Nenhum evento por aqui ainda.')}
          subtitle={t(
            'empty.description',
            'Quando a equipe compartilhar um evento com você, ele aparece aqui.',
          )}
        />
      </GroupedList>
    );
  }

  const grupos = (doTrecho: HubAgendaItem[]) =>
    agruparPorDia(doTrecho).map((g) => (
      <GroupedList key={g.dia} header={formatarDiaTitulo(g.dia, locale)} headerAs="h3">
        {g.itens.map((item) => {
          const badge = badgeOf(item, agora, t);
          return (
            <Cell
              key={item.ocorrencia_id}
              to={`${base}/agenda?ocorrencia=${item.ocorrencia_id}`}
              onClick={onOpenEvento}
              label={item.titulo}
              subtitle={textoQuando(quando(item, locale), t, false)}
              value={<span className={badgeClass(badge.tone)}>{badge.text}</span>}
            />
          );
        })}
      </GroupedList>
    ));

  const { proximos, anteriores } = lista;

  return (
    <div>
      <section className="phone-kit" aria-labelledby={proximosId}>
        <h2 id={proximosId} className="phone-group__header">
          {t('secoes.proximos', 'Próximos')}
        </h2>
        {proximos.length === 0 ? (
          <GroupedList aria-label={t('secoes.proximos', 'Próximos')}>
            <Cell label={t('secoes.semProximos', 'Nenhum evento marcado daqui para frente.')} />
          </GroupedList>
        ) : (
          grupos(proximos)
        )}
      </section>

      {lista.hasMore && (
        <GroupedList aria-label={t('carregarMais', 'Carregar mais')}>
          <Cell
            label={t('carregarMais', 'Carregar mais')}
            disabled={lista.isLoadingMore}
            onClick={lista.loadMore}
          />
        </GroupedList>
      )}

      {anteriores.length > 0 && (
        <>
          <GroupedList
            aria-label={t('secoes.anteriores', 'Anteriores ({{count}})', {
              count: anteriores.length,
            })}
          >
            <Cell
              label={t('secoes.anteriores', 'Anteriores ({{count}})', {
                count: anteriores.length,
              })}
              aria-expanded={anterioresAbertos}
              onClick={onToggleAnteriores}
            />
          </GroupedList>
          {anterioresAbertos && (
            <section
              aria-label={t('secoes.anteriores', 'Anteriores ({{count}})', {
                count: anteriores.length,
              })}
            >
              {grupos(anteriores)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Plus } from 'lucide-react';
import { Cell, GroupedList, PhoneIconButton } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { useHubIdeias } from '../../hooks/useHubIdeias';
import { compactHubToken } from '../../lib/hubLinks';
import { IDEIA_STATUS_LABEL } from '../../lib/ideiaView';
import { useReadOnly } from '../../shell/useReadOnly';
import type { HubIdeia } from '../../types';
import { useAppChrome } from '../ui/AppChromeContext';
import { IdeiaFormSheet } from './ideias/IdeiaFormSheet';

interface Props {
  /** A row was tapped: the route saves the scroll offset before Ideia replaces the list. */
  onOpenIdeia: () => void;
}

/**
 * The native Ideias list (ruling 12). Title in the nav bar only; the "+" there and the
 * empty state's "Adicionar ideia" open the form sheet, for clients only.
 */
export function IdeiasAppPage({ onOpenIdeia }: Props) {
  const { t } = useTranslation('hubIdeas');
  const { t: ta } = useTranslation('hubApp');
  const { t: tm } = useTranslation('hubMessages');
  const { token, workspace } = useHub();
  const readOnly = useReadOnly();
  const base = `/${workspace}/hub/${compactHubToken(token)}`;
  const lista = useHubIdeias(token);
  const [formOpen, setFormOpen] = useState(false);

  const trailing = useMemo(
    () =>
      readOnly ? undefined : (
        <PhoneIconButton
          variant="ink"
          label={t('page.newIdea', 'Nova ideia')}
          onClick={() => setFormOpen(true)}
        >
          <Plus aria-hidden="true" />
        </PhoneIconButton>
      ),
    [readOnly, t],
  );
  useAppChrome({ trailing });

  let body;
  if (lista.isLoading) {
    body = (
      <p role="status" className="hub-app-ideia__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  } else if (lista.isError) {
    body = (
      <GroupedList aria-label={t('loadError.title', 'Erro ao carregar ideias')}>
        <Cell
          label={t('loadError.title', 'Erro ao carregar ideias')}
          subtitle={lista.error?.message || undefined}
        />
        <Cell
          label={t('loadError.retry', 'Tentar novamente')}
          onClick={() => void lista.refetch()}
        />
      </GroupedList>
    );
  } else {
    const ideias = lista.data?.ideias ?? [];
    body =
      ideias.length === 0 ? (
        <GroupedList aria-label={t('empty.title', 'Nenhuma ideia ainda')}>
          <Cell label={t('empty.title', 'Nenhuma ideia ainda')} />
          {!readOnly && (
            <Cell
              className="hub-app-ideias__add"
              icon={<Plus />}
              label={t('empty.addIdea', 'Adicionar ideia')}
              onClick={() => setFormOpen(true)}
            />
          )}
        </GroupedList>
      ) : (
        <GroupedList aria-label={ta('nav.ideias', 'Ideias')}>
          {ideias.map((ideia) => (
            <Cell
              key={ideia.id}
              to={`${base}/ideias?ideia=${encodeURIComponent(ideia.id)}`}
              onClick={onOpenIdeia}
              label={ideia.titulo}
              subtitle={rowSubtitle(ideia, t, ta)}
              value={t(`status.${ideia.status}`, IDEIA_STATUS_LABEL[ideia.status])}
            />
          ))}
        </GroupedList>
      );
  }

  return (
    <>
      {body}
      {!readOnly && <IdeiaFormSheet open={formOpen} onOpenChange={setFormOpen} editing={null} />}
    </>
  );
}

/** Two clamped lines of description (or "Áudio"), then tag and image count; none when empty. */
function rowSubtitle(ideia: HubIdeia, t: TFunction<'hubIdeas'>, ta: TFunction<'hubApp'>) {
  const desc = ideia.descricao?.trim() || (ideia.audio ? t('audio.label', 'Áudio') : '');
  const meta: string[] = [];
  if (ideia.tipo === 'solicitacao') meta.push(t('tipoLabel.solicitacao', 'Solicitação'));
  if (ideia.origem === 'agencia') meta.push(t('card.agencySuggestion', 'Sugestão da agência'));
  if (ideia.images.length > 0) {
    meta.push(
      ta('ideias.imagesCount', {
        count: ideia.images.length,
        defaultValue_one: '{{count}} imagem',
        defaultValue_other: '{{count}} imagens',
      }),
    );
  }
  if (!desc && meta.length === 0) return undefined;
  return (
    <>
      {desc && <span className="hub-app-ideias__desc">{desc}</span>}
      {meta.length > 0 && <span className="hub-app-ideias__meta">{meta.join(' · ')}</span>}
    </>
  );
}

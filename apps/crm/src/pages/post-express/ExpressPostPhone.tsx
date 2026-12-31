// Post Express no celular (PLAN F4.5, mockup FPostExpress): as etapas viram seções
// agrupadas, o envio vai para a barra inferior e a confirmação (com o progresso da
// publicação) para uma folha. Estado, regras e comandos são todos da página
// (ExpressPostPage): este componente só desenha e repassa os toques.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getIntlLocale } from '@mesaas/i18n';
import { PLATFORM_DEFS, type DisplayFormat } from '@mesaas/platforms';
import { AlertCircle, Eye, Link2, Send, type LucideIcon } from 'lucide-react';
import { PhonePageHeader } from '@/components/mobile/PhonePageHeader';
import { SegmentedControl } from '@/components/mobile/SegmentedControl';
import { GroupedList, Cell } from '@/components/mobile/GroupedList';
import { PickerCell } from '@/components/mobile/PickerSheet';
import { BottomSheet } from '@/components/mobile/BottomSheet';
import { BottomActionBar } from '@/components/mobile/BottomActionBar';
import type { PostMedia } from '../../store';
import { PostMediaGallery } from '../entregas/components/PostMediaGallery';
import { TikTokPostingDeclaration } from '../entregas/components/TikTokPostingDeclaration';
import { ExpressPreview } from './ExpressPreview';
import { ExpressPublishProgress } from './ExpressPublishProgress';
import type { ExpressProgressRow } from './ExpressConfirmDialog';
import {
  expressDestinationOptions,
  hasUnavailableDestination,
  toggleExpressDestination,
  type ExpressDestination,
} from './expressDestinations';
import type { ExpressPublishResult } from './expressPublish';
import { expressConfirmCopy, expressNetworksLabel } from './expressCopy';
import './expressPostPhone.css';

/** Acima disso a lista de clientes ganha busca. */
const SEARCHABLE_FROM = 8;

export interface ExpressTypeChip {
  label: string;
  color: string;
  bg: string;
  icon: LucideIcon;
}

export interface ExpressPostPhoneProps {
  /** Page subtitle, Instagram-only without TikTok in the plan (as is the empty text). */
  subtitle: string;
  /** Shown under the client picker when no client can use Post Express. */
  emptyClientsText: string;
  isStory: boolean;
  onStoryChange: (story: boolean) => void;
  /** Set when Stories can't be chosen (client without Instagram). */
  storyDisabledReason: string | null;
  /** The client is known to have no Instagram: the reason shows under the format control. */
  showStoryReason: boolean;
  loading: boolean;
  creatingDraft: boolean;
  clients: { id: number; nome: string }[];
  selectedClientId: number | null;
  onClientChange: (clientId: number | null) => void;
  igAccount: { username: string | null; profile_picture_url: string | null } | null;
  ttAccount: { name: string | null; avatar: string | null } | null;
  available: ExpressDestination[];
  destinations: ExpressDestination[];
  onDestinationsChange: (next: ExpressDestination[]) => void;
  tiktokSection: ReactNode | null;
  tiktokBranded: boolean | undefined;
  warningMessage: string | null;
  /** An account read for the selected client failed; the retry refetches it. */
  accountReadError: boolean;
  onRetryAccountRead: () => void;
  postId: number | null;
  mediaList: PostMedia[];
  maxFiles: number | undefined;
  /** The format read from the file, for the gallery. No onChange: nothing to pick here. */
  videoFormat: { formato: DisplayFormat; reelsNote: boolean };
  onMediaChange: (media: PostMedia[]) => void;
  typeChip: ExpressTypeChip | null;
  caption: string;
  onCaptionChange: (caption: string) => void;
  maxCaption: number;
  approvalAllowed: boolean;
  mode: 'now' | 'approval';
  onModeChange: (mode: 'now' | 'approval') => void;
  hubTokenLoading: boolean;
  hubTokenUsable: boolean;
  canPublish: boolean;
  confirmOpen: boolean;
  onConfirmOpenChange: (open: boolean) => void;
  publishing: boolean;
  progressRows: ExpressProgressRow[];
  /** Partial outcome that keeps the sheet open on its final rows; closing resets the page. */
  publishResult: ExpressPublishResult | null;
  onCloseResult: () => void;
  onPublishNow: () => void;
  onSendForApproval: () => void;
}

const formatCount = (n: number) => n.toLocaleString(getIntlLocale());

export function ExpressPostPhone(props: ExpressPostPhoneProps) {
  const {
    subtitle,
    emptyClientsText,
    isStory,
    onStoryChange,
    storyDisabledReason,
    showStoryReason,
    loading,
    creatingDraft,
    clients,
    selectedClientId,
    onClientChange,
    igAccount,
    ttAccount,
    available,
    onDestinationsChange,
    tiktokSection,
    tiktokBranded,
    warningMessage,
    accountReadError,
    onRetryAccountRead,
    postId,
    mediaList,
    maxFiles,
    videoFormat,
    onMediaChange,
    typeChip,
    caption,
    onCaptionChange,
    maxCaption,
    approvalAllowed,
    mode,
    onModeChange,
    hubTokenLoading,
    hubTokenUsable,
    canPublish,
    confirmOpen,
    onConfirmOpenChange,
    publishing,
    destinations,
    progressRows,
    publishResult,
    onCloseResult,
    onPublishNow,
    onSendForApproval,
  } = props;
  const { t } = useTranslation('posts');
  const { t: tc } = useTranslation();
  const [previewOpen, setPreviewOpen] = useState(false);
  const hasDraft = postId !== null;

  const submitLabel =
    mode === 'approval'
      ? t('approval.button')
      : t(isStory ? 'publish.buttonStories' : 'publish.button');
  const networks = expressNetworksLabel(destinations, t);
  const hasIg = destinations.includes('instagram');
  const hasTt = destinations.includes('tiktok');
  // Same guard as desktop: no "publish on <nothing>" while destinations start.
  const sendNote =
    hasDraft && (mode === 'approval' || destinations.length > 0)
      ? mode === 'approval'
        ? t('approval.note')
        : t('publish.note', { networks })
      : undefined;
  const showPreview = hasDraft && !!igAccount && hasIg;
  const accountName = (d: ExpressDestination) =>
    d === 'instagram'
      ? igAccount && `@${igAccount.username ?? t('labels.accountFallback')}`
      : ttAccount?.name;
  // With a Destinos group the accounts sit on its rows; without one, on the client row.
  // A chosen destination outside `available` (a failed start) keeps the group, so it can be fixed.
  const showDestinations =
    available.length > 1 || hasUnavailableDestination(available, destinations);
  const clientSubtitle = showDestinations
    ? undefined
    : available.map(accountName).filter(Boolean).join(' · ') || undefined;
  const declaration = hasTt ? <TikTokPostingDeclaration brandedContent={tiktokBranded} /> : null;
  const showRows = publishing || publishResult !== null;
  const { title: confirmTitle, description: confirmText } = expressConfirmCopy(t, {
    mode,
    publishing,
    publishResult,
    destinations,
  });

  const warning = warningMessage && selectedClientId && (
    <span className="phone-express__warning" role="alert">
      <AlertCircle aria-hidden="true" />
      <span>
        {warningMessage}{' '}
        <Link to={`/clientes/${selectedClientId}/redes-sociais`}>{t('warnings.reconnect')}</Link>
      </span>
    </span>
  );
  const readError = accountReadError && (
    <span className="phone-express__warning" role="alert">
      <AlertCircle aria-hidden="true" />
      <span>
        {t('warnings.accountReadError')}{' '}
        <button type="button" className="phone-express__retry" onClick={onRetryAccountRead}>
          {tc('queryError.retry')}
        </button>
      </span>
    </span>
  );
  const clientFooter =
    warning || readError ? (
      <>
        {warning}
        {readError}
      </>
    ) : clients.length === 0 ? (
      emptyClientsText
    ) : undefined;

  return (
    <div className="phone-express">
      <PhonePageHeader title={t('title')} subtitle={subtitle}>
        <SegmentedControl
          aria-label={t('format.label')}
          className="phone-express__format"
          value={isStory ? 'stories' : 'post'}
          onChange={(v) => onStoryChange(v === 'stories')}
          options={[
            { value: 'post', label: t('format.post'), disabled: loading },
            {
              value: 'stories',
              label: t('format.stories'),
              disabled: loading || !!storyDisabledReason,
            },
          ]}
        />
        {showStoryReason && storyDisabledReason && (
          <p className="phone-express__format-hint">{storyDisabledReason}</p>
        )}
      </PhonePageHeader>

      <GroupedList aria-label={t('labels.client')} footer={clientFooter}>
        <PickerCell<number>
          label={t('labels.client')}
          options={clients.map((c) => ({ value: c.id, label: c.nome }))}
          value={selectedClientId}
          onChange={onClientChange}
          placeholder={t('select.client')}
          searchable={clients.length > SEARCHABLE_FROM}
          disabled={loading || creatingDraft || clients.length === 0}
          subtitle={clientSubtitle}
          data-testid="express-client"
        />
        {clients.length === 0 && <Cell label={t('empty.connectAccount')} to="/clientes" />}
      </GroupedList>

      {showDestinations && (
        <GroupedList header={t('destinations.label')}>
          {expressDestinationOptions(available, destinations).map((d) => {
            const on = destinations.includes(d);
            const storiesBlocked = isStory && d === 'tiktok';
            const isLast = on && destinations.length === 1;
            return (
              <Cell
                key={d}
                label={PLATFORM_DEFS[d].label}
                subtitle={
                  storiesBlocked ? t('entregas:destinationToggle.storiesTikTok') : accountName(d)
                }
                disabled={loading || !hasDraft || storiesBlocked || isLast}
                title={isLast ? t('destinations.lastOne') : undefined}
                switch={{
                  checked: on,
                  onCheckedChange: (v) =>
                    onDestinationsChange(toggleExpressDestination(destinations, d, v)),
                }}
              />
            );
          })}
        </GroupedList>
      )}

      {hasDraft ? (
        <section className="phone-express__card" aria-label={t('labels.media')}>
          <PostMediaGallery
            variant="phone"
            postId={postId}
            forStories={isStory}
            maxFiles={maxFiles}
            videoFormat={videoFormat}
            onChange={onMediaChange}
          />
          {typeChip && (
            <span
              className="phone-express__type"
              style={{ color: typeChip.color, background: typeChip.bg }}
            >
              <typeChip.icon aria-hidden="true" /> {typeChip.label}
            </span>
          )}
        </section>
      ) : (
        <GroupedList header={t('labels.media')}>
          <Cell
            className="phone-express__muted-cell"
            label={creatingDraft ? t('empty.preparingDraft') : t('steps.needClient')}
          />
        </GroupedList>
      )}

      <section className="phone-kit phone-group">
        <h2 className="phone-group__header">{t('labels.caption')}</h2>
        {isStory ? (
          <div className="phone-express__card phone-express__card--muted">
            <AlertCircle aria-hidden="true" />
            <span>{t('story.captionHidden')}</span>
          </div>
        ) : (
          <div className="phone-express__card">
            <textarea
              className="phone-express__caption"
              aria-label={t('labels.caption')}
              value={caption}
              onChange={(e) => onCaptionChange(e.target.value.slice(0, maxCaption))}
              placeholder={t('captionPlaceholder')}
              disabled={!hasDraft || loading}
              rows={5}
            />
            <div className="phone-express__counter">
              {formatCount(caption.length)} / {formatCount(maxCaption)}
            </div>
          </div>
        )}
      </section>

      {tiktokSection && (
        <section className="phone-kit phone-group">
          <h2 className="phone-group__header">{t('labels.tiktok')}</h2>
          <div className="phone-express__card">{tiktokSection}</div>
        </section>
      )}

      <section className="phone-kit phone-group phone-express__send">
        <h2 className="phone-group__header">{t('steps.send')}</h2>
        {approvalAllowed && (
          <SegmentedControl
            aria-label={t('mode.label')}
            className="phone-express__mode"
            value={mode}
            onChange={onModeChange}
            options={[
              { value: 'now', label: t('mode.publishNow'), disabled: loading },
              { value: 'approval', label: t('mode.approval'), disabled: loading },
            ]}
          />
        )}
        {mode === 'approval' &&
          selectedClientId &&
          !hubTokenLoading &&
          (hubTokenUsable ? (
            <p className="phone-express__hub phone-express__hub--ok">
              <Link2 aria-hidden="true" />
              {t('approval.hubLinkActive')}
            </p>
          ) : (
            <p className="phone-express__hub phone-express__hub--warn" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>
                {t('approval.noHubLink')}{' '}
                <Link to={`/clientes/${selectedClientId}`}>{t('approval.noHubLinkAction')}</Link>
              </span>
            </p>
          ))}
      </section>

      {/* Mesmas condições do desktop: prévia com rascunho, conta e Instagram escolhido. */}
      {showPreview && (
        <GroupedList aria-label={t('labels.preview')} footer={sendNote}>
          <Cell
            icon={<Eye />}
            label={t('labels.preview')}
            chevron
            aria-haspopup="dialog"
            onClick={() => setPreviewOpen(true)}
          />
        </GroupedList>
      )}
      {!showPreview && sendNote && <p className="phone-express__note">{sendNote}</p>}

      {/* The stacked bar is taller than the kit's spacer: keep the page end clear of it. */}
      {declaration && <div className="phone-express__bar-clearance" aria-hidden="true" />}
      <BottomActionBar
        aboveTabBar
        className={`phone-express__bar${declaration ? ' phone-express__bar--stacked' : ''}`}
      >
        {declaration && <div className="phone-express__declaration">{declaration}</div>}
        <button
          type="button"
          data-testid="express-submit"
          className="phone-express__primary"
          disabled={!canPublish}
          onClick={() => onConfirmOpenChange(true)}
        >
          <Send aria-hidden="true" />
          {submitLabel}
        </button>
      </BottomActionBar>

      {igAccount && (
        <BottomSheet
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          title={t('labels.preview')}
          detents={['fit']}
          className="phone-express-preview-sheet"
        >
          <div className="phone-express__preview">
            <ExpressPreview
              igAccount={igAccount}
              isStory={isStory}
              mediaList={mediaList}
              caption={caption}
              emptyLabel={t('empty.mediaPlaceholder')}
            />
          </div>
        </BottomSheet>
      )}

      <BottomSheet
        open={confirmOpen}
        onOpenChange={onConfirmOpenChange}
        title={confirmTitle}
        detents={['fit']}
        showClose={!publishing && !publishResult}
        className="phone-express-confirm-sheet"
      >
        <div className="phone-express__confirm">
          {confirmText && <p className="phone-express__confirm-text">{confirmText}</p>}
          {showRows ? (
            <ExpressPublishProgress rows={progressRows} />
          ) : (
            <>
              <ul className="phone-express__chips" aria-label={t('destinations.label')}>
                {destinations.map((d) => (
                  <li key={d}>{PLATFORM_DEFS[d].label}</li>
                ))}
              </ul>
              {declaration}
            </>
          )}
          {publishResult ? (
            <div className="phone-express__confirm-actions">
              <button type="button" className="phone-express__primary" onClick={onCloseResult}>
                {tc('actions.close')}
              </button>
            </div>
          ) : showRows ? null : (
            <div className="phone-express__confirm-actions">
              <button
                type="button"
                className="phone-express__secondary"
                disabled={loading}
                onClick={() => onConfirmOpenChange(false)}
              >
                {tc('actions.cancel')}
              </button>
              {mode === 'approval' ? (
                <button
                  type="button"
                  className="phone-express__primary"
                  disabled={loading || !canPublish}
                  onClick={onSendForApproval}
                >
                  {t('approval.sendAction')}
                </button>
              ) : (
                <button
                  type="button"
                  className="phone-express__primary phone-express__primary--publish"
                  disabled={loading || !canPublish}
                  onClick={onPublishNow}
                >
                  {t('publish_action')}
                </button>
              )}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}

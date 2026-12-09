import { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { Send, AlertCircle, Image, Film, Images, Layers, Check, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PrerequisiteAlert } from '@/components/help/PrerequisiteAlert';
import { EmptyStateGuide } from '@/components/help/EmptyStateGuide';
import { supabase } from '@/lib/supabase';
import {
  getClientes,
  createAvulsoPost,
  updateWorkflowPost,
  removeWorkflowPost,
  getHubToken,
  type PostMedia,
  type WorkflowPost,
} from '../../store';
import { useWorkspaceLimits } from '../../hooks/useWorkspaceLimits';
import { publishInstagramPostNow } from '../../services/instagram';
import { publishTikTokPostNow } from '../../services/tiktok';
import { PostMediaGallery } from '../entregas/components/PostMediaGallery';
import {
  declarationBrandedFlag,
  TikTokPostingDeclaration,
} from '../entregas/components/TikTokPostingDeclaration';
import { tiktokCarouselMax, type TikTokReadiness } from '../entregas/tiktokComposerRules';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { usePageToolbar } from '@/components/layout/PageToolbarContext';
import { ExpressPreview } from './ExpressPreview';
import { ExpressPostPhone } from './ExpressPostPhone';
import { ExpressConfirmDialog, type ExpressProgressRow } from './ExpressConfirmDialog';
import { ExpressDestinationChips } from './ExpressDestinationChips';
import { ExpressTikTokSection } from './ExpressTikTokSection';
import { useExpressDestinations } from './useExpressDestinations';
import {
  availableExpressDestinations,
  defaultExpressDestinations,
  destinationsForFormat,
  expressBlocker,
  expressPlatform,
  type ExpressBlocker,
} from './expressDestinations';
import {
  publishExpressNow,
  type DestinationProgress,
  type ExpressPublishDeps,
  type ExpressPublishResult,
} from './expressPublish';
import { expressBlockerText, expressNetworksLabel } from './expressCopy';

interface DraftState {
  postId: number;
  contaId: string;
}

interface TtAccount {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  authorization_status: string;
}

const NOT_READY: TikTokReadiness = { complete: false };

const publishDeps: ExpressPublishDeps = {
  updatePost: (id, fields) => updateWorkflowPost(id, fields as Partial<WorkflowPost>),
  publishInstagram: publishInstagramPostNow,
  publishTikTok: publishTikTokPostNow,
  readPostStatus: async (id) => {
    const { data } = await supabase
      .from('workflow_posts')
      .select('status')
      .eq('id', id)
      .maybeSingle();
    return (data as { status?: string } | null)?.status ?? null;
  },
  now: () => new Date().toISOString(),
};

interface IgAccount {
  id: number;
  username: string | null;
  profile_picture_url: string | null;
  authorization_status: string;
  token_expires_at: string | null;
  permissions: string[] | null;
}

function detectPostType(media: PostMedia[]): 'feed' | 'reels' | 'carrossel' | null {
  if (media.length === 0) return null;
  if (media.length > 1) return 'carrossel';
  if (media[0].kind === 'video') return 'reels';
  return 'feed';
}

function getTypeLabel(
  type: 'feed' | 'reels' | 'carrossel' | 'stories',
  t: (key: string) => string,
): { label: string; color: string; bg: string; icon: typeof Image } {
  switch (type) {
    case 'feed':
      return {
        label: t('postType.feed'),
        color: '#eab308',
        bg: 'rgba(234,179,8,0.12)',
        icon: Image,
      };
    case 'reels':
      return {
        label: t('postType.reels'),
        color: '#E1306C',
        bg: 'rgba(225,48,108,0.12)',
        icon: Film,
      };
    case 'carrossel':
      return {
        label: t('postType.carrossel'),
        color: '#42c8f5',
        bg: 'rgba(66,200,245,0.12)',
        icon: Images,
      };
    case 'stories':
      return {
        label: t('postType.stories'),
        color: '#E1306C',
        bg: 'rgba(225,48,108,0.12)',
        icon: Layers,
      };
  }
}

const MAX_CAPTION = 2200;

const STEP_CARD_STYLE: CSSProperties = {
  background: 'var(--card-bg)',
  borderRadius: '8px',
  padding: '1.25rem',
  border: '1px solid var(--border-color)',
  marginBottom: '14px',
  minWidth: 0,
};

function StepIndicator({
  state,
  number,
  isLast,
}: {
  state: 'done' | 'active' | 'todo';
  number: number;
  isLast?: boolean;
}) {
  const circleStyle: CSSProperties =
    state === 'done'
      ? { background: 'rgba(62,207,142,0.15)', color: '#3ecf8e' }
      : state === 'active'
        ? { background: 'var(--cta-bg)', color: 'var(--cta-fg)' }
        : {
            background: 'var(--card-bg)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-muted)',
          };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div
        style={{
          width: 28,
          height: 28,
          borderRadius: '50%',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.8rem',
          fontWeight: 700,
          ...circleStyle,
        }}
      >
        {state === 'done' ? <Check className="h-4 w-4" /> : number}
      </div>
      {!isLast && (
        <div style={{ flex: 1, width: 1, background: 'var(--border-color)', margin: '4px 0' }} />
      )}
    </div>
  );
}

export default function ExpressPostPage() {
  // Celular (PLAN F4.5): mesmo estado e mesmos comandos, outro desenho (ExpressPostPhone).
  const isPhone = !useIsDesktop(768);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t } = useTranslation('posts');
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [isStory, setIsStory] = useState(false);
  const [mode, setMode] = useState<'now' | 'approval'>('now');
  const [caption, setCaption] = useState('');
  const [mediaList, setMediaList] = useState<PostMedia[]>([]);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [creatingDraft, setCreatingDraft] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [progressRows, setProgressRows] = useState<ExpressProgressRow[]>([]);
  const [publishResult, setPublishResult] = useState<ExpressPublishResult | null>(null);
  const [tiktokReadiness, setTiktokReadiness] = useState<TikTokReadiness>(NOT_READY);
  const [tiktokSettings, setTiktokSettings] = useState<unknown>(null);
  const [tiktokSaving, setTiktokSaving] = useState(false);
  const {
    destinations,
    pending: destinationsPending,
    init: initDestinations,
    setDestinations,
    flush: flushDestinations,
    reset: resetDestinations,
  } = useExpressDestinations();
  // The draft whose destinations started; until then the page reads as busy.
  const [destinationsFor, setDestinationsFor] = useState<number | null>(null);
  const destinationsRef = useRef(destinations);
  const blockerRef = useRef<ExpressBlocker | null>('needClient');
  const submittingRef = useRef(false);
  const draftRef = useRef<DraftState | null>(null);
  const mediaCountRef = useRef(0);
  const captionRef = useRef('');

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    mediaCountRef.current = mediaList.length;
  }, [mediaList]);
  useEffect(() => {
    captionRef.current = caption;
  }, [caption]);

  const { data: clientes = [] } = useQuery({
    queryKey: ['clientes'],
    queryFn: getClientes,
  });

  const { data: igAccount, status: igStatus } = useQuery<IgAccount | null>({
    queryKey: ['ig-account-express', selectedClientId],
    queryFn: async () => {
      if (!selectedClientId) return null;
      const { data, error } = await supabase
        .from('instagram_accounts')
        .select(
          'id, username, profile_picture_url, authorization_status, token_expires_at, permissions',
        )
        .eq('client_id', selectedClientId)
        .maybeSingle();
      // A failed read is not "no account": it must never feed a destination write.
      if (error) throw error;
      return data;
    },
    enabled: !!selectedClientId,
  });

  const { data: clientsWithIg = [] } = useQuery({
    queryKey: ['clients-with-ig'],
    queryFn: async () => {
      const { data } = await supabase.from('instagram_accounts').select('client_id');
      return (data ?? []).map((r: { client_id: number }) => r.client_id);
    },
  });

  // Fail closed until entitlements RESOLVE: a post sent to a workspace whose
  // hub portal is disabled becomes invisible to the client (resolveHubToken
  // rejects the entitlement), so "loading/error" must not read as "allowed".
  // isUnlimited is only true after a successful load of an unlimited plan.
  const { features, isUnlimited, isLoading: limitsLoading } = useWorkspaceLimits();
  const approvalAllowed = isUnlimited || features?.feature_hub_portal === true;
  // Fail closed, as PostEditorBody does: no TikTok until the flag reads true.
  const tiktokFeature = features?.feature_tiktok === true;

  const { data: ttAccount, status: ttStatus } = useQuery<TtAccount | null>({
    queryKey: ['tt-account-express', selectedClientId],
    queryFn: async () => {
      if (!selectedClientId) return null;
      const { data, error } = await supabase
        .from('tiktok_accounts')
        .select('id, username, display_name, avatar_url, authorization_status')
        .eq('client_id', selectedClientId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!selectedClientId && tiktokFeature,
  });

  const { data: clientsWithTt = [] } = useQuery({
    queryKey: ['clients-with-tt'],
    queryFn: async () => {
      const { data } = await supabase
        .from('tiktok_accounts')
        .select('client_id')
        .eq('authorization_status', 'active');
      return (data ?? []).map((r: { client_id: number }) => r.client_id);
    },
    enabled: tiktokFeature,
  });

  const available = availableExpressDestinations({
    hasInstagram: !!igAccount,
    hasActiveTikTok: ttAccount?.authorization_status === 'active',
    tiktokFeature,
  });
  const hasIg = destinations.includes('instagram');
  const destinationsStarting = !!draft && destinationsFor !== draft.postId;
  const hasTt = destinations.includes('tiktok');
  // Only successful reads count; an errored one waits for a refetch. A disabled query
  // never leaves pending, so without the feature there is nothing to wait for.
  const igRead = igStatus === 'success';
  const accountsSettled = !limitsLoading && igRead && (!tiktokFeature || ttStatus === 'success');
  const storyDisabledReason =
    selectedClientId && igRead && !igAccount ? t('format.storiesInstagramOnly') : null;

  useEffect(() => {
    if (!approvalAllowed && mode === 'approval') setMode('now');
  }, [approvalAllowed, mode]);

  const { data: hubToken, isLoading: hubTokenLoading } = useQuery({
    queryKey: ['hub-token-express', selectedClientId],
    queryFn: () => getHubToken(selectedClientId!),
    enabled: !!selectedClientId && mode === 'approval' && approvalAllowed,
  });
  const hubTokenUsable =
    !!hubToken && hubToken.is_active && new Date(hubToken.expires_at).getTime() > Date.now();

  const eligibleClients = clientes
    .filter(
      (c) => clientsWithIg.includes(c.id!) || (tiktokFeature && clientsWithTt.includes(c.id!)),
    )
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const igAccountStatus = igAccount
    ? {
        revoked: igAccount.authorization_status === 'revoked',
        expired:
          igAccount.authorization_status === 'expired' ||
          (igAccount.token_expires_at ? new Date(igAccount.token_expires_at) < new Date() : false),
        canPublish:
          Array.isArray(igAccount.permissions) &&
          igAccount.permissions.includes('instagram_business_content_publish'),
      }
    : null;

  const accountBlocked = igAccountStatus?.revoked || igAccountStatus?.expired;
  const missingPublishPermission = igAccountStatus ? !igAccountStatus.canPublish : false;
  const accountWarning = accountBlocked || missingPublishPermission;

  let warningMessage: string | null = null;
  if (igAccountStatus?.revoked) {
    warningMessage = t('warnings.revoked');
  } else if (igAccountStatus?.expired) {
    warningMessage = t('warnings.expired');
  } else if (missingPublishPermission) {
    warningMessage = t('warnings.missingPermission');
  }

  const detectedType = detectPostType(mediaList);
  // Stories override media-shape detection; the rest of the page keys off effectiveType.
  const effectiveType: 'feed' | 'reels' | 'carrossel' | 'stories' | null = isStory
    ? 'stories'
    : detectedType;
  const blocker = expressBlocker({
    hasDraft: !!draft,
    destinations,
    mediaCount: mediaList.length,
    isStory,
    caption,
    igAccountWarning: !!accountWarning,
    tiktokReady: tiktokReadiness.complete,
    mode,
    hubTokenUsable,
    loading: loading || destinationsPending || tiktokSaving || destinationsStarting,
  });
  const canPublish = blocker === null;
  // The send handlers re-read these after awaiting the destination writes.
  useEffect(() => {
    destinationsRef.current = destinations;
    blockerRef.current = blocker;
  }, [destinations, blocker]);
  const networks = expressNetworksLabel(destinations);
  const tiktokBranded = declarationBrandedFlag(tiktokSettings);

  // Step completion is derived affordance only; steps never block interaction.
  const step2Done = !!draft;
  const step3Done = mediaList.length > 0;
  const step4Done = isStory || !!caption.trim();
  const currentStep = !step2Done ? 2 : !step3Done ? 3 : !step4Done ? 4 : 5;
  const stepState = (n: 2 | 3 | 4): 'done' | 'active' | 'todo' => {
    const done = n === 2 ? step2Done : n === 3 ? step3Done : step4Done;
    if (done) return 'done';
    return currentStep === n ? 'active' : 'todo';
  };

  async function createDraft(clientId: number, clientName: string) {
    setCreatingDraft(true);
    try {
      const now = new Date();
      const dateStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

      const post = await createAvulsoPost({
        cliente_id: clientId,
        titulo: `Post Express - ${clientName} - ${dateStr}`,
        tipo: 'feed',
        is_express: true,
      });

      setDraft({ postId: post.id!, contaId: post.conta_id! });
    } catch (err: unknown) {
      toast.error(
        t('toast.draftError', { error: err instanceof Error ? err.message : String(err) }),
      );
    } finally {
      setCreatingDraft(false);
    }
  }

  async function deleteDraft(postId: number) {
    try {
      await removeWorkflowPost(postId);
    } catch {
      /* fire-and-forget */
    }
  }

  function resetTikTok() {
    setTiktokReadiness(NOT_READY);
    setTiktokSettings(null);
    setTiktokSaving(false);
  }

  async function handleClientChange(clientId: number | null) {
    const old = draft;
    // Clear the draft before the await, so nothing starts destinations on a post being deleted.
    setDraft(null);
    resetDestinations();
    resetTikTok();
    if (old) await deleteDraft(old.postId);
    setCaption('');
    setMediaList([]);
    setSelectedClientId(clientId);

    if (clientId) {
      const client = clientes.find((c) => c.id === clientId);
      if (client) await createDraft(clientId, client.nome);
    }
  }

  useEffect(() => {
    return () => {
      const d = draftRef.current;
      if (d && mediaCountRef.current === 0 && !captionRef.current.trim()) {
        removeWorkflowPost(d.postId).catch(() => {});
      }
    };
  }, []);

  // Destinations start once per draft, after both account reads for its client settled.
  useEffect(() => {
    if (!draft || !accountsSettled || destinationsFor === draft.postId) return;
    const initial = defaultExpressDestinations(available);
    // Nothing to choose: never write (the hook would drop the seeded Instagram row). Not
    // marked as started, so a later successful refetch still starts it.
    if (initial.length === 0) return;
    setDestinationsFor(draft.postId);
    void initDestinations(draft, initial);
  }, [draft, accountsSettled, available, destinationsFor, initDestinations]);

  // TikTok state lives only while TikTok is chosen: a re-added section starts clean.
  useEffect(() => {
    if (hasTt) return;
    setTiktokReadiness(NOT_READY);
    setTiktokSettings(null);
    setTiktokSaving(false);
  }, [hasTt]);

  // Stories are Instagram only: a client without Instagram can't stay on Stories.
  useEffect(() => {
    if (storyDisabledReason && isStory) setIsStory(false);
  }, [storyDisabledReason, isStory]);

  function handleStoryChange(story: boolean) {
    if (story && storyDisabledReason) return;
    // The chips keep a chosen TikTok chip disabled under Stories; only the page removes it.
    if (story && destinations.includes('tiktok')) {
      void setDestinations(destinationsForFormat(destinations, true));
    }
    setIsStory(story);
  }

  function resetPage() {
    resetDestinations();
    resetTikTok();
    setProgressRows([]);
    setPublishResult(null);
    setDraft(null);
    setSelectedClientId(null);
    setCaption('');
    setMediaList([]);
    setIsStory(false);
  }

  const handlePublishNow = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await publishNow();
    } finally {
      submittingRef.current = false;
    }
  };

  const publishNow = async () => {
    await flushDestinations();
    if (blockerRef.current !== null || !draft || !effectiveType) return;
    const chosen = destinationsRef.current;
    const label = expressNetworksLabel(chosen);
    const withTikTok = chosen.includes('tiktok');
    const viewDeliveries = {
      label: t('toast.viewDeliveries'),
      onClick: () => navigate('/entregas'),
    };

    setPublishResult(null);
    setProgressRows(chosen.map((d) => ({ destination: d, progress: 'waiting' })));
    setPublishing(true);
    setLoading(true);
    const onProgress = (d: (typeof chosen)[number], progress: DestinationProgress) =>
      setProgressRows((rows) =>
        rows.map((r) => (r.destination === d ? { destination: d, progress } : r)),
      );

    try {
      const result = await publishExpressNow(
        { postId: draft.postId, destinations: chosen, caption, tipo: effectiveType, onProgress },
        publishDeps,
      );
      switch (result.kind) {
        case 'done': {
          // Keep `publishing` on through the pause so the dialog can't be closed early.
          await new Promise((r) => setTimeout(r, 600));
          setConfirmOpen(false);
          if (chosen.includes('instagram') && result.instagramStatus !== 'postado') {
            toast.info(t('toast.processing'), { action: viewDeliveries });
          } else {
            toast.success(t('toast.published', { networks: label }), {
              description: withTikTok ? t('toast.tiktokDelay') : undefined,
              action: { label: t('toast.viewPost'), onClick: () => navigate('/entregas') },
            });
          }
          resetPage();
          break;
        }
        case 'refused':
          setConfirmOpen(false);
          toast.error(result.error);
          break;
        case 'instagramFailed':
          setPublishResult(result);
          toast.error(t('toast.instagramFailed', { error: result.error }), {
            description: withTikTok ? t('toast.tiktokNotSent') : undefined,
            action: viewDeliveries,
          });
          break;
        case 'tiktokQueued':
          setPublishResult(result);
          toast.info(t('toast.tiktokQueued'), { action: viewDeliveries });
          break;
      }
    } finally {
      setLoading(false);
      setPublishing(false);
    }
  };

  // Partial outcomes: the post already left, so closing starts over.
  const handleCloseResult = () => {
    setConfirmOpen(false);
    resetPage();
  };

  // Approval mode: the post goes to the client's Hub instead of publishing.
  // It has no workflow to update; the post's own status is the only signal
  // the approval notification's deep link and the manual-publish path need.
  const handleSendForApproval = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await sendForApproval();
    } finally {
      submittingRef.current = false;
    }
  };

  const sendForApproval = async () => {
    await flushDestinations();
    if (blockerRef.current !== null || !draft || !effectiveType || !selectedClientId) return;

    setLoading(true);
    try {
      // The gating query may be stale: a link deactivated or expired after the
      // page loaded would strand the post in enviado_cliente where the client
      // can't see it. Re-check at submit time and refuse to send.
      const freshToken = await getHubToken(selectedClientId);
      const freshUsable =
        !!freshToken &&
        freshToken.is_active &&
        new Date(freshToken.expires_at).getTime() > Date.now();
      if (!freshUsable) {
        setConfirmOpen(false);
        toast.error(t('approval.noHubLink'));
        queryClient.invalidateQueries({ queryKey: ['hub-token-express', selectedClientId] });
        return;
      }

      await updateWorkflowPost(draft.postId, {
        status: 'enviado_cliente',
        ig_caption: isStory ? '' : caption.trim(),
        tipo: effectiveType,
      });

      setConfirmOpen(false);
      toast.success(t('approval.toastSent'), {
        action: { label: t('toast.viewDeliveries'), onClick: () => navigate('/entregas') },
      });
      resetPage();
    } catch (err: unknown) {
      setConfirmOpen(false);
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleMediaChange = useCallback((media: PostMedia[]) => {
    setMediaList(media);
  }, []);

  const stepLabel = (n: number, name: string) => (
    <label
      className="block text-xs font-semibold uppercase tracking-wider mb-3"
      style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}
    >
      {t('steps.step', { n })} · {name}
    </label>
  );

  const isCarousel = detectedType === 'carrossel' || mediaList.length > 1;
  const mediaMaxFiles =
    !isStory && isCarousel && hasTt
      ? tiktokCarouselMax(expressPlatform(destinations))
      : isStory || isCarousel
        ? undefined
        : 1;

  const formatButtons = ([false, true] as const).map((story) => ({
    story,
    label: story ? t('format.stories') : t('format.post'),
    disabled: loading || (story && !!storyDisabledReason),
    title: story ? (storyDisabledReason ?? undefined) : undefined,
  }));

  const destinationChips = (variant: 'vidro' | 'classic') =>
    available.length > 1 ? (
      <ExpressDestinationChips
        available={available}
        selected={destinations}
        isStory={isStory}
        disabled={loading || !draft}
        variant={variant}
        onChange={(next) => void setDestinations(next)}
      />
    ) : null;

  const tiktokSection = (layout: 'default' | 'phone') =>
    draft && selectedClientId && hasTt ? (
      <ExpressTikTokSection
        key={draft.postId}
        clientId={selectedClientId}
        postId={draft.postId}
        tipo={effectiveType ?? 'feed'}
        platform={expressPlatform(destinations) === 'both' ? 'both' : 'tiktok'}
        caption={caption}
        media={mediaList}
        layout={layout}
        onReadinessChange={setTiktokReadiness}
        onSettingsChange={setTiktokSettings}
        onSavingChange={setTiktokSaving}
      />
    ) : null;

  const tiktokSectionDefault = tiktokSection('default');
  const declaration = hasTt ? <TikTokPostingDeclaration brandedContent={tiktokBranded} /> : null;
  const ttName = ttAccount ? (ttAccount.display_name ?? ttAccount.username) : null;
  const showTtHeader = available.includes('tiktok') && !!ttName;

  const submitLabel =
    mode === 'approval'
      ? t('approval.button')
      : t(isStory ? 'publish.buttonStories' : 'publish.button');

  // Under the Vidro shell the submit button is the toolbar's primary action; the classic body keeps its own.
  const inToolbar = usePageToolbar({
    title: t('title'),
    subtitle: t('subtitle'),
    primary: (
      <Button
        data-testid="express-submit"
        onClick={() => setConfirmOpen(true)}
        disabled={!canPublish}
      >
        <Send className="h-4 w-4" /> {submitLabel}
      </Button>
    ),
  });

  const typeChip = effectiveType
    ? (() => {
        const typeInfo = getTypeLabel(effectiveType, t);
        const Icon = typeInfo.icon;
        const label =
          isStory && mediaList.length > 1
            ? `${typeInfo.label} · ${t('story.segments', { count: mediaList.length })}`
            : typeInfo.label;
        return (
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold"
            style={{ color: typeInfo.color, background: typeInfo.bg }}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </span>
        );
      })()
    : null;

  const accountWarningNotice = warningMessage && selectedClientId && (
    <div
      className="flex items-center gap-2 rounded-lg px-4 py-3 text-xs mt-3"
      style={{ color: '#f55a42', background: 'rgba(245, 90, 66, 0.08)' }}
    >
      <AlertCircle className="h-4 w-4 flex-shrink-0" />
      <span>{warningMessage}</span>
      <a
        href={`/clientes/${selectedClientId}/redes-sociais`}
        className="ml-auto underline font-medium whitespace-nowrap"
        style={{ color: '#f55a42' }}
      >
        {t('warnings.reconnect')} →
      </a>
    </div>
  );

  const approvalNotice = mode === 'approval' && selectedClientId && !hubTokenLoading && (
    <div className="mt-3">
      {hubTokenUsable ? (
        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Link2 className="h-4 w-4 flex-shrink-0" style={{ color: '#3ecf8e' }} />
          <span>{t('approval.hubLinkActive')}</span>
        </div>
      ) : (
        <div
          className="flex items-center gap-2 rounded-lg px-4 py-3 text-xs"
          style={{ color: '#f55a42', background: 'rgba(245, 90, 66, 0.08)' }}
        >
          <AlertCircle className="h-4 w-4 flex-shrink-0" />
          <span>{t('approval.noHubLink')}</span>
          <a
            href={`/clientes/${selectedClientId}`}
            className="ml-auto underline font-medium whitespace-nowrap"
            style={{ color: '#f55a42' }}
          >
            {t('approval.noHubLinkAction')} →
          </a>
        </div>
      )}
    </div>
  );

  const prerequisiteNotice = eligibleClients.length === 0 && (
    <div className="mb-4">
      <PrerequisiteAlert
        title={t('empty.noneConfiguredTitle')}
        description={t('empty.noneConfiguredDescription')}
        actionLabel={t('empty.goToClients')}
        actionHref="/clientes"
      />
    </div>
  );

  const confirmDialog = (
    <ExpressConfirmDialog
      open={confirmOpen}
      mode={mode}
      publishing={publishing}
      loading={loading}
      canSubmit={canPublish}
      destinations={destinations}
      progressRows={progressRows}
      publishResult={publishResult}
      tiktokBranded={tiktokBranded}
      onOpenChange={setConfirmOpen}
      onPublishNow={handlePublishNow}
      onSendForApproval={handleSendForApproval}
      onCloseResult={handleCloseResult}
    />
  );

  if (isPhone) {
    const typeInfo = effectiveType ? getTypeLabel(effectiveType, t) : null;
    return (
      <ExpressPostPhone
        isStory={isStory}
        onStoryChange={handleStoryChange}
        storyDisabledReason={storyDisabledReason}
        loading={loading}
        creatingDraft={creatingDraft}
        clients={eligibleClients.map((c) => ({ id: c.id!, nome: c.nome }))}
        selectedClientId={selectedClientId}
        onClientChange={handleClientChange}
        igAccount={igAccount ?? null}
        ttAccount={
          ttAccount && available.includes('tiktok')
            ? { name: ttName, avatar: ttAccount.avatar_url }
            : null
        }
        available={available}
        destinations={destinations}
        onDestinationsChange={(next) => void setDestinations(next)}
        tiktokSection={tiktokSection('phone')}
        tiktokBranded={tiktokBranded}
        warningMessage={warningMessage}
        postId={draft?.postId ?? null}
        mediaList={mediaList}
        maxFiles={mediaMaxFiles}
        onMediaChange={handleMediaChange}
        typeChip={
          typeInfo
            ? {
                label:
                  isStory && mediaList.length > 1
                    ? `${typeInfo.label} · ${t('story.segments', { count: mediaList.length })}`
                    : typeInfo.label,
                color: typeInfo.color,
                bg: typeInfo.bg,
                icon: typeInfo.icon,
              }
            : null
        }
        caption={caption}
        onCaptionChange={setCaption}
        maxCaption={MAX_CAPTION}
        approvalAllowed={approvalAllowed}
        mode={mode}
        onModeChange={setMode}
        hubTokenLoading={hubTokenLoading}
        hubTokenUsable={hubTokenUsable}
        canPublish={canPublish}
        confirmOpen={confirmOpen}
        onConfirmOpenChange={(o) => {
          if (publishing) return;
          if (!o && publishResult) handleCloseResult();
          else setConfirmOpen(o);
        }}
        publishing={publishing}
        progressRows={progressRows}
        publishResult={publishResult}
        onCloseResult={handleCloseResult}
        onPublishNow={handlePublishNow}
        onSendForApproval={handleSendForApproval}
      />
    );
  }

  if (inToolbar) {
    // TikTok has no preview frame (spec non-goal): only the readiness line stays.
    const showPreview = !draft || hasIg;
    const readiness = destinationsStarting
      ? t('empty.preparingDraft')
      : blocker === null
        ? t(mode === 'approval' ? 'readiness.readyApproval' : 'readiness.ready')
        : expressBlockerText(blocker, t, tiktokReadiness.reason);
    return (
      <div className="animate-up express-vidro">
        {prerequisiteNotice}
        <div className="express-vidro__grid">
          <div className="express-vidro__form">
            <section className="express-vidro__section" aria-labelledby="express-format">
              <div className="express-vidro__head">
                <h2 id="express-format">{t('format.label')}</h2>
              </div>
              <div data-slot="toggle-group" role="group" aria-labelledby="express-format">
                {formatButtons.map(({ story, label, disabled, title }) => (
                  <button
                    key={String(story)}
                    type="button"
                    aria-pressed={isStory === story}
                    data-slot="toggle-group-item"
                    data-state={isStory === story ? 'on' : 'off'}
                    onClick={() => handleStoryChange(story)}
                    disabled={disabled}
                    title={title}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            {available.length > 1 && (
              <section className="express-vidro__section" aria-labelledby="express-destinations">
                <div className="express-vidro__head">
                  <h2 id="express-destinations">{t('destinations.label')}</h2>
                </div>
                {destinationChips('vidro')}
              </section>
            )}

            <section className="express-vidro__section" aria-labelledby="express-client">
              <div className="express-vidro__head">
                <h2 id="express-client">{t('labels.client')}</h2>
                {(igAccount || showTtHeader) && (
                  <span className="express-vidro__hint">
                    {[igAccount && `@${igAccount.username ?? 'conta'}`, showTtHeader && ttName]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
              <select
                aria-labelledby="express-client"
                className="express-vidro__select"
                value={selectedClientId ?? ''}
                onChange={(e) =>
                  handleClientChange(e.target.value ? parseInt(e.target.value, 10) : null)
                }
                disabled={loading || creatingDraft}
              >
                <option value="">{t('select.client')}</option>
                {eligibleClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
              {eligibleClients.length === 0 && (
                <EmptyStateGuide
                  icon="📸"
                  title={t('empty.noClientsWithIg')}
                  description={t('empty.connectDescription')}
                  actionLabel={t('empty.connectAccount')}
                  actionHref="/clientes"
                />
              )}
              {accountWarningNotice}
            </section>

            <section className="express-vidro__section" aria-labelledby="express-media">
              <div className="express-vidro__head">
                <h2 id="express-media">{t('labels.media')}</h2>
                {typeChip}
              </div>
              {draft ? (
                <PostMediaGallery
                  postId={draft.postId}
                  forStories={isStory}
                  maxFiles={mediaMaxFiles}
                  onChange={handleMediaChange}
                />
              ) : (
                <p className="express-vidro__note">
                  {creatingDraft ? t('empty.preparingDraft') : t('steps.needClient')}
                </p>
              )}
            </section>

            <section className="express-vidro__section" aria-labelledby="express-caption">
              <div className="express-vidro__head">
                <h2 id="express-caption">{t('labels.caption')}</h2>
                {!isStory && (
                  <span className="express-vidro__hint tabular-nums">
                    {caption.length} / {MAX_CAPTION}
                  </span>
                )}
              </div>
              {isStory ? (
                <p className="express-vidro__note">{t('story.captionHidden')}</p>
              ) : (
                <textarea
                  aria-labelledby="express-caption"
                  className="express-vidro__textarea"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value.slice(0, MAX_CAPTION))}
                  placeholder={t('captionPlaceholder')}
                  disabled={!draft || loading}
                  rows={6}
                />
              )}
            </section>

            {tiktokSectionDefault && (
              <section className="express-vidro__section" aria-label={t('labels.tiktok')}>
                {tiktokSectionDefault}
              </section>
            )}

            <section className="express-vidro__section" aria-labelledby="express-send">
              <div className="express-vidro__head">
                <h2 id="express-send">{t('steps.send')}</h2>
              </div>
              {approvalAllowed && (
                <div data-slot="toggle-group" role="group" aria-labelledby="express-send">
                  {(['now', 'approval'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      data-slot="toggle-group-item"
                      data-state={mode === m ? 'on' : 'off'}
                      onClick={() => setMode(m)}
                      disabled={loading}
                    >
                      {m === 'now' ? t('mode.publishNow') : t('mode.approval')}
                    </button>
                  ))}
                </div>
              )}
              {approvalNotice}
              {(mode === 'approval' || destinations.length > 0) && (
                <p className="express-vidro__note">
                  {mode === 'approval' ? t('approval.note') : t('publish.note', { networks })}
                </p>
              )}
              {declaration}
            </section>
          </div>

          <aside
            className="express-vidro__preview"
            aria-labelledby={showPreview ? 'express-preview' : undefined}
          >
            {showPreview && (
              <div id="express-preview" className="express-vidro__preview-label">
                {t('labels.preview')}
              </div>
            )}
            {draft && igAccount && hasIg ? (
              <ExpressPreview
                igAccount={igAccount}
                isStory={isStory}
                mediaList={mediaList}
                caption={caption}
                emptyLabel={t('empty.mediaPlaceholder')}
                fill
              />
            ) : showPreview ? (
              <div className="express-vidro__preview-empty">{t('empty.mediaPlaceholder')}</div>
            ) : null}
            {readiness && (
              <p className="express-vidro__readiness" data-ready={canPublish ? 'true' : 'false'}>
                {canPublish ? (
                  <Check className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden />
                )}
                {readiness}
              </p>
            )}
          </aside>
        </div>
        {confirmDialog}
      </div>
    );
  }

  return (
    // Under Vidro the panel already pads the content.
    <div
      className="animate-up"
      style={inToolbar ? undefined : { padding: 'clamp(1.25rem, 3vw, 2.5rem)' }}
    >
      <div style={{ maxWidth: '720px', margin: '0 auto' }}>
        {/* Header */}
        {!inToolbar && (
          <div style={{ marginBottom: '1.5rem' }}>
            <h1
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: 'clamp(2rem, 4vw, 3.2rem)',
                fontWeight: 900,
              }}
            >
              {t('title')}
            </h1>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
              {t('subtitle')}
            </p>
          </div>
        )}

        {prerequisiteNotice}

        {/* Vertical stepper: all steps on one page, top to bottom */}
        <div
          style={{ display: 'grid', gridTemplateColumns: '32px minmax(0, 1fr)', columnGap: '14px' }}
        >
          {/* Step 1: Formato */}
          <StepIndicator state="done" number={1} />
          <div style={STEP_CARD_STYLE}>
            {stepLabel(1, t('format.label'))}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-lg"
              style={{ background: 'var(--surface-darker)', maxWidth: '360px' }}
            >
              {formatButtons.map(({ story, label, disabled, title }) => {
                const active = isStory === story;
                return (
                  <button
                    key={String(story)}
                    type="button"
                    onClick={() => handleStoryChange(story)}
                    disabled={disabled}
                    title={title}
                    className="py-2 text-sm font-semibold rounded-md transition-colors disabled:opacity-45"
                    style={
                      active
                        ? { background: 'var(--cta-bg)', color: 'var(--cta-fg)' }
                        : { background: 'transparent', color: 'var(--text-muted)' }
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {available.length > 1 && (
              <div className="mt-4">
                <span
                  className="block text-xs font-semibold uppercase tracking-wider mb-2"
                  style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}
                >
                  {t('destinations.label')}
                </span>
                {destinationChips('classic')}
              </div>
            )}
          </div>

          {/* Step 2: Cliente */}
          <StepIndicator state={stepState(2)} number={2} />
          <div style={STEP_CARD_STYLE}>
            {stepLabel(2, t('labels.client'))}
            <select
              value={selectedClientId ?? ''}
              onChange={(e) =>
                handleClientChange(e.target.value ? parseInt(e.target.value, 10) : null)
              }
              disabled={loading || creatingDraft}
              className="w-full pl-3 pr-10 py-2 text-sm border"
              style={{
                fontFamily: 'var(--font-main)',
                maxWidth: '360px',
                background: 'var(--surface-main)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-main)',
                borderRadius: '4px',
                appearance: 'none',
                WebkitAppearance: 'none',
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 0.75rem center',
              }}
            >
              <option value="">{t('select.client')}</option>
              {eligibleClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
            {eligibleClients.length === 0 && (
              <div className="mt-2">
                <EmptyStateGuide
                  icon="📸"
                  title={t('empty.noClientsWithIg')}
                  description={t('empty.connectDescription')}
                  actionLabel={t('empty.connectAccount')}
                  actionHref="/clientes"
                />
              </div>
            )}
            {igAccount && (
              <div className="flex items-center gap-2 mt-2">
                {igAccount.profile_picture_url && (
                  <img
                    src={igAccount.profile_picture_url}
                    alt=""
                    className="w-5 h-5 rounded-full"
                    style={{ border: '1.5px solid #E1306C' }}
                  />
                )}
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  @{igAccount.username ?? 'conta'}
                </span>
              </div>
            )}
            {showTtHeader && (
              <div className="flex items-center gap-2 mt-2">
                {ttAccount?.avatar_url && (
                  <img src={ttAccount.avatar_url} alt="" className="w-5 h-5 rounded-full" />
                )}
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {ttName}
                </span>
              </div>
            )}
            {accountWarningNotice}
          </div>

          {/* Step 3: Mídia */}
          <StepIndicator state={stepState(3)} number={3} />
          <div style={STEP_CARD_STYLE}>
            {stepLabel(3, t('labels.media'))}
            {draft ? (
              <>
                <PostMediaGallery
                  postId={draft.postId}
                  forStories={isStory}
                  maxFiles={mediaMaxFiles}
                  onChange={handleMediaChange}
                />
                {typeChip && <div className="mt-3">{typeChip}</div>}
              </>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {creatingDraft ? t('empty.preparingDraft') : t('steps.needClient')}
              </p>
            )}
          </div>

          {/* Step 4: Legenda */}
          <StepIndicator state={stepState(4)} number={4} />
          <div style={STEP_CARD_STYLE}>
            {stepLabel(4, t('labels.caption'))}
            {isStory ? (
              <div
                className="flex items-center gap-2 rounded-lg px-4 py-3 text-xs"
                style={{
                  color: 'var(--text-muted)',
                  background: 'var(--surface-hover)',
                  border: '1px dashed var(--border-color)',
                }}
              >
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <span>{t('story.captionHidden')}</span>
              </div>
            ) : (
              <>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value.slice(0, MAX_CAPTION))}
                  placeholder={t('captionPlaceholder')}
                  disabled={!draft || loading}
                  rows={6}
                  className="w-full rounded px-3 py-2.5 text-sm resize-none border"
                  style={{
                    fontFamily: 'var(--font-main)',
                    background: 'var(--surface-main)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-main)',
                  }}
                />
                <div className="flex justify-end mt-1">
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {caption.length} / {MAX_CAPTION}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* TikTok settings, only with TikTok chosen */}
          {tiktokSectionDefault && (
            <>
              <StepIndicator state={tiktokReadiness.complete ? 'done' : 'todo'} number={5} />
              <div style={STEP_CARD_STYLE}>
                {stepLabel(5, t('labels.tiktok'))}
                {tiktokSectionDefault}
              </div>
            </>
          )}

          {/* Step 5 (6 with TikTok): Envio */}
          <StepIndicator
            state={currentStep === 5 ? 'active' : 'todo'}
            number={hasTt ? 6 : 5}
            isLast
          />
          <div style={{ ...STEP_CARD_STYLE, marginBottom: 0 }}>
            {stepLabel(hasTt ? 6 : 5, t('steps.send'))}

            {approvalAllowed && (
              <div
                className="grid grid-cols-2 gap-1 p-1 rounded-lg"
                style={{ background: 'var(--surface-darker)', maxWidth: '360px' }}
              >
                {(['now', 'approval'] as const).map((m) => {
                  const active = mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      disabled={loading}
                      className="py-2 text-sm font-semibold rounded-md transition-colors"
                      style={
                        active
                          ? { background: 'var(--cta-bg)', color: 'var(--cta-fg)' }
                          : { background: 'transparent', color: 'var(--text-muted)' }
                      }
                    >
                      {m === 'now' ? t('mode.publishNow') : t('mode.approval')}
                    </button>
                  );
                })}
              </div>
            )}

            {approvalNotice}

            {/* Compact Instagram preview */}
            {draft && igAccount && hasIg && (
              <div className="mt-4">
                <label
                  className="block text-xs font-semibold uppercase tracking-wider mb-2"
                  style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}
                >
                  {t('labels.preview')}
                </label>
                <ExpressPreview
                  igAccount={igAccount}
                  isStory={isStory}
                  mediaList={mediaList}
                  caption={caption}
                  emptyLabel={t('empty.mediaPlaceholder')}
                />
              </div>
            )}

            <Button
              data-testid="express-submit"
              onClick={() => setConfirmOpen(true)}
              disabled={!canPublish}
              className="w-full text-sm font-bold py-3 mt-4"
              style={{ borderRadius: '8px' }}
            >
              <Send className="h-4 w-4 mr-2" /> {submitLabel}
            </Button>
            {draft && (mode === 'approval' || destinations.length > 0) && (
              <p className="text-center text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                {mode === 'approval' ? t('approval.note') : t('publish.note', { networks })}
              </p>
            )}
            {declaration && <div className="mt-2">{declaration}</div>}
          </div>
        </div>
      </div>

      {/* Confirmation Dialog */}
      {confirmDialog}
    </div>
  );
}

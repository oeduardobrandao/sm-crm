import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, ImagePlus, Info, Plus, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import {
  useConfirmCloseCopy,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PhoneConfirmSheet } from '@/components/mobile/PhoneConfirmSheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useAuth } from '../../context/AuthContext';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { handleEntitlementMutationError } from '../../lib/entitlement-toast';
import {
  getInstagramPosts,
  syncInstagramData,
  type InstagramPostSummary,
} from '../../services/instagram';
import { getPostCovers } from '../../services/postMedia';
import type { PublishedMediaItem } from '../../services/publishedMedia';
import {
  deleteAutomationMedia,
  signAutomationMediaView,
  uploadAutomationMedia,
  validateAutomationMediaFile,
} from '../../services/automationMedia';
import { targetsInstagram } from '../entregas/platformTargets';
import { TIPO_LABELS, postFormat } from '../entregas/postLabels';
import {
  createInstagramAutomation,
  updateInstagramAutomation,
  getClientes,
  sortClientesByNome,
  getClientePosts,
  getInstagramAccountStatuses,
  type ClientePost,
  type DmButton,
  type DmMedia,
  type InstagramAutomationTrigger,
  type InstagramCommentAutomation,
  type IgAccountStatus,
} from '../../store';
import DmPreview from './DmPreview';
import CommentReplyPreview from './CommentReplyPreview';
import LiveMediaPicker from './LiveMediaPicker';
import { ProductionCard, PublishedCard } from './TargetCards';
import { TriggerKindPicker } from './TriggerKindPicker';
import { dmMessageLimit, MAX_BUTTON_TITLE, MAX_DM_BUTTONS, validateDmButtons } from './dmButtons';
import TourOverlay, { type TourOverlayProps } from './tour/TourOverlay';
import { hasSpecificStoryTarget } from './automationTrigger';
import { AutomationFormPhone } from './phone/AutomationFormPhone';
import { useClienteAvatars } from '@/hooks/useClienteAvatars';

/**
 * Stacking for the copy opened from inside the Entregas drawer. The default
 * `z-50` of DialogContent/DialogOverlay leaves the dialog buried under
 * `.drawer-panel` (z-index 9001) and `.drawer-overlay` (9000): it opens, it is
 * focused, and the user sees nothing.
 *
 * 9005 and not the AlertDialog layer's 9010/9011: this dialog renders its own
 * unsaved-changes AlertDialog, which lives at exactly those two values. Sitting
 * at 9011 would put the form above the guard's own overlay. Same value, same
 * reason, as ThumbnailPickerDialog and PostMediaLightbox.
 */
const DRAWER_ELEVATED_Z = 'z-[9005]';

const POSTS_PAGE_SIZE = 10;
/** The production list arrives unpaginated, so it is chunked client-side. */
const PRODUCTION_PAGE_SIZE = 12;
const MAX_KEYWORD_LENGTH = 40;
const MAX_PUBLIC_REPLIES = 5;
/** Limite da Meta pro título de um generic template (cartão com imagem).
 * Com mídia, dm_message É o título -- ver ica_dm_message_len_with_media. */
const MAX_CARD_TITLE = 80;

/** Revoga a preview local (uma `blob:` que NÓS criamos com createObjectURL)
 * e limpa a ref -- idempotente, seguro chamar de novo com a ref já nula.
 * NUNCA recebe a URL assinada de leitura (https://) de uma mídia persistida:
 * essa nunca passa por este ref, então nunca é revogada por engano. */
function revokeLocalPreview(ref: { current: string | null }) {
  if (ref.current) {
    URL.revokeObjectURL(ref.current);
    ref.current = null;
  }
}

// Stable identity for the "no data yet" fallback -- `?? new Map()` would
// otherwise mint a fresh Map every render, defeating the useMemo below that
// depends on it (react-hooks/exhaustive-deps caught this).
const EMPTY_STATUSES: Map<number, IgAccountStatus> = new Map();

/** 'deleted' is not a choice the user makes: it is the seeded state of an
 * automation whose production post was deleted before publishing. No radio is
 * checked, and submitting is blocked until a real target replaces it. */
type TargetMode = 'todos' | 'post' | 'deleted';

/** Which grid the "post específico" panel is showing. */
type TargetSource = 'production' | 'published';

export type SelectedTarget =
  | {
      kind: 'published';
      ig_media_id: string;
      media_permalink: string | null;
      media_caption: string | null;
      /** Preserva o vínculo com o post interno no estado "ligado" (ambos setados). */
      workflow_post_id: number | null;
    }
  | { kind: 'production'; workflow_post_id: number; titulo: string };

/** A production post is a valid target only while it can still publish to
 * Instagram: already-published posts belong to the "Publicados" grid, Stories
 * expire, and TikTok-only posts never get an IG media id. `falha_publicacao`
 * stays eligible because it is still going to publish. */
function isEligibleProductionPost(post: ClientePost): boolean {
  return post.status !== 'postado' && post.tipo !== 'stories' && targetsInstagram(post.platform);
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** The keywords plus whatever is typed in the field and was not confirmed with Enter. */
function withPendingKeyword(keywords: string[], input: string): string[] {
  const trimmed = input.trim().toLowerCase().slice(0, MAX_KEYWORD_LENGTH);
  return !trimmed || keywords.includes(trimmed) ? keywords : [...keywords, trimmed];
}

function emptyState() {
  return {
    name: '',
    clientId: '' as number | '',
    // Switching triggers only changes this field: the target and public replies of a
    // comment stay in the state (hidden, never saved on a story) and come back as typed.
    triggerKind: 'comment' as InstagramAutomationTrigger,
    targetMode: 'todos' as TargetMode,
    targetSource: 'production' as TargetSource,
    selectedPost: null as SelectedTarget | null,
    keywords: [] as string[],
    keywordInput: '',
    dmMessage: '',
    buttons: [] as DmButton[],
    publicReplies: [''] as string[],
    dmMedia: null as DmMedia | null,
    dmMediaPreviewUrl: '' as string,
    dmMediaUploading: false,
    dmSubtitle: '' as string,
  };
}

/** The form's whole state; the phone layout (phone/AutomationFormPhone) renders it too. */
export type AutomationFormState = ReturnType<typeof emptyState>;

/** Maps an automation being edited onto the target half of the form state.
 * Order matters: the tombstone wins over everything, and `ig_media_id` wins over
 * `workflow_post_id` so the "linked" state (both set) shows the live post while
 * keeping the internal link intact. */
function seedTarget(editing: InstagramCommentAutomation): {
  targetMode: TargetMode;
  targetSource: TargetSource;
  selectedPost: SelectedTarget | null;
} {
  if (editing.pending_post_deleted_at != null) {
    return { targetMode: 'deleted', targetSource: 'production', selectedPost: null };
  }
  if (editing.ig_media_id) {
    return {
      targetMode: 'post',
      targetSource: 'published',
      selectedPost: {
        kind: 'published',
        ig_media_id: editing.ig_media_id,
        media_permalink: editing.media_permalink,
        media_caption: editing.media_caption,
        workflow_post_id: editing.workflow_post_id ?? null,
      },
    };
  }
  if (editing.workflow_post_id != null) {
    return {
      targetMode: 'post',
      targetSource: 'production',
      selectedPost: {
        kind: 'production',
        workflow_post_id: editing.workflow_post_id,
        // media_caption holds the titulo snapshot taken when the target was picked.
        titulo: editing.media_caption ?? '',
      },
    };
  }
  return { targetMode: 'todos', targetSource: 'production', selectedPost: null };
}

export default function AutomationFormDialog({
  open,
  onOpenChange,
  editing,
  initialTab,
  initialTarget,
  initialTriggerKind = 'comment',
  storyUi = false,
  elevated,
  onSaved,
  tour,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: InstagramCommentAutomation | null;
  /** Sobrepõe qual aba (produção/publicados) abre ao editar -- nunca qual
   * alvo está selecionado, que continua vindo do seed de `editing`
   * (`seedTarget`). Hoje só a Task 7 usa isto, e só com 'published', pra
   * reabrir uma automação de alvo órfão (`target_unlinked_at`) direto no
   * seletor ao vivo -- ver `retargetMode` abaixo. */
  initialTab?: 'production' | 'published';
  /** Pre-seeds a creation with the post it was opened from (the Entregas
   * editor's entry point). Ignored while `editing`, which carries its own
   * target. */
  initialTarget?: { clientId: number; target: SelectedTarget } | null;
  /** The trigger a creation opens with. Ignored while `editing`, whose trigger is fixed. */
  initialTriggerKind?: InstagramAutomationTrigger;
  /** The workspace's story-trigger flag (`storyUiOn`). Off (the default, and what every
   * caller but the Automações page gets), creating is the comment form, with no trigger
   * picker; editing a saved story still renders and saves it as a story. Read on every
   * render, never seeded: a flag that lands after the form opened leaves what was typed. */
  storyUi?: boolean;
  /** Set by callers that render inside the Entregas drawer, whose panel
   * out-stacks the dialog's default z-50. See DRAWER_ELEVATED_Z. */
  elevated?: boolean;
  onSaved: () => void;
  /** Passo ativo do tour guiado quando ele está num passo interno (2 a 8).
   * A página é dona do estado; o dialog só monta o overlay dentro do
   * DialogContent, onde o focus-trap e o stacking do Radix o enxergam como
   * conteúdo próprio. */
  tour?: Omit<TourOverlayProps, 'onCta'>;
}) {
  const confirmCopy = useConfirmCloseCopy();
  const { t } = useTranslation('automations');
  const { profile } = useAuth();
  const qc = useQueryClient();

  const [form, setForm] = useState(emptyState);
  /** Below 768px the form is a full-screen pushed screen (D28 keeps it out of the
   * dialog-as-sheet conversion). */
  const isPhone = !useIsDesktop(768);
  /** Phone only: the "Fechar sem salvar?" sheet of Back / Cancelar. */
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [postsPage, setPostsPage] = useState(1);
  const [productionPage, setProductionPage] = useState(1);
  const [syncingPosts, setSyncingPosts] = useState(false);
  /** Keys uploaded to R2 DURING this dialog session that the database has
   * never referenced yet. Only these are safe to trash fire-and-forget on
   * remove/replace/cancel -- a persisted key stays attached to the automation
   * until the row itself stops pointing at it (see the media lifecycle note
   * above `submit`). */
  const [sessionUploadedKeys, setSessionUploadedKeys] = useState<string[]>([]);
  /** The blob: URL (if any) that `handleMediaChange` created for the local
   * preview -- the only kind of URL this ref ever holds, so revoking it is
   * always safe (never the https:// signed URL of a persisted media). */
  const localPreviewUrlRef = useRef<string | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const [isMediaDragOver, setIsMediaDragOver] = useState(false);
  /** One-shot: the production page is derived from the seeded target exactly
   * once per dialog opening, and never again -- a refetch must not yank the user
   * off the page they just paged to. */
  const productionPageSeededRef = useRef(false);

  // Read through a ref, never a dependency: callers build `initialTarget` inline,
  // so a fresh object identity every parent render would re-run the seed below
  // and clobber whatever the user had typed.
  const initialTargetRef = useRef(initialTarget);
  initialTargetRef.current = initialTarget;

  // Re-seed the form only when the dialog transitions to open, from
  // `editing` (edit) or a blank slate (create) -- not on every render, or
  // typing would get clobbered by the next parent re-render.
  useEffect(() => {
    if (!open) return;
    const seed = initialTargetRef.current;
    if (editing) {
      const seededTargetState = seedTarget(editing);
      setForm({
        name: editing.name,
        clientId: editing.client_id,
        // Rows cached before the column existed carry no trigger_kind: they are comments.
        triggerKind: editing.trigger_kind === 'story_reply' ? 'story_reply' : 'comment',
        ...seededTargetState,
        // initialTab só decide qual aba abre -- o alvo em si (targetMode,
        // selectedPost) continua vindo inteiro do seed acima.
        targetSource: initialTab ?? seededTargetState.targetSource,
        keywords: editing.keywords,
        keywordInput: '',
        dmMessage: editing.dm_message,
        buttons: editing.dm_buttons ?? [],
        publicReplies:
          (editing.public_replies ?? []).length > 0
            ? [...editing.public_replies]
            : editing.public_reply
              ? [editing.public_reply]
              : [''],
        dmMedia: editing.dm_media ?? null,
        dmMediaPreviewUrl: '',
        dmMediaUploading: false,
        dmSubtitle: editing.dm_subtitle ?? '',
      });
    } else if (seed) {
      setForm({
        ...emptyState(),
        triggerKind: initialTriggerKind,
        clientId: seed.clientId,
        targetMode: 'post',
        targetSource: seed.target.kind === 'production' ? 'production' : 'published',
        selectedPost: seed.target,
      });
    } else {
      setForm({ ...emptyState(), triggerKind: initialTriggerKind });
    }
    setPostsPage(1);
    setProductionPage(1);
    productionPageSeededRef.current = false;
    setSessionUploadedKeys([]);
    // initialTab and initialTriggerKind are plain string props (not objects callers
    // rebuild every render like initialTarget), so they are safe straight in the deps
    // array -- no ref/identity dance needed to avoid re-seeding on unrelated re-renders.
  }, [open, editing, initialTab, initialTriggerKind]);

  // A mídia persistida só guarda a key -- a URL assinada de leitura tem que
  // ser buscada à parte para a prévia (e o thumbnail no campo) terem algo
  // pra mostrar. Falha silenciosa: sem preview, a seção de mídia ainda
  // funciona (mostra só o nome do arquivo), então não vale um toast de erro.
  useEffect(() => {
    if (!open || !editing?.dm_media) return;
    let cancelled = false;
    signAutomationMediaView(editing.dm_media.key)
      .then((url) => {
        if (!cancelled) setForm((f) => ({ ...f, dmMediaPreviewUrl: url }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, editing]);

  // Revoga a preview local ao fechar o dialog (open true -> false) ou ao
  // desmontar -- cobre TODO caminho de fechamento (Cancelar, X, Esc, clique
  // fora, ou um save bem-sucedido que chama onSaved()), não só o handler do
  // botão Cancelar. Cleanup roda ANTES do próximo efeito, então por uma
  // reabertura a ref já está nula.
  useEffect(() => {
    if (!open) return;
    return () => revokeLocalPreview(localPreviewUrlRef);
  }, [open]);

  const { data: clientes = [] } = useQuery({ queryKey: ['clientes'], queryFn: getClientes });
  const { fotosDe } = useClienteAvatars(clientes);
  const clientIds = useMemo(
    () => clientes.filter((c) => c.id != null).map((c) => c.id as number),
    [clientes],
  );
  const { data: accountStatuses } = useQuery({
    queryKey: ['instagram-account-statuses', clientIds],
    queryFn: () => getInstagramAccountStatuses(clientIds),
    enabled: open && clientIds.length > 0,
  });
  const statuses: Map<number, IgAccountStatus> = accountStatuses ?? EMPTY_STATUSES;

  // Only clients with an Instagram connection can be picked -- but if we're
  // editing an automation for a client that has since disconnected, keep it
  // selectable so an existing automation always shows its own client.
  const selectableClientes = useMemo(() => {
    const withIg = clientes.filter((c) => c.id != null && statuses.has(c.id));
    if (editing && !withIg.some((c) => c.id === editing.client_id)) {
      const editingClient = clientes.find((c) => c.id === editing.client_id);
      if (editingClient) withIg.push(editingClient);
    }
    return sortClientesByNome(withIg);
  }, [clientes, statuses, editing]);

  const selectedStatus =
    typeof form.clientId === 'number' ? statuses.get(form.clientId) : undefined;
  const canAutomate = selectedStatus?.canAutomate ?? false;
  const selectedCliente =
    typeof form.clientId === 'number' ? clientes.find((c) => c.id === form.clientId) : undefined;

  // Com mídia, a mensagem vira o título do cartão (limite fixo de 80,
  // independente dos botões); sem mídia, o limite de sempre.
  const dmLimit = form.dmMedia ? MAX_CARD_TITLE : dmMessageLimit(form.buttons);
  // Automação antiga pode ter até 1000 chars; ao adicionar um botão o limite
  // cai para 640 e o contador fica vermelho -- maxLength não corta valor já
  // digitado, então o bloqueio real é o validateDmButtons (ou a checagem de
  // mídia) no submit.
  const dmOverLimit = form.dmMessage.length > dmLimit;

  const updateButton = (index: number, patch: Partial<DmButton>) =>
    setForm((f) => ({
      ...f,
      buttons: f.buttons.map((b, i) => (i === index ? { ...b, ...patch } : b)),
    }));
  const removeButton = (index: number) =>
    setForm((f) => ({ ...f, buttons: f.buttons.filter((_, i) => i !== index) }));

  const updateReply = (index: number, value: string) =>
    setForm((f) => ({
      ...f,
      publicReplies: f.publicReplies.map((r, i) => (i === index ? value : r)),
    }));
  const removeReply = (index: number) =>
    setForm((f) => {
      const next = f.publicReplies.filter((_, i) => i !== index);
      // Never let the state go empty: an empty array would leave the
      // render-time fallback (a visual-only ['']) out of sync with the real
      // state, so typing into it would silently do nothing.
      return { ...f, publicReplies: next.length > 0 ? next : [''] };
    });

  const processMediaFile = async (file: File) => {
    const errorKey = validateAutomationMediaFile(file);
    if (errorKey) {
      toast.error(t(errorKey));
      return;
    }
    // Substitui qualquer preview local anterior (não deveria sobrar uma --
    // a seção de upload só aparece sem dmMedia -- mas revogar aqui também
    // cobre a troca de forma defensiva, sem nunca deixar a URL ainda em tela
    // ser revogada: o replace só acontece ANTES do novo createObjectURL, e o
    // setForm que troca o src pro novo blob roda na mesma tick, antes de
    // qualquer paint com a URL revogada.
    revokeLocalPreview(localPreviewUrlRef);
    const previewUrl = URL.createObjectURL(file);
    localPreviewUrlRef.current = previewUrl;
    setForm((f) => ({ ...f, dmMediaUploading: true, dmMediaPreviewUrl: previewUrl }));
    try {
      const media = await uploadAutomationMedia(file);
      setSessionUploadedKeys((keys) => [...keys, media.key]);
      setForm((f) => ({ ...f, dmMedia: media, dmMediaUploading: false }));
    } catch {
      toast.error(t('form.mediaUploadError'));
      revokeLocalPreview(localPreviewUrlRef);
      setForm((f) => ({ ...f, dmMediaUploading: false, dmMediaPreviewUrl: '' }));
    }
  };

  const handleMediaChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    // Permite escolher o mesmo arquivo de novo depois de remover.
    e.target.value = '';
    if (!file) return;
    void processMediaFile(file);
  };

  const handleMediaDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (form.dmMedia || form.dmMediaUploading) return;
    e.preventDefault();
    setIsMediaDragOver(true);
  };

  const handleMediaDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsMediaDragOver(false);
    }
  };

  const handleMediaDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsMediaDragOver(false);
    if (form.dmMedia || form.dmMediaUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void processMediaFile(file);
  };

  /** Só mexe no estado do form -- nunca apaga na hora um objeto que a
   * automação salva ainda referencia (cancelar o dialog depois deixaria a
   * automação apontando pra um objeto trasheado). A ÚNICA exceção segura é a
   * mídia enviada NESTA sessão e ainda não salva: o banco nunca a referenciou,
   * então trashear fire-and-forget é seguro. */
  const handleRemoveMedia = () => {
    const media = form.dmMedia;
    // A preview local (se houver -- uma persistida usa a URL assinada, que
    // nunca passa por este ref) não serve mais pra nada assim que o campo
    // some da tela.
    revokeLocalPreview(localPreviewUrlRef);
    setForm((f) => ({ ...f, dmMedia: null, dmMediaPreviewUrl: '', dmSubtitle: '' }));
    if (media && sessionUploadedKeys.includes(media.key)) {
      deleteAutomationMedia(media).catch(() => {});
      setSessionUploadedKeys((keys) => keys.filter((k) => k !== media.key));
    }
  };

  /** Fecha o dialog (Cancelar, X, Esc, clique fora) sem salvar. Mesma exceção
   * segura do remove pro objeto no R2: só trashea fire-and-forget uma mídia
   * desta sessão que ainda está anexada e nunca foi salva. A preview local
   * (blob:) some de qualquer forma -- o efeito `[open]` acima já revoga
   * quando `open` vira false, então não duplicamos aqui. */
  const closeDialog = () => {
    setConfirmCloseOpen(false);
    if (form.dmMedia && sessionUploadedKeys.includes(form.dmMedia.key)) {
      deleteAutomationMedia(form.dmMedia).catch(() => {});
    }
    onOpenChange(false);
  };

  const isDirty =
    form.name.trim() !== '' ||
    form.keywords.length > 0 ||
    form.dmMessage.trim() !== '' ||
    form.buttons.length > 0 ||
    form.publicReplies.some((r) => r.trim() !== '') ||
    form.dmMedia !== null;

  /** Phone Back and Cancelar. The full-screen layout has no X, so these are the only
   * exits besides Escape: they ask first when there is something to lose, like the
   * desktop X does (EventoFormDialog's pattern). */
  const requestClose = () => {
    if (isDirty) setConfirmCloseOpen(true);
    else closeDialog();
  };

  /** A creation is a story only while the flag is on; a saved story stays one. */
  const isStory = form.triggerKind === 'story_reply' && (storyUi || editing != null);
  /** The trigger picker, which a comment form without the flag never shows. */
  const showTrigger = storyUi || isStory;
  /** Editing, and still on the client the automation was saved with. */
  const keepsSavedClient = editing != null && form.clientId === editing.client_id;

  /** The post grids belong to the comment trigger: a target left behind by a switch to
   * story must not keep them fetching. */
  const targetingPost = !isStory && form.targetMode === 'post' && typeof form.clientId === 'number';

  /** Distingue o fluxo de re-mirar um alvo órfão (aberto pela ação da
   * listagem, Task 7) do seletor "Publicados" normal: as duas condições
   * precisam bater. Só `initialTab === 'published'` não bastaria -- um dia
   * outro chamador pode querer abrir na aba Publicados de uma automação
   * comum, sem precisar do seletor ao vivo.
   *
   * DELIBERADAMENTE não soma uma condição de "cliente ainda é o do órfão"
   * (ao contrário de `selectPublishedForUnlinkedTarget`, que soma): o
   * `LiveMediaPicker` busca por `form.clientId`, então continua funcionando
   * corretamente para o cliente novo mesmo depois de uma troca -- é só uma
   * fonte de dados diferente (Graph API ao vivo, paginação por cursor) do
   * seletor "Publicados" comum (espelho sincronizado, paginação numerada),
   * sem nenhuma cópia na tela que diga "re-mirando o órfão X". A correção
   * real do bug de save (client mismatch) já está em
   * `selectPublishedForUnlinkedTarget`; gatear isto aqui também deixaria
   * aquele handler inalcançável pela UI assim que o cliente mudasse, o que
   * tornaria seu próprio guard morto (e o teste de mutação da correção
   * deixaria de detectar a regressão). */
  const retargetMode = initialTab === 'published' && editing?.target_unlinked_at != null;

  /** A dialog opened from a post belongs to that post's client: letting the
   * Select move would silently strand the seeded target on another workspace's
   * grid. Editing keeps the Select free, as before. */
  const clientLocked = !editing && initialTarget != null;

  const postsQuery = useQuery({
    queryKey: ['instagram-posts-for-automation', form.clientId, postsPage],
    queryFn: () => getInstagramPosts(form.clientId as number, postsPage),
    // retargetMode renders LiveMediaPicker instead of this grid -- fetching
    // the synced-feed page here would be a request whose result never
    // reaches the screen.
    enabled: open && targetingPost && form.targetSource === 'published' && !retargetMode,
  });
  const hasMorePosts = postsPage * POSTS_PAGE_SIZE < (postsQuery.data?.total ?? 0);

  /* The synced feed (instagram_posts) is filled by an hourly cron that only
   * revisits an account once its last sync is 6h+ stale, so a post made
   * directly in Instagram can take hours to appear here. This button calls
   * the same on-demand /sync/:clientId path already used elsewhere in the
   * app (RedesSociaisTab, AnalyticsContaPage) to pull that one client's
   * media immediately and upsert it into instagram_posts, then refetches
   * this grid -- unlike LiveMediaPicker's live Graph read, the result is
   * persisted, so it's still there next time this dialog opens. */
  const handleRefreshPosts = async () => {
    if (typeof form.clientId !== 'number') return;
    setSyncingPosts(true);
    try {
      await syncInstagramData(form.clientId);
      setPostsPage(1);
      await qc.invalidateQueries({ queryKey: ['instagram-posts-for-automation', form.clientId] });
      toast.success(t('form.postsRefreshed'));
    } catch (err: any) {
      if (err?.message === 'TOKEN_EXPIRED') {
        toast.error(t('form.refreshPostsTokenExpired'));
      } else {
        toast.error(t('form.refreshPostsError'));
      }
    } finally {
      setSyncingPosts(false);
    }
  };

  // Shares ['clientePosts', clienteId] with the Entregas calendar/drawer, so an
  // already-warm cache renders the grid without a round trip.
  const productionQuery = useQuery({
    queryKey: ['clientePosts', form.clientId],
    queryFn: () => getClientePosts(form.clientId as number),
    enabled: open && targetingPost && form.targetSource === 'production',
  });
  const productionPosts = useMemo(
    () => (productionQuery.data ?? []).filter(isEligibleProductionPost),
    [productionQuery.data],
  );
  // Clamp rather than reset from an effect: the list can shrink under a stale
  // page (refetch, client switch) and an out-of-range page would render blank.
  const productionPageCount = Math.max(1, Math.ceil(productionPosts.length / PRODUCTION_PAGE_SIZE));
  const safeProductionPage = Math.min(productionPage, productionPageCount);
  const pagedProductionPosts = productionPosts.slice(
    (safeProductionPage - 1) * PRODUCTION_PAGE_SIZE,
    safeProductionPage * PRODUCTION_PAGE_SIZE,
  );

  const seededTarget = form.selectedPost?.kind === 'production' ? form.selectedPost : null;

  // The seeded target can sit on any block of the client-side pagination, so
  // jump to the one that holds it the first time the list lands. Without this the
  // dialog opens on page 1 with nothing highlighted, which reads as "no target"
  // and invites an accidental retarget on the next click.
  useEffect(() => {
    if (productionPageSeededRef.current || !productionQuery.isSuccess) return;
    // Spend the seed on the first list we see, whether or not it contains the
    // target -- from here on the page is the user's to choose.
    productionPageSeededRef.current = true;
    if (!seededTarget) return;
    const index = productionPosts.findIndex((p) => p.id === seededTarget.workflow_post_id);
    if (index >= 0) setProductionPage(Math.floor(index / PRODUCTION_PAGE_SIZE) + 1);
  }, [productionQuery.isSuccess, productionPosts, seededTarget]);

  // A seeded target can be missing from the eligible list entirely: the post may
  // have derived into stories/tiktok, or its workflow left 'ativo' (getClientePosts
  // only returns active workflows). Rebuild a card from the seed alone -- no extra
  // request -- so the current target stays visible instead of reading as "none".
  const orphanTarget =
    seededTarget &&
    productionQuery.isSuccess &&
    !productionPosts.some((p) => p.id === seededTarget.workflow_post_id)
      ? seededTarget
      : null;

  // Same idea for the published grid, with two differences that rule out the
  // production tab's "jump to the right page" trick: this list is paginated
  // SERVER-side, and it comes from `instagram_posts`, which a DAILY sync fills.
  // A post published in the last 24h is not on any page yet, so there is nothing
  // to jump to. Pin the target whenever it is absent from the page in view --
  // built from the seed alone, no extra request.
  const publishedSelected = form.selectedPost?.kind === 'published' ? form.selectedPost : null;
  const publishedPagePosts = postsQuery.data?.posts ?? [];
  const publishedOrphanTarget =
    publishedSelected &&
    !publishedPagePosts.some((p) => p.instagram_post_id === publishedSelected.ig_media_id)
      ? publishedSelected
      : null;

  // react-query hashes the key structurally, so a fresh array each render is fine.
  const productionIds = pagedProductionPosts.map((p) => p.id);
  const coversQuery = useQuery({
    queryKey: ['automation-production-covers', productionIds],
    queryFn: () => getPostCovers(productionIds),
    // The tab check matters: ['clientePosts', id] is shared with Entregas, so a
    // warm cache would otherwise fetch covers for a grid nobody is looking at.
    enabled:
      open && targetingPost && form.targetSource === 'production' && productionIds.length > 0,
  });
  const covers = coversQuery.data;

  const onMutationError = (err: unknown, fallback: string) => {
    if (!handleEntitlementMutationError(err, profile?.conta_id ?? null)) toast.error(fallback);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const common = {
        client_id: form.clientId as number,
        name: form.name.trim(),
        dm_message: form.dmMessage.trim(),
        dm_buttons: form.buttons.map((b) => ({ title: b.title.trim(), url: b.url.trim() })),
        dm_media: form.dmMedia,
        dm_subtitle: form.dmMedia && form.dmSubtitle.trim() ? form.dmSubtitle.trim() : null,
      };

      if (isStory) {
        const story = {
          ...common,
          // No keyword means "any reply", so a word typed without Enter cannot be
          // dropped in silence here: it would widen the automation to everyone.
          keywords: withPendingKeyword(form.keywords, form.keywordInput),
          public_reply: null,
          public_replies: [],
        };
        const allStories = {
          ig_media_id: null,
          media_permalink: null,
          media_caption: null,
          workflow_post_id: null,
          story_media_ids: null,
        };
        if (!editing) {
          return createInstagramAutomation({
            ...story,
            ...allStories,
            trigger_kind: 'story_reply',
          });
        }
        // This form cannot change a story target, so it leaves those columns alone...
        if (keepsSavedClient) return updateInstagramAutomation(editing.id, story);
        // ...except on a client change: the frames and the post are the old account's.
        return updateInstagramAutomation(editing.id, {
          ...story,
          ...allStories,
          story_expires_at: null,
          ...(editing.pending_post_deleted_at != null ? { pending_post_deleted_at: null } : {}),
        });
      }

      const sel = form.targetMode === 'post' ? form.selectedPost : null;
      const target =
        sel === null
          ? {
              ig_media_id: null,
              media_permalink: null,
              media_caption: null,
              workflow_post_id: null,
            }
          : sel.kind === 'published'
            ? {
                ig_media_id: sel.ig_media_id,
                media_permalink: sel.media_permalink,
                media_caption: sel.media_caption,
                workflow_post_id: sel.workflow_post_id,
              }
            : {
                ig_media_id: null,
                media_permalink: null,
                // Snapshot of the titulo, so the listing can name the target
                // before the post exists on Instagram.
                media_caption: truncate(sel.titulo, 300),
                workflow_post_id: sel.workflow_post_id,
              };

      const cleanedReplies = form.publicReplies.map((r) => r.trim()).filter((r) => r !== '');

      const payload = {
        ...common,
        ...target,
        keywords: form.keywords,
        public_replies: cleanedReplies,
        public_reply: cleanedReplies[0] ?? null,
      };
      if (!editing) return createInstagramAutomation(payload);

      // Clearing the tombstone is the ONLY case where pending_post_deleted_at
      // belongs in a patch, and it always travels with a fresh target. `ativo`
      // is never sent: the DB parked this automation, and un-parking it stays a
      // deliberate act on the listing toggle.
      const patch =
        editing.pending_post_deleted_at != null && form.targetMode !== 'deleted'
          ? { ...payload, pending_post_deleted_at: null }
          : payload;
      return updateInstagramAutomation(editing.id, patch);
    },
    onSuccess: () => {
      toast.success(editing ? t('toastUpdated') : t('toastCreated'));
      // Ciclo de vida da mídia: o banco já foi salvo (sucesso confirmado)
      // apontando pra `form.dmMedia` (ou nada). Se a automação tinha uma
      // mídia PERSISTIDA antes e a key mudou (troca) ou sumiu (remoção),
      // libera o objeto antigo agora -- nunca antes, porque até aqui a
      // automação salva ainda podia estar apontando pra ele. Fire-and-forget:
      // falha vira órfão recuperável do trash, nunca automação quebrada.
      const oldMedia = editing?.dm_media ?? null;
      if (oldMedia && oldMedia.key !== (form.dmMedia?.key ?? null)) {
        deleteAutomationMedia(oldMedia).catch(() => {});
      }
      qc.invalidateQueries({ queryKey: ['instagram-automations'] });
      qc.invalidateQueries({ queryKey: ['instagram-automations-count'] });
      onSaved();
    },
    // The plan gate raises feature_disabled from a DB trigger on the direct
    // PostgREST insert -- this catch is the observation point (same pattern
    // as StatusTab's AutomationsSection).
    onError: (err) => onMutationError(err, editing ? t('toastUpdateError') : t('toastCreateError')),
  });

  const addKeyword = () => {
    if (!form.keywordInput.trim()) return;
    setForm((f) => ({
      ...f,
      keywords: withPendingKeyword(f.keywords, f.keywordInput),
      keywordInput: '',
    }));
  };
  const removeKeyword = (k: string) =>
    setForm((f) => ({ ...f, keywords: f.keywords.filter((x) => x !== k) }));

  const selectPost = (post: InstagramPostSummary) =>
    setForm((f) => ({
      ...f,
      selectedPost: {
        kind: 'published',
        ig_media_id: post.instagram_post_id,
        media_permalink: post.permalink,
        media_caption: post.caption ? truncate(post.caption, 300) : null,
        // A freshly picked live post has no internal counterpart; the "linked"
        // state only ever arrives pre-seeded from `editing`.
        workflow_post_id: null,
      },
    }));

  /** Re-mira um alvo órfão: o post interno É conhecido -- é o próprio
   *  `editing.workflow_post_id`, o ponteiro da automação que está sendo
   *  editada, e ele não muda durante o fluxo de re-mirar. Lê DAÍ, nunca de
   *  `form.selectedPost`: esse é mutável durante a sessão (a aba "Em
   *  produção" segue ativa em modo re-mirar, e um clique nela troca
   *  `selectedPost` para o post que o usuário tocou por engano). Ler o form
   *  faria o vínculo migrar em silêncio para esse post errado; ler
   *  `editing` garante que só o alvo órfão que abriu este diálogo pode ser
   *  o ponteiro salvo. Diferente de `selectPost`, que sempre zera
   *  `workflow_post_id`, este handler PRESERVA o ponteiro, produzindo o
   *  estado "ligado" do modelo de 5 estados em vez de um "específico"
   *  solto.
   *
   *  MAS só enquanto o cliente do formulário continuar sendo o do órfão: o
   *  Select de cliente não trava durante a edição (`clientLocked` só vale na
   *  criação, ver abaixo) e trocá-lo não limpa `editing`, que segue sendo a
   *  automação órfã original. Preservar o ponteiro incondicionalmente aqui
   *  gravaria `workflow_post_id` do cliente ANTIGO junto de um `client_id`
   *  novo -- o resolver `ica_a1_resolve_workflow_post_target` rejeita essa
   *  combinação (`wp.cliente_id = a.client_id`) e o save falha. Uma vez que
   *  o cliente mudou, isto não é mais um re-mirar daquele órfão: é uma
   *  edição normal, e o ponteiro deve zerar, como em `selectPost`. */
  const selectPublishedForUnlinkedTarget = (post: PublishedMediaItem) =>
    setForm((f) => ({
      ...f,
      selectedPost: {
        kind: 'published',
        ig_media_id: post.id,
        media_permalink: post.permalink,
        media_caption: post.caption ? truncate(post.caption, 300) : null,
        workflow_post_id:
          editing != null && f.clientId === editing.client_id
            ? (editing.workflow_post_id ?? null)
            : null,
      },
    }));

  const selectProductionPost = (post: ClientePost) =>
    setForm((f) => ({
      ...f,
      selectedPost: { kind: 'production', workflow_post_id: post.id, titulo: post.titulo },
    }));

  /** Re-asserts the pinned target. Idempotent: it is already the selection, so
   * clicking its card is a no-op, while clicking any other card retargets. */
  const selectSeededTarget = (target: SelectedTarget) =>
    setForm((f) => ({ ...f, selectedPost: target }));

  /** Paging by hand also spends the seed, in case the list only lands afterwards. */
  const goToProductionPage = (page: number) => {
    productionPageSeededRef.current = true;
    setProductionPage(page);
  };

  /** The post grids of "Post específico": inline on desktop, in a picker sheet on phones
   * (`afterSelect` closes it). On phones the sheet scrolls, so the grid drops its own
   * 220px scroll box. */
  const renderTargetGrid = (afterSelect?: () => void) => {
    const pick = (select: () => void) => () => {
      select();
      afterSelect?.();
    };
    const gridStyle = isPhone ? undefined : { maxHeight: 220, overflowY: 'auto' as const };
    return form.targetSource === 'production' ? (
      productionQuery.isLoading ? (
        <div className="flex justify-center p-4">
          <Spinner size="sm" />
        </div>
      ) : (
        <>
          <div
            className={cn('grid gap-2', isPhone ? 'grid-cols-3' : 'grid-cols-4')}
            style={gridStyle}
          >
            {/* The pinned target only exists on page one, above the
                                live list, and only while it is missing from it. */}
            {orphanTarget && safeProductionPage === 1 && (
              <ProductionCard
                titulo={orphanTarget.titulo}
                tipoLabel={null}
                imageUrl={null}
                selected
                onSelect={pick(() => selectSeededTarget(orphanTarget))}
              />
            )}
            {pagedProductionPosts.map((post) => {
              const cover = covers?.get(post.id);
              return (
                <ProductionCard
                  key={post.id}
                  titulo={post.titulo}
                  tipoLabel={TIPO_LABELS[postFormat(post)]}
                  imageUrl={
                    cover?.kind === 'video'
                      ? (cover.thumbnail_url ?? null)
                      : (cover?.url ?? cover?.thumbnail_url ?? null)
                  }
                  selected={
                    form.selectedPost?.kind === 'production' &&
                    form.selectedPost.workflow_post_id === post.id
                  }
                  onSelect={pick(() => selectProductionPost(post))}
                />
              );
            })}
            {productionPosts.length === 0 && !orphanTarget && (
              <p
                style={{
                  gridColumn: '1 / -1',
                  color: 'var(--text-muted)',
                  fontSize: '0.8rem',
                }}
              >
                {t('form.noProductionPosts')}
              </p>
            )}
          </div>
          {productionPageCount > 1 && (
            <div className="flex items-center justify-between" style={{ marginTop: 6 }}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safeProductionPage <= 1}
                onClick={() => goToProductionPage(safeProductionPage - 1)}
              >
                {t('form.previous')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safeProductionPage >= productionPageCount}
                onClick={() => goToProductionPage(safeProductionPage + 1)}
              >
                {t('form.next')}
              </Button>
            </div>
          )}
          <p
            style={{
              color: 'var(--text-muted)',
              fontSize: '0.75rem',
              marginTop: 6,
            }}
          >
            {t('form.productionHint')}
          </p>
        </>
      )
    ) : retargetMode ? (
      // Alvo órfão: a fonte vira a Graph API ao vivo (nunca o
      // espelho instagram_posts), e "carregar mais" por cursor
      // substitui a paginação numerada por offset acima -- os
      // dois modelos de paginação não encaixam (a Graph API
      // não devolve total).
      <LiveMediaPicker
        clientId={form.clientId as number}
        selectedId={form.selectedPost?.kind === 'published' ? form.selectedPost.ig_media_id : null}
        onSelect={(post) => {
          selectPublishedForUnlinkedTarget(post);
          afterSelect?.();
        }}
        enabled={retargetMode}
      />
    ) : postsQuery.isLoading ? (
      <div className="flex justify-center p-4">
        <Spinner size="sm" />
      </div>
    ) : (
      <>
        <div
          className={cn('grid gap-2', isPhone ? 'grid-cols-3' : 'grid-cols-4')}
          style={gridStyle}
        >
          {/* The pinned target sits above the synced feed on
                              whatever page fails to show it. */}
          {publishedOrphanTarget && (
            <PublishedCard
              caption={publishedOrphanTarget.media_caption ?? t('viewPost')}
              thumbnailUrl={null}
              permalink={publishedOrphanTarget.media_permalink}
              permalinkLabel={t('viewPost')}
              selected
              onSelect={pick(() => selectSeededTarget(publishedOrphanTarget))}
            />
          )}
          {publishedPagePosts.map((post) => (
            <PublishedCard
              key={post.id}
              caption={null}
              thumbnailUrl={post.thumbnail_url ?? null}
              permalink={null}
              permalinkLabel={t('viewPost')}
              selected={
                form.selectedPost?.kind === 'published' &&
                form.selectedPost.ig_media_id === post.instagram_post_id
              }
              onSelect={pick(() => selectPost(post))}
            />
          ))}
          {publishedPagePosts.length === 0 && !publishedOrphanTarget && (
            <p
              style={{
                gridColumn: '1 / -1',
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
              }}
            >
              {t('form.noPostsSynced')}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between" style={{ marginTop: 6 }}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={postsPage <= 1}
            onClick={() => setPostsPage((p) => p - 1)}
          >
            {t('form.previous')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasMorePosts}
            onClick={() => setPostsPage((p) => p + 1)}
          >
            {t('form.next')}
          </Button>
        </div>
      </>
    );
  };

  const changeClient = (clientId: number) => {
    setForm((f) => ({
      ...f,
      clientId,
      targetMode: 'todos',
      targetSource: 'production',
      selectedPost: null,
    }));
    setPostsPage(1);
    setProductionPage(1);
    // A different client means a different list; the (now cleared)
    // target has nothing left to seed.
    productionPageSeededRef.current = true;
  };

  const submit = () => {
    if (form.clientId === '') {
      toast.error(t('form.validationClient'));
      return;
    }
    if (!form.name.trim()) {
      toast.error(t('form.validationName'));
      return;
    }
    // A story has no post to pick and answers any reply when it has no keyword.
    if (!isStory) {
      if (form.targetMode === 'deleted') {
        toast.error(t('form.validationDeletedTarget'));
        return;
      }
      if (form.targetMode === 'post' && !form.selectedPost) {
        toast.error(t('form.validationPost'));
        return;
      }
      if (form.keywords.length === 0) {
        toast.error(t('form.validationKeyword'));
        return;
      }
    }
    if (!form.dmMessage.trim()) {
      toast.error(t('form.validationDm'));
      return;
    }
    if (form.dmMedia && form.dmMessage.trim().length > MAX_CARD_TITLE) {
      toast.error(t('form.validationDmWithMedia'));
      return;
    }
    const buttonsError = validateDmButtons(form.buttons, form.dmMessage);
    if (buttonsError) {
      toast.error(t(buttonsError));
      return;
    }
    saveMutation.mutate();
  };

  const selectTrigger = (triggerKind: InstagramAutomationTrigger) =>
    setForm((f) => ({ ...f, triggerKind }));

  // Fixed text: every story, or a narrower target already saved on the row.
  const storyTargetLabel =
    keepsSavedClient && hasSpecificStoryTarget(editing)
      ? t('form.storyTarget.specific')
      : t('form.storyTarget.all');

  const previews = (
    <>
      <DmPreview
        clientName={selectedCliente?.nome ?? null}
        clientSigla={selectedCliente?.sigla ?? null}
        clientCor={selectedCliente?.cor ?? null}
        clientFotos={fotosDe(selectedCliente)}
        text={form.dmMessage}
        buttons={form.buttons}
        mediaUrl={form.dmMediaPreviewUrl || null}
        subtitle={form.dmSubtitle}
        context={isStory ? 'story_reply' : 'comment'}
        keyword={form.keywords[0] ?? null}
      />
      {!isStory && (
        <div style={{ marginTop: '1.25rem' }}>
          <CommentReplyPreview
            clientName={selectedCliente?.nome ?? null}
            clientSigla={selectedCliente?.sigla ?? null}
            clientCor={selectedCliente?.cor ?? null}
            clientFotos={fotosDe(selectedCliente)}
            replies={form.publicReplies}
            keyword={form.keywords[0] ?? null}
          />
        </div>
      )}
    </>
  );

  const title = editing ? t('form.editTitle') : t('form.createTitle');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        layout={isPhone ? 'fullscreen' : 'default'}
        className={cn(isPhone ? 'phone-kit phone-af' : 'max-w-3xl', elevated && DRAWER_ELEVATED_Z)}
        overlayClassName={elevated ? DRAWER_ELEVATED_Z : undefined}
        onConfirmClose={closeDialog}
        confirmClose={isDirty}
        // The phone screen has no description paragraph; say so instead of leaving
        // Radix pointing at a missing one.
        {...(isPhone ? { 'aria-describedby': undefined } : {})}
      >
        {isPhone ? (
          <>
            <AutomationFormPhone
              title={title}
              form={form}
              setForm={setForm}
              clientLocked={clientLocked}
              selectableClientes={selectableClientes}
              canAutomate={canAutomate}
              onClientChange={changeClient}
              isStory={isStory}
              showTrigger={showTrigger}
              triggerLocked={editing != null}
              onTriggerChange={selectTrigger}
              storyTargetLabel={storyTargetLabel}
              dmLimit={dmLimit}
              dmOverLimit={dmOverLimit}
              renderTargetGrid={renderTargetGrid}
              showRefresh={form.targetSource === 'published' && !retargetMode}
              syncingPosts={syncingPosts}
              onRefreshPosts={handleRefreshPosts}
              addKeyword={addKeyword}
              removeKeyword={removeKeyword}
              mediaInputRef={mediaInputRef}
              onMediaChange={handleMediaChange}
              onRemoveMedia={handleRemoveMedia}
              updateButton={updateButton}
              removeButton={removeButton}
              updateReply={updateReply}
              removeReply={removeReply}
              maxReplies={MAX_PUBLIC_REPLIES}
              previews={previews}
              saving={saveMutation.isPending}
              onSave={submit}
              onCancel={requestClose}
              tour={tour && <TourOverlay {...tour} />}
            />
            <PhoneConfirmSheet
              open={confirmCloseOpen}
              title={confirmCopy.title}
              message={confirmCopy.message}
              cancelLabel={confirmCopy.keepEditing}
              onCancel={() => setConfirmCloseOpen(false)}
              actions={[{ label: confirmCopy.discard, destructive: true, onSelect: closeDialog }]}
            />
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>

            {/* Side-by-side no desktop: campos à esquerda, prévia fixa à direita
            (sticky dentro do scroll do dialog). No mobile a grade colapsa e a
            prévia vai para o fim. */}
            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_280px]">
              <div className="space-y-4">
                <div data-tour="campo-nome">
                  <label className="text-sm font-medium" htmlFor="automacao-nome">
                    {t('form.nameLabel')}
                  </label>
                  <Input
                    id="automacao-nome"
                    value={form.name}
                    maxLength={80}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder={t('form.namePlaceholder')}
                  />
                </div>

                <div data-tour="campo-cliente">
                  <label className="text-sm font-medium">{t('form.clientLabel')}</label>
                  <Select
                    disabled={clientLocked}
                    value={form.clientId === '' ? '' : String(form.clientId)}
                    onValueChange={(v) => changeClient(Number(v))}
                  >
                    {/* Radix mirrors the root's `disabled` onto the trigger, but
                    saying it here too keeps the button's own disabled attribute
                    independent of that plumbing. */}
                    <SelectTrigger aria-label={t('form.clientAria')} disabled={clientLocked}>
                      <SelectValue placeholder={t('form.clientPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {selectableClientes.map((c) => (
                        <SelectItem key={c.id} value={String(c.id)}>
                          {c.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {form.clientId !== '' && !canAutomate && (
                    <div
                      className="flex items-center gap-2"
                      style={{
                        marginTop: 8,
                        padding: '0.5rem 0.75rem',
                        borderRadius: 8,
                        background: 'rgba(245, 163, 66, 0.12)',
                        color: 'var(--text-main)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <AlertTriangle
                        className="h-4 w-4"
                        style={{ color: 'var(--warning)', flexShrink: 0 }}
                      />
                      <span style={{ flex: 1 }}>
                        {isStory ? t('form.trigger.reconnectWarning') : t('form.reconnectWarning')}
                      </span>
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/clientes/${form.clientId}/redes-sociais`}>
                          {t('form.reconnectCta')}
                        </Link>
                      </Button>
                    </div>
                  )}
                </div>

                {showTrigger && (
                  <TriggerKindPicker
                    value={form.triggerKind}
                    onChange={selectTrigger}
                    disabled={editing != null}
                  />
                )}

                {isStory && (
                  <div
                    role="status"
                    className="flex items-start gap-2"
                    style={{
                      padding: '0.625rem 0.75rem',
                      borderRadius: 8,
                      background: 'color-mix(in srgb, var(--teal) 12%, transparent)',
                      color: 'var(--text-main)',
                      fontSize: '0.8rem',
                    }}
                  >
                    <Info
                      className="h-4 w-4"
                      aria-hidden="true"
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    <div>
                      <strong style={{ display: 'block', fontWeight: 600 }}>
                        {t('form.trigger.messagesAccessTitle')}
                      </strong>
                      <span>{t('form.trigger.messagesAccessText')}</span>
                    </div>
                  </div>
                )}

                <div data-tour="campo-alvo">
                  <label className="text-sm font-medium">{t('form.targetLabel')}</label>
                  {isStory ? (
                    <p className="text-sm" style={{ margin: '6px 0 0' }}>
                      {storyTargetLabel}
                    </p>
                  ) : (
                    <>
                      <div
                        role="radiogroup"
                        aria-label={t('form.targetAria')}
                        className="flex gap-4"
                        style={{ marginTop: 6 }}
                      >
                        <label
                          className="flex items-center gap-2 text-sm"
                          style={{ cursor: 'pointer' }}
                        >
                          <input
                            type="radio"
                            name="automacao-alvo"
                            value="todos"
                            checked={form.targetMode === 'todos'}
                            onChange={() =>
                              setForm((f) => ({ ...f, targetMode: 'todos', selectedPost: null }))
                            }
                          />
                          {t('form.targetAll')}
                        </label>
                        <label
                          className="flex items-center gap-2 text-sm"
                          style={{ cursor: 'pointer' }}
                        >
                          <input
                            type="radio"
                            name="automacao-alvo"
                            value="post"
                            checked={form.targetMode === 'post'}
                            onChange={() => setForm((f) => ({ ...f, targetMode: 'post' }))}
                          />
                          {t('form.targetPost')}
                        </label>
                      </div>

                      {form.targetMode === 'deleted' && (
                        <div
                          className="flex items-start gap-2"
                          style={{
                            marginTop: 8,
                            padding: '0.625rem 0.75rem',
                            borderRadius: 8,
                            background: 'rgba(245, 163, 66, 0.12)',
                            color: 'var(--text-main)',
                            fontSize: '0.8rem',
                          }}
                        >
                          <AlertTriangle
                            className="h-4 w-4"
                            style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 2 }}
                          />
                          <span>{t('form.deletedTargetHint')}</span>
                        </div>
                      )}

                      {form.targetMode === 'post' &&
                        (form.clientId === '' ? (
                          <p
                            style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: 6 }}
                          >
                            {t('form.selectClientForPosts')}
                          </p>
                        ) : (
                          <div style={{ marginTop: 8 }}>
                            {/* Mesmo ToggleGroup nos dois casos (fluxo normal e
                        re-mirar): é o mesmo controle, no mesmo lugar do mesmo
                        diálogo, então precisa ter a mesma aparência
                        independente do caminho de entrada. */}
                            <div
                              className="flex items-center justify-between"
                              style={{ marginBottom: 8 }}
                            >
                              <ToggleGroup
                                type="single"
                                aria-label={t('form.targetSourceLabel')}
                                value={form.targetSource}
                                onValueChange={(v) => {
                                  if (!v || v === form.targetSource) return;
                                  setForm((f) => ({ ...f, targetSource: v as TargetSource }));
                                }}
                                className="justify-start"
                              >
                                <ToggleGroupItem value="production" size="sm">
                                  {t('form.targetSourceProduction')}
                                </ToggleGroupItem>
                                <ToggleGroupItem value="published" size="sm">
                                  {t('form.targetSourcePublished')}
                                </ToggleGroupItem>
                              </ToggleGroup>

                              {form.targetSource === 'published' && !retargetMode && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={syncingPosts}
                                  onClick={handleRefreshPosts}
                                >
                                  {syncingPosts ? (
                                    <Spinner size="sm" />
                                  ) : (
                                    <RefreshCw className="h-4 w-4" />
                                  )}
                                  {t('form.refreshPosts')}
                                </Button>
                              )}
                            </div>

                            {renderTargetGrid()}
                          </div>
                        ))}
                    </>
                  )}
                </div>

                <div data-tour="campo-palavras">
                  <label className="text-sm font-medium">
                    {isStory ? t('form.trigger.keywordsLabel') : t('form.keywordsLabel')}
                  </label>
                  <div
                    className="flex flex-wrap gap-1.5"
                    style={{
                      marginTop: 6,
                      marginBottom: 6,
                      // A story keyword becomes a chip on blur: keep the first one's line
                      // reserved, so a click on Salvar does not land on a footer that moved.
                      minHeight: isStory ? '1.5rem' : undefined,
                    }}
                  >
                    {form.keywords.map((k) => (
                      <Badge
                        key={k}
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1"
                      >
                        {k}
                        <button
                          type="button"
                          onClick={() => removeKeyword(k)}
                          aria-label={t('form.keywordRemove', { keyword: k })}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                          }}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                  <Input
                    value={form.keywordInput}
                    onChange={(e) => setForm((f) => ({ ...f, keywordInput: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addKeyword();
                      }
                    }}
                    onBlur={isStory ? addKeyword : undefined}
                    placeholder={t('form.keywordPlaceholder')}
                    aria-describedby={isStory ? 'automacao-palavras-ajuda' : undefined}
                  />
                  {isStory && (
                    <p
                      id="automacao-palavras-ajuda"
                      style={{
                        color: 'var(--text-muted)',
                        fontSize: '0.75rem',
                        margin: '0.35rem 0 0',
                      }}
                    >
                      {t('form.trigger.keywordsHelp')}
                    </p>
                  )}
                </div>

                <div data-tour="campo-dm">
                  <label className="text-sm font-medium" htmlFor="automacao-dm">
                    {form.dmMedia ? t('form.cardTitleLabel') : t('form.dmLabel')}
                  </label>
                  <Textarea
                    id="automacao-dm"
                    value={form.dmMessage}
                    maxLength={dmLimit}
                    rows={4}
                    onChange={(e) => setForm((f) => ({ ...f, dmMessage: e.target.value }))}
                    placeholder={t('form.dmPlaceholder')}
                  />
                  <div
                    style={{
                      textAlign: 'right',
                      fontSize: '0.7rem',
                      color: dmOverLimit ? 'var(--danger-text)' : 'var(--text-muted)',
                    }}
                  >
                    {form.dmMessage.length}/{dmLimit}
                  </div>
                </div>

                <div data-tour="campo-midia">
                  <label className="text-sm font-medium" htmlFor="automacao-midia">
                    {t('form.mediaLabel')}
                  </label>
                  {form.dmMedia ? (
                    <div className="flex items-center gap-2" style={{ marginTop: 6 }}>
                      {form.dmMediaPreviewUrl && (
                        <img
                          src={form.dmMediaPreviewUrl}
                          alt=""
                          style={{
                            width: 40,
                            height: 40,
                            objectFit: 'cover',
                            borderRadius: 6,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <span
                        style={{
                          fontSize: '0.8rem',
                          color: 'var(--text-main)',
                          flex: 1,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {form.dmMedia.key.split('/').pop()}
                      </span>
                      <Button type="button" variant="ghost" size="sm" onClick={handleRemoveMedia}>
                        {t('form.mediaRemove')}
                      </Button>
                    </div>
                  ) : form.dmMediaUploading ? (
                    <div className="flex items-center gap-2" style={{ marginTop: 6 }}>
                      {form.dmMediaPreviewUrl && (
                        <img
                          src={form.dmMediaPreviewUrl}
                          alt=""
                          style={{
                            width: 40,
                            height: 40,
                            objectFit: 'cover',
                            borderRadius: 6,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <Spinner size="sm" />
                    </div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => mediaInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          mediaInputRef.current?.click();
                        }
                      }}
                      onDragOver={handleMediaDragOver}
                      onDragLeave={handleMediaDragLeave}
                      onDrop={handleMediaDrop}
                      className="flex flex-col items-center justify-center text-center cursor-pointer transition-colors"
                      style={{
                        marginTop: 6,
                        padding: '1.5rem 1rem',
                        borderRadius: 'var(--radius, 10px)',
                        border: `1.5px dashed ${isMediaDragOver ? 'var(--primary-color)' : 'var(--border-color)'}`,
                        background: isMediaDragOver
                          ? 'color-mix(in srgb, var(--primary-color) 8%, transparent)'
                          : 'var(--surface-1, transparent)',
                      }}
                    >
                      <input
                        ref={mediaInputRef}
                        id="automacao-midia"
                        type="file"
                        accept="image/jpeg,image/png,image/gif"
                        onChange={handleMediaChange}
                        className="hidden"
                      />
                      <div
                        className="flex items-center justify-center"
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: '50%',
                          background: 'var(--surface-2, rgba(0,0,0,0.04))',
                          color: isMediaDragOver ? 'var(--primary-color)' : 'var(--text-muted)',
                          marginBottom: 8,
                        }}
                      >
                        <ImagePlus className="h-4 w-4" />
                      </div>
                      <p
                        style={{
                          fontSize: '0.8rem',
                          fontWeight: 500,
                          color: 'var(--text-main)',
                          margin: 0,
                        }}
                      >
                        {t('form.mediaDropCta')}
                      </p>
                      <p
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--text-muted)',
                          margin: '0.25rem 0 0',
                        }}
                      >
                        {t('form.mediaHelp')}
                      </p>
                    </div>
                  )}
                  {form.dmMedia && (
                    <div style={{ marginTop: 8 }}>
                      <label className="text-sm font-medium" htmlFor="automacao-subtitulo">
                        {t('form.subtitleLabel')}
                      </label>
                      <Input
                        id="automacao-subtitulo"
                        value={form.dmSubtitle}
                        maxLength={80}
                        onChange={(e) => setForm((f) => ({ ...f, dmSubtitle: e.target.value }))}
                      />
                      <div
                        style={{
                          textAlign: 'right',
                          fontSize: '0.7rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {form.dmSubtitle.length}/80
                      </div>
                    </div>
                  )}
                </div>

                <div data-tour="campo-botoes">
                  <span className="text-sm font-medium">{t('form.buttonsLabel')}</span>
                  <p
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--text-muted)',
                      margin: '0.1rem 0 0.5rem',
                    }}
                  >
                    {t('form.buttonsHelp')}
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {form.buttons.map((b, i) => (
                      <div
                        key={i}
                        style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}
                      >
                        <div style={{ width: '38%' }}>
                          <Input
                            value={b.title}
                            maxLength={MAX_BUTTON_TITLE}
                            aria-label={t('form.buttonTitleLabel')}
                            placeholder={t('form.buttonTitleLabel')}
                            onChange={(e) => updateButton(i, { title: e.target.value })}
                          />
                          <div
                            style={{
                              textAlign: 'right',
                              fontSize: '0.65rem',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {b.title.length}/{MAX_BUTTON_TITLE}
                          </div>
                        </div>
                        <Input
                          value={b.url}
                          aria-label={t('form.buttonUrlLabel')}
                          placeholder="https://..."
                          onChange={(e) => updateButton(i, { url: e.target.value })}
                          style={{ flex: 1 }}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('form.removeButton')}
                          onClick={() => removeButton(i)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    {form.buttons.length < MAX_DM_BUTTONS && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            buttons: [...f.buttons, { title: '', url: '' }],
                          }))
                        }
                      >
                        <Plus className="h-4 w-4" style={{ marginRight: '0.35rem' }} />
                        {t('form.addButton')}
                      </Button>
                    )}
                  </div>
                </div>

                {!isStory && (
                  <div data-tour="campo-resposta">
                    <span className="text-sm font-medium">{t('form.repliesLabel')}</span>
                    <p
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        margin: '0.1rem 0 0.5rem',
                      }}
                    >
                      {t('form.repliesHelp')}
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      {(form.publicReplies.length > 0 ? form.publicReplies : ['']).map((r, i) => (
                        <div
                          key={i}
                          style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}
                        >
                          <Input
                            value={r}
                            maxLength={500}
                            aria-label={t('form.replyVariationLabel', { index: i + 1 })}
                            placeholder={t('form.replyPlaceholderVariation')}
                            onChange={(e) => updateReply(i, e.target.value)}
                          />
                          <span
                            style={{
                              fontSize: '0.68rem',
                              color: 'var(--text-muted)',
                              flexShrink: 0,
                              width: '3.2rem',
                              textAlign: 'right',
                            }}
                          >
                            {r.length}/500
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('form.removeReply')}
                            onClick={() => removeReply(i)}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                      {form.publicReplies.length < MAX_PUBLIC_REPLIES && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          style={{ alignSelf: 'flex-start' }}
                          onClick={() =>
                            setForm((f) => ({ ...f, publicReplies: [...f.publicReplies, ''] }))
                          }
                        >
                          <Plus className="h-4 w-4" style={{ marginRight: '0.35rem' }} />
                          {t('form.addReply')}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="md:sticky md:top-0 self-start">{previews}</div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDialog}>
                {t('form.cancel')}
              </Button>
              <Button
                type="button"
                onClick={submit}
                disabled={saveMutation.isPending || form.dmMediaUploading}
              >
                {saveMutation.isPending && <Spinner size="sm" />} {t('form.save')}
              </Button>
            </DialogFooter>

            {tour && <TourOverlay {...tour} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

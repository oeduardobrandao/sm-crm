import { useState, useRef, useCallback, useMemo } from 'react';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { submitEditSuggestion } from '../api';
import type { HubPost, PendingEditSuggestion, SuggestionBases, SuggestionField } from '../types';
import { docPlainText } from '../lib/richDoc';
import { useReadOnly } from '../shell/useReadOnly';

export type SaveState = 'idle' | 'saving' | 'saved';

/**
 * Why the last save failed, when the server said something actionable: `target_gone` (409, a
 * destination was removed from the post; the post is reloaded), `retry` (409, a concurrent write
 * on the server, safe to resend) or `caption_too_long` (400, TikTok caption above its limit).
 * Null for any other failure.
 */
export type SaveErrorKind = 'target_gone' | 'retry' | 'caption_too_long';

/** The TikTok and Geral captions a save carries besides the Instagram one. */
export interface OtherCaptions {
  tiktok_caption?: string | null;
  geral_caption?: string | null;
}

/** Reads the `status`/`code` a HubApiError carries (duck-typed: any thrown value is accepted). */
export function classifySaveError(err: unknown): SaveErrorKind | null {
  if (typeof err !== 'object' || err === null) return null;
  const { status, code } = err as { status?: unknown; code?: unknown };
  if (status === 409 && code === 'target_gone') return 'target_gone';
  if (status === 409 && code === 'retry') return 'retry';
  if (status === 400 && code === 'caption_too_long') return 'caption_too_long';
  return null;
}

/**
 * What a save touched and the values the client started from. `bases` carries the keys of the
 * touched fields only (texto: `conteudo` + `conteudo_plain`; legenda: `ig_caption`;
 * legenda_tiktok: `tiktok_caption`; legenda_geral: `geral_caption`), `null` included: the
 * server tests key presence.
 */
export interface SuggestionTouch {
  fields: SuggestionField[];
  bases: SuggestionBases;
}

interface UseEditSuggestionOpts {
  token: string;
  post: HubPost;
  onSaved: () => void;
}

// Module-level, not a ref: `postagens/:postId` and `postagens` (the list) are SIBLING
// routes with different Components, so navigating between them fully unmounts this hook's
// instance -- any per-instance ref (pendingRef, inFlightPostIdRef, etc.) is discarded with
// it. A save that fails while the user is elsewhere must still be remembered when they
// reopen that post later; a plain module-level Set is the only thing that survives the
// unmount. It does NOT also hold `useUnsavedWork` open for a post nobody has on screen:
// that would block the app's silent-reload mechanism indefinitely whenever the failure is
// non-retriable (e.g. a 409 because the post was approved elsewhere while mid-edit, which
// also hides the editor and removes any way to retry) -- with no UI ever reading it while
// unmounted, there is nothing to lose by letting a reload through. The still-mounted
// instance that's actually displaying a failed post already blocks reload on its own via
// `dirty` below. Cleared only by a later success for that post, or (implicitly) a hard
// page reload.
const failedPostIds = new Set<number>();

// Which dispatched attempt is the newest one known for each post, across every hook
// instance. Two SEPARATE instances (an old one left mid-save, a fresh one from reopening
// the same post) can each have their own request in flight for the same post id -- the
// per-instance `pendingRef` serialization only prevents that WITHIN one instance. Without
// this, a slower, older request resolving after a newer one has already recorded a
// failure could unconditionally clear that failure (or the reverse), erasing the true,
// latest outcome. `flush` stamps a fresh id here the moment it dispatches, and a settling
// request only touches `failedPostIds` if its own id is still the latest recorded one for
// that post.
let nextAttemptId = 0;
const latestAttemptByPostId = new Map<number, number>();

// The last request sent for each post, across every hook instance. `latestAttemptByPostId`
// only orders the LOCAL outcome; it cannot stop an older request (from an instance the user
// left mid-save) from reaching the server after a newer one and overwriting it. So a save
// for a post that still has a request in flight is sent only once that request settles.
// Per tab only: another tab or device still races, last write wins as before.
const lastRequestByPostId = new Map<number, Promise<unknown>>();

/** Test-only: forget every recorded failure and attempt ordering between tests. */
export function resetEditSuggestionFailuresForTests(): void {
  failedPostIds.clear();
  latestAttemptByPostId.clear();
  lastRequestByPostId.clear();
}

/** The suggestion a save just returned, held until the post prop catches up. */
export interface LocalSuggestion {
  postId: number;
  value: PendingEditSuggestion | null;
  /** The `post` object on screen when the save resolved (no refetch yet = same reference). */
  postAtSave: HubPost;
  /**
   * The newest pending row known before this save: the `updated_at` of the suggestion on
   * screen, or of one an earlier save in the same drain returned, if newer. Only read when
   * `value` is null (the save reverted the suggestion).
   */
  preSaveUpdatedAt: string | null;
}

/**
 * The pending suggestion to act on. Right after a save, `post.pending_suggestion` is stale
 * until the list refetch lands; seeding drafts from it would let a reopened editor start from
 * the pre-save text and overwrite the suggestion. So the saved value wins while `post` is
 * still the same object it was at save time, or when a refetch carries an older row than the
 * save returned (a fetch that started before the save). After a save that reverted the
 * suggestion (`value` null), a refetch carrying a row no newer than `preSaveUpdatedAt` is the
 * row just reverted, fetched before the revert: only the client creates suggestions, so it
 * cannot be a new one. Any other refetch is server truth, including one where the team
 * already accepted/rejected the suggestion.
 */
export function resolveEffectiveSuggestion(
  post: HubPost,
  local: LocalSuggestion | null,
): PendingEditSuggestion | null {
  // `?? null`: a cached/partial payload may omit the field entirely.
  const prop = post.pending_suggestion ?? null;
  if (!local || local.postId !== post.id) return prop;
  if (post === local.postAtSave) return local.value;
  if (prop && local.value && Date.parse(prop.updated_at) < Date.parse(local.value.updated_at)) {
    return local.value;
  }
  if (
    prop &&
    local.value === null &&
    local.preSaveUpdatedAt !== null &&
    Date.parse(prop.updated_at) <= Date.parse(local.preSaveUpdatedAt)
  ) {
    return null;
  }
  return prop;
}

function newerUpdatedAt(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

export function useEditSuggestion({ token, post, onSaved }: UseEditSuggestionOpts) {
  // A team member viewing the Hub never edits: not editable, and the setter below is inert,
  // so nothing is ever queued and `submitEditSuggestion` is unreachable in this mode.
  const readOnly = useReadOnly();
  // Reading rule (which suggestion and captions a post shows) never depends on who looks.
  const showsSuggestion = post.status === 'enviado_cliente';
  const isEditable = !readOnly && showsSuggestion;
  const [localSuggestion, setLocalSuggestion] = useState<LocalSuggestion | null>(null);
  // The post object currently rendered; read when a save settles to stamp `postAtSave`.
  const postRef = useRef(post);
  postRef.current = post;
  const suggestion = resolveEffectiveSuggestion(post, localSuggestion);
  // The suggestion currently on screen; read when a save settles to stamp `preSaveUpdatedAt`.
  const suggestionRef = useRef(suggestion);
  suggestionRef.current = suggestion;
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // At most one submitEditSuggestion call in flight at a time. Without this, two
  // debounced saves can overlap (the edge function round-trip is several sequential
  // DB calls, easily 0.5-1.5s) and complete out of order: an earlier, staler snapshot
  // can land AFTER a later, more complete one and silently overwrite it. A flush in
  // flight is followed by another flush of whatever is left queued once it settles,
  // so saves are strictly serialized and each one reflects the freshest state at send
  // time -- per post, see below.
  //
  // `pendingRef` is a Map keyed by post id, not a single slot. This component/hook
  // instance can be reused across different posts without remounting (e.g.
  // `postagens/:postId` has no `key`, so React Router re-renders the same instance on
  // navigation) -- a single-slot queue would let editing post C overwrite a still-queued
  // edit for post B, silently dropping B's edit even though it was typed into a
  // different post and never got a chance to send. Keying by post id keeps each post's
  // latest edit (repeated edits to the same post still coalesce onto one entry) until
  // it is actually sent.
  type Payload = {
    postId: number;
    conteudo: Record<string, unknown> | null;
    conteudoPlain: string;
    igCaption: string | null;
    otherCaptions: OtherCaptions;
    touchedFields: SuggestionField[];
    bases: SuggestionBases;
  };
  const pendingRef = useRef<Map<number, Payload>>(new Map());
  const inFlightRef = useRef(false);
  // The specific post id `flush` has already dequeued and is currently awaiting a
  // response for. `flush` removes an entry from `pendingRef` BEFORE awaiting its
  // request (so a newer edit to that same post, made while it's in flight, queues
  // cleanly instead of colliding with it) -- which means `pendingRef.current.has(id)`
  // alone can't tell "queued" apart from "in flight, entry already removed". Anything
  // that needs to know whether a post has outstanding work (queued OR in flight) must
  // check both; `isSavingFor` below is that single check.
  const inFlightPostIdRef = useRef<number | null>(null);
  const isSavingFor = (postId: number) =>
    pendingRef.current.has(postId) || inFlightPostIdRef.current === postId;
  // `isDirtyFor` folds the module-level failure memory (above) into the dirty check
  // alongside queued/in-flight work, so a post that's neither queued nor in flight but
  // whose last attempt failed still reads as dirty -- on this instance or a fresh one.
  const isDirtyFor = (postId: number) => isSavingFor(postId) || failedPostIds.has(postId);

  const [saveState, setSaveState] = useState<SaveState>(() =>
    isSavingFor(post.id) ? 'saving' : 'idle',
  );
  const hasPendingSuggestion = !!suggestion;
  const [dirty, setDirty] = useState(() => isDirtyFor(post.id));
  // `dirty` alone can't drive the "save failed" UI: it is also true during the 1.5s
  // debounce window and while a request is in flight. `saveFailed` is true only once
  // the last attempt for the displayed post has settled as a failure, until a new
  // attempt is queued (retry), succeeds, or is explicitly discarded.
  const [saveFailed, setSaveFailed] = useState(() => failedPostIds.has(post.id));
  // The actionable reason of the last failure on screen (see SaveErrorKind); null otherwise.
  const [saveError, setSaveError] = useState<SaveErrorKind | null>(null);

  // A field the suggestion did not change shows the live post, not the copy the suggestion
  // stored when it was saved: the team may have edited the post since, and seeding the editor
  // from the stale copy would make the client's next save overwrite that edit.
  const changedFields = suggestion?.changed_fields ?? [];
  const textChanged =
    changedFields.includes('conteudo') || changedFields.includes('conteudo_plain');
  const captionChanged = changedFields.includes('ig_caption');
  const draftConteudo = useMemo(
    () => (textChanged ? suggestion?.suggested_conteudo : null) ?? post.conteudo,
    [suggestion, textChanged, post.conteudo],
  );
  // Without a suggestion, the post's own text as the editor would write it: stored
  // conteudo_plain can differ in line breaks alone (see docPlainText), which would make an
  // untouched or reverted edit read as a change.
  const draftConteudoPlain = useMemo(
    () =>
      (textChanged ? suggestion?.suggested_conteudo_plain : null) ??
      docPlainText(post.conteudo) ??
      post.conteudo_plain,
    [suggestion, textChanged, post.conteudo, post.conteudo_plain],
  );
  const draftIgCaption = useMemo(
    () => (captionChanged ? suggestion?.suggested_ig_caption : null) ?? post.ig_caption ?? null,
    [suggestion, captionChanged, post.ig_caption],
  );
  // TikTok and Geral: same gating. Raw values (null = TikTok follows Instagram / no Geral
  // caption), never the caption the destination displays.
  const tiktokChanged = changedFields.includes('tiktok_caption');
  const geralChanged = changedFields.includes('geral_caption');
  const draftTiktokCaption = useMemo(
    () =>
      (tiktokChanged ? suggestion?.suggested_tiktok_caption : null) ?? post.tiktok_caption ?? null,
    [suggestion, tiktokChanged, post.tiktok_caption],
  );
  const draftGeralCaption = useMemo(
    () => (geralChanged ? suggestion?.suggested_geral_caption : null) ?? post.geral_caption ?? null,
    [suggestion, geralChanged, post.geral_caption],
  );

  // Always holds the id of whichever post this hook is CURRENTLY rendering. `flush`
  // uses it to decide whether a just-drained save's outcome should update this
  // instance's on-screen state (saveState/dirty/the held suggestion): a save for a
  // post the user has since navigated away from must still be sent (below), but must
  // not paint the CURRENTLY displayed post's UI with a different post's result.
  const currentPostIdRef = useRef(post.id);
  if (currentPostIdRef.current !== post.id) {
    // Navigated to a different post (`postagens/:postId` has no `key`, so React
    // Router reuses this same component/hook instance instead of remounting it on
    // navigation). This is React's documented pattern for resetting state in response
    // to a prop change during render: without it, a save still in flight for the post
    // just left would correctly never touch this hook's state once it resolves (the
    // freshness check in `flush`, below) -- but then nothing EVER clears the
    // 'saving'/dirty state left over from that post, leaving the NEWLY displayed post
    // stuck permanently "saving" with its approval blocked. Resetting here makes this
    // instance immediately reflect the incoming post's own true status: still-queued
    // work for it (from an earlier visit) shows as saving/dirty, a fresh post shows
    // idle/clean.
    currentPostIdRef.current = post.id;
    setSaveState(isSavingFor(post.id) ? 'saving' : 'idle');
    setDirty(isDirtyFor(post.id));
    setSaveFailed(failedPostIds.has(post.id) && !isSavingFor(post.id));
    setSaveError(null);
    // The cosmetic "saved -> idle" timer belongs to the post being left; if left
    // running, it would fire later and could stomp the newly-displayed post's own,
    // legitimately different saveState (e.g. flipping it from 'saving' to 'idle'
    // mid-save). The debounce timer (`timerRef`) is deliberately NOT cleared here --
    // it's the pending autosave for the post being left, which must still fire.
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }

  // An explicit drain loop rather than recursion: a queued edit made while this was
  // already running (another `saveSuggestion` call landing mid-`await`) is handled by
  // looping back to `pendingRef` instead of calling `flush` again, so there is only
  // ever one closure involved -- nothing about it can go stale mid-drain.
  const flush = useCallback(async () => {
    if (inFlightRef.current || pendingRef.current.size === 0) return;
    inFlightRef.current = true;
    // The completion side effects (saveState/dirty/the held suggestion) are applied
    // once, AFTER the loop below has fully drained -- not per iteration. A second edit
    // to the currently-displayed post made while its first save is in flight coalesces
    // onto the SAME map entry and gets picked up by the next loop iteration; applying
    // "saved"/dirty=false right after the FIRST response would be premature (that
    // newer edit hasn't been sent yet) and, if the newer send then fails, would leave
    // `dirty` stuck at false with no signal that the latest edit was never saved.
    let currentPostOutcome: {
      postId: number;
      succeeded: boolean;
      pendingSuggestion: PendingEditSuggestion | null;
      error?: SaveErrorKind | null;
    } | null = null;
    // Newest row an earlier save in this drain returned for the displayed post: when a later
    // one reverts it, a refetch triggered in between (onSaved) may still carry that row.
    let newestDrainedUpdatedAt: string | null = null;
    try {
      while (pendingRef.current.size > 0) {
        const [postId, payload] = pendingRef.current.entries().next().value as [number, Payload];
        pendingRef.current.delete(postId);
        const isCurrentPost = postId === currentPostIdRef.current;
        if (isCurrentPost) setSaveState('saving');
        inFlightPostIdRef.current = postId;
        const attemptId = ++nextAttemptId;
        latestAttemptByPostId.set(postId, attemptId);
        const send = () =>
          submitEditSuggestion(token, payload.postId, {
            conteudo: payload.conteudo,
            conteudo_plain: payload.conteudoPlain,
            captions: { ig_caption: payload.igCaption, ...payload.otherCaptions },
            touched_fields: payload.touchedFields,
            bases: payload.bases,
          });
        const previous = lastRequestByPostId.get(postId);
        // Sent right away when nothing is in flight for this post (the common case).
        const request = previous ? previous.then(send, send) : send();
        lastRequestByPostId.set(postId, request);
        try {
          const res = await request;
          onSaved();
          // Unconditional (not gated by isCurrentPost): this post's last known
          // attempt is no longer a failure, whether or not it's on screen right now.
          // Gated on still being the latest dispatched attempt for this post: a
          // slower, now-superseded request (e.g. one still in flight from an
          // instance the user already left and reopened) must not clear a failure
          // that a newer attempt has since recorded.
          if (latestAttemptByPostId.get(postId) === attemptId) {
            failedPostIds.delete(postId);
          }
          if (isCurrentPost) {
            currentPostOutcome = {
              postId,
              succeeded: true,
              pendingSuggestion: res.pending_suggestion,
            };
            newestDrainedUpdatedAt = newerUpdatedAt(
              newestDrainedUpdatedAt,
              res.pending_suggestion?.updated_at ?? null,
            );
          }
        } catch (err) {
          const error = classifySaveError(err);
          // The destination left the post: reload it so the panel and the reading view stop
          // offering a caption that no longer exists.
          if (error === 'target_gone') onSaved();
          // Unconditional: a post left mid-save (possibly a full unmount, not just a
          // same-instance navigation) must still remember its attempt failed once the
          // user comes back to it. Gated by the same latest-attempt check as the
          // success branch above -- a stale failure must not mark a post dirty after a
          // newer attempt has already succeeded.
          if (latestAttemptByPostId.get(postId) === attemptId) {
            failedPostIds.add(postId);
          }
          if (isCurrentPost)
            currentPostOutcome = { postId, succeeded: false, pendingSuggestion: null, error };
        } finally {
          inFlightPostIdRef.current = null;
          if (lastRequestByPostId.get(postId) === request) lastRequestByPostId.delete(postId);
        }
      }
    } finally {
      inFlightRef.current = false;
    }
    // Re-check against the freshest current post id: it may have changed again while
    // the loop above was still draining (further navigation), in which case this
    // outcome is no longer about whatever is on screen and must not touch its UI.
    if (currentPostOutcome && currentPostOutcome.postId === currentPostIdRef.current) {
      if (currentPostOutcome.succeeded) {
        setLocalSuggestion({
          postId: currentPostOutcome.postId,
          value: currentPostOutcome.pendingSuggestion,
          postAtSave: postRef.current,
          preSaveUpdatedAt: newerUpdatedAt(
            suggestionRef.current?.updated_at ?? null,
            newestDrainedUpdatedAt,
          ),
        });
        setSaveState('saved');
        setDirty(false);
        setSaveFailed(false);
        setSaveError(null);
        savedTimerRef.current = setTimeout(() => setSaveState('idle'), 3000);
      } else {
        // Swallowed on purpose, so `dirty` is the only signal left that the edit
        // never made it to the server: it stays true (set in saveSuggestion, never
        // cleared here) -- `saveFailed` is what tells the UI it is a failure rather
        // than the debounce window before the request goes out.
        setSaveState('idle');
        setSaveFailed(true);
        setSaveError(currentPostOutcome.error ?? null);
      }
    }
  }, [token, onSaved]);

  const saveSuggestion = useCallback(
    (
      conteudo: Record<string, unknown> | null,
      conteudoPlain: string,
      igCaption: string | null,
      touch: SuggestionTouch,
      otherCaptions: OtherCaptions = {},
    ) => {
      if (readOnly) return;
      setDirty(true);
      setSaveFailed(false);
      setSaveError(null);
      // Edits to the same post coalesce onto one queued entry: the text is the newest, but
      // the touched fields accumulate and each base keeps the FIRST value seen. The base is
      // what the client started from, so a later edit must not replace it with a value the
      // client already changed.
      const queued = pendingRef.current.get(post.id);
      pendingRef.current.set(post.id, {
        postId: post.id,
        conteudo,
        conteudoPlain,
        igCaption,
        otherCaptions,
        touchedFields: [
          ...(queued?.touchedFields ?? []),
          ...touch.fields.filter((f) => !queued?.touchedFields.includes(f)),
        ],
        bases: { ...touch.bases, ...queued?.bases },
      });
      if (timerRef.current) clearTimeout(timerRef.current);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);

      timerRef.current = setTimeout(() => {
        flush();
      }, 1500);
    },
    [flush, post.id, readOnly],
  );

  // Explicit way out of a failed save: forgets the failure (module memory included) so
  // `dirty` clears and the card's actions unblock. The caller is responsible for
  // resetting its own staged edit. No-op while work is queued or in flight -- that is
  // not a failure yet, and discarding it would drop an unsent edit.
  const discardFailedSave = useCallback(() => {
    if (pendingRef.current.has(post.id) || inFlightPostIdRef.current === post.id) return;
    failedPostIds.delete(post.id);
    setSaveFailed(false);
    setSaveError(null);
    setDirty(false);
  }, [post.id]);

  const approvalBlocked = saveState === 'saving' || hasPendingSuggestion;
  const wasRejected = !hasPendingSuggestion && !!post.suggestion_rejected_at;

  useUnsavedWork(dirty || saveState === 'saving');

  return {
    isEditable,
    showsSuggestion,
    suggestion,
    hasPendingSuggestion,
    wasRejected,
    saveSuggestion,
    saveState,
    approvalBlocked,
    dirty,
    saveFailed,
    saveError,
    discardFailedSave,
    draftConteudo,
    draftConteudoPlain,
    draftIgCaption,
    draftTiktokCaption,
    draftGeralCaption,
  };
}

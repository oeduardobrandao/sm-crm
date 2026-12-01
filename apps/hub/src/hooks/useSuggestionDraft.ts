import { useEffect, useRef, useState } from 'react';
import { captionMaxFor, type PlatformId } from '@mesaas/platforms';
import type { HubPost, SuggestionBases, SuggestionField } from '../types';
import type { useEditSuggestion } from './useEditSuggestion';
import {
  destinationCaptions,
  editCaptionGroups,
  groupCaptions,
  pickPostCardKind,
  resolvePostTargets,
  suggestionAwareCaption,
  type EditCaptionGroup,
} from '../lib/postView';
import { canonicalDoc } from '../lib/richDoc';

type EditSuggestion = ReturnType<typeof useEditSuggestion>;
/** A rich-text document (TipTap JSON), as the post and the drafts carry it. */
type RichDoc = EditSuggestion['draftConteudo'];

/** The suggestion field that holds each destination's caption. */
const FIELD_OF_PLATFORM: Record<PlatformId, SuggestionField> = {
  instagram: 'legenda',
  tiktok: 'legenda_tiktok',
  geral: 'legenda_geral',
};

/**
 * The staged edit of a pending post (text body and captions), as the Hub edits it before
 * saving it as a suggestion (spec 2026-09-17). Shared by the web CorrectionPanel and the app's
 * suggestion editor. The comentário, motivo and references are not part of it.
 */
export interface SuggestionDraft {
  isText: boolean;
  /** One caption per destination group (posts with a destination besides Instagram). */
  groupMode: boolean;
  /** Single-field mode only: whether the Instagram caption field is shown at all. */
  showCaptionField: boolean;
  captionGroups: EditCaptionGroup[];
  groupValue: (g: EditCaptionGroup) => string;
  setGroupValue: (g: EditCaptionGroup, text: string) => void;
  groupDirty: boolean[];
  /** The active group's index, clamped to the groups the post still has. */
  activeGroup: number;
  setActiveGroup: (i: number) => void;
  /** Single-field mode: the staged Instagram caption. */
  caption: string;
  setCaption: (text: string) => void;
  /** `version` is bumped when the body is replaced from outside: use it as the editor's key. */
  body: { conteudo: RichDoc; plain: string; version: number };
  setBody: (conteudo: RichDoc, plain: string) => void;
  /** The staged text/caption differs from the baseline. */
  contentDirty: boolean;
  /** Queued (the hook's debounce) or in flight. */
  saving: boolean;
  /** The last attempt settled as a failure: show the failure line, retry and discard. */
  showFailure: boolean;
  saveDisabled: boolean;
  tiktokMax: number | null;
  /** Saves whatever is staged. Shared by Salvar edição and the failed-save retry. */
  submit: () => void;
  /** Forgets a failed save and drops the staged edit back to the baseline. */
  discardFailed: () => void;
}

export function useSuggestionDraft({
  post,
  edit,
  otherUnsent,
  onSavedClean,
}: {
  post: HubPost;
  edit: EditSuggestion;
  /** Something else in the composer is unsent (comentário, motivo): no onSavedClean then. */
  otherUnsent: boolean;
  /** Called after a successful save when nothing else is unsent. */
  onSavedClean?: () => void;
}): SuggestionDraft {
  const isText = pickPostCardKind(post) === 'text';
  const {
    saveSuggestion,
    saveState,
    dirty,
    saveFailed,
    discardFailedSave,
    draftConteudo,
    draftConteudoPlain,
    draftIgCaption,
    draftTiktokCaption,
    draftGeralCaption,
    suggestion,
  } = edit;

  const onSavedCleanRef = useRef(onSavedClean);
  onSavedCleanRef.current = onSavedClean;

  // What the client started from: the RAW post as it was when the panel opened (never the
  // derived or suggestion-aware text, and not updated by a later refetch). The server
  // compares these with the live post, so a team edit made while the panel stayed open reads
  // as a conflict instead of being silently overwritten.
  const seedBasesRef = useRef({
    conteudo: post.conteudo ?? null,
    conteudo_plain: post.conteudo_plain ?? null,
    ig_caption: post.ig_caption ?? null,
    tiktok_caption: post.tiktok_caption ?? null,
    geral_caption: post.geral_caption ?? null,
  });
  // Fields edited at any point in this session. Sticky: once a save has recorded a field in
  // the suggestion, the next save (after the draft re-seeds from it) still sends it.
  const touchedRef = useRef<Set<SuggestionField>>(new Set());

  // Baseline: the caption the client actually sees. A pending suggestion's own caption wins
  // even when '' (see suggestionAwareCaption); otherwise the LEGENDA fallback applies.
  const captionBaseline = suggestionAwareCaption(post, suggestion);
  const [stagedConteudo, setStagedConteudo] = useState(draftConteudo);
  const [stagedConteudoPlain, setStagedConteudoPlain] = useState(draftConteudoPlain);
  const [stagedCaption, setStagedCaption] = useState(captionBaseline);

  // Posts with a destination besides Instagram edit one caption per group (spec 2026-10-30,
  // PR 2 "Hub"): the groups of the reading view, computed from the drafts when the panel opens
  // and then frozen, so the tabs never regroup while the client types. Null = today's single
  // Instagram caption field.
  const captionTargets = resolvePostTargets(post);
  const multiCaption =
    captionTargets !== null && !(captionTargets.length === 1 && captionTargets[0] === 'instagram');
  const editTargets: PlatformId[] = multiCaption && captionTargets ? captionTargets : [];
  // The Instagram caption as this panel shows it: media posts keep the LEGENDA fallback (the
  // single field already does), text posts show the stored caption, as the reading view does.
  const igShownBaseline = isText ? (draftIgCaption ?? '') : captionBaseline;
  // What each field reads before any edit, from the current drafts (a refetch moves these).
  const fieldBaseline = (field: SuggestionField): string =>
    field === 'legenda'
      ? igShownBaseline
      : field === 'legenda_tiktok'
        ? (draftTiktokCaption ?? '')
        : (draftGeralCaption ?? '');
  const [frozenGroups] = useState<EditCaptionGroup[]>(() =>
    multiCaption
      ? editCaptionGroups(
          groupCaptions(
            destinationCaptions(
              { ...post, tiktok_caption: draftTiktokCaption, geral_caption: draftGeralCaption },
              editTargets,
              igShownBaseline,
              draftIgCaption,
            ),
          ),
          draftTiktokCaption,
        )
      : [],
  );
  // The mode is frozen with the groups: a refetch that turns a single-caption post into a
  // multi-destination one (an old cached payload) must not leave the panel without a field.
  const groupMode = frozenGroups.length > 0;
  // The destinations the post has now; unknown (a payload without them) keeps every group.
  const liveTargets: PlatformId[] = captionTargets ?? frozenGroups.flatMap((g) => g.platforms);
  // A destination removed while the panel is open (refetch after a 409 target_gone) leaves its
  // group; the fields are recomputed so a TikTok that followed a removed Instagram becomes its own.
  const captionGroups: EditCaptionGroup[] = groupMode
    ? editCaptionGroups(
        frozenGroups
          .map((g) => ({ ...g, platforms: g.platforms.filter((p) => liveTargets.includes(p)) }))
          .filter((g) => g.platforms.length > 0),
        draftTiktokCaption,
      )
    : [];
  // Staged text per frozen group, keyed by the group's first destination (stable across removal).
  const groupKey = (g: { platforms: PlatformId[] }) => g.platforms[0];
  const groupBaseline = (g: EditCaptionGroup) =>
    g.fields.length > 0 ? fieldBaseline(g.fields[0]) : g.text;
  const [stagedGroups, setStagedGroups] = useState<Record<string, string>>(() =>
    Object.fromEntries(frozenGroups.map((g) => [groupKey(g), g.text])),
  );
  const stagedOf = (g: EditCaptionGroup) => stagedGroups[groupKey(g)] ?? groupBaseline(g);
  const groupsDirty = captionGroups.map((g) => stagedOf(g) !== groupBaseline(g));
  const [activeGroup, setActiveGroup] = useState(0);
  const activeIdx = Math.min(activeGroup, Math.max(0, captionGroups.length - 1));
  const resetStagedGroups = () =>
    setStagedGroups(Object.fromEntries(captionGroups.map((g) => [groupKey(g), groupBaseline(g)])));
  // Suppresses the "failed, retry" UI for the ~1.5s debounce window between
  // clicking Save and `saveState` actually leaving 'idle' for 'saving' -- during that
  // window `edit.dirty` is already true (set synchronously by saveSuggestion) while
  // saveState hasn't moved yet, which would otherwise read identically to a genuine
  // stuck failure and flash the rose message on every successful save. Cleared as
  // soon as saveState leaves 'idle', so a REAL failure (which brings saveState back
  // to 'idle' afterwards) still shows the message.
  const [saveRequested, setSaveRequested] = useState(false);
  // Bumped only when a genuine background resync (below) replaces stagedConteudo,
  // and passed as RichTextContent's `key`. RichTextContent/TipTap only reads
  // `content` as the editor's INITIAL value -- it never calls setContent when the
  // prop changes later -- so without forcing a remount here, the on-screen editor
  // would keep showing the pre-refetch body even though stagedConteudo/panelDirty
  // have already moved on, letting the user approve or edit on top of stale text.
  const [contentVersion, setContentVersion] = useState(0);

  useEffect(() => {
    if (saveState !== 'idle') setSaveRequested(false);
  }, [saveState]);
  // A request that fails fast can go idle -> saving -> idle inside one React batch, so
  // the effect above never sees 'saving'. The hook flipping `saveFailed` to true is the
  // other reliable end-of-attempt signal (it is reset to false the moment a save is queued).
  useEffect(() => {
    if (saveFailed) setSaveRequested(false);
  }, [saveFailed]);

  // The panel is only remounted when the post ID changes (key={post.id} in the
  // dialog), not when the SAME post's data refetches (window-focus refetch, the
  // publicando poll, another post's approval invalidating the shared query). A
  // background refetch can change captionBaseline/draftConteudoPlain while the
  // staged fields stay stale, which would otherwise permanently flip
  // contentDirty/panelDirty to true with no edit the user actually made. Only
  // auto-resync when the staged value still equals the PREVIOUSLY-synced
  // baseline (the user hasn't diverged from it yet) -- never clobber a genuine
  // local edit.
  //
  // Done during render (React's "adjusting state when a prop changes" pattern),
  // not in a useEffect: an effect would still let THIS render's contentDirty
  // see the stale staged value and briefly report dirty=true to onDirtyChange
  // before the effect corrects it on the next render. Adjusting state directly
  // in the render body makes React redo this render immediately, with the
  // corrected staged value, before anything downstream (contentDirty,
  // onDirtyChange) ever observes the stale one.
  const lastSyncedCaptionRef = useRef(captionBaseline);
  if (captionBaseline !== lastSyncedCaptionRef.current) {
    if (stagedCaption === lastSyncedCaptionRef.current) {
      setStagedCaption(captionBaseline);
      // The client now SEES the refetched caption, so an edit on top of it starts from that
      // caption, not from the one the panel opened with: re-seed the base from the raw post.
      // Once a save recorded the field (touched), its base is the one the server already holds;
      // and a caption the client had already typed over never gets here (it is not resynced), so
      // a team edit under a local edit still reads as a conflict at accept.
      if (!touchedRef.current.has('legenda')) {
        seedBasesRef.current.ig_caption = post.ig_caption ?? null;
      }
    }
    lastSyncedCaptionRef.current = captionBaseline;
  }

  // Same resync, per caption group: a refetch moves a group's baseline; a group the client has
  // not typed in follows it (and its untouched fields re-seed their bases from the raw post).
  const groupBaselineKey = JSON.stringify(
    captionGroups.map((g) => [groupKey(g), groupBaseline(g)]),
  );
  const lastSyncedGroupsRef = useRef<Record<string, string>>(
    Object.fromEntries(captionGroups.map((g) => [groupKey(g), groupBaseline(g)])),
  );
  const lastGroupBaselineKeyRef = useRef(groupBaselineKey);
  if (groupBaselineKey !== lastGroupBaselineKeyRef.current) {
    lastGroupBaselineKeyRef.current = groupBaselineKey;
    const next = { ...stagedGroups };
    let changed = false;
    for (const g of captionGroups) {
      const key = groupKey(g);
      const baseline = groupBaseline(g);
      const prev = lastSyncedGroupsRef.current[key];
      if (prev !== undefined && baseline !== prev && stagedOf(g) === prev) {
        next[key] = baseline;
        changed = true;
        for (const f of g.fields) {
          if (touchedRef.current.has(f)) continue;
          if (f === 'legenda') seedBasesRef.current.ig_caption = post.ig_caption ?? null;
          if (f === 'legenda_tiktok')
            seedBasesRef.current.tiktok_caption = post.tiktok_caption ?? null;
          if (f === 'legenda_geral')
            seedBasesRef.current.geral_caption = post.geral_caption ?? null;
        }
      }
      lastSyncedGroupsRef.current[key] = baseline;
    }
    if (changed) setStagedGroups(next);
  }

  // The body is tracked by plain text AND by canonical document, so a refetch that only
  // changes formatting (or re-signs image URLs, which canonicalDoc ignores) resyncs too.
  const draftDocKey = canonicalDoc(draftConteudo);
  const stagedDocKey = canonicalDoc(stagedConteudo);
  const lastSyncedConteudoPlainRef = useRef(draftConteudoPlain);
  const lastSyncedDocKeyRef = useRef(draftDocKey);
  if (
    draftConteudoPlain !== lastSyncedConteudoPlainRef.current ||
    draftDocKey !== lastSyncedDocKeyRef.current
  ) {
    if (
      stagedConteudoPlain === lastSyncedConteudoPlainRef.current &&
      stagedDocKey === lastSyncedDocKeyRef.current
    ) {
      setStagedConteudo(draftConteudo);
      setStagedConteudoPlain(draftConteudoPlain);
      // Same as the caption above: the body shown is now the refetched one.
      if (!touchedRef.current.has('texto')) {
        seedBasesRef.current.conteudo = post.conteudo ?? null;
        seedBasesRef.current.conteudo_plain = post.conteudo_plain ?? null;
      }
      // Force RichTextContent to remount with the resynced body as its new
      // initial value -- see contentVersion's declaration above.
      setContentVersion((v) => v + 1);
    }
    lastSyncedConteudoPlainRef.current = draftConteudoPlain;
    lastSyncedDocKeyRef.current = draftDocKey;
  }

  // The staged text/caption as of the last Salvar edição (or retry) click. When the save
  // lands, anything typed after that click was never sent: see the 'saved' effect below.
  // `conteudo` is compared by reference: TipTap emits a new doc on every edit, so a
  // formatting-only change (same plain text) still counts as edited since the send.
  const sentStagedRef = useRef<{
    conteudo: unknown;
    conteudoPlain: string;
    caption: string;
    groups: Record<string, string>;
  } | null>(null);

  // Resubmits whatever is currently staged. Shared by Salvar edição and the failed-save retry.
  function submitStaged() {
    setSaveRequested(true);
    sentStagedRef.current = {
      conteudo: stagedConteudo,
      conteudoPlain: stagedConteudoPlain,
      caption: stagedCaption,
      groups: stagedGroups,
    };
    // An untouched body sends its STORED text: draftConteudoPlain is the editor's rendering
    // of the document, which can differ from the stored text in line breaks alone, and the
    // RPC would then record a body change that accepting applies (see docPlainText).
    const bodyEdited = stagedConteudoPlain !== draftConteudoPlain || stagedDocKey !== draftDocKey;
    // The suggestion's stored text counts only while it changed the body: otherwise the
    // editor was seeded from the live post and the plain text must pair with it.
    const suggestionHasText =
      !!suggestion?.changed_fields?.includes('conteudo') ||
      !!suggestion?.changed_fields?.includes('conteudo_plain');
    const textPlain = bodyEdited
      ? stagedConteudoPlain
      : ((suggestionHasText ? suggestion?.suggested_conteudo_plain : null) ??
        post.conteudo_plain ??
        '');
    if (isText && bodyEdited) touchedRef.current.add('texto');
    // Captions sent: each group's staged text for its fields; a field in no group (destination
    // absent, or TikTok still following Instagram) carries its raw draft, which the server
    // ignores while untouched.
    const captionValues: Record<'legenda' | 'legenda_tiktok' | 'legenda_geral', string | null> = {
      legenda: showCaptionField ? stagedCaption : '',
      legenda_tiktok: draftTiktokCaption,
      legenda_geral: draftGeralCaption,
    };
    if (groupMode) {
      captionValues.legenda = draftIgCaption;
      // A destination that left the post is no longer a field (the server answers target_gone).
      for (const f of [...touchedRef.current]) {
        if (f === 'texto') continue;
        const platform = (Object.keys(FIELD_OF_PLATFORM) as PlatformId[]).find(
          (p) => FIELD_OF_PLATFORM[p] === f,
        );
        if (platform && !liveTargets.includes(platform)) touchedRef.current.delete(f);
      }
      captionGroups.forEach((g, i) => {
        for (const f of g.fields) {
          if (f !== 'texto') captionValues[f] = stagedOf(g);
          if (groupsDirty[i]) touchedRef.current.add(f);
        }
      });
    } else if (showCaptionField && stagedCaption !== captionBaseline) {
      touchedRef.current.add('legenda');
    }
    // Bases only for touched fields: the server checks the ones it receives.
    const seed = seedBasesRef.current;
    const bases: SuggestionBases = {};
    if (touchedRef.current.has('texto')) {
      bases.conteudo = seed.conteudo;
      bases.conteudo_plain = seed.conteudo_plain;
    }
    if (touchedRef.current.has('legenda')) bases.ig_caption = seed.ig_caption;
    if (touchedRef.current.has('legenda_tiktok')) bases.tiktok_caption = seed.tiktok_caption;
    if (touchedRef.current.has('legenda_geral')) bases.geral_caption = seed.geral_caption;
    const conteudo = isText ? stagedConteudo : draftConteudo;
    const conteudoPlain = isText ? textPlain : (post.conteudo_plain ?? '');
    const touch = { fields: [...touchedRef.current], bases };
    // An Instagram-only post sends no TikTok/Geral keys at all (absent = untouched).
    if (groupMode)
      saveSuggestion(conteudo, conteudoPlain, captionValues.legenda, touch, {
        tiktok_caption: captionValues.legenda_tiktok,
        geral_caption: captionValues.legenda_geral,
      });
    else saveSuggestion(conteudo, conteudoPlain, captionValues.legenda, touch);
  }

  // Way out of a failed save: forget the failure on the hook (which clears `dirty`) and
  // drop this panel's own staged edit back to the baseline, remounting the TipTap editor
  // (it only reads `content` as its initial value) so it shows the restored body.
  function discardFailedEdit() {
    discardFailedSave();
    setSaveRequested(false);
    setStagedConteudo(draftConteudo);
    setStagedConteudoPlain(draftConteudoPlain);
    setStagedCaption(captionBaseline);
    resetStagedGroups();
    setContentVersion((v) => v + 1);
  }

  // The caption field itself is hidden under this same condition (below) when
  // there's neither an explicit ig_caption nor a draft/suggested one -- in that
  // case stagedCaption is still seeded from captionBaseline's conteudo_plain
  // fallback (deriveCaption), but the client never saw or edited that text as a
  // caption, so it must not be submitted as one. A text post's suggestion stores
  // '' when it had no caption field, which must not reveal one.
  // A suggestion's stored caption counts only while it changed the caption (see
  // suggestionAwareCaption): otherwise it is a stale copy of what the client saw.
  const showCaptionField =
    !isText ||
    post.ig_caption != null ||
    (!!suggestion?.changed_fields?.includes('ig_caption') && !!suggestion.suggested_ig_caption);

  // A formatting-only edit (bold, an inline image) leaves the plain text untouched, so the
  // document is compared too, canonically (see canonicalDoc).
  const contentDirty =
    (isText && (stagedConteudoPlain !== draftConteudoPlain || stagedDocKey !== draftDocKey)) ||
    (groupMode ? groupsDirty.some(Boolean) : stagedCaption !== captionBaseline);

  // A successful save makes the staged values the new baseline (draft* update via
  // pending_suggestion on refetch); until then the fields keep what was typed. `onSavedClean`
  // fires only on the TRANSITION into 'saved', never on mount: the hook holds saveState ===
  // 'saved' for 3s after a save (savedTimerRef in useEditSuggestion.ts), and effects run on
  // mount too, so reopening the panel within that window would otherwise close it right away.
  // Text typed after the click (while the save was queued or in flight) differs from what was
  // sent: then neither reset nor close, so the client keeps it and Salvar edição stays up.
  const prevSaveStateRef = useRef(saveState);
  useEffect(() => {
    const enteredSaved = saveState === 'saved' && prevSaveStateRef.current !== 'saved';
    prevSaveStateRef.current = saveState;
    const sent = sentStagedRef.current;
    const editedSinceSend =
      sent !== null &&
      (stagedConteudo !== sent.conteudo ||
        stagedConteudoPlain !== sent.conteudoPlain ||
        stagedCaption !== sent.caption ||
        Object.keys(sent.groups).some((k) => stagedGroups[k] !== sent.groups[k]));
    if (saveState === 'saved' && !editedSinceSend) {
      setStagedConteudo(draftConteudo);
      setStagedConteudoPlain(draftConteudoPlain);
      // Same as the caption above: the body shown is now the refetched one.
      if (!touchedRef.current.has('texto')) {
        seedBasesRef.current.conteudo = post.conteudo ?? null;
        seedBasesRef.current.conteudo_plain = post.conteudo_plain ?? null;
      }
      setStagedCaption(captionBaseline);
      resetStagedGroups();
      if (enteredSaved && !otherUnsent) onSavedCleanRef.current?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveState]);

  // `saveFailed` is only true once the last attempt settled as a failure (never during the
  // debounce window or in flight), so it is the gate; `!saveRequested` just keeps the UI
  // from lingering for the instant between a click and the hook's state catching up.
  const showFailure = saveFailed && saveState === 'idle' && !saveRequested;

  // Queued (the hook's 1.5s debounce) counts as saving too, so a click shows feedback at once.
  const saving = saveState === 'saving' || (dirty && !saveFailed);
  const saveDisabled = (!contentDirty && !dirty) || saving;

  const tiktokMax = captionMaxFor('tiktok', post.tipo);

  return {
    isText,
    groupMode,
    showCaptionField,
    captionGroups,
    groupValue: stagedOf,
    setGroupValue: (g, text) => {
      const key = groupKey(g);
      setStagedGroups((prev) => ({ ...prev, [key]: text }));
    },
    groupDirty: groupsDirty,
    activeGroup: activeIdx,
    setActiveGroup,
    caption: stagedCaption,
    setCaption: setStagedCaption,
    body: { conteudo: stagedConteudo, plain: stagedConteudoPlain, version: contentVersion },
    setBody: (conteudo, plain) => {
      setStagedConteudo(conteudo);
      setStagedConteudoPlain(plain);
    },
    contentDirty,
    saving,
    showFailure,
    saveDisabled,
    tiktokMax,
    submit: submitStaged,
    discardFailed: discardFailedEdit,
  };
}

import { useCallback, useMemo } from 'react';
import { canWriteNotes, notesForPost, openNoteCount } from '../lib/mediaNotes';
import { createMediaNote, replyMediaNote } from '../services/mediaNotes';
import type { CreateMediaNoteInput } from '../services/mediaNotes';
import type { HubMediaNote, HubPost } from '../types';

/**
 * Media notes of one post: the filtered list, the write gate and the two write paths.
 * No React Query on purpose: the web dialog's tests mount without a QueryClientProvider,
 * and `onChanged` is how the caller refreshes its own data.
 */
export function useMediaNotes(args: {
  token: string;
  post: HubPost;
  allNotes: HubMediaNote[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const { token, post, allNotes, readOnly, onChanged } = args;
  const postId = post.id;
  const notes = useMemo(() => notesForPost(allNotes, postId), [allNotes, postId]);
  const openCount = openNoteCount(notes);
  const writable = !readOnly && canWriteNotes(post);

  const write = useCallback(
    async (input: Omit<CreateMediaNoteInput, 'post_id'>) => {
      await createMediaNote(token, { post_id: postId, ...input });
      onChanged();
    },
    [token, postId, onChanged],
  );
  const reply = useCallback(
    async (noteId: number, body: string) => {
      await replyMediaNote(token, noteId, body);
      onChanged();
    },
    [token, onChanged],
  );

  return { notes, openCount, writable, write, reply };
}

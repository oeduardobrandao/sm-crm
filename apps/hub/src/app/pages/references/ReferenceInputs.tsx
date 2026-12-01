import { forwardRef, useImperativeHandle, useRef, type ChangeEvent } from 'react';
import { REFERENCE_ACCEPT, REFERENCE_MIME } from '../../../services/postReferences';
import { useReadOnly } from '../../../shell/useReadOnly';

export interface ReferenceInputsHandle {
  /** Opens the photo and video picker. Call it synchronously inside the tap. */
  pickPhotos: () => void;
  /** Opens the file picker (photos, videos and PDFs). Call it synchronously inside the tap. */
  pickFiles: () => void;
}

/** Only the image and video types of REFERENCE_MIME: iOS then offers the photo library. */
export const REFERENCE_MEDIA_ACCEPT = Object.entries(REFERENCE_MIME)
  .filter(([, v]) => v.kind === 'image' || v.kind === 'video')
  .map(([mime]) => mime)
  .join(',');

/**
 * The two hidden file inputs of the reference screens. The screen mounts them outside any
 * sheet and clicks them synchronously inside the tap (as the web `ReferencePicker` does),
 * otherwise iOS drops the picker. Staff get no inputs, and the handle does nothing.
 */
export const ReferenceInputs = forwardRef<
  ReferenceInputsHandle,
  { onFiles: (files: File[]) => void }
>(function ReferenceInputs({ onFiles }, ref) {
  const readOnly = useReadOnly();
  const photos = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      pickPhotos: () => photos.current?.click(),
      pickFiles: () => files.current?.click(),
    }),
    [],
  );

  function handle(e: ChangeEvent<HTMLInputElement>) {
    const list = e.target.files ? Array.from(e.target.files) : [];
    // Reset so choosing the same file again still fires change.
    e.target.value = '';
    if (list.length > 0) onFiles(list);
  }

  if (readOnly) return null;
  return (
    <>
      <input
        ref={photos}
        type="file"
        multiple
        accept={REFERENCE_MEDIA_ACCEPT}
        hidden
        data-testid="reference-input-photos"
        onChange={handle}
      />
      <input
        ref={files}
        type="file"
        multiple
        accept={REFERENCE_ACCEPT}
        hidden
        data-testid="reference-input-files"
        onChange={handle}
      />
    </>
  );
});

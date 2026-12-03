import { vi } from 'vitest';
import type { PostReferencesState, UploadEntry } from '../../../../hooks/usePostReferences';
import type { ReferenceItem } from '../../../../types/postReferences';

export function refItem(over: Partial<ReferenceItem> = {}): ReferenceItem {
  return {
    id: 1,
    kind: 'file',
    file_kind: 'image',
    name: 'foto.jpg',
    mime_type: 'image/jpeg',
    size_bytes: 2_400_000,
    duration_seconds: null,
    width: 100,
    height: 100,
    url: 'https://cdn.example.com/foto.jpg',
    thumbnail_url: null,
    blur_data_url: null,
    download_url: null,
    link_url: null,
    link_title: null,
    link_domain: null,
    note: null,
    post_approval_id: null,
    created_at: '2026-11-01T12:00:00Z',
    can_remove: true,
    material_item_id: null,
    ...over,
  };
}

export const pdfItem = (over: Partial<ReferenceItem> = {}) =>
  refItem({
    id: 2,
    file_kind: 'document',
    name: 'briefing.pdf',
    mime_type: 'application/pdf',
    url: 'https://cdn.example.com/briefing.pdf',
    ...over,
  });

export const linkItem = (over: Partial<ReferenceItem> = {}) =>
  refItem({
    id: 3,
    kind: 'link',
    file_kind: null,
    name: null,
    mime_type: null,
    size_bytes: null,
    url: null,
    link_url: 'https://exemplo.com.br/a',
    link_title: 'Exemplo',
    link_domain: 'exemplo.com.br',
    ...over,
  });

export function upload(over: Partial<UploadEntry> = {}): UploadEntry {
  return {
    localId: 'u1',
    source: 'tab',
    name: 'video.mp4',
    fileKind: 'video',
    loaded: 42,
    total: 100,
    status: 'uploading',
    ...over,
  };
}

export function fakeRefs(over: Partial<PostReferencesState> = {}): PostReferencesState {
  const items = over.items ?? [];
  const uploads = over.uploads ?? [];
  return {
    data: { can_add: over.canAdd ?? true, items },
    isLoading: false,
    canAdd: true,
    items,
    uploads,
    uploadsInFlight: uploads.some((u) => u.status === 'uploading'),
    freshIds: [],
    startUploads: vi.fn().mockResolvedValue([]),
    cancelUpload: vi.fn(),
    retryUpload: vi.fn(),
    addLink: vi.fn(),
    updateNote: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn(),
    ...over,
  } as PostReferencesState;
}

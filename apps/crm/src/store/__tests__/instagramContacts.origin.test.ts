import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRpc } = vi.hoisted(() => ({ mockRpc: vi.fn() }));

vi.mock('../core', () => ({ supabase: { rpc: mockRpc } }));

import {
  contactFiltersToRpcArgs,
  contactOrigins,
  fetchAllInstagramContacts,
  listInstagramContacts,
  type ContactFilters,
} from '../instagramContacts';

const F: ContactFilters = {
  clientId: null,
  automationId: null,
  from: null,
  to: null,
  reachedOnly: true,
  search: '',
};

describe('contact origin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  it('sends p_origin only when the filter is set, in the list and in the export', async () => {
    expect(contactFiltersToRpcArgs(F)).not.toHaveProperty('p_origin');
    expect(contactFiltersToRpcArgs({ ...F, origin: undefined })).not.toHaveProperty('p_origin');

    await listInstagramContacts({ ...F, origin: 'story_reply' }, 1);
    expect(mockRpc).toHaveBeenLastCalledWith(
      'list_instagram_automation_contacts',
      expect.objectContaining({ p_origin: 'story_reply' }),
    );
    await fetchAllInstagramContacts({ ...F, origin: 'comment' });
    expect(mockRpc).toHaveBeenLastCalledWith(
      'list_instagram_automation_contacts',
      expect.objectContaining({ p_origin: 'comment', p_export: true }),
    );
  });

  it('reads a contact without origins (older function) as a comment', () => {
    expect(contactOrigins({})).toEqual(['comment']);
    expect(contactOrigins({ origins: [] })).toEqual(['comment']);
    expect(contactOrigins({ origins: ['comment', 'story_reply'] })).toEqual([
      'comment',
      'story_reply',
    ]);
  });
});

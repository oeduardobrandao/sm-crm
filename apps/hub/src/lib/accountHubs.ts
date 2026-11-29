import { compactHubToken } from './hubLinks';
import type { HubAccountHub } from '../types';

/** Where an open Hub lives, or null when the entry cannot be linked (no slug or no token). */
export function hubPathOf(hub: HubAccountHub): string | null {
  if (hub.state !== 'open' || !hub.workspace_slug || !hub.token) return null;
  return `/${hub.workspace_slug}/hub/${compactHubToken(hub.token)}`;
}

export interface HubGroup {
  key: string;
  name: string;
  hubs: HubAccountHub[];
}

/**
 * Groups by agency. The slug is the identity (two agencies can share a name); only an entry
 * without a slug falls back to its name.
 */
export function groupHubsByWorkspace(hubs: HubAccountHub[]): HubGroup[] {
  const groups = new Map<string, HubGroup>();
  for (const hub of hubs) {
    const key = hub.workspace_slug ? `slug:${hub.workspace_slug}` : `name:${hub.workspace_name}`;
    const group = groups.get(key);
    if (group) group.hubs.push(hub);
    else groups.set(key, { key, name: hub.workspace_name, hubs: [hub] });
  }
  return [...groups.values()];
}

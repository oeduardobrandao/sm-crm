import { useContext } from 'react';
import { HubContext } from '../HubContext';

/**
 * True when a team member is viewing this Hub (read only). Pages use only this hook.
 * Outside a HubContext provider (isolated component tests) it is false: the client's behaviour.
 */
export function useReadOnly(): boolean {
  return useContext(HubContext)?.readOnly ?? false;
}

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/lib/supabase';
import type { Cliente } from '../../store';
import {
  availableExpressDestinations,
  defaultExpressDestinations,
  type ExpressDestination,
} from './expressDestinations';

export interface ExpressIgAccount {
  id: number;
  username: string | null;
  profile_picture_url: string | null;
  authorization_status: string;
  token_expires_at: string | null;
  permissions: string[] | null;
}

export interface ExpressTtAccount {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  authorization_status: string;
}

interface UseExpressAccountsArgs {
  selectedClientId: number | null;
  clientes: Cliente[];
  draft: { postId: number; contaId: string } | null;
  tiktokFeature: boolean;
  limitsLoading: boolean;
  initDestinations: (
    draft: { postId: number; contaId: string },
    initial: ExpressDestination[],
  ) => Promise<void> | void;
}

/**
 * The selected client's Instagram and TikTok accounts, which clients can use Post Express,
 * and the one-time start of a draft's destinations once both account reads settled.
 */
export function useExpressAccounts({
  selectedClientId,
  clientes,
  draft,
  tiktokFeature,
  limitsLoading,
  initDestinations,
}: UseExpressAccountsArgs) {
  const { t } = useTranslation('posts');
  const igQuery = useQuery<ExpressIgAccount | null>({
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

  const ttQuery = useQuery<ExpressTtAccount | null>({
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

  const igAccount = igQuery.data;
  const ttAccount = ttQuery.data;
  const available = availableExpressDestinations({
    hasInstagram: !!igAccount,
    hasActiveTikTok: ttAccount?.authorization_status === 'active',
    tiktokFeature,
  });
  // Only successful reads count; an errored one waits for a refetch. A disabled query
  // never leaves pending, so without the feature there is nothing to wait for.
  const igRead = igQuery.status === 'success';
  const accountsSettled =
    !limitsLoading && igRead && (!tiktokFeature || ttQuery.status === 'success');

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
  const missingPublishPermission = igAccountStatus ? !igAccountStatus.canPublish : false;
  const accountWarning =
    !!(igAccountStatus?.revoked || igAccountStatus?.expired) || missingPublishPermission;
  const warningMessage = igAccountStatus?.revoked
    ? t('warnings.revoked')
    : igAccountStatus?.expired
      ? t('warnings.expired')
      : missingPublishPermission
        ? t('warnings.missingPermission')
        : null;

  // The draft whose destinations started; until then the page reads as busy.
  const [destinationsFor, setDestinationsFor] = useState<number | null>(null);
  const destinationsStarting = !!draft && destinationsFor !== draft.postId;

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

  // A failed read for the selected client: nothing starts until a retry succeeds.
  const igFailed = igQuery.status === 'error';
  const ttFailed = tiktokFeature && ttQuery.status === 'error';
  const accountReadError = !!selectedClientId && (igFailed || ttFailed);
  const retryAccountRead = () => {
    if (igFailed) void igQuery.refetch();
    if (ttFailed) void ttQuery.refetch();
  };

  return {
    igAccount,
    ttAccount,
    igRead,
    available,
    eligibleClients,
    accountWarning,
    warningMessage,
    destinationsStarting,
    accountReadError,
    retryAccountRead,
  };
}

-- Mesaas Rewind (spec docs/superpowers/specs/2026-12-04-rewind-design.md, PR A).
--
-- 1) rewinds: one row per (workspace, scope, client, year) holding two copies.
--    Working copy (data_snapshot, hidden_slides, generated_at, generated_by): what the agency
--    generates and reviews. Published copy (published_snapshot, published_hidden_slides,
--    published_at, published_by): what the client sees, written only by publish and cleared by
--    unpublish. "Published" means published_at is not null.
--    Service role only: the CRM reads and writes through the `rewind` edge function and the Hub
--    through `hub-rewind`, never directly. RLS on with no policy, so the acesso-por-cliente drift
--    suite lists it in v_exempt_no_policy (the functions apply the client scope).
-- 2) rewind_upsert (SECURITY INVOKER, EXECUTE service_role only): writes the working copy
--    atomically and never touches the published copy.
-- 3) platform_settings.rewind_enabled: the kill switch, off.
--
-- Safe to re-run (if not exists / create or replace / on conflict do nothing).
-- Rollback: switch off (every route answers rewind_disabled). The table can stay.

create table if not exists public.rewinds (
  id                      uuid primary key default gen_random_uuid(),
  conta_id                uuid not null references public.workspaces(id) on delete cascade,
  scope                   text not null check (scope in ('workspace', 'cliente')),
  cliente_id              bigint null,
  year                    int not null check (year between 2024 and 2100),
  data_snapshot           jsonb not null,
  hidden_slides           text[] not null default '{}',
  generated_at            timestamptz not null default now(),
  generated_by            uuid null references auth.users(id) on delete set null,
  published_snapshot      jsonb null,
  published_hidden_slides text[] null,
  published_at            timestamptz null,
  published_by            uuid null references auth.users(id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint rewinds_scope_cliente check ((scope = 'workspace') = (cliente_id is null)),
  -- The published copy is whole or absent (published_by may be nulled by a user delete).
  constraint rewinds_published_copy check (
    (published_at is null) = (published_snapshot is null)
    and (published_at is null) = (published_hidden_slides is null)
    and (published_at is not null or published_by is null)
  ),
  -- Only the client rewind is ever shown to someone outside the agency.
  constraint rewinds_published_cliente_only check (published_at is null or scope = 'cliente'),
  -- Tenant-safe and cascading on client delete (same shape as workflow_posts_cliente_same_tenant,
  -- against clientes_id_conta_uq). MATCH SIMPLE: a workspace row (cliente_id null) is not checked.
  constraint rewinds_cliente_same_tenant foreign key (cliente_id, conta_id)
    references public.clientes (id, conta_id) on delete cascade,
  constraint rewinds_subject_year_uq unique nulls not distinct (conta_id, scope, cliente_id, year)
);

create index if not exists rewinds_cliente_idx on public.rewinds (cliente_id) where cliente_id is not null;

comment on table public.rewinds is
  'Mesaas Rewind snapshots (contract v1): working copy + published copy. Service role only: rewind and hub-rewind edge functions.';

alter table public.rewinds enable row level security;
revoke all on table public.rewinds from public, anon, authenticated;
grant select, insert, update, delete on table public.rewinds to service_role;

create or replace function public.rewind_upsert(
  p_conta    uuid,
  p_scope    text,
  p_cliente  bigint,
  p_year     int,
  p_snapshot jsonb,
  p_user     uuid
) returns public.rewinds
language sql
security invoker
set search_path = public
as $$
  insert into public.rewinds as r (conta_id, scope, cliente_id, year, data_snapshot, generated_at, generated_by)
  values (p_conta, p_scope, p_cliente, p_year, p_snapshot, now(), p_user)
  on conflict on constraint rewinds_subject_year_uq do update
    set data_snapshot = excluded.data_snapshot,
        generated_at  = excluded.generated_at,
        generated_by  = excluded.generated_by,
        updated_at    = now()
  returning r.*;
$$;

revoke all on function public.rewind_upsert(uuid, text, bigint, int, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.rewind_upsert(uuid, text, bigint, int, jsonb, uuid) to service_role;

insert into public.platform_settings (key, value)
values ('rewind_enabled', '{"enabled": false, "year": 2026}'::jsonb)
on conflict (key) do nothing;

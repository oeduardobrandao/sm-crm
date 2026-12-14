-- Automação de resposta a story -> DM no Instagram: schema.
-- Spec: docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md ("Dados").
-- As tabelas do fluxo comentário -> DM (ao vivo em prod) ganham o segundo gatilho.
-- Linhas existentes são todas 'comment' (DEFAULT) e já satisfazem os CHECKs novos.
--
-- Locks: ADD COLUMN com DEFAULT constante não reescreve a tabela (PG 11+), mas cada
-- ALTER pega ACCESS EXCLUSIVE; os ADD CONSTRAINT validam varrendo a tabela sob esse
-- lock, e o CREATE INDEX (não CONCURRENTLY: migration roda em transação) bloqueia
-- escrita enquanto constrói. As tabelas são pequenas (recurso recente), então a
-- janela é de milissegundos; o lock_timeout faz falhar rápido, em vez de enfileirar
-- escritas atrás de uma transação longa. Se estourar, é só rodar de novo.
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- instagram_comment_automations
-- ---------------------------------------------------------------------------
ALTER TABLE instagram_comment_automations
  ADD COLUMN trigger_kind text NOT NULL DEFAULT 'comment',
  ADD COLUMN story_media_ids text[],
  ADD COLUMN story_expires_at timestamptz;

ALTER TABLE instagram_comment_automations
  ADD CONSTRAINT ica_trigger_kind_chk CHECK (trigger_kind IN ('comment', 'story_reply')),
  ADD CONSTRAINT ica_story_shape_chk CHECK (
    trigger_kind <> 'story_reply' OR (
      ig_media_id IS NULL
      AND public_reply IS NULL
      AND public_replies = '[]'::jsonb
      AND (story_media_ids IS NULL OR (
        cardinality(story_media_ids) > 0
        AND array_position(story_media_ids, NULL) IS NULL
      ))
    )
  ),
  ADD CONSTRAINT ica_comment_shape_chk CHECK (
    trigger_kind <> 'comment' OR (story_media_ids IS NULL AND story_expires_at IS NULL)
  );

-- O CHECK de keywords (array_length >= 1) não muda: array_length('{}') é NULL e o
-- CHECK com NULL passa, então story com palavras-chave vazias já cabe.

CREATE OR REPLACE FUNCTION ica_trigger_kind_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.trigger_kind IS DISTINCT FROM OLD.trigger_kind THEN
    RAISE EXCEPTION 'trigger_kind is immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER ica_trigger_kind_immutable
  BEFORE UPDATE OF trigger_kind ON instagram_comment_automations
  FOR EACH ROW EXECUTE FUNCTION ica_trigger_kind_immutable();

CREATE INDEX idx_ica_story_ativo
  ON instagram_comment_automations (client_id)
  WHERE ativo AND trigger_kind = 'story_reply';

COMMENT ON TABLE instagram_comment_automations IS
  'Automações de DM do Instagram. O nome é histórico: guarda os dois gatilhos (trigger_kind = comment | story_reply). Não renomear: preserva RLS, grants, FKs e consumidores.';

-- ---------------------------------------------------------------------------
-- instagram_accounts: mesma semântica de comments_subscribed_at. Só o callback OAuth
-- e o cron a gravam, mas isso é convenção do código, não garantia do banco: a tabela
-- usa grants de tabela inteira (sem allowlist por coluna, sem trigger de guarda),
-- igual a comments_subscribed_at.
-- ---------------------------------------------------------------------------
ALTER TABLE instagram_accounts ADD COLUMN IF NOT EXISTS messages_subscribed_at timestamptz;

-- ---------------------------------------------------------------------------
-- instagram_webhook_events
-- ---------------------------------------------------------------------------
ALTER TABLE instagram_webhook_events
  ADD COLUMN kind text NOT NULL DEFAULT 'comment',
  ADD COLUMN message_mid text;

ALTER TABLE instagram_webhook_events
  ADD CONSTRAINT iwe_kind_chk CHECK (kind IN ('comment', 'story_reply')),
  ADD CONSTRAINT iwe_kind_key_chk CHECK (
    (kind = 'comment' AND comment_id IS NOT NULL AND message_mid IS NULL)
    OR (kind = 'story_reply' AND message_mid IS NOT NULL AND comment_id IS NULL)
  );

-- ---------------------------------------------------------------------------
-- instagram_automation_sends
-- ---------------------------------------------------------------------------
ALTER TABLE instagram_automation_sends ALTER COLUMN comment_id DROP NOT NULL;
ALTER TABLE instagram_automation_sends
  ADD COLUMN message_mid text,
  ADD COLUMN trigger_kind text NOT NULL DEFAULT 'comment';

ALTER TABLE instagram_automation_sends
  ADD CONSTRAINT ias_message_mid_key UNIQUE (message_mid),
  ADD CONSTRAINT ias_trigger_kind_chk CHECK (trigger_kind IN ('comment', 'story_reply')),
  ADD CONSTRAINT ias_kind_key_chk CHECK (
    (trigger_kind = 'comment' AND comment_id IS NOT NULL AND message_mid IS NULL)
    OR (trigger_kind = 'story_reply' AND message_mid IS NOT NULL AND comment_id IS NULL)
  );

COMMENT ON COLUMN instagram_automation_sends.commenter_id IS
  'Comentário: id de quem comentou. Story: IGSID de quem respondeu ao story.';
COMMENT ON COLUMN instagram_automation_sends.comment_text IS
  'Comentário: texto do comentário. Story: trecho da resposta ao story.';
COMMENT ON COLUMN instagram_automation_sends.comment_created_at IS
  'Comentário: criação do comentário. Story: timestamp da mensagem de resposta.';
COMMENT ON COLUMN instagram_automation_sends.media_id IS
  'Comentário: id do post comentado. Story: id do story respondido.';

-- ---------------------------------------------------------------------------
-- instagram_automation_contact_automations
-- ---------------------------------------------------------------------------
ALTER TABLE instagram_automation_contact_automations
  ADD COLUMN trigger_kind text NOT NULL DEFAULT 'comment';
ALTER TABLE instagram_automation_contact_automations
  ADD CONSTRAINT iaca_trigger_kind_chk CHECK (trigger_kind IN ('comment', 'story_reply'));

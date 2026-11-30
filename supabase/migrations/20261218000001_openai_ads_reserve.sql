-- Conversions API da OpenAI: última checagem antes de cada envio
-- (spec docs/superpowers/specs/2026-11-28-openai-conversions-api-design.md).
--
-- O sender relia ads_consent por um SELECT solto antes do POST. Dois furos:
-- (a) revogar e conceder de novo entre o claim e essa leitura: set_ads_consent(false) já
--     tinha marcado a linha como skipped, mas a leitura via granted = true e a linha saía;
-- (b) a leitura não olhava a linha, então nada ligava "ainda tem consentimento" a "esta
--     linha ainda é para enviar".
--
-- openai_ads_reserve(p_id) responde true só quando a linha ainda está processing E o dono
-- ainda tem consentimento, na mesma transação e com o consentimento travado FOR SHARE
-- (bloqueante): uma revogação em andamento termina antes, e o reserve passa a ver a linha
-- skipped. Também renova claimed_at, para o lease de 10 minutos contar a partir do envio.
--
-- Ordem dos locks: ads_consent, depois openai_ads_events, a mesma de set_ads_consent (o
-- contrário daria deadlock entre os dois). A leitura inicial da linha é sem lock.
--
-- O que NÃO fecha: uma revogação que commita depois do reserve pega a requisição já saindo
-- (até 10 s, o timeout do POST). Lock de banco não atravessa uma chamada HTTP de edge
-- function. Nesse caso o UPDATE final do sender não casa com nenhuma linha e ele conta o
-- envio como "unrecorded" em vez de sucesso.
--
-- Aditiva. Deploy: esta migration ANTES do openai-capi-cron novo (que chama a RPC).
-- Rollback: redeploy do cron anterior; a função pode ficar.

CREATE OR REPLACE FUNCTION public.openai_ads_reserve(p_id bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT e.user_id INTO v_user
    FROM public.openai_ads_events e
   WHERE e.id = p_id AND e.status = 'processing';
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM 1
     FROM public.ads_consent c
    WHERE c.user_id = v_user AND c.granted
      FOR SHARE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Relê o status: a revogação que o FOR SHARE acabou de esperar já pulou a linha.
  UPDATE public.openai_ads_events e
     SET claimed_at = now()
   WHERE e.id = p_id AND e.status = 'processing';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.openai_ads_reserve(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.openai_ads_reserve(bigint) TO service_role;

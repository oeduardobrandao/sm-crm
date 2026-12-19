/**
 * Desconto aplicado sozinho no checkout da Stripe para quem se cadastrou por uma campanha.
 *
 * O cupom não aparece no link nem no material da campanha: a origem já fica gravada no
 * cadastro (`workspace_acquisition`, só service role), e o `billing-checkout` a lê aqui. Assim o
 * desconto vale mesmo se a pessoa criar a conta no celular e assinar dias depois no computador.
 * Os UTMs vêm do navegador, então isto não é segredo: só use cupons que poderiam ser públicos.
 */

interface CampaignDiscount {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  /** Código promocional da Stripe (o nome, não o id). */
  code: string;
}

export const CAMPAIGN_DISCOUNTS: readonly CampaignDiscount[] = [
  // QR Code do slide final da Imersão IA para Socials e Agências (19/12/2026).
  { utm_source: "imersao", utm_medium: "qrcode", utm_campaign: "imersao-ia", code: "MESAAS15" },
];

/** Código da campanha que aparece no primeiro ou no último toque do cadastro, ou null. */
export function campaignPromoCode(
  row: { first_touch?: unknown; last_touch?: unknown } | null | undefined,
): string | null {
  for (const raw of [row?.last_touch, row?.first_touch]) {
    if (!raw || typeof raw !== "object") continue;
    const touch = raw as Record<string, unknown>;
    const hit = CAMPAIGN_DISCOUNTS.find((c) =>
      touch.utm_source === c.utm_source &&
      touch.utm_medium === c.utm_medium &&
      touch.utm_campaign === c.utm_campaign
    );
    if (hit) return hit.code;
  }
  return null;
}

export interface CampaignDiscountDeps {
  readAcquisition: () => PromiseLike<{
    data: { first_touch?: unknown; last_touch?: unknown } | null;
    error: { message: string } | null;
  }>;
  findPromotionCodeId: (code: string) => Promise<string | null>;
}

/**
 * Id do código promocional a pré-aplicar, ou null. Nunca lança: sem desconto o checkout segue
 * normal (com a caixa de cupom aberta), e um desconto não pode impedir ninguém de pagar.
 */
export async function resolveCampaignPromotionId(
  everSubscribed: boolean,
  deps: CampaignDiscountDeps,
): Promise<string | null> {
  if (everSubscribed) return null;
  try {
    const { data, error } = await deps.readAcquisition();
    if (error) throw new Error(error.message);
    const code = campaignPromoCode(data);
    return code ? await deps.findPromotionCodeId(code) : null;
  } catch (e) {
    console.error(
      "[billing-checkout] campaign discount skipped:",
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
}

/**
 * Cria a sessão com o desconto; se a Stripe recusar a requisição (código desativado, cliente que
 * já comprou), cria sem ele. Qualquer outro erro (rede, timeout, 5xx) sobe: a sessão pode existir.
 */
export async function createWithOptionalPromotion<T>(
  promotionId: string | null,
  create: (promotionId: string | null) => Promise<T>,
): Promise<T> {
  if (!promotionId) return await create(null);
  try {
    return await create(promotionId);
  } catch (e) {
    if ((e as { type?: string } | null)?.type !== "StripeInvalidRequestError") throw e;
    console.warn("[billing-checkout] campaign discount refused by Stripe, retrying without it");
    return await create(null);
  }
}

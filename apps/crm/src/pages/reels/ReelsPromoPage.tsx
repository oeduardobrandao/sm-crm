import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AtSign, Clapperboard, Eye, Mail, MessageCircle, Sparkles } from 'lucide-react';
import { CookiePreferencesLink } from '@/components/consent/CookiePreferencesLink';
import { buildWhatsAppSupportUrl } from '@/lib/whatsapp';

/**
 * Promoção "Reel do Mesaas": quem assina e posta um Reel ou TikTok mostrando o Mesaas recebe
 * parte do último pagamento de volta conforme as views. Valores, perfis e contato ficam todos
 * aqui, para mudar a regra num lugar só (o popup do Admin cita os mesmos números).
 */
export const REELS_PROMO = {
  instagramHandle: '@mesaas.com.br',
  instagramUrl: 'https://www.instagram.com/mesaas.com.br/',
  hashtag: '#mesaas',
  email: 'contato@mesaas.com.br',
  tiers: [
    { views: '2.000', back: '50%' },
    { views: '20.000', back: '100%' },
  ],
} as const;

const [TIER_LOW, TIER_HIGH] = REELS_PROMO.tiers;

/** Pedido de reembolso vai pelo WhatsApp do suporte. Sem o número no build, cai no e-mail. */
const WHATSAPP_URL = buildWhatsAppSupportUrl({ context: 'reels' });
const REFUND_URL =
  WHATSAPP_URL ??
  `mailto:${REELS_PROMO.email}?subject=${encodeURIComponent('Reembolso pelo Reel do Mesaas')}`;

const STEPS = [
  {
    icon: Clapperboard,
    title: 'Grave um Reel mostrando o Mesaas',
    body: 'Mostre o seu dia a dia de verdade: o calendário dos clientes, uma aprovação chegando pelo link, um relatório saindo pronto. Quanto mais real, melhor.',
  },
  {
    icon: AtSign,
    title: `Marque ${REELS_PROMO.instagramHandle} e use ${REELS_PROMO.hashtag}`,
    body: 'Publique no Instagram ou no TikTok com a marcação e a hashtag. É assim que a gente encontra o seu vídeo.',
  },
  {
    icon: Eye,
    title: `Chegue a ${TIER_LOW.views} views`,
    body: `Com ${TIER_LOW.views} visualizações, ${TIER_LOW.back} do seu último pagamento volta para você. Com ${TIER_HIGH.views}, volta ${TIER_HIGH.back}.`,
  },
  {
    icon: WHATSAPP_URL ? MessageCircle : Mail,
    title: WHATSAPP_URL ? 'Peça o seu reembolso pelo WhatsApp' : 'Peça o seu reembolso por e-mail',
    body: `Mande ${WHATSAPP_URL ? 'para o nosso WhatsApp' : `para ${REELS_PROMO.email}`} o link do vídeo, um print com o número de views e o e-mail da sua conta no Mesaas.`,
  },
];

const RULES = [
  'Vale para workspaces com assinatura paga ativa (planos Start, Pro e Max). Contas no plano Free ou em período de teste ainda não têm pagamento para reembolsar.',
  'O reembolso é calculado sobre o último pagamento da assinatura. No plano anual à vista, a base é o valor de um mês (1/12 da fatura). No parcelado em 12x, a base é a última parcela paga.',
  'Um reembolso por workspace. Você pode postar quantos vídeos quiser até um deles chegar à meta, e vale o que tiver mais views no dia do pedido.',
  'As views precisam ser orgânicas: nada de impulsionamento pago, compra de views ou bots. O Mesaas pode conferir os números e recusar pedidos com atividade suspeita.',
  'O vídeo precisa estar público, com a marcação e a hashtag, e continuar no ar por pelo menos 30 dias depois do pedido.',
  'O valor volta para o mesmo meio de pagamento usado na assinatura, em até 10 dias úteis depois da aprovação.',
  'A promoção pode ser encerrada a qualquer momento. Pedidos de vídeos publicados antes do encerramento continuam valendo.',
];

const PAGE_TITLE = `Ganhe até ${TIER_HIGH.back} de volta com um Reel | Mesaas`;

const footerLink = 'text-muted-foreground hover:text-foreground';

export default function ReelsPromoPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = PAGE_TITLE;
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5">
        <a href="/" aria-label="Mesaas">
          <img src="/logo-black.svg" alt="Mesaas" className="h-5 w-auto dark:hidden" />
          <img src="/logo-white.svg" alt="Mesaas" className="hidden h-5 w-auto dark:block" />
        </a>
        <a
          href="#regras"
          className="text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          Regras
        </a>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16">
        <section className="py-10 text-center md:py-16">
          <p className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-[var(--primary-color)]" aria-hidden="true" />
            Promoção para assinantes
          </p>
          <h1 className="mx-auto mb-4 max-w-2xl text-3xl font-bold leading-tight md:text-5xl">
            Grave um Reel e receba até{' '}
            <span className="text-[var(--primary-hover)]">{TIER_HIGH.back}</span> de volta
          </h1>
          <p className="mx-auto max-w-xl text-base text-muted-foreground md:text-lg">
            Mostre como você usa o Mesaas na sua rotina de social media. Se o vídeo bombar, a gente
            devolve parte do que você pagou.
          </p>
        </section>

        <section className="mx-auto mb-12 grid max-w-2xl gap-4 sm:grid-cols-2" aria-label="Metas">
          {REELS_PROMO.tiers.map((tier) => (
            <div
              key={tier.views}
              className="rounded-xl border border-border bg-card p-6 text-center shadow-sm"
            >
              <p className="text-4xl font-bold tracking-tight md:text-5xl">{tier.back}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                do último pagamento de volta com{' '}
                <span className="font-semibold text-foreground">{tier.views} views</span>
              </p>
            </div>
          ))}
        </section>

        <section className="mb-12">
          <h2 className="mb-5 text-center text-xl font-semibold md:text-2xl">Como funciona</h2>
          <ol className="grid gap-4 md:grid-cols-2">
            {STEPS.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="flex gap-4 rounded-xl border border-border bg-card p-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary-color)] text-sm font-bold text-[#12151a]">
                  {i + 1}
                </div>
                <div>
                  <h3 className="mb-1 flex items-center gap-2 text-base font-semibold">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {title}
                  </h3>
                  <p className="text-sm text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mb-12 rounded-xl border border-border bg-card p-6 text-center">
          <h2 className="mb-2 text-lg font-semibold">Pronto para gravar?</h2>
          <p className="mx-auto mb-5 max-w-md text-sm text-muted-foreground">
            Postou e chegou à meta? Mande o pedido com o link do vídeo e o print das views.
          </p>
          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href={REFUND_URL}
              {...(WHATSAPP_URL ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              {WHATSAPP_URL ? 'Pedir reembolso pelo WhatsApp' : 'Pedir meu reembolso'}
            </a>
            <a
              href={REELS_PROMO.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center justify-center rounded-md border border-border px-5 text-sm font-medium hover:bg-accent"
            >
              Ver {REELS_PROMO.instagramHandle}
            </a>
          </div>
        </section>

        <section
          id="regras"
          className="mb-12 scroll-mt-6 rounded-xl border border-border bg-card p-6"
        >
          <h2 className="mb-3 text-lg font-semibold">Regras da promoção</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            {RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>

        <section className="text-center">
          <h2 className="mb-2 text-lg font-semibold">Ainda não usa o Mesaas?</h2>
          <p className="mx-auto mb-4 max-w-md text-sm text-muted-foreground">
            O CRM para quem vive de social media: clientes, aprovação de posts por link,
            agendamento, relatórios e financeiro em um só lugar.
          </p>
          <Link
            to="/login?tab=register"
            className="text-sm font-medium underline underline-offset-4 hover:text-foreground"
          >
            Criar minha conta grátis
          </Link>
        </section>
      </main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} Mesaas</p>
          <nav aria-label="Rodapé" className="flex flex-wrap gap-x-5 gap-y-2">
            <a href="/termos-de-uso" className={footerLink}>
              Termos de uso
            </a>
            <a href="/politica-de-privacidade" className={footerLink}>
              Privacidade
            </a>
            <CookiePreferencesLink className={`text-left ${footerLink}`} />
            {WHATSAPP_URL ? (
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={footerLink}
              >
                WhatsApp
              </a>
            ) : (
              <a href={`mailto:${REELS_PROMO.email}`} className={footerLink}>
                {REELS_PROMO.email}
              </a>
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}

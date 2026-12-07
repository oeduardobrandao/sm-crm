/**
 * Corpo da landing da Imersão IA. JSX puro: sem CSS importado, sem hooks, sem router e sem
 * `import.meta.env`, porque o prerender (scripts/seo/prerender.tsx) o renderiza em Node com
 * renderToStaticMarkup. Estilos, contagem regressiva e animações ficam em ImersaoPage.tsx.
 */
import type { ReactNode } from 'react';
import {
  ArrowRight,
  BarChart3,
  Brain,
  CalendarDays,
  Check,
  Clapperboard,
  Clock,
  GalleryHorizontal,
  ListChecks,
  MessageCircle,
  MessageSquare,
  PlayCircle,
  Repeat,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Workflow,
  X,
} from 'lucide-react';
import {
  CHECKOUT_URL,
  LOTS,
  countdownTo,
  currentLot,
  nextLot,
  shortDate,
  yearProgress,
} from './imersaoData';

const HERO_PHOTO = '/imersao-ia/debora-hero.jpg';
const TEACHER_PHOTO = '/imersao-ia/debora-retrato.jpg';

const TICKER = [
  'Estratégia baseada em dados',
  'Carrosséis com a identidade do cliente',
  'Editor de vídeos sem cara de IA',
  'Sem precisar programar',
  'Ao vivo no Zoom',
  'Gravação por 30 dias',
];

const BLOCKS = [
  {
    n: '01',
    time: '9h às 9h55',
    icon: Brain,
    title: 'O cérebro da agência',
    body: 'Aprenda a transformar briefings, posicionamento, dados do Instagram e relatórios em estratégias, pautas, roteiros e calendários de conteúdo.',
    practice: 'Como montar o planejamento estratégico de um cliente.',
    art: 'strategy',
  },
  {
    n: '02',
    time: '10h às 10h55',
    icon: GalleryHorizontal,
    title: 'O estúdio de carrosséis',
    body: 'Aprenda a criar um fluxo de produção de carrosséis, trabalhando com identidade visual, hierarquia, textos, formatos e ajustes para diferentes clientes.',
    practice: 'Como produzir carrosséis com a identidade de cada cliente.',
    art: 'carousel',
  },
  {
    n: '03',
    time: '11h às 12h',
    icon: Clapperboard,
    title: 'O editor de vídeos sem cara de IA',
    body: 'Aprenda a criar, com o Claude, um editor de vídeos para os seus clientes: cortes, legendas e padrões de edição que respeitam a identidade de cada marca, para o resultado não parecer feito por IA.',
    practice: 'Como montar o fluxo de edição de vídeos de um cliente.',
    art: 'video',
  },
] as const;

const KIT = [
  {
    icon: BarChart3,
    title: 'Estratégia de conteúdo',
    body: 'Como o briefing, o posicionamento e os números do perfil viram pauta e calendário.',
  },
  {
    icon: GalleryHorizontal,
    title: 'Produção de carrosséis',
    body: 'Como cada carrossel sai com a identidade visual e a voz de cada cliente.',
  },
  {
    icon: Video,
    title: 'Edição de vídeos',
    body: 'Como cortes, legendas e padrões de edição respeitam a marca, sem cara de IA.',
  },
];

const BONUS = [
  {
    icon: PlayCircle,
    title: 'Gravação por 30 dias',
    body: 'Não pôde ficar a manhã toda ou quer rever um bloco? Assista de novo na área de membros.',
  },
  {
    icon: ListChecks,
    title: 'Passo a passo prático',
    body: 'Tudo o que for mostrado, organizado para você aplicar sem depender de prompts prontos.',
  },
  {
    icon: MessageCircle,
    title: 'Grupo da turma no WhatsApp',
    body: 'Onde chegam o link do Zoom e os lembretes antes de sábado.',
  },
];

const FIT_YES = [
  'Tem ou gerencia uma agência de marketing ou social media.',
  'É freelancer e atende vários clientes ao mesmo tempo.',
  'Já usa IA, mas sente que fica só no básico.',
  'Quer processos que a equipe consiga repetir.',
  'Não sabe programar e não quer precisar aprender.',
];

const FIT_NO = [
  'Procura uma fórmula para não precisar mais pensar em estratégia.',
  'Quer um curso teórico sobre o futuro da inteligência artificial.',
  'Não pretende aplicar nada em clientes reais.',
];

const INCLUDED = [
  'Imersão ao vivo no Zoom: sábado, 19/12, das 9h às 12h',
  'Os bastidores da agência da Débora: estratégia, carrosséis e vídeos com o Claude',
  'Gravação disponível por 30 dias',
  'Passo a passo prático de tudo o que for mostrado',
  'Grupo da turma no WhatsApp',
];

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Preciso saber programar?',
    a: 'Não. Tudo é feito conversando com o Claude, em português. Você vê tudo funcionando sem escrever código.',
  },
  {
    q: 'Preciso pagar o Claude?',
    a: 'Antes da imersão, você recebe a lista do que dá para fazer no plano gratuito e do que funciona melhor no plano pago, para decidir com calma.',
  },
  {
    q: 'E se eu não puder assistir ao vivo?',
    a: 'A imersão fica gravada e disponível por 30 dias. Ao vivo, você ainda pode tirar dúvidas na hora.',
  },
  {
    q: 'Já uso o ChatGPT. Serve para mim?',
    a: 'Serve. O foco é o processo de social media, e o Claude é a ferramenta usada na imersão.',
  },
  {
    q: 'A IA substitui o editor de vídeo?',
    a: 'Não. Ela organiza e acelera a edição com os padrões de cada cliente: cortes, legendas e estilo. O olhar criativo continua sendo seu ou da sua equipe.',
  },
  {
    q: 'Como funcionam os lotes?',
    a: 'O preço sobe conforme a data: lote 1 por R$ 47 até sexta, 11/12, às 23h59; lote 2 por R$ 67 até quarta, 16/12, às 23h59; lote 3 por R$ 97 até sexta, 18/12, às 23h59, quando as inscrições fecham.',
  },
  {
    q: 'Como recebo o link da imersão?',
    a: 'Assim que o pagamento é aprovado, você é levado para o grupo da turma no WhatsApp. É por lá que chegam o link da sala no Zoom e os lembretes. O acesso à área de membros chega no seu e-mail.',
  },
];

/* ---------- Ilustrações (SVG/CSS, decorativas) ---------- */

function StrategyArt() {
  return (
    <div className="imx-art imx-art--strategy" aria-hidden="true">
      <div className="imx-art-head">
        <span>Posts que mais salvaram · 90 dias</span>
        <BarChart3 size={16} />
      </div>
      <div className="imx-bars">
        {[38, 52, 44, 70, 58, 86, 74].map((h, i) => (
          <i key={i} style={{ height: `${h}%` }} />
        ))}
      </div>
      <div className="imx-cal">
        {Array.from({ length: 14 }, (_, i) => (
          <i key={i} className={[1, 4, 6, 9, 12].includes(i) ? 'is-on' : undefined} />
        ))}
      </div>
    </div>
  );
}

function CarouselArt() {
  return (
    <div className="imx-art imx-art--carousel" aria-hidden="true">
      <div className="imx-slide imx-slide--3" />
      <div className="imx-slide imx-slide--2" />
      <div className="imx-slide imx-slide--1">
        <span className="imx-slide-tag">1/7</span>
        <b>3 sinais de que sua pele precisa de atenção</b>
        <i />
        <i />
      </div>
    </div>
  );
}

function VideoArt() {
  return (
    <div className="imx-art imx-art--video" aria-hidden="true">
      <div className="imx-screen">
        <PlayCircle size={28} strokeWidth={1.5} />
        <span className="imx-caption">legenda no padrão da marca</span>
      </div>
      <div className="imx-tracks">
        <div className="imx-track">
          <i style={{ width: '22%' }} />
          <i style={{ width: '34%' }} />
          <i style={{ width: '18%' }} />
        </div>
        <div className="imx-track imx-track--alt">
          <i style={{ width: '40%' }} />
          <i style={{ width: '28%' }} />
        </div>
        <span className="imx-playhead" />
      </div>
    </div>
  );
}

const ART: Record<(typeof BLOCKS)[number]['art'], () => ReactNode> = {
  strategy: StrategyArt,
  carousel: CarouselArt,
  video: VideoArt,
};

/** O símbolo de quatro quadrados do Mesaas, como grafismo de fundo. */
function MarkGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 250 190" aria-hidden="true" focusable="false">
      <path d="M130 101H250V164C250 173 242.5 181 233 181H130V101Z" fill="url(#imxMarkGrad)" />
      <path d="M0 28C0 18.5 7.5 11 17 11H120V91H0V28Z" fill="#3984FF" />
      <rect y="101" width="120" height="80" fill="#FF3F3F" />
      <rect x="130" y="11" width="120" height="80" fill="#6AC9D0" />
      <defs>
        <linearGradient
          id="imxMarkGrad"
          x1="130"
          y1="101"
          x2="244.5"
          y2="175.5"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#C6229B" />
          <stop offset="0.3" stopColor="#EA0E78" />
          <stop offset="0.6" stopColor="#FE3452" />
          <stop offset="0.76" stopColor="#FE7340" />
          <stop offset="1" stopColor="#FFC32E" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function CtaLink({
  children,
  href = '#inscricao',
  variant = 'primary',
  size,
}: {
  children: ReactNode;
  href?: string;
  variant?: 'primary' | 'ghost';
  size?: 'small' | 'big';
}) {
  const external = href.startsWith('http');
  return (
    <a
      className={['imx-btn', `imx-btn--${variant}`, size ? `imx-btn--${size}` : '']
        .filter(Boolean)
        .join(' ')}
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
      {variant === 'primary' && <ArrowRight size={size === 'small' ? 16 : 18} aria-hidden="true" />}
    </a>
  );
}

function SectionHead({
  eyebrow,
  title,
  lede,
}: {
  eyebrow: string;
  title: ReactNode;
  lede?: string;
}) {
  return (
    <div className="imx-sec-head" data-reveal>
      <p className="imx-eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      {lede && <p className="imx-sec-lede">{lede}</p>}
    </div>
  );
}

export interface ImersaoContentProps {
  /** Instante usado para lote, preço e contagem regressiva. */
  now: number;
}

export default function ImersaoContent({ now }: ImersaoContentProps) {
  const lot = currentLot(now);
  const next = lot ? nextLot(lot) : null;
  const price = lot?.price ?? LOTS[LOTS.length - 1].price;
  const countdown = lot ? countdownTo(lot.until, now) : null;
  const open = Boolean(lot && countdown);
  const pct = yearProgress(now);
  const pctLabel = Math.floor(pct * 100);
  // Todo CTA de compra vai direto ao checkout; com as inscrições fechadas, à seção de inscrição.
  const buyHref = open ? CHECKOUT_URL : '#inscricao';

  const timerLabel = !open
    ? 'Inscrições encerradas'
    : next
      ? `Lote ${lot!.n} por R$ ${lot!.price} até ${shortDate(lot!)}, às 23h59`
      : `Inscrições até ${shortDate(lot!)}, às 23h59`;

  const lotNote = !open
    ? 'As inscrições desta turma foram encerradas.'
    : `Pagamento seguro pela Kiwify, no cartão ou no Pix. ${
        next
          ? `Lote ${lot!.n} até ${lot!.label}, às 23h59. Depois, R$ ${next.price}.`
          : `Último lote: inscrições até ${lot!.label}, às 23h59.`
      }`;

  return (
    <div className="imx imx-root">
      <header className="imx-top">
        <div className="imx-wrap imx-top-row">
          <a
            className="imx-lockup"
            href="#topo"
            aria-label="Mesaas · Imersão IA para Socials e Agências"
          >
            <img src="/logo-white.svg" alt="Mesaas" width="110" height="20" />
            <span className="imx-lockup-sep" aria-hidden="true" />
            <b>Imersão IA para Socials e Agências</b>
          </a>
          <nav className="imx-nav" aria-label="Seções">
            <a href="#programa">Programa</a>
            <a href="#kit">O que você leva</a>
            <a href="#quem-ensina">Quem ensina</a>
            <a href="#faq">FAQ</a>
          </nav>
          <CtaLink size="small" href={buyHref}>
            Garantir vaga
          </CtaLink>
        </div>
      </header>

      <main id="topo">
        {/* Hero */}
        <div className="imx-hero">
          <div className="imx-hero-bg" aria-hidden="true">
            <span className="imx-orb imx-orb--a" />
            <span className="imx-orb imx-orb--b" />
            <span className="imx-grid" />
          </div>
          <div className="imx-wrap imx-hero-grid">
            <div className="imx-hero-copy">
              <p className="imx-kicker">
                <span className="imx-live" aria-hidden="true" />
                Imersão ao vivo no Zoom, sábado, 19 de dezembro
              </p>
              <h1>
                Domine a IA nos processos de social media{' '}
                <span className="imx-hl">antes de 2026 acabar.</span>
              </h1>
              <p className="imx-lede">
                Em uma manhã de imersão prática, você aprende a usar o Claude para{' '}
                <strong>criar estratégias de conteúdo baseadas em dados</strong>,{' '}
                <strong>produzir carrosséis com a identidade dos seus clientes</strong> e{' '}
                <strong>criar um editor de vídeos sem cara de IA</strong>. Mesmo sem saber
                programar.
              </p>
              <div className="imx-hero-cta">
                <CtaLink size="big" href={buyHref}>
                  Quero entrar por R$ {price}
                </CtaLink>
                <CtaLink variant="ghost" size="big" href="#programa">
                  Ver o programa
                </CtaLink>
              </div>
              <ul className="imx-facts">
                <li>
                  <Clock size={16} aria-hidden="true" />
                  <b>3 horas</b> ao vivo
                </li>
                <li>
                  <CalendarDays size={16} aria-hidden="true" />
                  <b>Sábado, 19/12</b> · 9h às 12h (Brasília)
                </li>
                <li>
                  <PlayCircle size={16} aria-hidden="true" />
                  <b>Gravações</b> por 30 dias
                </li>
              </ul>
            </div>

            <figure className="imx-portrait">
              <div className="imx-portrait-frame">
                <img
                  src={HERO_PHOTO}
                  alt="Débora Kristin, fundadora da DK Marketing Médico"
                  width="640"
                  height="796"
                  fetchPriority="high"
                />
              </div>
              <figcaption className="imx-pill imx-pill--name">
                com <b>Débora Kristin</b>
              </figcaption>
              <div className="imx-float imx-float--a" aria-hidden="true">
                <Sparkles size={15} />
                Estratégia de dezembro pronta
              </div>
              <div className="imx-float imx-float--b" aria-hidden="true">
                <GalleryHorizontal size={15} />
                Carrossel 7/7 no padrão da marca
              </div>
              <div className="imx-timer" aria-label="Contagem regressiva para o fim do lote atual">
                <div className="imx-timer-top">
                  <span className="imx-timer-lbl">{timerLabel}</span>
                  <span className="imx-timer-yr">2026 · {pctLabel}% concluído</span>
                </div>
                <div className="imx-bar" aria-hidden="true">
                  <i style={{ width: `${(pct * 100).toFixed(1)}%` }} />
                </div>
                {countdown && (
                  <div className="imx-cd">
                    <div>
                      <b>{countdown.days}</b>
                      <span>dias</span>
                    </div>
                    <div>
                      <b>{countdown.hours}</b>
                      <span>horas</span>
                    </div>
                    <div>
                      <b>{countdown.minutes}</b>
                      <span>min</span>
                    </div>
                    <div>
                      <b>{countdown.seconds}</b>
                      <span>seg</span>
                    </div>
                  </div>
                )}
              </div>
            </figure>
          </div>
        </div>

        {/* Faixa animada */}
        <div className="imx-ticker" aria-hidden="true">
          <div className="imx-ticker-track">
            {[...TICKER, ...TICKER].map((t, i) => (
              <span key={i}>
                <Sparkles size={14} />
                {t}
              </span>
            ))}
          </div>
        </div>

        {/* Problema */}
        <section className="imx-section" id="problema">
          <div className="imx-wrap">
            <SectionHead
              eyebrow="O problema"
              title="Pedir legenda pra IA não muda a sua agência."
              lede="Você passou 2026 vendo a inteligência artificial transformar o mercado. Mas a operação continua igual: briefing no WhatsApp, planilha solta, carrossel feito do zero, vídeo que leva dias."
            />
            <div className="imx-versus">
              <div className="imx-card imx-versus-chat" data-reveal>
                <div className="imx-card-icon imx-card-icon--muted">
                  <MessageSquare size={22} aria-hidden="true" />
                </div>
                <h3>Claude como chat</h3>
                <ul className="imx-list imx-list--no">
                  <li>Você pergunta, ele responde, você copia e cola.</li>
                  <li>Amanhã começa do zero, sem lembrar do cliente.</li>
                  <li>O resultado sai genérico e com cara de IA.</li>
                </ul>
                <p className="imx-prompt">“Me dá 10 ideias de post para dermatologista.”</p>
              </div>
              <div className="imx-versus-arrow" aria-hidden="true">
                <ArrowRight size={22} />
              </div>
              <div className="imx-card imx-versus-sys" data-reveal>
                <div className="imx-card-icon">
                  <Workflow size={22} aria-hidden="true" />
                </div>
                <h3>Claude como sistema</h3>
                <ul className="imx-list imx-list--yes">
                  <li>Ele já conhece o posicionamento, o tom de voz e os números do cliente.</li>
                  <li>Gera estratégia, carrossel e vídeo no padrão de cada marca.</li>
                  <li>Vira um processo que sua equipe repete todos os dias.</li>
                </ul>
                <p className="imx-prompt imx-prompt--hot">
                  “Com base nos 5 posts que mais geraram salvamentos nos últimos 90 dias, monte o
                  calendário de dezembro.”
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Programa */}
        <section className="imx-section" id="programa">
          <div className="imx-wrap">
            <SectionHead
              eyebrow="O programa"
              title="Uma manhã para pensar, produzir e construir."
              lede="São 3 horas divididas em três blocos. A Débora abre como faz na própria agência: primeiro a estratégia com o Claude, depois a produção dos carrosséis e, por fim, a edição dos vídeos dos clientes."
            />
            <ol className="imx-days">
              {BLOCKS.map((b) => {
                const Icon = b.icon;
                const Art = ART[b.art];
                return (
                  <li key={b.n} className="imx-card imx-day" data-reveal>
                    <div className="imx-day-side">
                      <div className="imx-num">{b.n}</div>
                      <div className="imx-when">
                        Bloco {Number(b.n)}
                        <span>{b.time}</span>
                      </div>
                    </div>
                    <div className="imx-day-main">
                      <div className="imx-day-title">
                        <span className="imx-card-icon">
                          <Icon size={22} aria-hidden="true" />
                        </span>
                        <h3>{b.title}</h3>
                      </div>
                      <p>{b.body}</p>
                      <div className="imx-deliver">
                        <span>Na prática</span>
                        <strong>{b.practice}</strong>
                      </div>
                    </div>
                    <Art />
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* O que você leva */}
        <section className="imx-section" id="kit">
          <div className="imx-wrap">
            <SectionHead
              eyebrow="O que você leva"
              title="Você vê por dentro como a agência da Débora produz."
              lede="As três frentes do dia a dia, feitas com o Claude e sem cara de IA, do jeito que acontecem com os clientes de verdade."
            />
            <div className="imx-kit">
              {KIT.map((k) => {
                const Icon = k.icon;
                return (
                  <article key={k.title} className="imx-card imx-kit-card" data-reveal>
                    <span className="imx-card-icon imx-card-icon--lg">
                      <Icon size={26} aria-hidden="true" />
                    </span>
                    <h3>{k.title}</h3>
                    <p>{k.body}</p>
                  </article>
                );
              })}
            </div>
            <h3 className="imx-subhead" data-reveal>
              E ainda incluído na inscrição
            </h3>
            <div className="imx-bonus">
              {BONUS.map((b) => {
                const Icon = b.icon;
                return (
                  <article key={b.title} data-reveal>
                    <span className="imx-bonus-icon">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    <div>
                      <h4>{b.title}</h4>
                      <p>{b.body}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Para quem */}
        <section className="imx-section" id="para-quem">
          <div className="imx-wrap">
            <SectionHead eyebrow="Para quem" title="Feita para quem vive de social media." />
            <div className="imx-fit">
              <div className="imx-card imx-fit-yes" data-reveal>
                <h3>
                  <Users size={20} aria-hidden="true" /> É para você se
                </h3>
                <ul className="imx-list imx-list--ok">
                  {FIT_YES.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
              <div className="imx-card imx-fit-no" data-reveal>
                <h3>
                  <X size={20} aria-hidden="true" /> Não é para você se
                </h3>
                <ul className="imx-list imx-list--no">
                  {FIT_NO.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Quem ensina */}
        <section className="imx-section" id="quem-ensina">
          <div className="imx-wrap">
            <div className="imx-card imx-teacher" data-reveal>
              <MarkGlyph className="imx-teacher-glyph" />
              <div className="imx-teacher-photo">
                <img
                  src={TEACHER_PHOTO}
                  alt="Retrato de Débora Kristin"
                  width="400"
                  height="400"
                  loading="lazy"
                />
              </div>
              <div>
                <p className="imx-eyebrow">Quem ensina</p>
                <h3>Débora Kristin</h3>
                <p className="imx-role">Fundadora da DK Marketing Médico</p>
                <p className="imx-bio">
                  Débora comanda uma agência de marketing para médicos e usa o Claude no dia a dia
                  da operação:{' '}
                  <b>
                    do planejamento estratégico à produção de carrosséis, roteiros e vídeos dos
                    clientes
                  </b>
                  . Na imersão, ela mostra os fluxos que usa de verdade, para você adaptar à sua
                  agência.
                </p>
                <ul className="imx-tags">
                  <li>
                    <Brain size={14} aria-hidden="true" /> Estratégia
                  </li>
                  <li>
                    <GalleryHorizontal size={14} aria-hidden="true" /> Carrosséis
                  </li>
                  <li>
                    <Clapperboard size={14} aria-hidden="true" /> Vídeos
                  </li>
                  <li>
                    <Repeat size={14} aria-hidden="true" /> Processos
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Inscrição */}
        <section className="imx-section" id="inscricao">
          <div className="imx-wrap">
            <SectionHead
              eyebrow="Inscrição"
              title={
                <>
                  3 horas de imersão <span className="imx-hl">por R$ {price}.</span>
                </>
              }
              lede="Um valor acessível de propósito, para você não deixar para 2027 o que dá para aprender agora."
            />
            <ol className="imx-lots" aria-label="Lotes">
              {LOTS.map((l) => {
                const state = !lot || l.n < lot.n ? 'past' : l.n === lot.n ? 'now' : 'next';
                return (
                  <li key={l.n} className="imx-lot" data-state={state} data-reveal>
                    <span className="imx-lot-n">Lote {l.n}</span>
                    <b>R$ {l.price}</b>
                    <span className="imx-lot-until">
                      {state === 'past' ? 'Encerrado' : `até ${shortDate(l)}`}
                    </span>
                    {state === 'now' && <span className="imx-lot-badge">Agora</span>}
                  </li>
                );
              })}
            </ol>
            <div className="imx-card imx-price" data-reveal>
              <div className="imx-price-list">
                <ul className="imx-list imx-list--yes">
                  {INCLUDED.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
              <div className="imx-stub">
                <span className="imx-stub-lbl">
                  Imersão IA para Socials e Agências · Lote {lot?.n ?? LOTS[LOTS.length - 1].n}
                </span>
                <div className="imx-amount">
                  <sup>R$</sup>
                  {price}
                </div>
                <span className="imx-stub-lbl">{lotNote}</span>
                {open ? (
                  <CtaLink size="big" href={CHECKOUT_URL}>
                    Quero minha vaga
                  </CtaLink>
                ) : (
                  <span className="imx-btn imx-btn--ghost imx-btn--big" aria-disabled="true">
                    Inscrições encerradas
                  </span>
                )}
                <p className="imx-secure">
                  <ShieldCheck size={16} aria-hidden="true" /> Compra segura pela Kiwify
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="imx-section" id="faq">
          <div className="imx-wrap">
            <SectionHead eyebrow="Dúvidas" title="Perguntas frequentes" />
            <div className="imx-faq">
              {FAQ.map((f) => (
                <details key={f.q} data-reveal>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final */}
        <section className="imx-final">
          <div className="imx-final-glow" aria-hidden="true" />
          <MarkGlyph className="imx-final-glyph" />
          <div className="imx-wrap" data-reveal>
            <h2>
              Termine 2026 dominando <span className="imx-hl">novas possibilidades</span> para sua
              agência.
            </h2>
            <p>
              Não é sobre pedir para a IA escrever uma legenda. É sobre construir uma operação de
              conteúdo muito mais inteligente.
            </p>
            <CtaLink size="big" href={buyHref}>
              Garantir minha vaga por R$ {price}
            </CtaLink>
            <p className="imx-final-check">
              <Check size={16} aria-hidden="true" /> Sábado, 19/12 · 9h às 12h · ao vivo no Zoom
            </p>
          </div>
        </section>
      </main>

      <footer className="imx-footer">
        <div className="imx-wrap imx-footer-row">
          <img src="/logo-white.svg" alt="Mesaas" width="88" height="16" />
          <span>Imersão IA para Socials e Agências · com Débora Kristin · 2026</span>
          <span>
            Treinamento independente, sem vínculo com a Anthropic. Claude é uma marca da Anthropic.
          </span>
        </div>
      </footer>
    </div>
  );
}

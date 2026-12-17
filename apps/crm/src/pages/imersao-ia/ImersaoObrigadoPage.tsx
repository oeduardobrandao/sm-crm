import { useEffect } from 'react';
import { ArrowRight, CalendarDays, Check, Clock, Mail, MessageCircle, Video } from 'lucide-react';
import { IMERSAO_PATH, WHATSAPP_GROUP_URL } from './imersaoData';
import './imersao.css';

const TITLE = 'Inscrição confirmada · Imersão IA para Socials e Agências';

/**
 * Página de obrigado da Imersão IA (/imersao-ia/obrigado), para onde a Kiwify manda quem comprou.
 * Fica fora do sitemap e do prerender: o vercel.json serve o app.html (noindex) nesta rota.
 */
export default function ImersaoObrigadoPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = TITLE;
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="imx imx-root">
      <header className="imx-top">
        <div className="imx-wrap imx-top-row">
          <a
            className="imx-lockup"
            href={IMERSAO_PATH}
            aria-label="Mesaas · Imersão IA para Socials e Agências"
          >
            <img src="/logo-white.svg" alt="Mesaas" width="110" height="20" />
            <span className="imx-lockup-sep" aria-hidden="true" />
            <b>Imersão IA para Socials e Agências</b>
          </a>
        </div>
      </header>

      <main className="imx-thanks">
        <div className="imx-hero-bg" aria-hidden="true">
          <span className="imx-orb imx-orb--a" />
          <span className="imx-orb imx-orb--b" />
        </div>
        <div className="imx-wrap imx-thanks-wrap">
          <span className="imx-thanks-check" aria-hidden="true">
            <Check size={28} strokeWidth={3} />
          </span>
          <p className="imx-eyebrow">Inscrição confirmada</p>
          <h1>
            Sua vaga está garantida. <span className="imx-hl">Falta um passo.</span>
          </h1>
          <p className="imx-lede">
            Entre no grupo da turma no WhatsApp. É por lá que chegam o link do Zoom e os lembretes
            antes de sábado.
          </p>

          <a
            className="imx-btn imx-btn--primary imx-btn--big imx-thanks-cta"
            href={WHATSAPP_GROUP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={20} aria-hidden="true" />
            Entrar no grupo do WhatsApp
            <ArrowRight size={18} aria-hidden="true" />
          </a>

          <ul className="imx-facts imx-thanks-facts">
            <li>
              <CalendarDays size={18} aria-hidden="true" />
              <span>
                <b>Sábado, 19/12</b>
              </span>
            </li>
            <li>
              <Clock size={18} aria-hidden="true" />
              <span>
                <b>9h às 12h</b> (Brasília)
              </span>
            </li>
            <li>
              <Video size={18} aria-hidden="true" />
              <span>
                <b>Ao vivo no Zoom</b>
              </span>
            </li>
          </ul>

          <p className="imx-thanks-note">
            <Mail size={16} aria-hidden="true" />O comprovante da compra chega no seu e-mail pela
            Kiwify.
          </p>
        </div>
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

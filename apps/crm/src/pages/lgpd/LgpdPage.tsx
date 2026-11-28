import { usePageMeta } from '../../lib/usePageMeta';
import { CookiePreferencesLink } from '../../components/consent/CookiePreferencesLink';

export default function LgpdPage() {
  usePageMeta('/lgpd');
  return (
    <div style={{ maxWidth: 800, margin: '0 auto', padding: '2rem 1rem' }} className="animate-up">
      <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
        <h1
          style={{
            fontFamily: 'var(--font-heading)',
            fontSize: '2.5rem',
            color: 'var(--text-main)',
            marginBottom: '0.5rem',
          }}
        >
          LGPD — Proteção de Dados
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>
          Como o Mesaas se adequa à Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018).
        </p>
      </div>

      <div className="card" style={{ lineHeight: 1.7 }}>
        <div style={{ marginBottom: '2rem', color: 'var(--text-muted)', fontSize: '0.95rem' }}>
          <p>
            A <strong>EBS IT SOLUTIONS</strong> (CNPJ 63.758.902/0001-01), operadora da plataforma{' '}
            <strong>Mesaas</strong>, está comprometida com a proteção dos dados pessoais de seus
            usuários em conformidade com a Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº
            13.709/2018).
          </p>
          <p style={{ marginTop: '0.5rem' }}>
            Este documento complementa nossa{' '}
            <a
              href="/politica-de-privacidade"
              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
            >
              Política de Privacidade
            </a>{' '}
            e nossos{' '}
            <a
              href="/termos-de-uso"
              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
            >
              Termos de Uso
            </a>
            , detalhando as práticas específicas de proteção de dados adotadas pela plataforma.
          </p>
        </div>

        {[
          {
            title: '1. Controlador e Encarregado de Dados',
            content: (
              <>
                <p>
                  <strong>Controlador:</strong> EBS IT SOLUTIONS — CNPJ 63.758.902/0001-01, com sede
                  em Fortaleza/CE.
                </p>
                <p style={{ marginTop: '0.5rem' }}>
                  <strong>Encarregado de Dados (DPO):</strong> Para exercer seus direitos ou
                  esclarecer dúvidas sobre o tratamento de dados pessoais, entre em contato pelo
                  e-mail{' '}
                  <a
                    href="mailto:privacidade@mesaas.com.br"
                    style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                  >
                    privacidade@mesaas.com.br
                  </a>
                  .
                </p>
              </>
            ),
          },
          {
            title: '2. Bases Legais para Tratamento',
            content: (
              <>
                <p>
                  O Mesaas trata dados pessoais com base nas seguintes hipóteses previstas no art.
                  7º da LGPD:
                </p>
                <ul>
                  <li>
                    <strong>Execução de contrato</strong> (art. 7º, V) — para fornecer os serviços
                    contratados na plataforma;
                  </li>
                  <li>
                    <strong>Consentimento</strong> (art. 7º, I) — para comunicações de marketing e
                    funcionalidades opcionais;
                  </li>
                  <li>
                    <strong>Legítimo interesse</strong> (art. 7º, IX) — para melhoria dos serviços,
                    segurança e prevenção a fraudes;
                  </li>
                  <li>
                    <strong>Cumprimento de obrigação legal</strong> (art. 7º, II) — para atender
                    exigências fiscais e regulatórias.
                  </li>
                </ul>
              </>
            ),
          },
          {
            title: '3. Dados Pessoais Coletados',
            content: (
              <>
                <p>Coletamos e tratamos as seguintes categorias de dados pessoais:</p>
                <ul>
                  <li>
                    <strong>Dados de identificação:</strong> nome, e-mail, telefone, CPF/CNPJ;
                  </li>
                  <li>
                    <strong>Dados de acesso:</strong> credenciais de login, endereço IP, logs de
                    acesso;
                  </li>
                  <li>
                    <strong>Dados de uso:</strong> funcionalidades utilizadas, preferências de
                    configuração;
                  </li>
                  <li>
                    <strong>Dados de integração:</strong> tokens de acesso a plataformas de
                    terceiros (armazenados de forma criptografada);
                  </li>
                  <li>
                    <strong>Dados financeiros:</strong> informações de faturamento e pagamento
                    (quando aplicável).
                  </li>
                </ul>
              </>
            ),
          },
          {
            title: '4. Direitos do Titular',
            content: (
              <>
                <p>Conforme os artigos 17 a 22 da LGPD, você tem direito a:</p>
                <ul>
                  <li>
                    <strong>Confirmação e acesso</strong> — saber se tratamos seus dados e acessar
                    uma cópia;
                  </li>
                  <li>
                    <strong>Correção</strong> — solicitar a correção de dados incompletos, inexatos
                    ou desatualizados;
                  </li>
                  <li>
                    <strong>Anonimização, bloqueio ou eliminação</strong> — de dados desnecessários,
                    excessivos ou tratados em desconformidade;
                  </li>
                  <li>
                    <strong>Portabilidade</strong> — receber seus dados em formato estruturado para
                    transferência a outro fornecedor;
                  </li>
                  <li>
                    <strong>Eliminação</strong> — solicitar a exclusão de dados tratados com base em
                    consentimento;
                  </li>
                  <li>
                    <strong>Revogação do consentimento</strong> — retirar o consentimento a qualquer
                    momento;
                  </li>
                  <li>
                    <strong>Oposição</strong> — se opor ao tratamento quando realizado em
                    desconformidade com a LGPD;
                  </li>
                  <li>
                    <strong>Revisão de decisões automatizadas</strong> — solicitar a revisão de
                    decisões tomadas exclusivamente com base em tratamento automatizado.
                  </li>
                </ul>
                <p>
                  Para exercer qualquer desses direitos, envie sua solicitação para{' '}
                  <a
                    href="mailto:privacidade@mesaas.com.br"
                    style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                  >
                    privacidade@mesaas.com.br
                  </a>
                  . Responderemos em até 15 dias úteis.
                </p>
              </>
            ),
          },
          {
            title: '5. Medidas de Segurança',
            content: (
              <>
                <p>
                  Adotamos medidas técnicas e administrativas para proteger os dados pessoais,
                  incluindo:
                </p>
                <ul>
                  <li>Criptografia de dados em trânsito (HTTPS/TLS) e em repouso;</li>
                  <li>
                    Criptografia de tokens de integração com chave dedicada (
                    <code>TOKEN_ENCRYPTION_KEY</code>);
                  </li>
                  <li>Controle de acesso baseado em papéis (owner, admin, agent);</li>
                  <li>
                    Row Level Security (RLS) no banco de dados para isolamento de dados entre
                    workspaces;
                  </li>
                  <li>Autenticação segura via Supabase Auth;</li>
                  <li>Logs de auditoria para operações sensíveis.</li>
                </ul>
              </>
            ),
          },
          {
            title: '6. Compartilhamento de Dados',
            content: (
              <>
                <p>Os dados pessoais podem ser compartilhados com:</p>
                <ul>
                  <li>
                    <strong>Supabase</strong> — infraestrutura de banco de dados e autenticação;
                  </li>
                  <li>
                    <strong>Vercel</strong> — hospedagem da aplicação;
                  </li>
                  <li>
                    <strong>Cloudflare</strong> — armazenamento de mídia (R2);
                  </li>
                  <li>
                    <strong>Meta/Instagram</strong> — quando o usuário conecta suas contas
                    voluntariamente.
                  </li>
                </ul>
                <p>
                  Todos os prestadores de serviço são contratados sob obrigações de
                  confidencialidade e proteção de dados compatíveis com a LGPD.{' '}
                  <strong>Não vendemos</strong> dados pessoais a terceiros.
                </p>
              </>
            ),
          },
          {
            title: '7. Transferência Internacional de Dados',
            content: (
              <p>
                Alguns dos nossos prestadores de serviço podem estar localizados fora do Brasil.
                Nestes casos, garantimos que a transferência internacional de dados ocorre em
                conformidade com o art. 33 da LGPD, adotando cláusulas contratuais padrão e
                verificando que o país de destino oferece grau de proteção adequado ou que existem
                garantias suficientes.
              </p>
            ),
          },
          {
            title: '8. Retenção de Dados',
            content: (
              <>
                <p>Os dados pessoais são mantidos pelo tempo necessário para:</p>
                <ul>
                  <li>Cumprir as finalidades para as quais foram coletados;</li>
                  <li>Atender obrigações legais e regulatórias;</li>
                  <li>Exercer direitos em processos judiciais, administrativos ou arbitrais.</li>
                </ul>
                <p>
                  Após o cancelamento da conta, os dados são eliminados em até 30 dias, exceto
                  quando houver obrigação legal de retenção ou necessidade de guarda para fins de
                  auditoria.
                </p>
              </>
            ),
          },
          {
            title: '9. Incidentes de Segurança',
            content: (
              <p>
                Em caso de incidente de segurança que possa acarretar risco ou dano relevante aos
                titulares de dados, o Mesaas comunicará a Autoridade Nacional de Proteção de Dados
                (ANPD) e os titulares afetados em prazo razoável, conforme o art. 48 da LGPD,
                descrevendo a natureza dos dados afetados, os riscos envolvidos e as medidas
                adotadas para reverter ou mitigar os efeitos do incidente.
              </p>
            ),
          },
          {
            title: '10. Autoridade Nacional de Proteção de Dados',
            content: (
              <p>
                Se você acredita que o tratamento de seus dados pessoais viola a LGPD, você tem o
                direito de apresentar reclamação à Autoridade Nacional de Proteção de Dados (ANPD),
                por meio do site{' '}
                <a
                  href="https://www.gov.br/anpd"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                >
                  www.gov.br/anpd
                </a>
                .
              </p>
            ),
          },
          {
            title: '11. Cookies e armazenamento',
            content: (
              <>
                <p>
                  Usamos armazenamento do navegador (cookies e localStorage) e ferramentas de
                  terceiros em duas categorias: as sempre ativas, necessárias ou de legítimo
                  interesse para o Mesaas funcionar, se manter seguro e medir falhas e acessos, e as
                  opcionais, que dependem do seu consentimento (art. 7º, I, da LGPD). Você escolhe
                  no banner exibido na primeira visita e pode mudar de ideia a qualquer momento.
                </p>
                <p style={{ marginTop: '0.5rem' }}>
                  <strong>Sempre ativas:</strong> sessão de login, idioma, tema, a proteção contra
                  versões desatualizadas do app e o registro desta escolha (essenciais para o
                  funcionamento), além do monitoramento de erros (Sentry) e da medição agregada de
                  acessos (Vercel Analytics), que se apoiam em legítimo interesse (art. 7º, IX).
                  Também guardamos no navegador, por até 90 dias, qual campanha ou site trouxe você
                  (as etiquetas da campanha e o domínio do site de origem, sem identificadores de
                  anúncio), e ligamos essa informação à conta no cadastro para medir quais canais
                  trazem clientes. No blog, contamos leituras de forma anônima, sem cookies e sem
                  guardar o IP: para não contar a mesma leitura duas vezes, guardamos um código
                  embaralhado com uma chave do dia. A chave é apagada na virada do dia e, a partir
                  daí, o código não pode mais ser ligado a um IP. Preferências de interface (por
                  exemplo, guias e tours já concluídos) ficam apenas no seu navegador e não são
                  usadas para rastreamento. Você pode se opor ao tratamento baseado em legítimo
                  interesse a qualquer momento escrevendo para{' '}
                  <a
                    href="mailto:privacidade@mesaas.com.br"
                    style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                  >
                    privacidade@mesaas.com.br
                  </a>
                  .
                </p>
                <div style={{ overflowX: 'auto', marginTop: '1rem' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                    <caption className="sr-only">
                      Ferramentas de terceiros usadas no Mesaas, o que cada uma coleta e a base
                      legal do tratamento
                    </caption>
                    <thead>
                      <tr>
                        {['Ferramenta', 'Para que serve', 'O que coleta', 'Base legal'].map((h) => (
                          <th
                            key={h}
                            scope="col"
                            style={{
                              textAlign: 'left',
                              padding: '0.5rem',
                              borderBottom: '1px solid var(--border-color)',
                            }}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        [
                          <>
                            <strong>PostHog</strong> (União Europeia). Categoria: análise e
                            diagnóstico. Depende do seu consentimento. Política:{' '}
                            <a
                              href="https://posthog.com/privacy"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              posthog.com/privacy
                            </a>
                            .
                          </>,
                          'Entender como o produto é usado e corrigir problemas, incluindo gravação de sessão e mapas de calor.',
                          'Páginas e ações no app, identificador do usuário e do workspace, gravação da tela durante o uso, e um identificador guardado no navegador (cookie e localStorage). Eventos ficam guardados por até 1 ano e as gravações de sessão por até 3 semanas.',
                          'Consentimento (art. 7º, I).',
                        ],
                        [
                          <>
                            <strong>Crisp</strong> (União Europeia). Categoria: chat de suporte.
                            Depende do seu consentimento. Política:{' '}
                            <a
                              href="https://crisp.chat/en/privacy/"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              crisp.chat/en/privacy
                            </a>
                            .
                          </>,
                          'Conversar com a nossa equipe de suporte.',
                          'Mensagens, e-mail e nome de quem está logado. Para manter a conversa, o chat guarda um cookie de sessão e registros no localStorage do navegador (as chaves crisp-client/session/… do Crisp, e a chave crisp_session_v1 do próprio Mesaas). As conversas ficam guardadas por até 1 ano.',
                          'Consentimento (art. 7º, I).',
                        ],
                        [
                          <>
                            <strong>Google Ads</strong> (Estados Unidos). Categoria: publicidade.
                            Depende do seu consentimento. Política:{' '}
                            <a
                              href="https://policies.google.com/privacy"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              policies.google.com/privacy
                            </a>
                            .
                          </>,
                          'Saber quais anúncios trouxeram visitantes e cadastros ao Mesaas, e mostrar nossos anúncios de novo a quem já visitou o site.',
                          'Páginas visitadas, o clique no anúncio que trouxe você (identificador gclid), cadastros e assinaturas feitos depois dele, e identificadores guardados no navegador (cookies _gcl_*, por até 90 dias). Não enviamos conteúdo de clientes, mídias ou dados de pagamento.',
                          'Consentimento (art. 7º, I).',
                        ],
                        [
                          <>
                            <strong>Meta Pixel</strong> (Estados Unidos). Categoria: publicidade.
                            Depende do seu consentimento. Política:{' '}
                            <a
                              href="https://www.facebook.com/privacy/policy/"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              facebook.com/privacy/policy
                            </a>
                            .
                          </>,
                          'Saber quais anúncios no Instagram e no Facebook trouxeram visitantes e cadastros ao Mesaas, e mostrar nossos anúncios de novo a quem já visitou o site.',
                          'Páginas visitadas, o clique no anúncio que trouxe você (identificador fbclid), cadastros e assinaturas feitos depois dele, e identificadores guardados no navegador (cookies _fbp e _fbc, por até 90 dias). Não enviamos conteúdo de clientes, mídias ou dados de pagamento.',
                          'Consentimento (art. 7º, I).',
                        ],
                        [
                          <>
                            <strong>Pixel de anúncios do ChatGPT (OpenAI)</strong> (Estados Unidos).
                            Categoria: publicidade. Depende do seu consentimento. Política:{' '}
                            <a
                              href="https://openai.com/policies/privacy-policy/"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              openai.com/policies/privacy-policy
                            </a>
                            .
                          </>,
                          'Saber quais anúncios no ChatGPT trouxeram visitantes e cadastros ao Mesaas.',
                          'A visita ao site (sem o endereço das páginas), o clique no anúncio que trouxe você (identificador oppref), cadastros, inícios de checkout, testes e assinaturas feitos depois dele, junto com o seu próprio e-mail, telefone, nome e identificador de usuário, enviados só como hash (SHA-256) para o anúncio ser associado a você, e identificadores guardados no navegador (cookies __oppref, __obref e __oaiq_consent, por até 30 dias). Não enviamos conteúdo nem dados de clientes, mídias ou dados de pagamento. Esses mesmos eventos também são enviados pelo nosso servidor, com os mesmos dados e o mesmo consentimento. Se você revogar sem estar logado, a revogação vale a partir do próximo login neste navegador.',
                          'Consentimento (art. 7º, I).',
                        ],
                        [
                          <>
                            <strong>Sentry</strong> (Estados Unidos). Categoria: sempre ativa
                            (legítimo interesse, art. 7º, IX). Política:{' '}
                            <a
                              href="https://sentry.io/privacy/"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              sentry.io/privacy
                            </a>
                            .
                          </>,
                          'Detectar e corrigir erros do aplicativo.',
                          'Detalhes técnicos de erros e de desempenho, guardados por até 30 dias. Não gravamos a tela e removemos códigos de convite dos endereços enviados.',
                          'Legítimo interesse (art. 7º, IX).',
                        ],
                        [
                          <>
                            <strong>Vercel Analytics</strong> (Estados Unidos). Categoria: sempre
                            ativa (legítimo interesse, art. 7º, IX). Política:{' '}
                            <a
                              href="https://vercel.com/legal/privacy-policy"
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary-color)', textDecoration: 'underline' }}
                            >
                              vercel.com/legal/privacy-policy
                            </a>
                            .
                          </>,
                          'Medir acessos de forma agregada.',
                          'Página, país e tipo de dispositivo, sem cookies. O identificador de visita é descartado em 24 horas.',
                          'Legítimo interesse (art. 7º, IX).',
                        ],
                        [
                          <>
                            <strong>Conteúdo incorporado de terceiros</strong> (YouTube, Loom,
                            Arcade e Scribe). Aparece somente em artigos da Central de Ajuda, dentro
                            do app logado.
                          </>,
                          'Exibir vídeos e tutoriais interativos de ajuda dentro dos artigos.',
                          'Esses serviços podem definir cookies próprios e receber seu endereço IP assim que o conteúdo é carregado na página, sem que você precise reproduzi-lo. Os vídeos do YouTube usam o modo de privacidade aprimorado (youtube-nocookie.com) sempre que possível, mas um vídeo inserido pelo endereço de incorporação padrão ainda pode carregar do endereço comum. Para evitar, basta não abrir artigos com vídeos.',
                          'Legítimo interesse, para prestar o serviço de ajuda que você abriu (art. 7º, IX).',
                        ],
                      ].map((row, i) => (
                        <tr key={i}>
                          {row.map((cell, j) => (
                            <td
                              key={j}
                              style={{
                                verticalAlign: 'top',
                                padding: '0.5rem',
                                borderBottom: '1px solid var(--border-color)',
                              }}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p style={{ marginTop: '1rem' }}>
                  <strong>Como retirar o consentimento:</strong> use o botão{' '}
                  <CookiePreferencesLink /> e desative a ferramenta. Ao retirar, paramos de enviar
                  dados na hora e apagamos o identificador atual guardado no seu navegador; o efeito
                  é aplicado por completo ao recarregar a página. Retirar o consentimento não afeta
                  o uso do Mesaas, apenas desliga a análise de uso e o chat de suporte.
                </p>
              </>
            ),
          },
          {
            title: '12. Atualizações',
            content: (
              <p>
                Este documento pode ser atualizado periodicamente para refletir mudanças nas nossas
                práticas ou na legislação aplicável. Alterações significativas serão comunicadas por
                e-mail ou por notificação na plataforma com antecedência mínima de 15 dias.
              </p>
            ),
          },
        ].map(({ title, content }) => (
          <div key={title} style={{ marginBottom: '2rem' }}>
            <h2
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.5rem',
                color: 'var(--primary-color)',
                marginBottom: '1rem',
                paddingBottom: '0.5rem',
                borderBottom: '1px solid var(--border-color)',
              }}
            >
              {title}
            </h2>
            {content}
          </div>
        ))}
      </div>

      <p
        style={{
          textAlign: 'center',
          marginTop: '3rem',
          color: 'var(--text-muted)',
          fontSize: '0.9rem',
        }}
      >
        Última atualização: abril de 2025
        <br />
        Mesaas — EBS IT SOLUTIONS · CNPJ 63.758.902/0001-01
      </p>

      <p style={{ textAlign: 'center', marginTop: '1rem' }}>
        <CookiePreferencesLink />
      </p>
    </div>
  );
}

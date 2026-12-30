import { usePageMeta } from '../../lib/usePageMeta';
import { CookiePreferencesLink } from '../../components/consent/CookiePreferencesLink';
import { sanitizeUrl } from '../../utils/security';
import { GOOGLE_LEGAL_TEXT_LIVE, legalNetworkList } from '../../lib/googleLegalLaunch';

const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms';
const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy';
const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';
const GOOGLE_USER_DATA_POLICY_URL =
  'https://developers.google.com/terms/api-services-user-data-policy';

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={sanitizeUrl(href)} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export default function PoliticaPage() {
  usePageMeta('/politica-de-privacidade');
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
          Política de Privacidade
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>
          Entenda como tratamos e protegemos os seus dados no Mesaas.
        </p>
      </div>

      <div className="card" style={{ lineHeight: 1.7 }}>
        {[
          {
            title: '1. Coleta de Dados',
            content: (
              <>
                <p>Coletamos as informações que você nos fornece diretamente, como:</p>
                <ul>
                  <li>Dados de cadastro (nome, e-mail, telefone);</li>
                  <li>Informações inseridas na plataforma sobre seus leads, clientes e equipe;</li>
                  <li>Dados financeiros e de contratos gerenciados no sistema;</li>
                  <li>Comunicações com nosso suporte técnico.</li>
                </ul>
              </>
            ),
          },
          {
            title: '2. Uso das Informações',
            content: (
              <>
                <p>Utilizamos os dados coletados exclusivamente para:</p>
                <ul>
                  <li>Fornecer, operar e manter os serviços da plataforma Mesaas;</li>
                  <li>Melhorar e personalizar a experiência do usuário;</li>
                  <li>Processar transações e enviar avisos relacionados;</li>
                  <li>Detectar, prevenir e resolver problemas técnicos ou de segurança.</li>
                </ul>
              </>
            ),
          },
          {
            title: `3. Contas de redes sociais conectadas (${legalNetworkList()})`,
            content: (
              <>
                <p>
                  Quando você conecta a conta de um cliente no Instagram ou no TikTok, o Mesaas
                  recebe da plataforma, com a autorização do titular da conta:
                </p>
                <ul>
                  <li>
                    Dados do perfil: nome de usuário, nome de exibição, foto e link do perfil;
                  </li>
                  <li>
                    Estatísticas da conta, como seguidores, contas seguidas, curtidas e número de
                    publicações;
                  </li>
                  <li>
                    As publicações da própria conta e as métricas de cada uma, como visualizações,
                    curtidas, comentários e compartilhamentos;
                  </li>
                  <li>Tokens de acesso, que guardamos criptografados.</li>
                </ul>
                <p>
                  No Instagram, quando você ativa automações de comentários, também recebemos os
                  comentários das publicações e o nome de usuário de quem comentou, para responder
                  conforme as regras que você configurou.
                </p>
                <p>
                  Quando você ativa automações de resposta a stories, também recebemos as respostas
                  aos stories daquela conta, com o identificador e o nome de usuário de quem
                  respondeu, para enviar a mensagem automática que você configurou. Guardamos essas
                  respostas por até 30 dias. As que acionam uma automação também ficam no histórico
                  de envios e na lista de contatos do seu workspace.
                </p>
                <p>
                  Na nossa integração com a Meta, a entrega de mensagens vale para todas as contas
                  do Instagram conectadas ao Mesaas, e não só para as que usam essa automação. Por
                  isso, nossos servidores também recebem as mensagens diretas das outras contas do
                  Instagram conectadas ao Mesaas. Mensagens diretas que não são respostas a stories,
                  e respostas a stories de contas sem essa automação ativa, são descartadas
                  automaticamente assim que chegam: não gravamos o conteúdo nem quem enviou, e não
                  as usamos para nenhuma outra finalidade.
                </p>
                {GOOGLE_LEGAL_TEXT_LIVE && (
                  <>
                    <p>
                      Quando você conecta um canal do YouTube, o Mesaas lê o perfil do canal, as
                      estatísticas do canal e os vídeos com as métricas de cada um, e publica no
                      canal os Shorts que você agendou. Quando você vincula uma unidade do Google
                      Meu Negócio, o Mesaas lê o perfil da unidade, as métricas de desempenho, os
                      termos de busca e as avaliações, incluindo o nome de exibição de quem avaliou.
                    </p>
                    <p>
                      O Mesaas usa os Serviços de API do YouTube. Ao conectar um canal, você também
                      concorda com os{' '}
                      <ExternalLink href={YOUTUBE_TERMS_URL}>
                        Termos de Serviço do YouTube
                      </ExternalLink>
                      , e o Google trata os seus dados conforme a{' '}
                      <ExternalLink href={GOOGLE_PRIVACY_URL}>
                        Política de Privacidade do Google
                      </ExternalLink>
                      .
                    </p>
                    <p>
                      O uso e a transferência, pelo Mesaas, de informações recebidas das APIs do
                      Google seguem a{' '}
                      <ExternalLink href={GOOGLE_USER_DATA_POLICY_URL}>
                        Política de Dados do Usuário dos Serviços de API do Google
                      </ExternalLink>{' '}
                      (Google API Services User Data Policy), incluindo os requisitos de Uso
                      Limitado (Limited Use).
                    </p>
                  </>
                )}
                <p>
                  Usamos esses dados para mostrar o desempenho da conta ao seu workspace e para
                  publicar na conta conectada o conteúdo que você ou o seu cliente aprovou e agendou
                  no Mesaas. As métricas de contas do Instagram conectadas também entram, de forma
                  agregada e anônima, no cálculo de referências de comparação por tamanho de conta
                  (por exemplo, a taxa de engajamento típica de contas de 5 mil a 20 mil
                  seguidores). Uma referência só aparece quando reúne pelo menos 30 contas e nunca
                  identifica uma conta, um cliente ou uma agência. Não vendemos esses dados nem os
                  usamos para publicidade.
                </p>
                <p>
                  Você pode desconectar a conta a qualquer momento na aba Redes sociais do cliente.
                  No TikTok, ao desconectar, revogamos o acesso junto à plataforma e apagamos os
                  tokens e as publicações importadas. Também é possível remover o acesso nas
                  configurações do próprio app do Instagram ou do TikTok. O histórico de métricas já
                  coletado pode ser excluído a pedido, pelo nosso suporte.
                </p>
                {GOOGLE_LEGAL_TEXT_LIVE && (
                  <p>
                    O acesso concedido ao Google (YouTube e Google Meu Negócio) pode ser revogado a
                    qualquer momento em{' '}
                    <ExternalLink href={GOOGLE_PERMISSIONS_URL}>
                      myaccount.google.com/permissions
                    </ExternalLink>
                    . Ao desconectar (no Mesaas ou no Google), os dados do YouTube, inclusive os que
                    estão em relatórios já gerados, são apagados em até 7 dias. O histórico do
                    Google Meu Negócio é apagado 30 dias após a desconexão, mas os números e as
                    avaliações em destaque que já estão em relatórios gerados permanecem nesses
                    relatórios.
                  </p>
                )}
              </>
            ),
          },
          {
            title: '4. Compartilhamento de Dados',
            content: (
              <>
                <p>
                  O Mesaas <strong>não vende</strong> seus dados pessoais ou comerciais para
                  terceiros. O compartilhamento só ocorre nas seguintes situações:
                </p>
                <ul>
                  <li>
                    Com provedores de serviços terceirizados estritamente essenciais para a
                    operação, sob contratos de confidencialidade;
                  </li>
                  <li>
                    Para cumprir obrigações legais, processos judiciais ou solicitações
                    governamentais;
                  </li>
                  <li>Em caso de fusão, venda de ativos ou aquisição da empresa.</li>
                </ul>
                <p>Nossos provedores terceirizados incluem:</p>
                <ul>
                  <li>
                    <strong>PostHog</strong> — análise de uso do produto (funis de ativação e
                    retenção). Os dados são processados em servidores na União Europeia, o que
                    constitui uma transferência internacional de dados pessoais para fora do Brasil,
                    realizada em conformidade com a LGPD. Coletamos identificador de usuário,
                    workspace, plano e eventos de uso do produto. Não enviamos conteúdo de clientes,
                    mídias ou dados de pagamento.
                  </li>
                  <li>
                    <strong>Google Ads</strong> · medição dos nossos anúncios (quais anúncios
                    trouxeram visitas, cadastros e assinaturas) e exibição de anúncios a quem já
                    visitou o site. Só é ativado com o seu consentimento. Os dados são processados
                    nos Estados Unidos, o que constitui uma transferência internacional de dados
                    pessoais para fora do Brasil, realizada em conformidade com a LGPD. Não enviamos
                    conteúdo de clientes, mídias ou dados de pagamento.
                  </li>
                  <li>
                    <strong>Meta Pixel</strong> · medição dos nossos anúncios no Instagram e no
                    Facebook (quais anúncios trouxeram visitas, cadastros e assinaturas) e exibição
                    de anúncios a quem já visitou o site. Só é ativado com o seu consentimento. Os
                    dados são processados nos Estados Unidos, o que constitui uma transferência
                    internacional de dados pessoais para fora do Brasil, realizada em conformidade
                    com a LGPD. Não enviamos conteúdo de clientes, mídias ou dados de pagamento.
                  </li>
                  <li>
                    <strong>Pixel de anúncios do ChatGPT (OpenAI)</strong> · medição dos nossos
                    anúncios no ChatGPT (quais anúncios trouxeram visitas, cadastros e assinaturas).
                    Junto com cadastros, checkouts, testes e assinaturas, envia o seu próprio
                    e-mail, telefone, nome e identificador de usuário apenas como hash (SHA-256). Só
                    é ativado com o seu consentimento. Os dados são processados nos Estados Unidos,
                    o que constitui uma transferência internacional de dados pessoais para fora do
                    Brasil, realizada em conformidade com a LGPD. Não enviamos conteúdo nem dados de
                    clientes, mídias ou dados de pagamento. Esses mesmos eventos também são enviados
                    pelo nosso servidor, com os mesmos dados e o mesmo consentimento. Se você
                    revogar sem estar logado, a revogação vale a partir do próximo login neste
                    navegador.
                  </li>
                  <li>
                    <strong>Loops</strong> · envio de e-mails de marketing e de ciclo de vida. Os
                    dados são processados nos Estados Unidos, o que constitui uma transferência
                    internacional de dados pessoais para fora do Brasil, realizada em conformidade
                    com a LGPD. Coletamos nome e e-mail para o envio dessas comunicações. Não
                    enviamos conteúdo de clientes, mídias ou dados financeiros.
                  </li>
                </ul>
              </>
            ),
          },
          {
            title: '5. Segurança',
            content: (
              <p>
                Implementamos medidas técnicas e organizacionais rígidas (como criptografia de
                senhas e comunicação via HTTPS) para proteger seus dados contra acesso não
                autorizado.
              </p>
            ),
          },
          {
            title: '6. Seus Direitos (LGPD)',
            content: (
              <>
                <p>Você tem o direito de:</p>
                <ul>
                  <li>Acessar e confirmar a existência do tratamento dos seus dados;</li>
                  <li>Corrigir dados incompletos, inexatos ou desatualizados;</li>
                  <li>Solicitar a anonimização, bloqueio ou eliminação de dados desnecessários;</li>
                  <li>Solicitar a portabilidade ou exclusão total da sua conta e dados.</li>
                </ul>
                <p>Para exercer esses direitos, entre em contato através do nosso suporte.</p>
              </>
            ),
          },
          {
            title: '7. Cookies e armazenamento',
            content: (
              <p>
                Usamos armazenamento essencial e, com base em legítimo interesse, ferramentas de
                monitoramento de erros e de medição agregada de acessos. Ferramentas de análise, de
                chat de suporte e de publicidade só são ativadas com o seu consentimento. Veja a
                lista completa e como retirar o consentimento na nossa{' '}
                <a href="/lgpd">página de LGPD</a>.
              </p>
            ),
          },
          {
            title: '8. Alterações nesta Política',
            content: (
              <p>
                Podemos atualizar esta política periodicamente. Avisaremos sobre mudanças
                significativas destacando-as na plataforma ou via e-mail.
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
        Última atualização: {new Date().toLocaleDateString('pt-BR')}
        <br />
        Mesaas - Gestão Inteligente
      </p>

      <p style={{ textAlign: 'center', marginTop: '1rem' }}>
        <CookiePreferencesLink />
      </p>
    </div>
  );
}

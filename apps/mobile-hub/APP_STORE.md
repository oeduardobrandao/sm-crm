# App Store submission: Mesaas Hub for iOS

Everything App Store Connect asks for, ready to paste. Copy fields are pt-BR (primary
language). Keep them free of prices, plans, trials and "assine": App Review rejects metadata
that points to purchases outside the app (3.1.1), and the app itself never mentions them.

> **Checked against the PR 10 shell** (`apps/mobile-hub`, merged as eb3cad011): usage strings
> in `ios/App/App/Info.plist`, the native plugin (Keychain, share sheet, Calendar), the push
> types of `hub-push-cron` and the switches of Ajustes (`apps/hub/src/app/pages/pushGroups.ts`).
> Screenshots are still to be captured from the built app (R6). The release recipe lives in
> `apps/mobile-hub/README.md`.

## App information

| Field            | Value                             |
| ---------------- | --------------------------------- |
| Name             | Mesaas Hub                        |
| Subtitle (30)    | Aprove os posts da sua agência    |
| Bundle ID        | br.com.mesaas.hub                 |
| Primary language | Portuguese (Brazil)               |
| Category         | Business. Secondary: Productivity |
| Content rights   | No third-party content            |
| Price            | Free (no in-app purchases)        |
| Devices          | iPhone and iPad                   |
| Copyright        | 2026 EBS IT SOLUTIONS LTDA        |

## URLs

Same three as the staff app (`apps/mobile/APP_STORE.md`).

| Field              | URL                                               |
| ------------------ | ------------------------------------------------- |
| Support URL        | https://www.mesaas.com.br/ajuda                   |
| Marketing URL      | https://www.mesaas.com.br                         |
| Privacy Policy URL | https://www.mesaas.com.br/politica-de-privacidade |

## Version 1.0 text

**Promotional text (170):**

> Aprove posts, responda à sua agência e acompanhe o calendário de onde estiver. Receba um
> aviso no celular quando houver algo esperando por você.

**Description:**

> O Mesaas Hub é o portal da sua agência de social media, agora como app. Aprove posts, converse
> com a equipe e acompanhe tudo o que está sendo feito para a sua marca.
>
> APROVAÇÕES: veja cada post como ele vai sair, com legenda e mídia, e aprove ou peça ajuste em
> um toque. Aprove também a linha editorial e envie os materiais que a agência pedir.
>
> POSTAGENS E AGENDA: acompanhe os posts agendados e publicados e os eventos que a agência
> compartilha com você.
>
> MENSAGENS: fale com a equipe da agência sem sair do app.
>
> SUA MARCA: briefing, identidade visual, ideias, relatórios do mês e o desempenho das suas
> redes em um só lugar.
>
> NOTIFICAÇÕES: receba um aviso quando chegar um post ou uma linha editorial para aprovar, quando
> a agência publicar um post, uma resposta da agência, um pedido de material, uma pergunta do
> briefing, um lembrete de evento ou o relatório do mês. Escolha em Ajustes o que quer receber.
>
> VÁRIAS MARCAS: se você trabalha com mais de uma agência ou marca, troque entre elas no mesmo
> app.
>
> O app é para clientes de agências que usam o Mesaas. Sua agência libera o acesso: entre com o
> e-mail que ela cadastrou e o código que enviamos para ele.

**Keywords (100):**

```
aprovação,posts,agência,social media,instagram,calendário,cliente,marca,briefing,relatório,portal
```

**What's New:** leave empty for 1.0.

## App Privacy (data collection)

Tracking: **No**. The Hub loads no ad tags, no PostHog, no Sentry and no Crisp, and
`@vercel/analytics` is not mounted in app mode (`apps/hub/src/main.tsx`). No data is shared with
data brokers.

Answer "Yes, we collect data", then declare these. All are for App Functionality, linked to the
user, and none is used for tracking.

| Apple data type                  | Why (Apple purpose) | Linked to the user | Source                                          |
| -------------------------------- | ------------------- | ------------------ | ----------------------------------------------- |
| Contact Info: Name               | App Functionality   | Yes                | Person registered by the agency, comments       |
| Contact Info: Email Address      | App Functionality   | Yes                | Login (e-mail and code)                         |
| User Content: Photos or Videos   | App Functionality   | Yes                | Reference images and videos, ideas              |
| User Content: Audio Data         | App Functionality   | Yes                | Briefing and idea audio answers                 |
| User Content: Other User Content | App Functionality   | Yes                | Approvals, comments, messages, briefing answers |

Push token: not declared, the same decision as the staff app (owner decision, see
`apps/mobile/APP_STORE.md`).

Not collected in the app: location, contacts, browsing history, health, financial or payment
info, purchases, sensitive info, diagnostics, usage data.

## Age rating

Answer "None" to every content question and "No" to unrestricted web access. Messaging exists
but is limited to the person's own agency. Expected result: 4+.

## Export compliance

Answered in the build (`ITSAppUsesNonExemptEncryption = false`): HTTPS only. See section 4 of
`docs/superpowers/specs/2026-11-27-hub-client-app-design.md`.

## App Review information

**Sign-in required:** yes. The app signs in with an e-mail and a 6-digit code, so the review
account uses a fixed code. Put the real values only in App Store Connect, never in this file.

| Field     | Value                                                |
| --------- | ---------------------------------------------------- |
| User name | The review e-mail (set only in App Store Connect)    |
| Password  | The review code (set only in App Store Connect)      |
| Contact   | Eduardo Brandão, (phone), (e-mail), as the staff app |

**Backend switch (owner action).** The backend accepts the fixed code only while the two
optional edge secrets `HUB_APP_REVIEW_EMAIL` and `HUB_APP_REVIEW_CODE` are set in production.
The owner sets them for the review window and unsets them after the decision. The address must
belong only to the demo person of the demo client: never another client's person, never a
`clientes.email`, never a workspace member login. It must also be on a domain we control (or a
reserved undeliverable one such as `.test`): if the secrets are unset or malformed, the address
falls back to a random code emailed to it, and the demo person stays listed between reviews. Do
not write the real address or code in this repository.

**Notes (paste in English):**

> Mesaas Hub is the client portal of social media agencies that use Mesaas, a business service
> sold to agencies on our website. The agency adds each person who may use the portal by email,
> so there is no sign-up in the app: access exists only after an agency adds you. The app has no
> purchases or subscriptions, shows no prices and links to none.
>
> To sign in: on the Entrar screen type the e-mail from the User name field and tap Continuar,
> then type the 6-digit code from the Password field. This demo address receives no email; it
> accepts that code for review. A code is valid for 10 minutes, so tap Continuar again before
> each new sign-in. The demo person belongs to one sample client of a sample agency, with posts
> waiting for approval, messages, events and a monthly report.
>
> Native features: push notifications when the agency sends a post or an editorial line for
> approval, publishes a post, replies to a message, asks for material, sends a briefing
> question, shares or reminds about an event, or sends the monthly report (each group can be
> turned off in Ajustes); a native iOS interface with a tab bar, sheets and grouped lists; the
> share sheet for post media; adding events to Calendar; the session stored in the iOS
> Keychain; several agencies or clients in one app (Seus Hubs). These go beyond a website
> (guideline 4.2).
>
> Account deletion: accounts are not created in the app. The agency adds and removes people; a
> removed person loses app access and notifications on the next request. A person can also ask
> for deletion at privacidade@mesaas.com.br, as our privacy policy describes.

## Screenshots

Sizes and conventions are the staff app's (`apps/mobile/APP_STORE.md`): portrait, JPEG without
alpha, status bar overridden (`xcrun simctl status_bar <udid> override --time 9:41 ...`),
captured from the demo person so no real client data shows. App Store Connect asks for the
medium iPhone first and refuses 6.9" files there.

| Display              | Simulator             | Pixels      |
| -------------------- | --------------------- | ----------- |
| iPhone 6.3" (medium) | iPhone 18 Pro         | 1206 x 2622 |
| iPad 13"             | iPad Pro 13-inch (M5) | 2064 x 2752 |

Screens:

- iPhone: Início, Aprovações, Post, Postagens, Mensagens.
- iPad: Início, Aprovações, Post, Postagens.

Capture them only after PRs 6 to 10 merge, from the built app (R6). Convert PNGs with
`sips -s format jpeg -s formatOptions 95 in.png --out out.jpg`.

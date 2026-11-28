import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  classifyEmail,
  EMAIL_TYPES,
  eventFromWebhookType,
  normalizeLastEvent,
  PII_EVENTS,
  tagValue,
} from "../_shared/email-classify.ts";
import { clientEventSubject } from "../_shared/client-event-email.ts";
import { CONNECT_LINK_SUBJECT, CONNECTED_NOTICE_SUBJECT } from "../_shared/instagram-connect-email.ts";
import { DEMO_ACCESS_SUBJECT } from "../_shared/invite-email.ts";
import {
  buildConfirmReminderEmail,
  buildReverseTrialEmail,
  buildTrialReminderEmail,
  THANKYOU_SUBJECT,
  WELCOME_SUBJECT,
} from "../_shared/lifecycle-emails.ts";
import { buildNurtureEmail, NURTURE_SAMPLE, NURTURE_STEPS } from "../_shared/nurture-emails.ts";

const EDUARDO = "Eduardo do Mesaas <eduardo@mesaas.com.br>";
const NOTIF = "Agência X <notificacoes@mesaas.com.br>";

Deno.test("tag conhecida vence o remetente", () => {
  assertEquals(
    classifyEmail({ tags: { type: "nurture_b2" }, from: "Mesaas <alertas@mesaas.com.br>", subject: "x" }),
    { category: "ciclo_de_vida", type: "nurture_b2" },
  );
});

Deno.test("tag desconhecida cai no fallback", () => {
  assertEquals(
    classifyEmail({ tags: { type: "xyz" }, from: "Mesaas <cobranca@mesaas.com.br>", subject: "x" }),
    { category: "cobranca", type: "dunning" },
  );
});

Deno.test("remetentes fixos", () => {
  const c = (from: string, subject = "x") => classifyEmail({ from, subject });
  assertEquals(c("Mesaas Alerts <alertas@mesaas.com.br>").category, "interno");
  assertEquals(c("Mesaas <cobranca@mesaas.com.br>"), { category: "cobranca", type: "dunning" });
  assertEquals(c("Mesaas <afiliados@mesaas.com.br>"), { category: "afiliados", type: "affiliate_link" });
  assertEquals(c("Agência Aurora <relatorios@mesaas.com.br>"), { category: "relatorios", type: "report" });
  assertEquals(c("Mesaas <convites@mesaas.com.br>"), { category: "convites", type: "invite" });
  assertEquals(c("Mesaas <convites@mesaas.com.br>", DEMO_ACCESS_SUBJECT), {
    category: "convites",
    type: "demo_access",
  });
});

Deno.test("paridade de assuntos dos builders de nurture (eduardo@)", () => {
  const base = { ...NURTURE_SAMPLE, appBaseUrl: "https://x.test", unsubUrl: "https://x.test/u", whatsappUrl: null };
  for (const step of NURTURE_STEPS) {
    const { subject } = buildNurtureEmail({ ...base, step });
    // a3 and b1 without clients share one subject.
    const expected = step === "a4" || step === "b4"
      ? "nurture_a4_b4"
      : step === "a3" || (step === "b1" && NURTURE_SAMPLE.clientCount === 0)
      ? "nurture_a3_b1"
      : `nurture_${step}`;
    assertEquals(classifyEmail({ from: EDUARDO, subject }).type, expected, step);
  }
  for (const clientCount of [1, 2, 5]) {
    const { subject } = buildNurtureEmail({ ...base, step: "b1", clientCount });
    assertEquals(classifyEmail({ from: EDUARDO, subject }).type, "nurture_b1", `b1 n=${clientCount}`);
  }
  const { subject: b1zero } = buildNurtureEmail({ ...base, step: "b1", clientCount: 0 });
  assertEquals(classifyEmail({ from: EDUARDO, subject: b1zero }).category, "ciclo_de_vida");
  assertEquals(classifyEmail({ from: EDUARDO, subject: b1zero }).type, "nurture_a3_b1");
  const { subject: a3s } = buildNurtureEmail({ ...base, step: "a3" });
  assertEquals(classifyEmail({ from: EDUARDO, subject: a3s }).type, "nurture_a3_b1");
});

Deno.test("paridade de assuntos de ciclo de vida (eduardo@)", () => {
  const c = (subject: string) => classifyEmail({ from: EDUARDO, subject });
  assertEquals(c(WELCOME_SUBJECT).type, "welcome");
  assertEquals(c(THANKYOU_SUBJECT).type, "thank_you");
  for (const planName of [null, "Pro"]) {
    for (const daysLeft of [1, 7]) {
      const { subject } = buildTrialReminderEmail({
        firstName: "Ana",
        workspaceName: "W",
        planName,
        firstCharge: null,
        firstChargeDate: "10/12",
        daysLeft,
        appBaseUrl: "https://x.test",
      });
      assertEquals(c(subject).type, "trial_reminder", `${planName}/${daysLeft}`);
    }
  }
  assertEquals(c(CONNECT_LINK_SUBJECT("Agência Ação (SP) 🚀")).type, "instagram_connect");
  assertEquals(c(CONNECTED_NOTICE_SUBJECT).type, "instagram_connected");
});

Deno.test("notificacoes@", () => {
  assertEquals(classifyEmail({ from: NOTIF, subject: clientEventSubject("Agência X") }), {
    category: "notificacoes",
    type: "client_event",
  });
  assertEquals(classifyEmail({ from: NOTIF, subject: "outra coisa" }), {
    category: "notificacoes",
    type: "notificacao",
  });
});

Deno.test("hub_app_login_code classifica como notificacoes", () => {
  assertEquals(EMAIL_TYPES.hub_app_login_code, "notificacoes");
  assertEquals(
    classifyEmail({ from: "Mesaas Hub <notificacoes@mesaas.com.br>", subject: "x", tags: { type: "hub_app_login_code" } }),
    { category: "notificacoes", type: "hub_app_login_code" },
  );
});

Deno.test("fora do dominio e nao mapeados", () => {
  assertEquals(classifyEmail({ from: "a@outro.com", subject: "x" }), { category: "externo", type: "desconhecido" });
  assertEquals(classifyEmail({ from: EDUARDO, subject: "algo novo" }), {
    category: "ciclo_de_vida",
    type: "desconhecido",
  });
  assertEquals(classifyEmail({ from: "X <novo@mesaas.com.br>", subject: "x" }), {
    category: "outros",
    type: "desconhecido",
  });
});

Deno.test("normalizeLastEvent", () => {
  const cases: Array<[string, string]> = [
    ["opened", "delivered"],
    ["clicked", "delivered"],
    ["queued", "sent"],
    ["scheduled", "sent"],
    ["canceled", "canceled"],
    ["bounced", "bounced"],
    ["nope", "sent"],
  ];
  for (const [i, o] of cases) assertEquals(normalizeLastEvent(i), o, i);
});

Deno.test("eventFromWebhookType", () => {
  assertEquals(eventFromWebhookType("email.opened"), null);
  assertEquals(eventFromWebhookType("email.clicked"), null);
  assertEquals(eventFromWebhookType("email.canceled"), null);
  assertEquals(eventFromWebhookType("domain.created"), null);
  for (
    const e of ["sent", "delivery_delayed", "delivered", "failed", "suppressed", "bounced", "complained"]
  ) assertEquals(eventFromWebhookType(`email.${e}`), e);
});

Deno.test("PII_EVENTS e tagValue", () => {
  assertEquals([...PII_EVENTS].sort(), ["bounced", "complained", "failed", "suppressed"]);
  assertEquals(tagValue("nurture_a1"), "nurture_a1");
  assertEquals(tagValue("ação"), "a__o");
});

// ─── Teste reverso (Task 10) ────────────────────────────────────────────────

Deno.test("teste reverso: tags novas classificam como ciclo de vida", () => {
  for (
    const type of [
      "reverse_trial_ending",
      "reverse_trial_ended",
      "reverse_trial_hub_pausing",
      "nurture_a3_ex_trial",
      "nurture_b1_ex_trial",
      "nurture_b2_ex_trial",
      "nurture_b3_ex_trial",
    ]
  ) {
    assertEquals(classifyEmail({ tags: { type }, from: EDUARDO, subject: "x" }), { category: "ciclo_de_vida", type });
  }
});

Deno.test("teste reverso: assuntos dos builders casam sem tag (eduardo@)", () => {
  const input = {
    firstName: "Ana",
    workspaceName: "WS",
    planName: "Pro",
    priceCents: 14900,
    endsAt: "2026-12-08T15:00:00Z",
    endedAt: "2026-12-08T15:00:00Z",
    hubPauseAt: "2026-12-15T15:00:00Z",
    appBaseUrl: "https://x.test",
  };
  for (const type of ["reverse_trial_ending", "reverse_trial_ended", "reverse_trial_hub_pausing"] as const) {
    const { subject } = buildReverseTrialEmail({ ...input, type });
    assertEquals(classifyEmail({ from: EDUARDO, subject }).type, type, type);
  }
  const { subject } = buildNurtureEmail({
    ...NURTURE_SAMPLE,
    step: "a3",
    appBaseUrl: "https://x.test",
    unsubUrl: "https://x.test/u",
    whatsappUrl: null,
    exReverseTrial: true,
  });
  assertEquals(classifyEmail({ from: EDUARDO, subject }).type, "nurture_a3_ex_trial");
  for (const clientCount of [0, 3]) {
    const b1 = buildNurtureEmail({
      ...NURTURE_SAMPLE,
      clientCount,
      step: "b1",
      appBaseUrl: "https://x.test",
      unsubUrl: "https://x.test/u",
      whatsappUrl: null,
      exReverseTrial: true,
    });
    assertEquals(classifyEmail({ from: EDUARDO, subject: b1.subject }).type, "nurture_b1_ex_trial", `b1 n=${clientCount}`);
  }
  // The card-trial reminder keeps its own type.
  const reminder = buildTrialReminderEmail({
    firstName: null,
    workspaceName: "WS",
    planName: "Pro",
    firstCharge: null,
    firstChargeDate: "8 de dezembro",
    daysLeft: 7,
    appBaseUrl: "https://x.test",
  });
  assertEquals(classifyEmail({ from: EDUARDO, subject: reminder.subject }).type, "trial_reminder");
});

Deno.test("lembrete de confirmação: assunto pt e en classifica sem tag", () => {
  for (const lang of ["pt", "en"] as const) {
    for (const type of ["confirm_reminder_1h", "confirm_reminder_24h"] as const) {
      const { subject } = buildConfirmReminderEmail({ type, firstName: null, actionLink: "https://x.test/a", lang });
      assertEquals(classifyEmail({ from: EDUARDO, subject }), { category: "ciclo_de_vida", type });
    }
  }
});

Deno.test("lembrete de confirmação: tags no catálogo", () => {
  for (const type of ["confirm_reminder_1h", "confirm_reminder_24h"]) {
    assertEquals(classifyEmail({ tags: { type }, from: "x <a@b.c>", subject: "x" }), { category: "ciclo_de_vida", type });
  }
});

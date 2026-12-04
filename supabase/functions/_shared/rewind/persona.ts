// Deterministic personas (spec "Persona"). First match in the listed order wins; none: null.
// Thresholds live in constants.ts.

import type { PostTipo, RewindSnapshot } from "./types.ts";
import { PERSONA } from "./constants.ts";
import { round3 } from "./common.ts";

type Persona = NonNullable<RewindSnapshot["persona"]>;
type Trait = Persona["traits"][number];

export interface ClientePersonaStats {
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  weekStreak: number;
  topTipo: PostTipo | null;
}

export function clientePersona(s: ClientePersonaStats): Persona | null {
  const p = PERSONA.cliente;
  const tail = (first: Trait): Trait[] => {
    const out: Trait[] = [first];
    if (s.topTipo) out.push({ key: "top_tipo", value: s.topTipo });
    if (first.key !== "week_streak") out.push({ key: "week_streak", value: s.weekStreak });
    return out;
  };
  if (s.likes > 0) {
    const savesPerLike = s.saves / s.likes;
    if (savesPerLike >= p.educadorSavesPerLike) {
      return { id: "educador", traits: tail({ key: "saves_per_like", value: round3(savesPerLike) }) };
    }
    const commentsPerLike = s.comments / s.likes;
    if (commentsPerLike >= p.conversadorCommentsPerLike) {
      return { id: "conversador", traits: tail({ key: "comments_per_like", value: round3(commentsPerLike) }) };
    }
    const sharesPerLike = s.shares / s.likes;
    if (sharesPerLike >= p.viralSharesPerLike) {
      return { id: "viral", traits: tail({ key: "shares_per_like", value: round3(sharesPerLike) }) };
    }
  }
  if (s.weekStreak >= p.constanteWeekStreak) {
    return { id: "constante", traits: tail({ key: "week_streak", value: s.weekStreak }) };
  }
  return null;
}

export interface WorkspacePersonaStats {
  total: number;
  byTipo: Partial<Record<PostTipo, number>>;
  approvalMedianMinutes: number | null;
  weekStreak: number;
}

export function workspacePersona(s: WorkspacePersonaStats): Persona | null {
  const p = PERSONA.workspace;
  const tail = (first: Trait): Trait[] => {
    const out: Trait[] = [first];
    if (first.key !== "week_streak") out.push({ key: "week_streak", value: s.weekStreak });
    if (first.key !== "approval_median_minutes" && s.approvalMedianMinutes != null) {
      out.push({ key: "approval_median_minutes", value: s.approvalMedianMinutes });
    }
    return out;
  };
  if (s.total > 0) {
    const reelsPct = Math.round((100 * (s.byTipo.reels ?? 0)) / s.total);
    if (reelsPct >= p.reelsSharePct) {
      return { id: "maquina_de_reels", traits: tail({ key: "video_share_pct", value: reelsPct }) };
    }
    const carrosselPct = Math.round((100 * (s.byTipo.carrossel ?? 0)) / s.total);
    if (carrosselPct >= p.carrosselSharePct) {
      return { id: "carrossel_lovers", traits: tail({ key: "carrossel_share_pct", value: carrosselPct }) };
    }
  }
  if (s.approvalMedianMinutes != null && s.approvalMedianMinutes <= p.approvalMedianMinutes) {
    return {
      id: "aprovacao_relampago",
      traits: tail({ key: "approval_median_minutes", value: s.approvalMedianMinutes }),
    };
  }
  if (s.weekStreak >= p.weekStreak) {
    return { id: "ritmo_constante", traits: tail({ key: "week_streak", value: s.weekStreak }) };
  }
  return null;
}

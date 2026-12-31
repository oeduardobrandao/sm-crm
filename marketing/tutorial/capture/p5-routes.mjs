// Browser-side routes for the part-5 (TikTok) chapters.
// - Safety: anything that would reach TikTok (connect, sync, refresh, publish) is answered or
//   aborted here, so a misclick never leaves the local stack.
// - creator-info decrypts the account token and asks TikTok who is posting. The seeded account has
//   no token, so the answer is built here in the edge function's shape: an audited app (as in
//   production since 2026-10-28), every privacy option open to the creator.
import { CORS, json } from './p2-routes.mjs';

const preflight = (r) => r.request().method() === 'OPTIONS' && r.fulfill({ status: 204, headers: CORS });

export const CREATOR = {
  creator_nickname: 'Aurora Café',
  creator_avatar_url: '',
  privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'],
  comment_disabled: false,
  duet_disabled: false,
  stitch_disabled: false,
  max_video_post_duration_sec: 600,
  can_post: true,
  app_audited: true,
};

export async function routeP5(ctx, { creator = CREATOR } = {}) {
  await ctx.route(/\/functions\/v1\/tiktok-publish\/creator-info\/\d+/, (r) => preflight(r) || json(r, creator));
  await ctx.route(/\/functions\/v1\/tiktok-integration\/(auth|sync|refresh|disconnect)\//, (r) => preflight(r) || r.abort());
  await ctx.route(/\/functions\/v1\/tiktok-publish\/(schedule|cancel|publish-now|retry)\//, (r) => preflight(r) || r.abort());
  await ctx.route(/\/functions\/v1\/tiktok-analytics\/ai-analysis/, (r) => preflight(r) || r.abort());
  await ctx.route(/^https?:\/\/([a-z0-9-]+\.)*tiktok(cdn)?\.com\//, (r) => r.abort());
}

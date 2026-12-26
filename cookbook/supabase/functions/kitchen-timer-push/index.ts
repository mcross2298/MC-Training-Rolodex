// kitchen-timer-push: "20 minutes is up" on a locked phone
// (docs/timer-alerts-roadmap.md). The app sends each running timer here with
// its own phone's push address; pg_cron wakes this function just before one is
// due (supabase/kitchen-timer-push.sql) and it sleeps to the exact second.
//
//   { action: "schedule", timer_id, delay_ms, subscription, title, body, url, tag }
//   { action: "cancel", timer_id }     both: Authorization: Bearer <user token>
//   { action: "fire", token }          pg_cron; the token is the authorisation
//
// The delay is relative, so the phone's clock never has to agree with ours.
// Whoever deletes the row sends the push, so two wake-ups still send one.
// Written without type annotations: tools/test-kitchen-timer-push.js runs it.
import webpush from "npm:web-push@3";
import { createClient } from "npm:@supabase/supabase-js@2";

const SOON_MS = 75_000;                 // matches the cron job's window; a worker lives 150 s
const LATE_MS = 10 * 60_000;            // later than this, the news is stale
const MAX_DELAY_MS = 24 * 60 * 60_000;  // mc-timers.js's own ceiling
const MAX_ROWS = 20;
const PAGE = /^(index\.html|recipe\.html\?id=[a-z0-9%_-]+&cook=1)$/i;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// The endpoint is a URL a caller chose and this function fetches: real push
// services only, or it would be an open proxy.
const PUSH_HOST = /^(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function pushEndpoint(v) {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.port && !u.username && PUSH_HOST.test(u.hostname) ? u.href : null;
  } catch (_) { return null; }
}

function background(p) {
  EdgeRuntime.waitUntil(p.catch((e) => console.error("kitchen-timer-push", e?.message ?? e)));
}

async function fire(sb, token, fireAt) {
  const wait = Date.parse(fireAt) - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const { data } = await sb.from("kitchen_timer_push").delete().eq("token", token).select();
  const row = data?.[0];
  if (!row || Date.now() - Date.parse(row.fire_at) > LATE_MS) return;
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:noreply@example.com",
    Deno.env.get("VAPID_PUBLIC_KEY"), Deno.env.get("VAPID_PRIVATE_KEY"));
  await webpush.sendNotification(
    { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
    JSON.stringify({ title: row.title, body: row.body, url: row.url, tag: row.tag }),
    { TTL: 600, urgency: "high" },
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, reason: "method" }, 405);
  let b = {};
  try { b = (await req.json()) ?? {}; } catch (_) { /* answered as an unknown action */ }
  const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } });

  if (b.action === "fire") {
    if (!UUID.test(String(b.token))) return json({ ok: false }, 400);
    const { data } = await sb.from("kitchen_timer_push").select("fire_at").eq("token", b.token).maybeSingle();
    if (!data || Date.parse(data.fire_at) - Date.now() > SOON_MS + 5_000) return json({ ok: false });
    background(fire(sb, b.token, data.fire_at));
    return json({ ok: true }, 202);
  }

  const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
  const { data: who } = jwt ? await sb.auth.getUser(jwt) : { data: null };
  const user = who?.user;
  if (!user) return json({ ok: false, reason: "signed-out" }, 401);
  const timer_id = text(b.timer_id, 40);
  if (!timer_id) return json({ ok: false, reason: "timer" }, 400);

  if (b.action === "cancel") {
    const { error } = await sb.from("kitchen_timer_push").delete().eq("user_id", user.id).eq("timer_id", timer_id);
    return error ? json({ ok: false, reason: "store" }, 500) : json({ ok: true });
  }
  if (b.action === "schedule") {
    const delay = b.delay_ms;
    if (typeof delay !== "number" || !(delay >= 0 && delay <= MAX_DELAY_MS)) return json({ ok: false, reason: "delay" }, 400);
    const endpoint = pushEndpoint(b.subscription?.endpoint);
    const p256dh = text(b.subscription?.keys?.p256dh, 200), auth = text(b.subscription?.keys?.auth, 100);
    if (!endpoint || !p256dh || !auth) return json({ ok: false, reason: "subscription" }, 400);
    const { count } = await sb.from("kitchen_timer_push").select("timer_id", { count: "exact", head: true })
      .eq("user_id", user.id).neq("timer_id", timer_id);
    if ((count ?? 0) >= MAX_ROWS) return json({ ok: false, reason: "full" }, 429);
    const token = crypto.randomUUID(), fire_at = new Date(Date.now() + delay).toISOString();
    const { error } = await sb.from("kitchen_timer_push").upsert({
      user_id: user.id, timer_id, token, fire_at, endpoint, p256dh, auth,
      title: text(b.title, 80) || "Time is up", body: text(b.body, 160) || "Kitchen timer",
      url: PAGE.test(b.url) ? b.url : "index.html", tag: text(b.tag, 80) || "mc-timer",
    });
    if (error) return json({ ok: false, reason: "store" }, 500);
    if (delay <= SOON_MS) background(fire(sb, token, fire_at));
    return json({ ok: true });
  }
  return json({ ok: false, reason: "action" }, 400);
});

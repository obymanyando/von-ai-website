// Resend webhook (email.received): a lead answered, so the AI agent answers back.
// Also takes token-protected admin calls, see README.md.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  addressOf,
  decide,
  FOLLOW_UP_NOTE,
  isAutomated,
  MAX_AGENT_REPLIES,
  stripQuoted,
  verifyWebhook,
  type Decision,
  type Turn,
} from "../_shared/lead-agent.ts";
import {
  getSetting,
  getTurns,
  notifyTeam,
  sendToLead,
  setSetting,
  setStatus,
  TEAM_INBOX,
  type Lead,
} from "../_shared/lead-store.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const resend = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`https://api.resend.com${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}` },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Resend ${path} ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
};

type Db = SupabaseClient;

const FOLLOW_UP_AFTER_DAYS = 3;
// Older silence is left alone, so switching this on never revives old leads.
const FOLLOW_UP_UNTIL_DAYS = 10;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const raw = await req.text();

  const token = req.headers.get("x-setup-token");
  if (token) {
    const expected = await getSetting(db, "setup_token");
    if (!expected || token !== expected) return json(401, { error: "Unauthorized" });
    try {
      return json(200, await admin(db, JSON.parse(raw)));
    } catch (err) {
      return json(500, { error: String(err) });
    }
  }

  const secret = await getSetting(db, "resend_webhook_secret");
  if (!secret || !(await verifyWebhook(secret, req.headers, raw))) return json(401, { error: "Unauthorized" });

  const event = JSON.parse(raw);
  if (event.type !== "email.received") return json(200, { ignored: event.type });
  try {
    return json(200, { result: await handleEmail(db, event.data.email_id) });
  } catch (err) {
    // A non-200 makes Resend deliver the event again.
    console.error("lead-inbound:", err);
    return json(500, { error: "failed" });
  }
});

async function findLead(db: Db, email: string): Promise<Lead | null> {
  const { data } = await db
    .from("leads")
    .select()
    .ilike("email", email.replace(/[\\%_]/g, "\\$&"))
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<Lead>();
  return data;
}

async function handleEmail(db: Db, emailId: string): Promise<string> {
  const mail = await resend(`/emails/receiving/${emailId}`);

  // NamProcure sends from the same domain; only mail to our own reply address is for the agent.
  const replyTo = addressOf((await getSetting(db, "reply_to")) ?? "");
  const recipients = [...(mail.to ?? []), ...(mail.cc ?? []), ...(mail.received_for ?? [])].map(addressOf);
  if (!replyTo || !recipients.includes(replyTo)) return "not for the agent";

  const headers = Array.isArray(mail.headers)
    ? Object.fromEntries(mail.headers.map((h: { name: string; value: string }) => [h.name, h.value]))
    : (mail.headers ?? {});
  if (isAutomated(headers, mail.from)) return "automated mail";

  const from = addressOf(mail.from);
  if (from === TEAM_INBOX) {
    // Someone on the team answered a summary, which also reaches the lead.
    for (const address of recipients.filter((r) => r !== replyTo)) {
      const taken = await findLead(db, address);
      if (taken) await setStatus(db, taken.id, "handoff");
    }
    return "a person took over";
  }
  const text = stripQuoted(mail.text || String(mail.html ?? "").replace(/<style[\s\S]*?<\/style>|<[^>]+>/gi, " ")).slice(0, 8000);

  const lead = await findLead(db, from);
  if (!lead) {
    await notifyTeam(db, {
      subject: `Email from someone new: ${mail.subject ?? ""}`,
      lead: { name: mail.from, email: from },
      incoming: text,
      outcome: "Your reply is needed. This address never used the contact form, so the agent did not answer.",
    });
    return "unknown sender";
  }

  const { error } = await db
    .from("lead_messages")
    .insert({ lead_id: lead.id, direction: "in", body: text, provider_id: mail.id, message_id: mail.message_id });
  if (error?.code === "23505") return "already handled";
  if (error) throw new Error(`saving message: ${error.message}`);

  // From here on a failure must reach a person, not a retry: the message is already saved.
  let decision: Decision | null = null;
  let outcome = "";
  let sent: string | undefined;
  try {
    const turns = await getTurns(db, lead.id);
    if (lead.status === "handoff") {
      outcome = "Your reply is needed. You are handling this lead, so the agent did not answer.";
    } else if (turns.filter((t) => t.direction === "out").length >= MAX_AGENT_REPLIES) {
      outcome = `Your reply is needed. The agent stops after ${MAX_AGENT_REPLIES} emails.`;
      await setStatus(db, lead.id, "handoff");
    } else {
      decision = await decide(Deno.env.get("GOOGLE_AI_API_KEY") ?? "", lead, turns);
      if (decision.reply) {
        const refs = turns.map((t) => t.message_id).filter((id): id is string => !!id);
        await sendToLead(db, lead, decision.reply, refs);
        sent = decision.reply;
      }
      await setStatus(
        db,
        lead.id,
        ({ reply: "open", handoff: "handoff", booked: "booked", stop: "closed" } as const)[decision.action],
      );
      outcome = {
        reply: "The agent answered and is waiting for a reply or a booking.",
        handoff: `Your reply is needed. ${decision.reason}`,
        booked: `The lead says they have booked. Check your calendar. ${decision.reason}`,
        stop: `Closed. ${decision.reason}`,
      }[decision.action];
    }
  } catch (err) {
    console.error("agent failed:", err);
    await setStatus(db, lead.id, "handoff");
    outcome = `Your reply is needed. The agent failed: ${err}`;
  }

  await notifyTeam(db, {
    subject: `${outcome.startsWith("Your reply") ? "Your reply needed" : "Lead replied"}: ${lead.name}`,
    lead,
    incoming: text,
    outcome,
    sent,
  }).catch((err) => console.error("team notification:", err));
  return decision?.action ?? "handed to a person";
}

/** One follow-up, ever, to each lead who went quiet without booking. Called by a cron job. */
async function followUp(db: Db, dryRun: boolean) {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const { data: leads, error } = await db
    .from("leads")
    .select()
    .eq("status", "open")
    .is("followed_up_at", null)
    .lt("updated_at", daysAgo(FOLLOW_UP_AFTER_DAYS))
    .gt("updated_at", daysAgo(FOLLOW_UP_UNTIL_DAYS))
    .limit(20)
    .returns<Lead[]>();
  if (error) throw new Error(`follow-up leads: ${error.message}`);
  if (dryRun) return { due: leads.map((l) => l.id) };

  const results: string[] = [];
  for (const lead of leads) {
    // Claim first: two runs at once, or a failure halfway, must never mean two emails.
    const { data: claimed } = await db
      .from("leads")
      .update({ followed_up_at: new Date().toISOString() })
      .eq("id", lead.id)
      .eq("status", "open")
      .is("followed_up_at", null)
      .select("id");
    if (!claimed?.length) continue;
    let outcome: string;
    let sent: string | undefined;
    const turns = await getTurns(db, lead.id);
    try {
      const decision = await decide(Deno.env.get("GOOGLE_AI_API_KEY") ?? "", lead, [
        ...turns,
        { direction: "note", body: FOLLOW_UP_NOTE },
      ]);
      if (decision.action === "reply") {
        await sendToLead(db, lead, decision.reply, turns.map((t) => t.message_id).filter((id): id is string => !!id));
        sent = decision.reply;
        outcome = "This lead went quiet, so the agent sent its one follow-up. It will not write again unless they answer.";
      } else {
        outcome = `This lead went quiet. The agent sent no follow-up: ${decision.reason}`;
      }
    } catch (err) {
      console.error("follow-up failed:", err);
      outcome = `This lead went quiet and the follow-up failed: ${err}`;
    }
    results.push(sent ? "sent" : "not sent");
    await notifyTeam(db, {
      subject: `Quiet lead: ${lead.name}`,
      lead,
      incoming: [...turns].reverse().find((t) => t.direction === "in")?.body ?? "",
      outcome,
      sent,
    }).catch((err) => console.error("team notification:", err));
  }
  return { results };
}

type AdminCall = {
  action: string;
  domain?: string;
  endpoint?: string;
  lead?: { name: string };
  turns?: Turn[];
  follow_up?: boolean;
  dry_run?: boolean;
};

async function admin(db: Db, body: AdminCall) {
  // Run the agent on a made-up conversation. Sends and saves nothing.
  if (body.action === "preview") {
    const note: Turn[] = body.follow_up ? [{ direction: "note", body: FOLLOW_UP_NOTE }] : [];
    return await decide(Deno.env.get("GOOGLE_AI_API_KEY") ?? "", body.lead!, [...body.turns!, ...note]);
  }
  if (body.action === "follow_up") return await followUp(db, !!body.dry_run);
  // Turn on receiving for the domain and register this function as its webhook. Safe to repeat.
  if (body.action === "setup") {
    const domains = (await resend("/domains")).data as { id: string; name: string }[];
    const domain = domains.find((d) => d.name === body.domain);
    if (!domain) return { error: "domain not found", domains: domains.map((d) => d.name) };
    await resend(`/domains/${domain.id}`, {
      method: "PATCH",
      body: JSON.stringify({ capabilities: { receiving: "enabled" } }),
    });
    if (!(await getSetting(db, "resend_webhook_secret"))) {
      const hook = await resend("/webhooks", {
        method: "POST",
        body: JSON.stringify({ endpoint: body.endpoint, events: ["email.received"] }),
      });
      await setSetting(db, "resend_webhook_secret", hook.signing_secret);
    }
    const { status, capabilities, records } = await resend(`/domains/${domain.id}`);
    return { status, capabilities, records };
  }
  return { error: "unknown action" };
}

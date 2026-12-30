// Contact form: save the message, then let the AI agent send the first reply.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decide, fallbackReply, type Decision } from "../_shared/lead-agent.ts";
import { notifyTeam, sendToLead, setStatus, type Lead } from "../_shared/lead-store.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// The form emails whatever address is typed in, so cap it to keep it useless for spam.
const MAX_PER_EMAIL_PER_DAY = 3;
const MAX_PER_DAY = 50;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  try {
    const input = await req.json().catch(() => ({}));
    const name = clean(input.name, 100);
    const email = clean(input.email, 255);
    const company = clean(input.company, 100) || null;
    const message = clean(input.message, 2000);

    if (input.consent !== true) return json(400, { error: "Consent to the privacy policy is required." });
    if (!name || !message || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email)) {
      return json(400, { error: "Name, a valid email and a message are required." });
    }

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [sameEmail, all] = await Promise.all([
      db.from("leads").select("id", { count: "exact", head: true }).ilike("email", email.replace(/[\\%_]/g, "\\$&")).gte("created_at", since),
      db.from("leads").select("id", { count: "exact", head: true }).gte("created_at", since),
    ]);
    if ((sameEmail.count ?? 0) >= MAX_PER_EMAIL_PER_DAY || (all.count ?? 0) >= MAX_PER_DAY) {
      console.warn("contact form daily cap reached");
      return json(429, { error: "Too many messages. Please email hello@von-ai.com." });
    }

    const { data: submission, error: subError } = await db
      .from("contact_submissions")
      .insert({ name, email, company, message, consent_given: true, consent_at: new Date().toISOString() })
      .select("id")
      .single();
    if (subError) throw new Error(`saving submission: ${subError.message}`);

    const { data: lead, error: leadError } = await db
      .from("leads")
      .insert({ submission_id: submission.id, name, email, company, subject: "Your message to VonAI" })
      .select()
      .single<Lead>();
    if (leadError) throw new Error(`saving lead: ${leadError.message}`);
    const { error: msgError } = await db
      .from("lead_messages")
      .insert({ lead_id: lead.id, direction: "in", body: message });
    if (msgError) throw new Error(`saving message: ${msgError.message}`);

    // The message is safe now, so the visitor sees success and the reply runs after the response.
    EdgeRuntime.waitUntil(firstReply(db, lead, message));
    return json(200, { success: true });
  } catch (error) {
    console.error("send-contact-email:", error);
    return json(500, { error: "Could not send the message." });
  }
});

async function firstReply(db: SupabaseClient, lead: Lead, message: string) {
  let decision: Decision;
  let outcome = "";
  try {
    decision = await decide(Deno.env.get("GOOGLE_AI_API_KEY") ?? "", lead, [{ direction: "in", body: message }]);
  } catch (err) {
    decision = { action: "handoff", reply: fallbackReply(lead.name), reason: `The AI failed: ${err}` };
  }

  const statuses = { reply: "open", handoff: "handoff", booked: "booked", stop: "closed" } as const;
  let sent: string | undefined;
  if (decision.reply) {
    try {
      await sendToLead(db, lead, decision.reply);
      sent = decision.reply;
    } catch (err) {
      console.error("first reply:", err);
      decision.action = "handoff";
      outcome = "Your reply is needed: the email to the lead could not be sent.";
    }
  }
  await setStatus(db, lead.id, statuses[decision.action]);

  outcome ||= {
    reply: "New lead. The agent answered and is waiting for a reply or a booking.",
    handoff: `Your reply is needed. ${decision.reason}`,
    booked: `The lead says they have booked. ${decision.reason}`,
    stop: `Closed without a call. ${decision.reason}`,
  }[decision.action];
  try {
    await notifyTeam(db, {
      subject: `${decision.action === "handoff" ? "Your reply needed" : "New lead"}: ${lead.name}`,
      lead,
      incoming: message,
      outcome,
      sent,
    });
  } catch (err) {
    console.error("team notification:", err);
  }
}

// Database and email plumbing for the lead agent.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { escapeHtml, toEmail, type Turn } from "./lead-agent.ts";

export const FROM_AGENT = "VonAI <hello@comms.von-ai.com>";
export const TEAM_INBOX = "hello@von-ai.com";

export type Lead = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  status: string;
  subject: string;
  created_at: string;
};

export async function getSetting(db: SupabaseClient, key: string): Promise<string | null> {
  const { data, error } = await db.from("lead_agent_settings").select("value").eq("key", key).maybeSingle();
  if (error) console.error(`setting ${key}:`, error.message);
  return data?.value ?? null;
}

export async function setSetting(db: SupabaseClient, key: string, value: string) {
  const { error } = await db.from("lead_agent_settings").upsert({ key, value });
  if (error) throw new Error(`setting ${key}: ${error.message}`);
}

export async function getTurns(db: SupabaseClient, leadId: string) {
  const { data, error } = await db
    .from("lead_messages")
    .select("direction, body, message_id")
    .eq("lead_id", leadId)
    .order("created_at");
  if (error) throw new Error(`messages: ${error.message}`);
  return data as (Turn & { message_id: string | null })[];
}

export async function sendEmail(payload: Record<string, unknown>): Promise<string> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).id;
}

/** Email the lead and record it. Always goes to the stored address, never to one from a reply. */
export async function sendToLead(
  db: SupabaseClient,
  lead: Lead,
  body: string,
  inReplyTo: string[] = [],
): Promise<void> {
  const replyTo = (await getSetting(db, "reply_to")) ?? TEAM_INBOX;
  const id = await sendEmail({
    from: FROM_AGENT,
    to: [lead.email],
    reply_to: replyTo,
    subject: inReplyTo.length ? `Re: ${lead.subject.replace(/^(re:\s*)+/i, "")}` : lead.subject,
    ...toEmail(body),
    ...(inReplyTo.length
      ? { headers: { "In-Reply-To": inReplyTo[inReplyTo.length - 1], References: inReplyTo.join(" ") } }
      : {}),
  });
  const { error } = await db
    .from("lead_messages")
    .insert({ lead_id: lead.id, direction: "out", body, provider_id: id });
  if (error) console.error("saving outgoing message:", error.message);
}

export async function setStatus(db: SupabaseClient, leadId: string, status: string) {
  const { error } = await db
    .from("leads")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", leadId);
  if (error) console.error("lead status:", error.message);
}

/** Tell the team what came in and what the agent did. Reply-To is the lead, so Oby can step in. */
export async function notifyTeam(db: SupabaseClient, args: {
  subject: string;
  lead: { name: string; email: string; company?: string | null };
  incoming: string;
  outcome: string;
  sent?: string;
}): Promise<void> {
  const agentAddress = await getSetting(db, "reply_to");
  const block = (s: string) => escapeHtml(s).replace(/\n/g, "<br>");
  await sendEmail({
    from: "VonAI Leads <hello@comms.von-ai.com>",
    to: [TEAM_INBOX],
    // The agent's address is included so that a reply from the team tells it to step back.
    reply_to: [args.lead.email, ...(agentAddress ? [agentAddress] : [])],
    subject: args.subject.replace(/\s+/g, " ").slice(0, 200),
    html: `<p><strong>${block(args.outcome)}</strong></p>
<p>${block(args.lead.name)}, ${block(args.lead.email)}${args.lead.company ? `, ${block(args.lead.company)}` : ""}</p>
<p><strong>They wrote:</strong><br>${block(args.incoming)}</p>
${args.sent ? `<p><strong>The agent replied:</strong><br>${block(args.sent)}</p>` : ""}
<p>Replying to this email writes to the lead directly. The agent then leaves this lead to you.</p>`,
  });
}

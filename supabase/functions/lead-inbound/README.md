# Lead agent

An AI agent that answers people who use the contact form, by email, until they book a call.

1. `send-contact-email` saves the form, sends the agent's first reply with the booking link, and emails a summary to `hello@von-ai.com`.
2. The lead replies to `hello@comms.von-ai.com`. Resend calls `lead-inbound`, which answers and sends another summary.
3. The agent stops when the lead says they booked, declines, or needs a person ("handoff"), when it fails, or after 8 emails. After a handoff it stays quiet and only forwards.

The prompt and all safety checks are in `../_shared/lead-agent.ts`. A reply that mentions a sum of money or any link other than the booking page is never sent. Change the offer there when the site's offer changes.

"Booked" means the lead said so. Nothing reads Calendly yet, and the agent never writes first or sends reminders.

## Settings (`lead_agent_settings`, service role only)

| Key | Meaning |
|---|---|
| `reply_to` | Where leads' replies go. Set it to `hello@comms.von-ai.com` only once that MX record is verified. While it is missing, replies go to `hello@von-ai.com` and a person answers |
| `resend_webhook_secret` | Written by `setup` |
| `publishable_key` | The site's public Supabase key, read by the `keepalive-api` cron job |
| `setup_token` | Protects the two admin calls. Delete the row to turn them off |

Secrets used: `RESEND_API_KEY` (full access, for receiving) and `GOOGLE_AI_API_KEY`.

## Admin calls

POST with the header `x-setup-token`:

- `{"action":"setup","domain":"comms.von-ai.com","endpoint":"<this function's URL>"}` turns on receiving, registers the webhook, and returns the DNS records with their status.
- `{"action":"preview","lead":{"name":"Anna"},"turns":[{"direction":"in","body":"Hi"}]}` shows what the agent would answer. Sends nothing.

## Take over or hand back a lead

`update leads set status = 'handoff' where email = '...'` silences the agent for that lead; `'open'` turns it on again.

## Deploy

`npx supabase functions deploy send-contact-email lead-inbound --project-ref rqoxgcwicjuphfcwbxka`

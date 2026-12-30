# Lead agent

An AI agent that answers people who use the contact form, by email, until they book a call.

1. `send-contact-email` saves the form, sends the agent's first reply with the booking link, and emails a summary to `hello@von-ai.com`.
2. The lead replies to `hello@comms.von-ai.com`. Resend calls `lead-inbound`, which answers and sends another summary.
3. The agent stops when the lead says they booked, declines, or needs a person ("handoff"), when it fails, or after 8 emails. After a handoff it stays quiet and only forwards. Replying to a summary from `hello@von-ai.com` also hands the lead over to you.
4. A lead who goes quiet for 3 days without booking gets one follow-up, sent by the `lead-follow-up` cron job (see below).

The prompt and all safety checks are in `../_shared/lead-agent.ts`. A reply that mentions a sum of money or any link other than the booking page is never sent. Change the offer there when the site's offer changes.

"Booked" means the lead said so. "I'll book" does not count. Nothing reads Calendly yet, so the follow-up says to ignore it if they already booked.

## Settings (`lead_agent_settings`, service role only)

| Key | Meaning |
|---|---|
| `reply_to` | Where leads' replies go. Set it to `hello@comms.von-ai.com` only once that MX record is verified. While it is missing, replies go to `hello@von-ai.com` and a person answers |
| `resend_webhook_secret` | Written by `setup` |
| `publishable_key` | The site's public Supabase key, read by the `keepalive-api` cron job |
| `setup_token` | Protects the admin calls. The follow-up cron job needs it too |

Secrets used: `RESEND_API_KEY` (full access, for receiving) and `GOOGLE_AI_API_KEY`.

## Admin calls

POST with the header `x-setup-token`:

- `{"action":"setup","domain":"comms.von-ai.com","endpoint":"<this function's URL>"}` turns on receiving, registers the webhook, and returns the DNS records with their status.
- `{"action":"preview","lead":{"name":"Anna"},"turns":[{"direction":"in","body":"Hi"}]}` shows what the agent would answer. Sends nothing. Add `"follow_up":true` to see the follow-up it would write.
- `{"action":"follow_up","dry_run":true}` lists the leads due for a follow-up. Without `dry_run` it sends them.

## Follow-up job

On since 30 December 2026, weekdays at 08:23 UTC. Not in a migration, because it emails real leads. To create it:

```sql
SELECT cron.schedule('lead-follow-up', '23 8 * * 1-5', $$
  SELECT net.http_post(
    url := 'https://rqoxgcwicjuphfcwbxka.supabase.co/functions/v1/lead-inbound',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-setup-token', (SELECT value FROM public.lead_agent_settings WHERE key = 'setup_token')),
    body := '{"action":"follow_up"}'::jsonb,
    timeout_milliseconds := 60000)
$$);
```

Turn it off with `SELECT cron.unschedule('lead-follow-up');`

## Take over or hand back a lead

`update leads set status = 'handoff' where email = '...'` silences the agent for that lead; `'open'` turns it on again.

## Deploy

`npx supabase functions deploy send-contact-email lead-inbound --project-ref rqoxgcwicjuphfcwbxka`

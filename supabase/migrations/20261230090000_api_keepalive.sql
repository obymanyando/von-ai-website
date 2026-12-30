-- Keeps the free-tier project from being paused, which breaks the contact form.
-- The older cron jobs in this database only ran SELECT 1 (or pinged ntfy) every 5 to 6 days, and the project
-- was paused on 2026-12-02 anyway. Supabase asks for a few user requests a day, so this reads one row
-- through the project's own API every 4 hours.
-- Needs the row publishable_key in lead_agent_settings (the public key the site ships).
SELECT cron.schedule('keepalive-api', '17 */4 * * *', $$
  SELECT net.http_get(
    url := 'https://rqoxgcwicjuphfcwbxka.supabase.co/rest/v1/testimonials?select=id&limit=1',
    headers := jsonb_build_object('apikey', (SELECT value FROM public.lead_agent_settings WHERE key = 'publishable_key'))
  )
$$);

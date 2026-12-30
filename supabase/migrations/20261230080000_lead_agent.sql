-- Conversations between website leads and the AI reply agent.

CREATE TABLE public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID REFERENCES public.contact_submissions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT,
  -- open: the agent answers. handoff: a person answers. booked/closed: nobody needs to.
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'handoff', 'booked', 'closed')),
  subject TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_leads_email ON public.leads(lower(email), created_at DESC);
CREATE INDEX idx_leads_created ON public.leads(created_at DESC);

CREATE TABLE public.lead_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  body TEXT NOT NULL,
  -- Resend's id. Unique, so a webhook delivered twice is answered once.
  provider_id TEXT UNIQUE,
  message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_lead_messages_lead ON public.lead_messages(lead_id, created_at);

-- Values the functions need and that don't belong in this public repo:
-- reply_to, resend_webhook_secret, setup_token, publishable_key.
CREATE TABLE public.lead_agent_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_agent_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view leads" ON public.leads FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE POLICY "Admins can update leads" ON public.leads FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE POLICY "Admins can delete leads" ON public.leads FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE POLICY "Admins can view lead messages" ON public.lead_messages FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Settings hold a secret: service role only, no policies.
REVOKE ALL ON public.leads, public.lead_messages, public.lead_agent_settings FROM anon;
REVOKE ALL ON public.lead_agent_settings FROM authenticated;
GRANT ALL ON public.leads, public.lead_messages, public.lead_agent_settings TO service_role;

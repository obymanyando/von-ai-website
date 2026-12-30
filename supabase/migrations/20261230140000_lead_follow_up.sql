-- When the agent sent its one follow-up to a lead who went quiet.
ALTER TABLE public.leads ADD COLUMN followed_up_at TIMESTAMPTZ;

-- Own migration: a new enum value can't be used in the transaction that adds it.
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'ai_agent';

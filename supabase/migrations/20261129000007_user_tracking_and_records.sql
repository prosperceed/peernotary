-- User tracking, missing admin tables, and a fix so taking a listing can be saved.
--
-- Safe to run more than once. Run the whole file: it is one transaction, so a
-- failure leaves the database unchanged.
--
-- Includes everything from 20261120000006_admin_controls_and_audit.sql, which
-- was never applied to the live database. Running that file as well is harmless.

BEGIN;

-- 1. Admin tables (from 20261120000006) ----------------------------------------

CREATE TABLE IF NOT EXISTS public.admin_user_controls (
    wallet_address TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    reason TEXT,
    imposed_by TEXT NOT NULL,
    imposed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    lifted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    CONSTRAINT admin_user_controls_address_chk CHECK (wallet_address ~ '^0x[a-f0-9]{40}$')
);

CREATE TABLE IF NOT EXISTS public.admin_action_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_wallet_address TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    CONSTRAINT admin_action_log_address_chk CHECK (admin_wallet_address ~ '^0x[a-f0-9]{40}$')
);

CREATE INDEX IF NOT EXISTS idx_admin_action_log_created_at
    ON public.admin_action_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_action_log_target
    ON public.admin_action_log(target_type, target_id, created_at DESC);

ALTER TABLE public.admin_user_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_action_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_user_controls FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_action_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_user_controls, public.admin_action_log FROM anon, authenticated;

-- 2. User activity: sign-ins (successful and failed), sign-outs, profile changes

CREATE TABLE IF NOT EXISTS public.user_activity_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_address TEXT NOT NULL,
    profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL CHECK (event_type ~ '^[A-Z][A-Z_]{2,39}$'),
    success BOOLEAN NOT NULL DEFAULT true,
    -- A keyed hash, so repeat sources can be matched without storing raw IPs.
    ip_hash TEXT,
    user_agent TEXT,
    country TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    CONSTRAINT user_activity_log_address_chk CHECK (wallet_address ~ '^0x[a-f0-9]{40}$')
);

CREATE INDEX IF NOT EXISTS idx_user_activity_log_wallet
    ON public.user_activity_log(wallet_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_activity_log_created_at
    ON public.user_activity_log(created_at DESC);

ALTER TABLE public.user_activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_activity_log FROM anon, authenticated;

-- Activity and admin actions are evidence: no edits, no deletes. The one edit
-- allowed is the database itself clearing profile_id if a profile is removed.
DROP TRIGGER IF EXISTS trg_no_delete_user_activity_log ON public.user_activity_log;
CREATE TRIGGER trg_no_delete_user_activity_log
    BEFORE DELETE ON public.user_activity_log
    FOR EACH ROW EXECUTE FUNCTION public.prevent_financial_delete();

DROP TRIGGER IF EXISTS trg_no_update_user_activity_log ON public.user_activity_log;
CREATE TRIGGER trg_no_update_user_activity_log
    BEFORE UPDATE OF wallet_address, event_type, success, ip_hash, user_agent, country, metadata, created_at
    ON public.user_activity_log
    FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_update();

DROP TRIGGER IF EXISTS trg_no_delete_admin_action_log ON public.admin_action_log;
CREATE TRIGGER trg_no_delete_admin_action_log
    BEFORE DELETE ON public.admin_action_log
    FOR EACH ROW EXECUTE FUNCTION public.prevent_financial_delete();

DROP TRIGGER IF EXISTS trg_no_update_admin_action_log ON public.admin_action_log;
CREATE TRIGGER trg_no_update_admin_action_log
    BEFORE UPDATE ON public.admin_action_log
    FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_update();

-- 3. One row per wallet for support and compliance queries ---------------------

CREATE OR REPLACE VIEW public.admin_user_directory
WITH (security_invoker = true)
AS
SELECT
    w.wallet_address,
    w.profile_id,
    p.username,
    w.created_at                         AS first_seen_at,
    w.last_authenticated_at,
    COALESCE(c.status, 'ACTIVE')         AS status,
    c.reason                             AS status_reason,
    t.trust_tier,
    t.trust_score,
    COALESCE(a.sign_ins, 0)              AS sign_ins,
    COALESCE(a.failed_sign_ins, 0)       AS failed_sign_ins,
    a.last_failed_sign_in_at,
    COALESCE(s.trades_as_seller, 0)      AS trades_as_seller,
    COALESCE(b.trades_as_buyer, 0)       AS trades_as_buyer,
    COALESCE(s.completed_as_seller, 0) + COALESCE(b.completed_as_buyer, 0)       AS completed_trades,
    COALESCE(s.volume_as_seller, 0) + COALESCE(b.volume_as_buyer, 0)             AS completed_usdc_units
FROM public.wallet_accounts w
LEFT JOIN public.profiles p             ON p.id = w.profile_id
LEFT JOIN public.admin_user_controls c  ON c.wallet_address = w.wallet_address
LEFT JOIN public.user_trust_profiles t  ON t.wallet_address = w.wallet_address
LEFT JOIN (
    SELECT wallet_address,
           COUNT(*) FILTER (WHERE event_type = 'SIGN_IN' AND success)   AS sign_ins,
           COUNT(*) FILTER (WHERE event_type = 'SIGN_IN_FAILED')        AS failed_sign_ins,
           MAX(created_at) FILTER (WHERE event_type = 'SIGN_IN_FAILED') AS last_failed_sign_in_at
    FROM public.user_activity_log
    GROUP BY wallet_address
) a ON a.wallet_address = w.wallet_address
LEFT JOIN (
    SELECT seller_address,
           COUNT(*)                                                                AS trades_as_seller,
           COUNT(*) FILTER (WHERE lifecycle_state = 'COMPLETED')                   AS completed_as_seller,
           SUM(usdc_amount_units) FILTER (WHERE lifecycle_state = 'COMPLETED')     AS volume_as_seller
    FROM public.trades
    GROUP BY seller_address
) s ON s.seller_address = w.wallet_address
LEFT JOIN (
    SELECT buyer_address,
           COUNT(*)                                                                AS trades_as_buyer,
           COUNT(*) FILTER (WHERE lifecycle_state = 'COMPLETED')                   AS completed_as_buyer,
           SUM(usdc_amount_units) FILTER (WHERE lifecycle_state = 'COMPLETED')     AS volume_as_buyer
    FROM public.trades
    WHERE buyer_address IS NOT NULL
    GROUP BY buyer_address
) b ON b.buyer_address = w.wallet_address;

REVOKE ALL ON public.admin_user_directory FROM anon, authenticated;
GRANT SELECT ON public.admin_user_directory TO service_role;

-- 4. Let a listing's first buyer be saved --------------------------------------
-- The previous rule rejected any buyer change once terms were locked, including
-- assigning the first buyer, so those trade updates were refused.

CREATE OR REPLACE FUNCTION public.enforce_trade_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    valid_transition BOOLEAN := false;
BEGIN
    -- Once terms_locked is true, core financial terms cannot be mutated
    IF OLD.terms_locked THEN
        IF NEW.terms_locked = false
           OR NEW.seller_address <> OLD.seller_address
           -- A listing's first buyer may be assigned; once set it can't change.
           OR (OLD.buyer_address IS NOT NULL AND NEW.buyer_address IS DISTINCT FROM OLD.buyer_address)
           OR NEW.usdc_amount_units <> OLD.usdc_amount_units
           OR NEW.fiat_amount_minor <> OLD.fiat_amount_minor
           OR NEW.fiat_currency <> OLD.fiat_currency
           OR NEW.exchange_rate_minor <> OLD.exchange_rate_minor
           OR NEW.seller_bank_code <> OLD.seller_bank_code
           OR NEW.seller_account_hash <> OLD.seller_account_hash
        THEN
            RAISE EXCEPTION 'Immutable trade terms cannot be modified after payment initialization'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    -- Validate lifecycle_state transitions when state changes
    IF NEW.lifecycle_state <> OLD.lifecycle_state THEN
        valid_transition := CASE OLD.lifecycle_state
            WHEN 'OPEN' THEN NEW.lifecycle_state IN ('AWAITING_PAYMENT', 'CANCELLED')
            WHEN 'AWAITING_PAYMENT' THEN NEW.lifecycle_state IN (
                'PAYMENT_CONFIRMED',
                'LATE_PAYMENT_REVIEW',
                'REFUND_PENDING',
                'CANCELLED',
                'DISPUTED'
            )
            WHEN 'PAYMENT_CONFIRMED' THEN NEW.lifecycle_state IN (
                'SELLER_PAYOUT_PENDING',
                'PAYOUT_ON_HOLD',
                'REFUND_PENDING',
                'DISPUTED'
            )
            WHEN 'SELLER_PAYOUT_PENDING' THEN NEW.lifecycle_state IN (
                'SELLER_PAYOUT_CONFIRMED',
                'PAYOUT_ON_HOLD',
                'DISPUTED'
            )
            WHEN 'PAYOUT_ON_HOLD' THEN NEW.lifecycle_state IN (
                'SELLER_PAYOUT_PENDING',
                'SELLER_PAYOUT_CONFIRMED',
                'REFUND_PENDING',
                'DISPUTED'
            )
            WHEN 'SELLER_PAYOUT_CONFIRMED' THEN NEW.lifecycle_state IN (
                'RELEASE_PENDING',
                'RELEASE_ON_HOLD',
                'DISPUTED'
            )
            WHEN 'RELEASE_PENDING' THEN NEW.lifecycle_state IN (
                'COMPLETED',
                'RELEASE_ON_HOLD',
                'DISPUTED'
            )
            WHEN 'RELEASE_ON_HOLD' THEN NEW.lifecycle_state IN (
                'RELEASE_PENDING',
                'COMPLETED',
                'DISPUTED'
            )
            WHEN 'LATE_PAYMENT_REVIEW' THEN NEW.lifecycle_state IN (
                'PAYMENT_CONFIRMED',
                'REFUND_PENDING',
                'DISPUTED'
            )
            WHEN 'REFUND_PENDING' THEN NEW.lifecycle_state IN (
                'CANCELLED',
                'DISPUTED'
            )
            ELSE false
        END;

        IF NOT valid_transition THEN
            RAISE EXCEPTION 'Illegal trade lifecycle transition from % to %',
                OLD.lifecycle_state, NEW.lifecycle_state
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    -- Increment version on every update for optimistic concurrency
    NEW.version := OLD.version + 1;
    RETURN NEW;
END;
$$;

COMMIT;

-- After running, check (should return one row per wallet):
--   SELECT * FROM public.admin_user_directory ORDER BY last_authenticated_at DESC NULLS LAST;

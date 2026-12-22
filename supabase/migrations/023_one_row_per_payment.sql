-- ============================================================
-- iMathAcademy — Migration 023
-- One subscription per Razorpay payment
--
-- A payment is now recorded by the page that took it AND by the
-- Razorpay webhook, whichever gets there first. This makes the
-- second one a harmless refusal instead of a duplicate row.
-- Checked before applying: no payment id appears twice.
-- ============================================================

create unique index if not exists subscriptions_one_per_payment
  on subscriptions (razorpay_payment_id)
  where razorpay_payment_id is not null;

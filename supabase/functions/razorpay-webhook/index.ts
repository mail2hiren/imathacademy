/* ============================================================
   iMathAcademy — Razorpay tells us a payment went through
   ------------------------------------------------------------
   The safety net behind every payment page. The pages record a
   paid subscription themselves, the moment Razorpay confirms it in
   the browser — but a parent paying by UPI on a phone leaves for
   their UPI app, and the page can be reloaded or closed before it
   gets that far. Then the money is taken and nothing is recorded.

   Razorpay calls this whether or not the browser survives. It:

     checks the payment with Razorpay itself, so a made-up call
       cannot switch anyone on;
     records the subscription once — if the page already did, the
       same payment id is not written again;
     switches the child on (a child enrolled from the website is
       off until paid);
     marks the website enquiry as converted.

   Payments it has nothing to do with (class fees) are acknowledged
   and left alone. Answering those with an error, as before, makes
   Razorpay retry and eventually switch the webhook off.

   The deployed version had been an older copy: it wrote fixed
   Indian prices, had no annual plan, and never once recorded a
   subscription.
   ============================================================ */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-api-key, content-type, x-razorpay-signature",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "";
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";
const RZP_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const RZP_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";

/* Last resort only: the order's own notes carry the real figures. */
const PLANS: Record<string, number> = { monthly: 30, quarterly: 90, halfyearly: 180, annual: 365 };

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function addDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

async function signatureOk(body: string, signature: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const hex = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === signature;
}

/* The payment as Razorpay itself has it. Whatever the call to us
   claimed, this is what gets recorded. */
async function fetchPayment(id: string) {
  const r = await fetch("https://api.razorpay.com/v1/payments/" + encodeURIComponent(id), {
    headers: { "Authorization": "Basic " + btoa(RZP_KEY_ID + ":" + RZP_KEY_SECRET) },
  });
  if (!r.ok) return null;
  return await r.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);

  if (!SERVICE_KEY || !RZP_KEY_ID || !RZP_KEY_SECRET) {
    console.error("webhook: a key is missing", {
      service: !!SERVICE_KEY, rzpId: !!RZP_KEY_ID, rzpSecret: !!RZP_KEY_SECRET,
    });
    return reply({ error: "Not configured" }, 500);   // Razorpay will retry
  }

  const raw = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  console.log("webhook called · signature", signature ? "present" : "MISSING",
              "· secret set", WEBHOOK_SECRET ? "yes" : "no");

  if (WEBHOOK_SECRET && !(await signatureOk(raw, signature))) {
    console.error("webhook: signature rejected (secret here differs from Razorpay's, or no header)");
    return reply({ error: "Invalid signature" }, 400);
  }

  let event: any;
  try { event = JSON.parse(raw); } catch { return reply({ error: "Bad body" }, 400); }
  const kind = event?.event;
  const claimed = event?.payload?.payment?.entity;
  console.log("webhook event", kind, "· payment", claimed?.id ?? "none");

  if (kind !== "payment.captured" || !claimed?.id) {
    return reply({ ok: true, ignored: kind ?? "unknown" });
  }

  const payment = await fetchPayment(claimed.id);
  if (!payment) {
    console.error("webhook: Razorpay does not know payment", claimed.id);
    return reply({ error: "Unknown payment" }, 500);
  }
  if (payment.status !== "captured") {
    console.log("webhook: payment", payment.id, "is", payment.status, "— nothing recorded");
    return reply({ ok: true, ignored: "status " + payment.status });
  }

  const notes = payment.notes || {};
  const studentId = String(notes.student_id || "");
  /* Not a subscription (class fees, or something from elsewhere):
     acknowledged so Razorpay stops asking. */
  if (!studentId || notes.kind === "fees") {
    return reply({ ok: true, ignored: "not a subscription" });
  }

  const sb = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: child } = await sb.from("users").select("id, role")
      .eq("id", studentId).maybeSingle();
    if (!child) {
      console.error("webhook: no such student", studentId, "for payment", payment.id);
      return reply({ ok: true, ignored: "no such student" });
    }

    const plan = String(notes.plan || notes.plan_code || "monthly");
    const days = Number(notes.duration_days) > 0 ? Number(notes.duration_days) : (PLANS[plan] ?? 30);
    const currency = String(payment.currency || notes.currency || "INR");
    const paid = Number(notes.amount_paid) > 0
      ? Number(notes.amount_paid) : Number(payment.amount) / 100;

    const { data: already } = await sb.from("subscriptions").select("id")
      .eq("razorpay_payment_id", payment.id).limit(1);

    let recorded = false;
    if (already && already.length) {
      console.log("webhook: payment", payment.id, "was already recorded by the page");
    } else {
      /* The one before it ends now, as the payment pages do. */
      await sb.from("subscriptions").update({ status: "expired" })
        .eq("student_id", studentId).eq("status", "active");

      const row = {
        student_id: studentId, plan, amount: paid, currency, status: "active",
        payment_method: "razorpay",
        razorpay_payment_id: payment.id, razorpay_order_id: payment.order_id || null,
        starts_at: new Date().toISOString(), expires_at: addDays(days),
        created_by: "razorpay-webhook",
      };
      const ins = await sb.from("subscriptions").insert(row).select("id");
      if (ins.error) {
        /* 23505: the page recorded it in the same moment. That is fine. */
        if (ins.error.code !== "23505") throw ins.error;
        console.log("webhook: payment", payment.id, "recorded by the page at the same moment");
      } else {
        recorded = true;
        console.log("webhook: recorded", payment.id, "for", studentId, plan, days, "days");
      }
    }

    // On, whichever of us recorded it
    const on = await sb.from("users").update({ is_active: true }).eq("id", studentId);
    if (on.error) throw on.error;

    await sb.from("enquiries").update({ status: "converted" })
      .eq("student_id", studentId).eq("status", "payment_pending");

    if (recorded) {
      const length = days >= 365 ? "yearly" : days >= 180 ? "six-month" : days >= 90 ? "three-month" : "monthly";
      await sb.from("notifications").insert({
        user_id: studentId, type: "subscription",
        title: "✅ Subscription activated!",
        message: `Your ${length} subscription is now active. Happy learning! 🌟`,
      });
    }

    return reply({ ok: true, recorded });
  } catch (e) {
    console.error("webhook failed for payment", payment.id, e);
    return reply({ error: "Could not record" }, 500);   // Razorpay retries
  }
});

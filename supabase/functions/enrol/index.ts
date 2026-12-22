/* ============================================================
   iMathAcademy — Enrol a new child from the website
   ------------------------------------------------------------
   The website's enrolment had never completed once. It ran in the
   browser, saved the programme as an id the database refuses, used
   the parent's email as the child's login, gave the parent no login
   at all, never recorded the subject the child learns, and opened
   payment with no order. Every attempt stopped at "the profile did
   not save" and left a half-made login behind.

   Done here instead, with the service key, in one place:

     parent login (or the existing one, for a second child)
     child login, with the child's own email
     the child's profile, country and subject
     the link between them
     the enquiry record Megha sees
     a Razorpay order, priced from the pricing table

   A family that tries again after a failed payment is recognised
   and carried on, not refused: same child email, same parent, same
   passwords, and the child not yet paid for. The child has their
   own password, so the parent's stays the parent's.
   ============================================================ */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RZP_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const RZP_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";

const CURRENCY: Record<string, string> = {
  IN: "INR", AE: "AED", US: "USD", GB: "GBP", SG: "SGD",
  AU: "AUD", CA: "CAD", MY: "MYR", NZ: "NZD", ZA: "ZAR",
};
const FIRST_LEVEL: Record<string, number> = { abacus: 0, vedic: 1 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json" },
  });
}
const clean = (v: unknown) => String(v ?? "").trim();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!SERVICE_KEY || !RZP_KEY_ID || !RZP_KEY_SECRET) {
    console.error("enrol: a key is missing", { service: !!SERVICE_KEY, rzp: !!RZP_KEY_ID });
    return json({ error: "Enrolment is not set up yet. Please message us and we will enrol you." }, 500);
  }

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  const f = {
    childFirst: clean(b.child_first), childLast: clean(b.child_last),
    dob: clean(b.child_dob), childEmail: clean(b.child_email).toLowerCase(),
    program: clean(b.program), parentName: clean(b.parent_name),
    parentEmail: clean(b.parent_email).toLowerCase(), phone: clean(b.parent_phone),
    city: clean(b.city), password: String(b.password ?? ""),
    /* The child's own password, so the parent's stays private. Older
       copies of the page sent only one; that one is used for both. */
    childPassword: String(b.child_password ?? b.password ?? ""),
    country: clean(b.country).toUpperCase() || "IN", plan: clean(b.plan_code),
  };

  // ── checked again here: the browser's checks can be skipped ──
  const missing: string[] = [];
  if (!f.childFirst) missing.push("child's first name");
  if (!f.childLast) missing.push("child's last name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dob)) missing.push("child's date of birth");
  if (!EMAIL.test(f.childEmail)) missing.push("child's email");
  if (!(f.program in FIRST_LEVEL)) missing.push("programme");
  if (!f.parentName) missing.push("your name");
  if (!EMAIL.test(f.parentEmail)) missing.push("your email");
  if (f.phone.replace(/\D/g, "").length < 7) missing.push("your phone number");
  if (f.password.length < 8) missing.push("your password, of 8 characters or more");
  if (f.childPassword.length < 6) missing.push("your child's password, of 6 characters or more");
  if (!f.plan) missing.push("a plan");
  if (missing.length) return json({ error: "Please fill in: " + missing.join(", ") + "." }, 400);
  if (f.childEmail === f.parentEmail) {
    return json({ error: "Your child needs their own email for their login — " +
                         "it must be different from yours." }, 400);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  /* Does this password open this login? Used only where an account
     already exists, so nobody can take over someone else's. */
  async function passwordOpens(email: string, password: string): Promise<boolean> {
    if (!ANON_KEY) return false;
    const c = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await c.auth.signInWithPassword({ email, password });
    return !error;
  }

  async function findUser(email: string) {
    const { data } = await admin.from("users")
      .select("id, role, is_active").ilike("email", email).maybeSingle();
    return data;
  }

  /* A login with no profile that has never been signed in to is a
     leftover of the old browser sign-up, which made the login and
     then failed on the profile. Families who tried it were blocked
     from ever signing up again. Such a login holds nothing — no
     profile, no sign-in, nothing linked to it — so it is cleared
     and made again properly. Anything that has been used is left
     alone. */
  async function clearLeftover(email: string): Promise<boolean> {
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data?.users?.length) return false;
      const u = data.users.find((x) => (x.email || "").toLowerCase() === email);
      if (u) {
        if (u.last_sign_in_at) return false;
        const { data: prof } = await admin.from("users").select("id").eq("id", u.id).maybeSingle();
        if (prof) return false;
        const { error: delErr } = await admin.auth.admin.deleteUser(u.id);
        if (delErr) { console.error("enrol: could not clear leftover login", delErr); return false; }
        console.log("enrol: cleared a leftover login from the old sign-up page");
        return true;
      }
      if (data.users.length < 200) return false;
    }
    return false;
  }

  async function newLogin(email: string, password: string, meta: Record<string, unknown>) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: meta,
      });
      if (!error) return { id: data.user!.id };
      if (!/already|registered|exists/i.test(error.message)) throw error;
      if (attempt === 0 && await clearLeftover(email)) continue;
      return { exists: true as const };
    }
    return { exists: true as const };
  }

  // ── the price, from the table ───────────────────────────────
  const { data: plan } = await admin.from("pricing_plans")
    .select("plan_code, plan_name, amount, duration_days, is_active")
    .eq("plan_code", f.plan).eq("country_code", f.country).maybeSingle();
  if (!plan || plan.is_active === false) {
    return json({ error: "That plan is not offered in your country. Please message us." }, 400);
  }

  try {
    // ── parent ──────────────────────────────────────────────────
    let parentId: string;
    const knownParent = await findUser(f.parentEmail);
    if (knownParent) {
      if (knownParent.role !== "parent") {
        return json({ error: "That email already belongs to a student or staff login. " +
                             "Please use a different email for yourself." }, 409);
      }
      if (!(await passwordOpens(f.parentEmail, f.password))) {
        return json({ error: "You already have a parent login with " + f.parentEmail +
                             ". Please use that same password to add another child, " +
                             "or use \"Forgot password\" on the sign-in page." }, 409);
      }
      parentId = knownParent.id;
      await admin.from("users").update({ phone: f.phone, country_code: f.country })
        .eq("id", parentId);
    } else {
      const made = await newLogin(f.parentEmail, f.password, { full_name: f.parentName, role: "parent" });
      if ("exists" in made) {
        // a login with no profile: a half-finished earlier attempt
        return json({ error: "An earlier sign-up with " + f.parentEmail + " did not finish. " +
                             "Please message us and we will complete it for you." }, 409);
      }
      parentId = made.id;
      const { error } = await admin.from("users").insert({
        id: parentId, full_name: f.parentName, email: f.parentEmail, phone: f.phone,
        role: "parent", is_active: true, country_code: f.country,
      });
      if (error) throw error;
    }

    // ── child ───────────────────────────────────────────────────
    let childId: string;
    const childName = f.childFirst + " " + f.childLast;
    const knownChild = await findUser(f.childEmail);
    if (knownChild) {
      /* Only a retry of this same family's unfinished sign-up is
         carried on; anything else is somebody else's login. */
      const { data: link } = await admin.from("parent_student").select("student_id")
        .eq("parent_id", parentId).eq("student_id", knownChild.id).maybeSingle();
      if (knownChild.role !== "student" || !link || !(await passwordOpens(f.childEmail, f.childPassword))) {
        return json({ error: "The email " + f.childEmail + " is already used by another login. " +
                             "Please give your child a different email." }, 409);
      }
      childId = knownChild.id;
    } else {
      const made = await newLogin(f.childEmail, f.childPassword, { full_name: childName, role: "student" });
      if ("exists" in made) {
        return json({ error: "The email " + f.childEmail + " is already used by another login. " +
                             "Please give your child a different email." }, 409);
      }
      childId = made.id;
    }

    /* The child stays switched off until the payment is recorded. */
    const { error: profErr } = await admin.from("users").upsert({
      id: childId, full_name: childName, email: f.childEmail, role: "student",
      program: f.program, date_of_birth: f.dob, country_code: f.country,
      mode: "online", is_active: false,
    });
    if (profErr) throw profErr;

    const { data: linked } = await admin.from("parent_student").select("student_id")
      .eq("parent_id", parentId).eq("student_id", childId).maybeSingle();
    if (!linked) {
      const { error } = await admin.from("parent_student")
        .insert({ parent_id: parentId, student_id: childId });
      if (error) throw error;
    }

    /* The subject they learn. Without this row the portal treats
       every child as Abacus, which is how a Vedic child ends up
       looking at beads. The teacher moves the level after placement. */
    const { error: spErr } = await admin.from("student_programs").upsert({
      student_id: childId, program_code: f.program,
      current_level: FIRST_LEVEL[f.program], is_active: true,
      started_on: new Date().toISOString().slice(0, 10),
    }, { onConflict: "student_id,program_code", ignoreDuplicates: true });
    if (spErr) throw spErr;

    const { data: prog } = await admin.from("programs").select("id")
      .eq("slug", f.program).maybeSingle();
    await admin.from("enquiries").insert({
      student_id: childId, child_name: childName, parent_name: f.parentName,
      email: f.parentEmail, phone: f.phone, city: f.city || null,
      program_id: prog?.id ?? null, country_code: f.country, plan_code: f.plan,
      status: "payment_pending", source: "website",
    });

    // ── the order ──────────────────────────────────────────────
    const currency = CURRENCY[f.country] ?? "INR";
    const amount = Math.round(Number(plan.amount) * 100);
    const r = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Basic " + btoa(RZP_KEY_ID + ":" + RZP_KEY_SECRET),
      },
      body: JSON.stringify({
        amount, currency, payment_capture: 1,
        receipt: "enrol_" + childId.slice(0, 8) + "_" + Date.now(),
        notes: {
          student_id: childId, student_name: childName, parent_id: parentId,
          plan: plan.plan_code, plan_code: plan.plan_code,
          duration_days: String(plan.duration_days ?? 30),
          amount_paid: String(plan.amount), currency, country: f.country,
          source: "website-enrolment",
        },
      }),
    });
    const order = await r.json();
    if (!r.ok) {
      console.error("enrol: Razorpay refused the order", order);
      return json({ error: "Your account is ready, but the payment could not be started: " +
                           (order?.error?.description || "please try again") }, 502);
    }

    return json({
      ok: true, order_id: order.id, amount, currency, key_id: RZP_KEY_ID,
      student_id: childId, parent_id: parentId, child_name: childName,
      plan: { code: plan.plan_code, name: plan.plan_name,
              amount: plan.amount, days: plan.duration_days ?? 30 },
    });
  } catch (e) {
    console.error("enrol failed:", e);
    return json({ error: "Something went wrong creating the account. " +
                         "Nothing has been charged. Please message us and we will finish it." }, 500);
  }
});

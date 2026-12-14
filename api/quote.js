// POST /api/quote — HomeWatt lead capture.
//
// Storage: Neon Postgres when DATABASE_URL is set (table `leads`, created on
// first use). Email: every lead is ALSO forwarded to hello@obsidianhq.studio
// via FormSubmit (no key needed) so no lead is lost while the DB is being
// set up. If the DB is not configured and the email fails, we return 502 and
// the form shows its mailto fallback.
// Spam: honeypot field "website" (must stay empty) + 5 requests per IP per
// 10 minutes. No fake data is ever stored.
const FORMSUBMIT_URL = "https://formsubmit.co/ajax/hello@obsidianhq.studio";
const NOTIFY_EMAIL = "hello@obsidianhq.studio";

const RATE = new Map(); // ip -> [timestamps]
function rateLimited(ip) {
  const now = Date.now();
  const arr = (RATE.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now);
  RATE.set(ip, arr);
  if (RATE.size > 5000) RATE.clear();
  return arr.length > 5;
}

function clean(s, max) {
  if (typeof s !== "string") return "";
  return s.replace(/<[^>]*>/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
}
const UK_POSTCODE = /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2}$/;

let pool = null;
function getPool() {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  // eslint-disable-next-line global-require
  const { Pool } = require("pg");
  pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  return pool;
}

async function saveToDb(lead) {
  const db = getPool();
  if (!db) return { saved: false, reason: "no DATABASE_URL" };
  await db.query(`CREATE TABLE IF NOT EXISTS leads (
    id SERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    name TEXT NOT NULL, email TEXT, phone TEXT,
    postcode TEXT, town TEXT, system_size TEXT, battery BOOLEAN,
    monthly_bill INTEGER, est_cost TEXT, est_saving TEXT,
    message TEXT, source_url TEXT, user_agent TEXT, ip TEXT,
    status TEXT NOT NULL DEFAULT 'new'
  )`);
  const r = await db.query(
    `INSERT INTO leads (name,email,phone,postcode,town,system_size,battery,monthly_bill,est_cost,est_saving,message,source_url,user_agent,ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [lead.name, lead.email, lead.phone, lead.postcode, lead.town, lead.system_size,
     lead.battery, lead.monthly_bill, lead.est_cost, lead.est_saving, lead.message,
     lead.source_url, lead.user_agent, lead.ip]
  );
  return { saved: true, id: r.rows[0].id };
}

async function emailLead(lead) {
  const params = new URLSearchParams({
    name: lead.name,
    email: lead.email || NOTIFY_EMAIL,
    phone: lead.phone || "",
    postcode: lead.postcode || "",
    town: lead.town || "",
    system_size: lead.system_size || "",
    battery: lead.battery ? "Yes" : "No",
    monthly_bill: lead.monthly_bill ? String(lead.monthly_bill) : "",
    est_cost: lead.est_cost || "",
    est_saving: lead.est_saving || "",
    message: lead.message || "",
    source_url: lead.source_url || "",
    _subject: `HomeWatt quote request — ${lead.town || lead.postcode || "UK"}`,
    _template: "table",
  });
  const res = await fetch(FORMSUBMIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: params.toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success !== "true") {
    throw new Error("FormSubmit: " + (json.message || ("HTTP " + res.status)));
  }
  return true;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "https://homewatt.tech");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim()
    || req.socket.remoteAddress || "unknown";
  if (rateLimited(ip)) {
    return res.status(429).json({ ok: false, error: "Too many requests — please try again in a few minutes." });
  }
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); }
    catch (e) { return res.status(400).json({ ok: false, error: "Invalid request." }); }
  }
  if (!body || typeof body !== "object") {
    return res.status(400).json({ ok: false, error: "Invalid request." });
  }
  // Honeypot: bots fill the hidden "website" field. Pretend success, store nothing.
  if (body.website) return res.status(200).json({ ok: true });

  const lead = {
    name: clean(body.name, 60),
    email: clean(body.email, 120),
    phone: clean(body.phone, 30),
    postcode: clean(body.postcode, 10).toUpperCase(),
    town: clean(body.town, 80),
    system_size: ["3", "4", "6", "other"].includes(String(body.system_size))
      ? String(body.system_size) : "other",
    battery: body.battery === true || body.battery === "yes" || body.battery === "on",
    monthly_bill: /^\d{2,4}$/.test(String(body.monthly_bill || ""))
      ? parseInt(body.monthly_bill, 10) : null,
    est_cost: clean(body.est_cost, 40),
    est_saving: clean(body.est_saving, 40),
    message: clean(body.message, 1000),
    source_url: clean(body.source_url, 300),
    user_agent: clean(req.headers["user-agent"], 200),
    ip,
  };
  if (lead.name.length < 2) {
    return res.status(400).json({ ok: false, error: "Please tell us your name." });
  }
  if (!lead.email && !lead.phone) {
    return res.status(400).json({ ok: false, error: "Please give an email or phone number so the installer can reach you." });
  }
  if (lead.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lead.email)) {
    return res.status(400).json({ ok: false, error: "That email address doesn't look right." });
  }
  if (lead.phone && lead.phone.replace(/[^\d]/g, "").length < 7) {
    return res.status(400).json({ ok: false, error: "That phone number looks too short." });
  }
  if (lead.postcode && !UK_POSTCODE.test(lead.postcode)) {
    return res.status(400).json({ ok: false, error: "That postcode doesn't look like a UK postcode." });
  }

  let db = { saved: false, reason: "no DATABASE_URL" };
  let dbError = null;
  try { db = await saveToDb(lead); }
  catch (e) { dbError = String((e && e.message) || e); }
  let emailed = false;
  let emailError = null;
  try { emailed = await emailLead(lead); }
  catch (e) { emailError = String((e && e.message) || e); }

  if (!db.saved && !emailed) {
    console.error("quote: both stores failed", { dbError, emailError });
    return res.status(502).json({
      ok: false,
      error: "We couldn't save your request just now. Please email us instead.",
    });
  }
  return res.status(200).json({
    ok: true,
    stored: db.saved,
    emailed,
    id: db.id || null,
    db_note: db.saved ? undefined : "database not connected — lead emailed only",
  });
};

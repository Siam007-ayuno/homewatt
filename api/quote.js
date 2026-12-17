// POST /api/quote — HomeWatt lead capture.
//
// Stores, in order (a lead is safe as soon as ANY store succeeds):
//   1. Neon Postgres when DATABASE_URL is set (table `leads`).
//   2. Vercel Blob (private store "homewatt-leads", token BLOB_READ_WRITE_TOKEN
//      — auto-set when the store was connected to this project). Each lead is
//      one private JSON file under leads/. This is the live store today.
//   3. Email copy to hello@homewatt.tech via FormSubmit (no key needed).
//      NOTE: FormSubmit currently answers 403 from serverless — it needs a
//      one-time activation (submit once from a browser) or it may be blocking
//      datacenter IPs. The email leg is a notification only; leads are safe
//      in Blob even while it fails.
// Spam: honeypot field "website" (must stay empty) + 5 requests per IP per
// 10 minutes. No fake data is ever stored.
const FORMSUBMIT_URL = "https://formsubmit.co/ajax/hello@homewatt.tech";
const NOTIFY_EMAIL = "hello@homewatt.tech";
const crypto = require("crypto");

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
    type TEXT NOT NULL DEFAULT 'quote',
    monthly_bill INTEGER, est_cost TEXT, est_saving TEXT,
    message TEXT, source_url TEXT, user_agent TEXT, ip TEXT,
    status TEXT NOT NULL DEFAULT 'new'
  )`);
  const r = await db.query(
    `INSERT INTO leads (name,email,phone,postcode,town,system_size,battery,monthly_bill,est_cost,est_saving,message,source_url,user_agent,ip,type)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [lead.name, lead.email, lead.phone, lead.postcode, lead.town, lead.system_size,
     lead.battery, lead.monthly_bill, lead.est_cost, lead.est_saving, lead.message,
     lead.source_url, lead.user_agent, lead.ip, lead.type]
  );
  return { saved: true, id: r.rows[0].id };
}

async function saveToBlob(lead) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { saved: false, reason: "no BLOB_READ_WRITE_TOKEN" };
  }
  // eslint-disable-next-line global-require
  const { put } = require("@vercel/blob");
  const key = `leads/${new Date().toISOString().replace(/[:.]/g, "-")}-`
    + crypto.randomBytes(6).toString("hex") + ".json";
  const blob = await put(key, JSON.stringify({ ...lead, created_at: new Date().toISOString() }), {
    access: "private",
    contentType: "application/json",
  });
  return { saved: true, pathname: blob.pathname };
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
    _subject: `HomeWatt ${lead.type} — ${lead.town || lead.postcode || "UK"}`,
    _template: "table",
  });
  const res = await fetch(FORMSUBMIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: params.toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success !== "true") {
    const detail = json.message || json.error || ("HTTP " + res.status);
    throw new Error("FormSubmit: " + detail);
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
    type: ["quote", "estimate", "alert", "quiz", "checklist"].includes(body.type) ? body.type : "quote",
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
  if (lead.type === "estimate" || lead.type === "alert" || lead.type === "checklist") {
    // One-field captures: no name needed, but a valid email is required.
    if (!lead.email) {
      return res.status(400).json({ ok: false, error: "Please give an email address." });
    }
  } else {
    if (lead.name.length < 2) {
      return res.status(400).json({ ok: false, error: "Please tell us your name." });
    }
    if (!lead.email && !lead.phone) {
      return res.status(400).json({ ok: false, error: "Please give an email or phone number so the installer can reach you." });
    }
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
  let blob = { saved: false, reason: "no BLOB_READ_WRITE_TOKEN" };
  let blobError = null;
  try { blob = await saveToBlob(lead); }
  catch (e) { blobError = String((e && e.message) || e); }
  let emailed = false;
  let emailError = null;
  try { emailed = await emailLead(lead); }
  catch (e) { emailError = String((e && e.message) || e); }

  if (!db.saved && !blob.saved && !emailed) {
    console.error("quote: all stores failed", { dbError, blobError, emailError });
    return res.status(502).json({
      ok: false,
      error: "We couldn't save your request just now. Please email us instead.",
    });
  }
  return res.status(200).json({
    ok: true,
    stored: db.saved || blob.saved,
    emailed,
    id: db.id || blob.pathname || null,
    db_note: db.saved ? undefined : (blob.saved ? "saved to lead store (database not connected yet)" : "database not connected — lead emailed only"),
  });
};

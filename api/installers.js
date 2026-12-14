// POST /api/installers — installer onboarding sign-up.
//
// Stores, in order (a sign-up is safe as soon as ANY store succeeds):
//   1. Neon Postgres when DATABASE_URL is set (table `installers`).
//   2. Vercel Blob (private store "homewatt-leads", token BLOB_READ_WRITE_TOKEN).
//      Each sign-up is one private JSON file under installers/.
//   3. Email copy to hello@homewatt.tech via FormSubmit (no key needed).
//      NOTE: FormSubmit currently answers 403 from serverless — it needs a
//      one-time activation (submit once from a browser) or it may be blocking
//      datacenter IPs. The email leg is a notification only.
// Spam: honeypot field "website" (must stay empty) + 5 requests per IP per
// 10 minutes. No fake data is ever stored.
const FORMSUBMIT_URL = "https://formsubmit.co/ajax/hello@homewatt.tech";
const NOTIFY_EMAIL = "hello@homewatt.tech";
const crypto = require("crypto");
const SERVICES = ["solar", "battery", "heat-pump", "ev-charger"];

const hits = new Map(); // ip -> [timestamps]
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (arr.length >= 5) { hits.set(ip, arr); return true; }
  arr.push(now);
  hits.set(ip, arr);
  return false;
}
function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  return (typeof fwd === "string" ? fwd.split(",")[0] : req.socket.remoteAddress) || "unknown";
}
function bad(res, msg) { return res.status(400).json({ ok: false, error: msg }); }
function timingSafeEqual(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

async function saveToDb(rec) {
  if (!process.env.DATABASE_URL) return { saved: false, reason: "no DATABASE_URL" };
  // eslint-disable-next-line global-require
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    await pool.query(
      `CREATE TABLE IF NOT EXISTS installers (
        id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        company TEXT NOT NULL, contact_name TEXT NOT NULL, email TEXT NOT NULL,
        phone TEXT, areas TEXT NOT NULL, services TEXT[] NOT NULL DEFAULT '{}',
        source_url TEXT, status TEXT NOT NULL DEFAULT 'new')`
    );
    const r = await pool.query(
      `INSERT INTO installers (company, contact_name, email, phone, areas, services, source_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [rec.company, rec.contact_name, rec.email, rec.phone, rec.areas, rec.services, rec.source_url]
    );
    return { saved: true, id: r.rows[0].id };
  } finally {
    await pool.end().catch(() => {});
  }
}

async function saveToBlob(rec) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { saved: false, reason: "no BLOB_READ_WRITE_TOKEN" };
  }
  // eslint-disable-next-line global-require
  const { put } = require("@vercel/blob");
  const key = `installers/${new Date().toISOString().replace(/[:.]/g, "-")}-`
    + crypto.randomBytes(6).toString("hex") + ".json";
  const blob = await put(key, JSON.stringify({ ...rec, created_at: new Date().toISOString() }), {
    access: "private",
    contentType: "application/json",
  });
  return { saved: true, pathname: blob.pathname };
}

async function emailSignup(rec) {
  const res = await fetch(FORMSUBMIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      _subject: `New installer sign-up: ${rec.company} (${rec.areas.slice(0, 60)})`,
      _template: "table",
      _honey: "",
      name: `${rec.company} — ${rec.contact_name}`,
      email: rec.email,
      phone: rec.phone || "",
      company: rec.company,
      contact_name: rec.contact_name,
      areas: rec.areas,
      services: rec.services.join(", "),
      source_url: rec.source_url || "",
      message: `Installer sign-up via homewatt.tech/for-installers/. Contact ${rec.contact_name} at ${rec.email} to explain the terms.`,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success !== "true") {
    const detail = json.message || json.error || ("HTTP " + res.status);
    throw new Error("FormSubmit: " + detail);
  }
  return true;
}

module.exports = async (req, res) => {
  if (req.method === "POST") {
    if (rateLimited(clientIp(req))) {
      return res.status(429).json({ ok: false, error: "Too many requests — please try again in a few minutes." });
    }
    const b = req.body || {};
    if (b.website) return res.status(200).json({ ok: true }); // honeypot: pretend success
    const company = String(b.company || "").trim();
    const contactName = String(b.contact_name || "").trim();
    const email = String(b.email || "").trim().toLowerCase();
    const phone = String(b.phone || "").trim();
    const areas = String(b.areas || "").trim();
    const services = Array.isArray(b.services) ? b.services.filter((s) => SERVICES.includes(s)) : [];
    const sourceUrl = String(b.source_url || "").slice(0, 500);
    if (company.length < 2) return bad(res, "Please add your company / business name.");
    if (contactName.length < 2) return bad(res, "Please add a contact name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, "Please add a valid email address.");
    if (phone && phone.replace(/\D/g, "").length < 7) return bad(res, "That phone number looks too short.");
    if (areas.length < 2) return bad(res, "Please add the towns / postcodes you cover.");
    if (!services.length) return bad(res, "Please tick at least one service.");
    const rec = { company, contact_name: contactName, email, phone: phone || null, areas, services, source_url: sourceUrl || null };

    let db = { saved: false, reason: "no DATABASE_URL" };
    let dbError = null;
    try { db = await saveToDb(rec); }
    catch (e) { dbError = String((e && e.message) || e); }
    let blob = { saved: false, reason: "no BLOB_READ_WRITE_TOKEN" };
    let blobError = null;
    try { blob = await saveToBlob(rec); }
    catch (e) { blobError = String((e && e.message) || e); }
    let emailed = false;
    let emailError = null;
    try { emailed = await emailSignup(rec); }
    catch (e) { emailError = String((e && e.message) || e); }

    if (!db.saved && !blob.saved && !emailed) {
      console.error("installers: all stores failed", { dbError, blobError, emailError });
      return res.status(502).json({
        ok: false,
        error: "We couldn't save your details just now. Please email us instead.",
      });
    }
    return res.status(200).json({
      ok: true,
      stored: db.saved || blob.saved,
      emailed,
      id: db.id || blob.pathname || null,
    });
  }

  // Admin-only reads below.
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) {
    return res.status(503).json({ ok: false, error: "Admin not configured yet (ADMIN_PASSWORD missing)." });
  }
  if (!timingSafeEqual(req.headers["x-admin-password"], pass)) {
    return res.status(401).json({ ok: false, error: "Wrong password." });
  }

  if (req.method === "DELETE") {
    const id = String((req.query && req.query.id) || "");
    if (!id) return res.status(400).json({ ok: false, error: "Missing id." });
    if (/^\d+$/.test(id) && process.env.DATABASE_URL) {
      // eslint-disable-next-line global-require
      const { Pool } = require("pg");
      const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
      try {
        await pool.query("DELETE FROM installers WHERE id = $1", [parseInt(id, 10)]);
        return res.status(200).json({ ok: true, deleted: id });
      } finally { await pool.end().catch(() => {}); }
    }
    if (id.startsWith("installers/") && process.env.BLOB_READ_WRITE_TOKEN) {
      // eslint-disable-next-line global-require
      const { del } = require("@vercel/blob");
      await del(id);
      return res.status(200).json({ ok: true, deleted: id });
    }
    return res.status(400).json({ ok: false, error: "Unknown sign-up id." });
  }
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (process.env.DATABASE_URL) {
    // eslint-disable-next-line global-require
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
    try {
      const r = await pool.query(
        "SELECT id, created_at, company, contact_name, email, phone, areas, services, source_url, status FROM installers ORDER BY created_at DESC LIMIT 100"
      );
      return res.status(200).json({ ok: true, db: true, source: "postgres", signups: r.rows });
    } catch (e) {
      return res.status(500).json({ ok: false, error: "Database error: " + ((e && e.message) || e) });
    } finally {
      await pool.end().catch(() => {});
    }
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    // eslint-disable-next-line global-require
    const { list, get } = require("@vercel/blob");
    try {
      const { blobs } = await list({ prefix: "installers/", limit: 100 });
      const signups = [];
      for (const b of blobs.slice(0, 50)) {
        try {
          const got = await get(b.url, { access: "private" });
          if (!got || got.statusCode !== 200) continue;
          const text = await new Response(got.stream).text();
          const rec = JSON.parse(text);
          signups.push({
            id: b.pathname, created_at: rec.created_at || b.uploadedAt,
            company: rec.company, contact_name: rec.contact_name, email: rec.email,
            phone: rec.phone, areas: rec.areas, services: rec.services,
            source_url: rec.source_url, status: "new",
          });
        } catch (e) { /* skip unreadable blob */ }
      }
      signups.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return res.status(200).json({ ok: true, db: false, source: "blob", signups });
    } catch (e) {
      return res.status(500).json({ ok: false, error: "Sign-up store error: " + ((e && e.message) || e) });
    }
  }
  return res.status(200).json({
    ok: true,
    db: false,
    source: "none",
    signups: [],
    note: "No sign-up store connected yet — new sign-ups are arriving by email instead.",
  });
};

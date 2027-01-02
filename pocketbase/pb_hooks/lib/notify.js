// E-mail and text messages. Which service sends them is set for the whole server under ECS Configuration (admins).
//
// To add a service: one entry in SERVICES, with the keys it needs (fields) and a function for each channel it can do
// (email, sms). The settings page and the checks below pick it up from there.
//
//   email({ creds, from: { name, address }, to: { name, address }, subject, html })
//   sms({ creds, sender, to: "15205551234", text })
// Both throw when it was not sent. With `all` set on the error, the others will fail too and are not tried.
// sms may return { left } when the service says how many texts are paid for. noSender: it does not take a sender.

const brand = require(`${__hooks}/lib/branding.js`);
const CHANNELS = ["email", "sms"];

// later: certainly not sent, and worth another try once the cause is gone (a key, credits, too many at once)
function fail(message, all, later) { const e = new Error(message); e.all = !!all; e.later = !!later; return e; }

function brevo(path, key, payload) {
  const base = $os.getenv("ECS_BREVO_URL") || "https://api.brevo.com/v3";          // another address is for tests
  let res;
  try {
    res = $http.send({ url: base + path, method: "POST", timeout: 20, body: JSON.stringify(payload), headers: { "api-key": key, "content-type": "application/json", accept: "application/json" } });
  } catch (_) { throw fail("No answer from Brevo, so it is not known whether it went out.", true); }
  if (res.statusCode >= 200 && res.statusCode < 300) return;
  const j = res.json || {};
  const why = String(j.message || j.code || `answered ${res.statusCode}`).split(key).join("(key)").slice(0, 300);
  const later = res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 429 || j.code === "not_enough_credits";
  throw fail(`Brevo: ${why}`, later, later);
}

function textbelt(m) {
  const url = $os.getenv("ECS_TEXTBELT_URL") || "https://textbelt.com/text";          // another address is for tests
  // Textbelt refuses a text with an address in it unless the key was approved for that, so it is left out
  const text = m.text.split("\n").filter((l) => !/^[^:\n]{0,40}:\s*https?:\/\/\S+$/.test(l)).join("\n").replace(/https?:\/\/\S+/g, "(link)").trim();
  let res;
  try {
    res = $http.send({ url, method: "POST", timeout: 20, headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "+" + m.to, message: text, key: m.creds.key }) });
  } catch (_) { throw fail("No answer from Textbelt, so it is not known whether it went out.", true); }
  const j = res.json || {};
  if (j.success === true) return { left: j.quotaRemaining };
  const why = String(j.error || `answered ${res.statusCode}`).split(m.creds.key).join("(key)").slice(0, 300);
  const later = j.quotaRemaining === 0 || /quota|key/i.test(why) || res.statusCode === 429;
  throw fail(`Textbelt: ${why}`, later, later);
}

const SERVICES = {
  server: {
    title: "This server's mail settings (SMTP)", fields: [],
    missing: () => ($app.settings().smtp.enabled ? "" : "Email is not configured: set up Brevo under ECS Configuration, or SMTP in the database admin (/_/, Settings, Mail settings)."),
    email: (m) => $app.newMailClient().send(new MailerMessage({ from: { address: m.from.address, name: m.from.name }, to: [{ address: m.to.address, name: m.to.name }], subject: m.subject, html: m.html })),
  },
  brevo: {
    title: "Brevo", fields: [{ name: "key", label: "API key", secret: true }],
    missing: (c) => (c.key ? "" : "The Brevo API key is not entered (ECS Configuration)."),
    email: (m) => brevo("/smtp/email", m.creds.key, { sender: { name: m.from.name, email: m.from.address }, to: [{ email: m.to.address, name: m.to.name || m.to.address }], subject: m.subject, htmlContent: m.html }),
    sms: (m) => brevo("/transactionalSMS/send", m.creds.key, { sender: m.sender, recipient: m.to, content: m.text, type: "transactional" }),
  },
  textbelt: {
    title: "Textbelt", fields: [{ name: "key", label: "API key", secret: true }], noSender: true,
    missing: (c) => (c.key ? "" : "The Textbelt API key is not entered (ECS Configuration)."),
    sms: textbelt,
  },
};

function record(app) { try { return (app || $app).findFirstRecordByFilter("notify_settings", "key = 'config'"); } catch (_) { return null; } }

/** What an admin set. Before anybody did: e-mail as it always went (SMTP), no text messages. */
function stored(app) {
  const r = record(app);
  let v = {};
  try { v = (r && JSON.parse(r.getString("value"))) || {}; } catch (_) { /* as not set */ }
  return {
    email: Object.assign({ service: "server", fromName: "", fromAddress: "" }, v.email),
    sms: Object.assign({ service: "off", sender: "" }, v.sms),
    services: v.services || {},
  };
}

function from(cfg) {
  const meta = $app.settings().meta;
  return {
    name: cfg.email.fromName || $os.getenv("ECS_MAIL_FROM_NAME") || meta.senderName || brand.who(),
    address: cfg.email.fromAddress || $os.getenv("ECS_MAIL_FROM_ADDRESS") || meta.senderAddress || "no-reply@localhost",
  };
}

/** A phone number as the services want it: country code and digits only. Without a code it is a US number. "" when it is none. */
function toNumber(phone) {
  const s = String(phone || "").split(/x|ext/i)[0].trim(), d = s.replace(/\D/g, "");
  if (/[^0-9\s()+.\-]/.test(s)) return "";
  if (s.charAt(0) === "+") return d.length >= 8 && d.length <= 15 ? d : "";
  if (d.length === 10) return "1" + d;
  return d.length === 11 && d.charAt(0) === "1" ? d : "";
}

/** { problem } when this channel cannot send, otherwise { send(to, ...) }. */
function channel(name, cfg) {
  const id = cfg[name].service, service = SERVICES[id];
  if (!service || !service[name]) return { problem: `${name === "sms" ? "Text messages are" : "Email is"} turned off (ECS Configuration).` };
  const creds = cfg.services[id] || {};
  const problem = service.missing(creds);
  if (problem) return { problem };
  if (name === "email") { const f = from(cfg); return { send: (to, subject, html) => service.email({ creds, from: f, to, subject, html }) }; }
  return { send: (to, text) => service.sms({ creds, sender: cfg.sms.sender || brand.who().replace(/[^A-Za-z0-9]/g, "").slice(0, 11) || "ECS", to, text }) };
}

/** One HTML mail each (nobody sees another's address). recipients: [{ email, name }] */
function sendEmails(recipients, subject, html) {
  const all = recipients.map((r) => r.email), c = channel("email", stored());
  if (c.problem) return { sent: 0, recipients: all, errors: [{ error: c.problem }], success: false, error: c.problem };
  let sent = 0, stop = null;
  const errors = [];
  recipients.forEach((r) => {
    if (stop) return errors.push({ email: r.email, error: stop });
    try { c.send({ address: r.email, name: r.name }, subject, html); sent++; } catch (ex) {
      const why = String(ex.message || ex);
      errors.push({ email: r.email, error: why });
      if (ex.all || (ex.value && ex.value.all)) stop = why;
    }
  });
  // nothing went out: say why, not only to whom
  return { sent, recipients: all, errors, success: errors.length === 0, ...(!sent && errors.length ? { error: errors[0].error } : {}) };
}

// ------------------------------------------------------------- routes (admins)

/** The settings as the page shows them. Keys never go out: only whether there is one, and its last 4 characters. */
function view() {
  const cfg = stored();
  return {
    email: cfg.email, sms: cfg.sms, from: from(cfg),
    services: Object.keys(SERVICES).map((id) => ({
      id, title: SERVICES[id].title, noSender: !!SERVICES[id].noSender, channels: CHANNELS.filter((c) => SERVICES[id][c]),
      fields: SERVICES[id].fields.map((f) => { const v = String((cfg.services[id] || {})[f.name] || ""); return { name: f.name, label: f.label, secret: !!f.secret, set: !!v, ...(f.secret ? { hint: v.slice(-4) } : { value: v }) }; }),
    })),
    problems: { email: channel("email", cfg).problem || "", sms: channel("sms", cfg).problem || "" },
  };
}

const line = (v, max, what) => {
  const s = String(v === undefined || v === null ? "" : v).trim();
  if (s.length > max || /[\x00-\x1f<>]/.test(s)) throw new BadRequestError(`${what} is too long, or has < or > in it.`);
  return s;
};

/** POST { email?, sms?, services?: { id: { field: value } } }. What is left out stays; an empty key removes it. */
function save(e) {
  const b = e.requestInfo().body || {};
  $app.runInTransaction((tx) => {
    const cfg = stored(tx);
    CHANNELS.forEach((c) => {
      if (!b[c]) return;
      if (b[c].service !== undefined) {
        const id = String(b[c].service);
        if (id !== "off" && !(Object.prototype.hasOwnProperty.call(SERVICES, id) && SERVICES[id][c])) throw new BadRequestError("There is no such service for this.");
        cfg[c].service = id;
      }
    });
    if (b.email) {
      if (b.email.fromName !== undefined) cfg.email.fromName = line(b.email.fromName, 80, "The sender name");
      if (b.email.fromAddress !== undefined) {
        const a = line(b.email.fromAddress, 200, "The sender address");
        if (a && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) throw new BadRequestError("The sender address is not an e-mail address.");
        cfg.email.fromAddress = a;
      }
    }
    if (b.sms && b.sms.sender !== undefined) {
      let s = line(b.sms.sender, 20, "The sender of text messages");
      if (/^\+?[0-9\s().\-]+$/.test(s)) s = s.replace(/\D/g, "");
      if (s && !(/^[0-9]{3,15}$/.test(s) || /^[A-Za-z0-9 ]{1,11}$/.test(s))) throw new BadRequestError("The sender of text messages is a number of up to 15 digits, or a name of up to 11 letters and digits.");
      cfg.sms.sender = s;
    }
    Object.keys(b.services || {}).forEach((id) => {
      if (!Object.prototype.hasOwnProperty.call(SERVICES, id)) throw new BadRequestError("There is no such service.");
      SERVICES[id].fields.forEach((f) => {
        if (b.services[id][f.name] === undefined) return;
        const v = line(b.services[id][f.name], 500, f.label);
        if (f.secret && /\s/.test(v)) throw new BadRequestError(`The ${f.label} must not contain spaces.`);
        cfg.services[id] = Object.assign({}, cfg.services[id], { [f.name]: v });
      });
    });
    const r = record(tx) || new Record(tx.findCollectionByNameOrId("notify_settings"));
    r.set("key", "config");
    r.set("value", JSON.stringify(cfg));
    tx.save(r);
  });
  return e.json(200, view());
}

/** POST { channel: "email" | "sms", to }: one test message with the saved settings. */
function test(e) {
  const b = e.requestInfo().body || {}, name = String(b.channel || ""), to = String(b.to || "").trim();
  if (CHANNELS.indexOf(name) < 0) throw new BadRequestError("Email or text?");
  const c = channel(name, stored());
  if (c.problem) throw new BadRequestError(c.problem);
  const who = brand.who();
  let info;
  try {
    if (name === "email") {
      if (!/^[^@\s<>]+@[^@\s<>]+$/.test(to)) throw fail("Enter an e-mail address.");
      c.send({ address: to, name: "" }, `${who}: test message`, `<p>This is a test message from the Event Communications System of ${brand.esc(who)}.</p>`);
    } else {
      const number = toNumber(to);
      if (!number) throw fail("Enter a phone number, such as 520 555 0100.");
      info = c.send(number, `${who}: test message from ECS.`);
    }
  } catch (ex) { throw new BadRequestError(String((ex.value && ex.value.message) || ex.message || ex)); }
  return e.json(200, Object.assign({ ok: true }, info));
}

module.exports = { SERVICES, sendEmails, toNumber, stored, channel, view, save, test };

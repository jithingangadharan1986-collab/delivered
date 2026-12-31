// Talks to the shared database (Neon) for Delivered and every partner: accounts, and
// saving and reading bookings. No secret is needed here. What a person may read or change
// is decided by the rules in the database: see database/schema.sql.
//
// Signing in goes through this website's own address, /account-api/, which Netlify passes on
// to Neon. The sign-in cookie then belongs to this website, so browsers that block other
// websites' cookies still keep people signed in.
//
// When the database is not set up or does not answer, the websites keep working and keep
// bookings in the browser.
import { COMPANY, DATABASE } from "./database-config.js";

const NOT_ANSWERING = "Our booking system isn't answering. Try again in a minute.";

export class DatabaseError extends Error {
  /** `code` is "offline", or the code the database gave. */
  constructor(message, code, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export class Database {
  static ready = Boolean(DATABASE);
  static company = COMPANY;
  static SESSION = `${COMPANY}-session`;
  static memory = null;
  /** Passes last a few minutes and are kept only while the page is open. */
  static passes = { member: null, visitor: null };
  static asking = {};

  // --- Who is signed in -------------------------------------------------------------------
  /** {userId, email} or null. It only says who to greet: the cookie is what signs them in. */
  static get session() {
    try {
      return JSON.parse(localStorage.getItem(Database.SESSION)) ?? null;
    } catch {
      return Database.memory;
    }
  }
  static set session(value) {
    Database.memory = value;
    Database.passes.member = null;
    try {
      if (value) {
        localStorage.setItem(Database.SESSION, JSON.stringify(value));
      } else {
        localStorage.removeItem(Database.SESSION);
      }
    } catch {
      // Without storage, the page remembers who is signed in until it closes.
    }
  }

  static async createAccount(name, email, password) {
    await Database.account("sign-up/email", { name, email, password });
    return Database.arrive();
  }
  static async signIn(email, password) {
    await Database.account("sign-in/email", { email, password });
    return Database.arrive();
  }
  /** Ask who the cookie belongs to, so an account counts as signed in only when it really is. */
  static async arrive() {
    const user = await Database.askForPass();
    if (!user) {
      throw new DatabaseError("Your browser didn't keep you signed in. Allow cookies for this website, then sign in.", "cookies");
    }
    const { pass } = user;
    Database.session = { userId: user.id, email: user.email };
    Database.passes.member = pass;
    return Database.session;
  }
  static async signOut() {
    Database.session = null;
    await Database.account("sign-out", {}).catch(() => {}); // Signed out on this page either way.
  }

  // --- Passes the database accepts ----------------------------------------------------------
  /** Reads the account's pass from the cookie. Returns {id, email, pass}, or null when signed out. */
  static async askForPass() {
    const { answer, headers } = await Database.send("/account-api/get-session", {});
    if (!answer?.user) {
      return null;
    }
    const token = headers.get("set-auth-jwt") || (await Database.send("/account-api/token", {})).answer?.token;
    return { id: answer.user.id, email: answer.user.email, pass: Database.dated(token) };
  }
  static dated(token) {
    const part = String(token).split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/");
    return { token, until: JSON.parse(atob(part)).exp * 1000 };
  }
  /** One pass for the signed-in person, or for a visitor. Requests made together share it. */
  static async pass(visitor = false) {
    const kind = visitor || !Database.session ? "visitor" : "member";
    const kept = Database.passes[kind];
    if (kept && kept.until > Date.now() + 60000) {
      return kept.token;
    }
    Database.asking[kind] ??= (kind === "visitor" ? Database.visitorPass() : Database.memberPass()).finally(() => { delete Database.asking[kind]; });
    return Database.asking[kind];
  }
  static async visitorPass() {
    const { answer } = await Database.send("/account-api/token/anonymous", {});
    Database.passes.visitor = Database.dated(answer.token);
    return answer.token;
  }
  static async memberPass() {
    const { userId } = Database.session;
    const user = await Database.askForPass();
    if (user?.id !== userId) {
      Database.session = null;
      throw new DatabaseError("You've been signed out. Sign in again.", "signed_out");
    }
    Database.passes.member = user.pass;
    return user.pass.token;
  }

  // --- Rows -------------------------------------------------------------------------------
  static async rows(table, query = "select=*", options = {}) {
    return Database.table(`${table}?${query}`, options);
  }
  /** Add rows. `repeat` accepts rows that are already there. `visitor` adds them without an account. */
  static async add(table, rows, { repeat = false, visitor = false } = {}) {
    await Database.table(table, { method: "POST", body: rows, visitor, prefer: `return=minimal${repeat ? ",resolution=ignore-duplicates" : ""}` });
  }
  static async change(table, query, values) {
    await Database.table(`${table}?${query}`, { method: "PATCH", body: values, prefer: "return=minimal" });
  }
  static async remove(table, query) {
    await Database.table(`${table}?${query}`, { method: "DELETE", prefer: "return=minimal" });
  }
  static async table(path, { visitor = false, prefer = "", ...options }) {
    const ask = async () => {
      const headers = { Authorization: `Bearer ${await Database.pass(visitor)}`, ...(prefer ? { Prefer: prefer } : {}) };
      return (await Database.send(`${DATABASE?.rows}/${path}`, { ...options, headers })).answer;
    };
    try {
      return await ask();
    } catch (error) {
      if (error.status !== 401) {
        throw error;
      }
      // The pass ran out early, as when this device's clock is wrong. Get another, once.
      Database.passes = { member: null, visitor: null };
      return ask();
    }
  }
  static async account(path, body) {
    return (await Database.send(`/account-api/${path}`, { method: "POST", body })).answer;
  }

  // --- One request --------------------------------------------------------------------------
  static async send(address, { method = "GET", body, headers = {}, wait = 8000 }) {
    if (!Database.ready) {
      throw new DatabaseError("Accounts are not set up on this website.", "offline");
    }
    let response;
    let answer;
    try {
      response = await fetch(address, {
        method, signal: AbortSignal.timeout(wait), cache: "no-store",
        headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      answer = text ? JSON.parse(text) : null;
    } catch {
      throw new DatabaseError(NOT_ANSWERING, "offline");
    }
    if (response.status >= 500) {
      throw new DatabaseError(NOT_ANSWERING, "offline");
    }
    if (!response.ok) {
      throw Database.explain(answer, response.status);
    }
    return { answer, headers: response.headers };
  }

  /** The errors a person can act on, in plain words. */
  static explain(answer, status) {
    const code = String(answer?.code || status);
    const taken = "That email already has an account. Sign in instead.";
    const words = {
      INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
      USER_ALREADY_EXISTS: taken,
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: taken,
      INVALID_EMAIL: "Enter a full email address, such as name@example.com.",
      PASSWORD_TOO_SHORT: "Choose a longer password, with at least 8 characters.",
      429: "Too many tries. Wait a minute, then try again.",
    };
    return new DatabaseError(words[status === 429 ? 429 : code] || (code === "P0001" ? answer.message : "That didn't work. Try again."), code, status);
  }
}

/** Check an email and a password before sending them. Returns what is wrong, or "". */
export function accountProblem(email, password, creating) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Enter a full email address, such as name@example.com.";
  }
  if (!password) {
    return "Enter your password.";
  }
  return creating && password.length < 8 ? "Choose a longer password, with at least 8 characters." : "";
}

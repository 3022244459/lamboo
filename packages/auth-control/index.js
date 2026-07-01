const crypto = require("crypto");

const DEFAULT_CODE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 5;

function safeString(value = "", fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function maskEmail(email = "") {
  const text = String(email || "").trim();
  if (!text || !text.includes("@")) return "";
  const [name, domain] = text.split("@");
  const visible = name.length <= 2 ? `${name[0] || ""}*` : `${name.slice(0, 2)}***${name.slice(-1)}`;
  return `${visible}@${domain}`;
}

function randomCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function secretFromEnv(env = process.env) {
  return env.APP_AUTH_SECRET || env.DEEPSEEK_API_KEY || env.GEMINI_API_KEY || "lamboo-local-auth-secret";
}

function hashCode(email, code, env = process.env) {
  return crypto
    .createHmac("sha256", secretFromEnv(env))
    .update(`${String(email || "").toLowerCase()}|${String(code || "").trim()}`)
    .digest("hex");
}

function issueSessionToken(env = process.env) {
  const token = crypto.randomBytes(32).toString("base64url");
  return {
    token,
    hash: crypto.createHmac("sha256", secretFromEnv(env)).update(token).digest("hex"),
  };
}

function getChallenges(data = {}) {
  data.accountControl = data.accountControl || {};
  data.accountControl.authChallenges = Array.isArray(data.accountControl.authChallenges)
    ? data.accountControl.authChallenges
    : [];
  return data.accountControl.authChallenges;
}

function pruneChallenges(challenges, nowMs = Date.now()) {
  return challenges
    .filter((challenge) => challenge.status === "pending" && Date.parse(challenge.expiresAt || 0) > nowMs)
    .slice(0, 20);
}

function createEmailAuthChallenge(data = {}, payload = {}, options = {}) {
  const env = options.env || process.env;
  const email = safeString(payload.email, "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const error = new Error("Valid email is required");
    error.statusCode = 400;
    error.code = "INVALID_EMAIL";
    throw error;
  }
  const code = payload.code || randomCode();
  const issuedAt = new Date();
  const ttlMs = Math.max(60_000, Number(options.ttlMs || env.APP_AUTH_CODE_TTL_MS || DEFAULT_CODE_TTL_MS));
  const challenge = {
    id: `auth_${crypto.randomUUID().slice(0, 12)}`,
    email,
    emailMasked: maskEmail(email),
    codeHash: hashCode(email, code, env),
    status: "pending",
    attempts: 0,
    maxAttempts: Math.max(1, Number(options.maxAttempts || env.APP_AUTH_MAX_ATTEMPTS || DEFAULT_MAX_ATTEMPTS)),
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + ttlMs).toISOString(),
  };
  const current = pruneChallenges(getChallenges(data), issuedAt.getTime());
  data.accountControl.authChallenges = [challenge, ...current];
  return {
    challenge,
    code,
    publicChallenge: publicAuthChallenge(challenge),
  };
}

function publicAuthChallenge(challenge = {}) {
  return {
    id: challenge.id || "",
    emailMasked: challenge.emailMasked || maskEmail(challenge.email),
    status: challenge.status || "pending",
    expiresAt: challenge.expiresAt || "",
    attempts: Number(challenge.attempts || 0),
    maxAttempts: Number(challenge.maxAttempts || DEFAULT_MAX_ATTEMPTS),
  };
}

function verifyEmailAuthChallenge(data = {}, payload = {}, options = {}) {
  const env = options.env || process.env;
  const challenges = getChallenges(data);
  const challenge = challenges.find((item) => item.id === payload.challengeId);
  if (!challenge || challenge.status !== "pending") {
    const error = new Error("Login challenge not found or expired");
    error.statusCode = 404;
    error.code = "AUTH_CHALLENGE_NOT_FOUND";
    throw error;
  }
  if (Date.parse(challenge.expiresAt || 0) <= Date.now()) {
    challenge.status = "expired";
    const error = new Error("Login code expired");
    error.statusCode = 410;
    error.code = "AUTH_CODE_EXPIRED";
    throw error;
  }
  challenge.attempts = Number(challenge.attempts || 0) + 1;
  if (challenge.attempts > Number(challenge.maxAttempts || DEFAULT_MAX_ATTEMPTS)) {
    challenge.status = "locked";
    const error = new Error("Too many login code attempts");
    error.statusCode = 429;
    error.code = "AUTH_CODE_LOCKED";
    throw error;
  }
  const expected = challenge.codeHash;
  const actual = hashCode(challenge.email, payload.code, env);
  if (expected !== actual) {
    const error = new Error("Invalid login code");
    error.statusCode = 401;
    error.code = "INVALID_AUTH_CODE";
    throw error;
  }
  const session = issueSessionToken(env);
  challenge.status = "verified";
  challenge.verifiedAt = new Date().toISOString();
  return {
    email: challenge.email,
    sessionToken: session.token,
    sessionHash: session.hash,
    challenge: publicAuthChallenge(challenge),
  };
}

module.exports = {
  createEmailAuthChallenge,
  hashCode,
  issueSessionToken,
  maskEmail,
  publicAuthChallenge,
  verifyEmailAuthChallenge,
};

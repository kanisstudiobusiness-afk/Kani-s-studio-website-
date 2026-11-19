const crypto = require("crypto");

const parseDuration = (value) => {
    const input = String(value || "1d").trim().toLowerCase();
    const match = /^(\d+)\s*(s|m|h|d)?$/.exec(input);

    if (!match) return 86400000;

    const amount = Number(match[1]);
    const unit = match[2] || "d";
    const multipliers = {
        s: 1000,
        m: 60000,
        h: 3600000,
        d: 86400000,
    };

    return amount * multipliers[unit];
};

const sameSite = (process.env.AUTH_COOKIE_SAME_SITE || "lax").toLowerCase();

if (!["strict", "lax", "none"].includes(sameSite)) {
    throw new Error("AUTH_COOKIE_SAME_SITE must be strict, lax, or none.");
}

const secure =
    process.env.NODE_ENV === "production" ||
    process.env.AUTH_COOKIE_SECURE === "true" ||
    sameSite === "none";

const baseCookieOptions = {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
    ...(process.env.AUTH_COOKIE_DOMAIN
        ? { domain: process.env.AUTH_COOKIE_DOMAIN }
        : {}),
};

const csrfCookieOptions = {
    ...baseCookieOptions,
    httpOnly: false,
};

const cookieNames = {
    admin: { auth: "adminToken", csrf: "adminCsrfToken" },
    customer: { auth: "customerToken", csrf: "customerCsrfToken" },
};

const createCsrfToken = () => crypto.randomBytes(32).toString("hex");

const setAuthCookies = (res, token, role) => {
    const names = cookieNames[role];
    if (!names) throw new Error("Invalid authentication role.");

    const csrfToken = createCsrfToken();
    const maxAge = parseDuration(process.env.JWT_EXPIRES_IN || "1d");

    res.cookie(names.auth, token, { ...baseCookieOptions, maxAge });
    res.cookie(names.csrf, csrfToken, { ...csrfCookieOptions, maxAge });
};

const clearAuthCookies = (res, role) => {
    const names = cookieNames[role];
    if (!names) return;

    res.clearCookie(names.auth, baseCookieOptions);
    res.clearCookie(names.csrf, csrfCookieOptions);
};

const verifyCsrf = (req, role) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return true;

    const names = cookieNames[role];
    const cookieToken = req.cookies?.[names.csrf];
    const headerToken = req.get("X-CSRF-Token");

    if (
        typeof cookieToken !== "string" ||
        typeof headerToken !== "string" ||
        cookieToken.length !== headerToken.length
    ) return false;

    return crypto.timingSafeEqual(
        Buffer.from(cookieToken),
        Buffer.from(headerToken)
    );
};

module.exports = {
    cookieNames,
    setAuthCookies,
    clearAuthCookies,
    verifyCsrf,
};


const rateLimit = require("express-rate-limit");

// Requires app.set("trust proxy", 1) in server.js so each visitor is
// counted by their own IP instead of the Render/Vercel proxy IP.

const createLimiter = (
    windowMs,
    limit,
    message,
    { skipSuccessfulRequests = false } = {}
) =>
    rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,

        // When true, only FAILED attempts (status >= 400) count toward the
        // limit. A correct login or a successful check never uses up quota,
        // but brute-force guessing is still blocked.
        skipSuccessfulRequests,

        message: {
            success: false,
            message,
        },
    });

module.exports = {
    adminLoginLimiter: createLimiter(
        15 * 60 * 1000,
        10,
        "Too many admin login attempts. Try again in 15 minutes.",
        { skipSuccessfulRequests: true }
    ),

    customerLoginLimiter: createLimiter(
        15 * 60 * 1000,
        10,
        "Too many login attempts. Try again in 15 minutes.",
        { skipSuccessfulRequests: true }
    ),

    registrationLimiter: createLimiter(
        60 * 60 * 1000,
        5,
        "Too many registration attempts. Try again later."
    ),

    passwordResetLimiter: createLimiter(
        15 * 60 * 1000,
        5,
        "Too many password reset attempts. Try again later."
    ),

    verificationLimiter: createLimiter(
        15 * 60 * 1000,
        10,
        "Too many verification attempts. Try again later.",
        { skipSuccessfulRequests: true }
    ),
};
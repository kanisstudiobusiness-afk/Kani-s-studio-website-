const rateLimit = require("express-rate-limit");

const createLimiter = (windowMs, limit, message) =>
    rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: {
            success: false,
            message,
        },
    });

module.exports = {
    adminLoginLimiter: createLimiter(
        15 * 60 * 1000,
        10,
        "Too many admin login attempts. Try again in 15 minutes."
    ),

    customerLoginLimiter: createLimiter(
        15 * 60 * 1000,
        10,
        "Too many login attempts. Try again in 15 minutes."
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
        "Too many verification attempts. Try again later."
    ),
};


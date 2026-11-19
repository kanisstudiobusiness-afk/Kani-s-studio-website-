const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const { cookieNames, verifyCsrf } = require("../utils/authCookies");

const unauthorized = (res, message) =>
    res.status(401).json({ success: false, message });

const protect = async (req, res, next) => {
    try {
        const token = req.cookies?.[cookieNames.admin.auth];

        if (!token) {
            return unauthorized(res, "Authentication required. Please log in.");
        }

        let decoded;

        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET, {
                algorithms: ["HS256"],
            });
        } catch (error) {
            return unauthorized(
                res,
                error.name === "TokenExpiredError"
                    ? "Session expired. Please log in again."
                    : "Invalid authentication session."
            );
        }

        if (
            !decoded.id ||
            !mongoose.Types.ObjectId.isValid(decoded.id) ||
            !Number.isInteger(decoded.sv)
        ) {
            return unauthorized(res, "Invalid authentication session.");
        }

        const user = await User.findById(decoded.id);

        if (
            !user ||
            !["admin", "admin"].includes(user.role) ||
            decoded.role !== user.role ||
            user.accountStatus !== "active"
        ) {
            return unauthorized(res, "Admin account not found or inactive.");
        }

        if (decoded.sv !== user.sessionVersion) {
            return unauthorized(
                res,
                "Your session is no longer valid. Please log in again."
            );
        }

        if (!verifyCsrf(req, "admin")) {
            return res.status(403).json({
                success: false,
                message: "CSRF validation failed. Refresh your session and try again.",
            });
        }

        req.user = user;
        return next();
    } catch (error) {
        return next(error);
    }
};

const authorize = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({
            success: false,
            message: "You do not have permission to access this resource.",
        });
    }

    return next();
};

module.exports = { protect, authorize };


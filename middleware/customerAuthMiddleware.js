const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const { cookieNames, verifyCsrf } = require("../utils/authCookies");

const protectCustomer = async (req, res, next) => {
    try {
        const token = req.cookies?.[cookieNames.customer.auth];

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please log in.",
            });
        }

        let decoded;

        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET, {
                algorithms: ["HS256"],
            });
        } catch (error) {
            return res.status(401).json({
                success: false,
                message: error.name === "TokenExpiredError"
                    ? "Session expired. Please log in again."
                    : "Invalid authentication session.",
            });
        }

        if (
            !decoded.id ||
            decoded.role !== "customer" ||
            !mongoose.Types.ObjectId.isValid(decoded.id) ||
            !Number.isInteger(decoded.sv)
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid customer authentication session.",
            });
        }

        const customer = await User.findById(decoded.id);

        if (!customer || customer.role !== "customer") {
            return res.status(401).json({
                success: false,
                message: "Customer account not found.",
            });
        }

        if (customer.accountStatus !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your account is suspended.",
            });
        }

        if (!customer.isEmailVerified) {
            return res.status(403).json({
                success: false,
                message: "Please verify your email first.",
            });
        }

        if (decoded.sv !== customer.sessionVersion) {
            return res.status(401).json({
                success: false,
                message: "Your session is no longer valid. Please log in again.",
            });
        }

        if (!verifyCsrf(req, "customer")) {
            return res.status(403).json({
                success: false,
                message: "CSRF validation failed. Refresh your session and try again.",
            });
        }

        req.customer = customer;
        return next();
    } catch (error) {
        return next(error);
    }
};

module.exports = { protectCustomer };


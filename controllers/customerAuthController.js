const crypto = require("crypto");
const User = require("../models/User");
const generateCustomerToken = require("../utils/generateCustomerToken");

const {
    sendVerificationEmail,
    sendPasswordResetEmail,
} = require("../config/mail");

const {
    setAuthCookies,
    clearAuthCookies,
} = require("../utils/authCookies");

const createToken = () => crypto.randomBytes(32).toString("hex");

const hashToken = (token) =>
    crypto.createHash("sha256").update(token).digest("hex");

// Frontend origin used in email links (must match your Vite app, e.g. http://localhost:5173)
const getFrontendUrl = () =>
    (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");

// CUSTOMER REGISTRATION
const registerCustomer = async (req, res) => {
    try {
        const { name, email, password, phone } = req.body || {};

        if (
            typeof name !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string" ||
            !name.trim() ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Name, email and password are required.",
            });
        }

        if (name.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: "Name cannot exceed 100 characters.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        if (
            normalizedEmail.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid email address.",
            });
        }

        if (password.length < 8 || password.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Password must contain 8 to 128 characters.",
            });
        }

        if (
            phone !== undefined &&
            phone !== null &&
            (typeof phone !== "string" || phone.length > 30)
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid phone number.",
            });
        }

        const existingUser = await User.findOne({ email: normalizedEmail });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists.",
            });
        }

        const verificationToken = createToken();

        const customer = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password,
            phone: phone ? phone.trim() : null,
            role: "customer",
            isEmailVerified: false,
            emailVerificationTokenHash: hashToken(verificationToken),
            emailVerificationExpires: new Date(Date.now() + 86400000),
        });

        // Link opens the storefront account page, which calls the verify-email API
        const verificationUrl =
            getFrontendUrl() + "/account?mode=verify" +
            "&token=" + encodeURIComponent(verificationToken) +
            "&email=" + encodeURIComponent(normalizedEmail);

        try {
            await sendVerificationEmail(
                normalizedEmail,
                verificationUrl,
                customer.name
            );
        } catch (mailError) {
            // Keep the account and verification token so email delivery
            // can be retried through a future resend-verification endpoint.
            console.error("Verification email failed:", mailError.message);

            return res.status(503).json({
                success: false,
                message: "Account created, but verification email could not be sent. Please contact support to resend it.",
                accountCreated: true,
            });
        }

        return res.status(201).json({
            success: true,
            message: "Registration successful. Please verify your email.",
            customer: {
                id: customer._id,
                name: customer.name,
                email: customer.email,
                isEmailVerified: customer.isEmailVerified,
            },
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists.",
            });
        }

        console.error("Customer registration error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Customer registration failed.",
        });
    }
};

// VERIFY CUSTOMER EMAIL
const verifyCustomerEmail = async (req, res) => {
    try {
        const { token, email } = req.query;

        if (
            typeof token !== "string" ||
            typeof email !== "string" ||
            !token ||
            !email
        ) {
            return res.status(400).json({
                success: false,
                message: "Verification token and email are required.",
            });
        }

        const customer = await User.findOne({
            email: email.trim().toLowerCase(),
            role: "customer",
            emailVerificationTokenHash: hashToken(token),
            emailVerificationExpires: { $gt: new Date() },
        }).select("+emailVerificationTokenHash +emailVerificationExpires");

        if (!customer) {
            return res.status(400).json({
                success: false,
                message: "Verification link is invalid or expired.",
            });
        }

        customer.isEmailVerified = true;
        customer.emailVerificationTokenHash = undefined;
        customer.emailVerificationExpires = undefined;

        await customer.save();

        return res.status(200).json({
            success: true,
            message: "Email verified successfully. You can now log in.",
        });
    } catch (error) {
        console.error("Email verification error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Email verification failed.",
        });
    }
};

// CUSTOMER LOGIN
const loginCustomer = async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (
            typeof email !== "string" ||
            typeof password !== "string" ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required.",
            });
        }

        const customer = await User.findOne({
            email: email.trim().toLowerCase(),
            role: "customer",
        }).select("+password");

        if (!customer || !(await customer.comparePassword(password))) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password.",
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
                message: "Please verify your email before logging in.",
                emailVerified: false,
            });
        }

        customer.lastLogin = new Date();
        await customer.save();

        const token = generateCustomerToken(customer);
        setAuthCookies(res, token, "customer");

        return res.status(200).json({
            success: true,
            message: "Customer login successful.",
            customer: {
                id: customer._id,
                name: customer.name,
                email: customer.email,
                phone: customer.phone,
                role: customer.role,
                isEmailVerified: customer.isEmailVerified,
            },
        });
    } catch (error) {
        console.error("Customer login error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Customer login failed.",
        });
    }
};

// CUSTOMER LOGOUT
const logoutCustomer = async (req, res) => {
    clearAuthCookies(res, "customer");

    return res.status(200).json({
        success: true,
        message: "Customer logged out successfully.",
    });
};

// FORGOT CUSTOMER PASSWORD
const forgotCustomerPassword = async (req, res) => {
    try {
        const { email } = req.body || {};

        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: "Please provide your registered email.",
            });
        }

        const customer = await User.findOne({
            email: email.trim().toLowerCase(),
            role: "customer",
            accountStatus: "active",
        });

        const message =
            "If an eligible account exists, a password reset email will be sent.";

        if (!customer) {
            return res.status(200).json({ success: true, message });
        }

        const resetToken = createToken();

        customer.passwordResetTokenHash = hashToken(resetToken);
        customer.passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);

        await customer.save();

        // Link opens the storefront account page in reset mode
        const resetUrl =
            getFrontendUrl() + "/account?mode=reset" +
            "&token=" + encodeURIComponent(resetToken) +
            "&email=" + encodeURIComponent(customer.email);

        try {
            await sendPasswordResetEmail(
                customer.email,
                resetUrl,
                customer.name
            );
        } catch (mailError) {
            customer.passwordResetTokenHash = undefined;
            customer.passwordResetExpires = undefined;
            await customer.save();

            console.error("Password reset email failed:", mailError.message);

            return res.status(503).json({
                success: false,
                message: "Unable to send reset email. Please try again.",
            });
        }

        return res.status(200).json({ success: true, message });
    } catch (error) {
        console.error("Forgot password error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to process password reset request.",
        });
    }
};

// RESET CUSTOMER PASSWORD
const resetCustomerPassword = async (req, res) => {
    try {
        const { email, token, newPassword } = req.body || {};

        if (
            typeof email !== "string" ||
            typeof token !== "string" ||
            typeof newPassword !== "string" ||
            !email ||
            !token ||
            newPassword.length < 8 ||
            newPassword.length > 128
        ) {
            return res.status(400).json({
                success: false,
                message: "Provide valid reset details and a password of 8 to 128 characters.",
            });
        }

        const customer = await User.findOne({
            email: email.trim().toLowerCase(),
            role: "customer",
            passwordResetTokenHash: hashToken(token),
            passwordResetExpires: { $gt: new Date() },
        }).select("+passwordResetTokenHash +passwordResetExpires");

        if (!customer) {
            return res.status(400).json({
                success: false,
                message: "Password reset link is invalid or expired.",
            });
        }

        customer.password = newPassword;
        customer.sessionVersion = (customer.sessionVersion || 0) + 1;
        customer.passwordResetTokenHash = undefined;
        customer.passwordResetExpires = undefined;

        await customer.save();
        clearAuthCookies(res, "customer");

        return res.status(200).json({
            success: true,
            message: "Password reset successful. Please log in again.",
        });
    } catch (error) {
        console.error("Password reset error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Password reset failed.",
        });
    }
};

// CUSTOMER PROFILE
const getCustomerProfile = async (req, res) => {
    const customer = req.customer;

    return res.status(200).json({
        success: true,
        customer: {
            id: customer._id,
            name: customer.name,
            email: customer.email,
            phone: customer.phone,
            role: customer.role,
            isEmailVerified: customer.isEmailVerified,
            lastLogin: customer.lastLogin,
            createdAt: customer.createdAt,
        },
    });
};

module.exports = {
    registerCustomer,
    verifyCustomerEmail,
    loginCustomer,
    logoutCustomer,
    forgotCustomerPassword,
    resetCustomerPassword,
    getCustomerProfile,
};
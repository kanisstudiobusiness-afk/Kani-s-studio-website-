
const User = require("../models/User");
const generateToken = require("../utils/generateToken");
const {
    setAuthCookies,
    clearAuthCookies,
} = require("../utils/authCookies");

// ADMIN LOGIN
const loginAdmin = async (req, res) => {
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

        const admin = await User.findOne({
            email: email.trim().toLowerCase(),
            role: { $in: ["admin", "admin"] },
        }).select("+password");

        if (!admin || !(await admin.comparePassword(password))) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password.",
            });
        }

        if (admin.accountStatus !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your account is suspended.",
            });
        }

        admin.lastLogin = new Date();
        await admin.save();

        const token = generateToken(admin);
        setAuthCookies(res, token, "admin");

        return res.status(200).json({
            success: true,
            message: "Admin login successful.",
            admin: {
                id: admin._id,
                name: admin.name,
                email: admin.email,
                role: admin.role,
            },
        });
    } catch (error) {
        console.error("Admin login error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to login.",
        });
    }
};

// ADMIN LOGOUT
const logoutAdmin = async (req, res) => {
    clearAuthCookies(res, "admin");

    return res.status(200).json({
        success: true,
        message: "Admin logged out successfully.",
    });
};

// ADMIN PROFILE
const getAdminProfile = async (req, res) => {
    const admin = req.user;

    return res.status(200).json({
        success: true,
        message: "Admin profile fetched successfully.",
        admin: {
            id: admin._id,
            name: admin.name,
            email: admin.email,
            phone: admin.phone,
            role: admin.role,
            isEmailVerified: admin.isEmailVerified,
            lastLogin: admin.lastLogin,
            createdAt: admin.createdAt,
        },
    });
};

// CHANGE ADMIN PASSWORD
const changeAdminPassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};

        if (
            typeof currentPassword !== "string" ||
            typeof newPassword !== "string" ||
            !currentPassword ||
            !newPassword
        ) {
            return res.status(400).json({
                success: false,
                message: "Current and new passwords are required.",
            });
        }

        if (newPassword.length < 12 || newPassword.length > 128) {
            return res.status(400).json({
                success: false,
                message: "New password must contain 12?128 characters.",
            });
        }

        const admin = await User.findById(req.user._id).select("+password");

        if (!admin) {
            return res.status(404).json({
                success: false,
                message: "Admin account not found.",
            });
        }

        if (!(await admin.comparePassword(currentPassword))) {
            return res.status(401).json({
                success: false,
                message: "Current password is incorrect.",
            });
        }

        if (await admin.comparePassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message: "New password must be different.",
            });
        }

        admin.password = newPassword;
        admin.sessionVersion = (admin.sessionVersion || 0) + 1;

        await admin.save();
        clearAuthCookies(res, "admin");

        return res.status(200).json({
            success: true,
            message: "Password changed. Please log in again.",
        });
    } catch (error) {
        console.error("Admin password change error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to change password.",
        });
    }
};

module.exports = {
    loginAdmin,
    logoutAdmin,
    getAdminProfile,
    changeAdminPassword,
};


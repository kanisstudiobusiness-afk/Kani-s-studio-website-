const User = require("../models/User");
const generateCustomerToken = require("../utils/generateCustomerToken");

const {
    setAuthCookies,
    clearAuthCookies,
} = require("../utils/authCookies");

// 3-30 characters: lowercase letters, numbers, dots and underscores.
const USERNAME_PATTERN = /^[a-z0-9_.]{3,30}$/;

// CUSTOMER REGISTRATION (username + password only)
const registerCustomer = async (req, res) => {
    try {
        const { username, password } = req.body || {};

        if (
            typeof username !== "string" ||
            typeof password !== "string" ||
            !username.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Username and password are required.",
            });
        }

        const displayName = username.trim();
        const normalizedUsername = displayName.toLowerCase();

        if (!USERNAME_PATTERN.test(normalizedUsername)) {
            return res.status(400).json({
                success: false,
                message:
                    "Username must be 3 to 30 characters and use only letters, numbers, dots or underscores.",
            });
        }

        if (password.length < 8 || password.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Password must contain 8 to 128 characters.",
            });
        }

        const existingUser = await User.exists({ username: normalizedUsername });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "That username is already taken.",
            });
        }

        const customer = await User.create({
            name: displayName,
            username: normalizedUsername,
            password,
            role: "customer",
        });

        return res.status(201).json({
            success: true,
            message: "Registration successful. You can now log in.",
            customer: {
                id: customer._id,
                name: customer.name,
                username: customer.username,
            },
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "That username is already taken.",
            });
        }

        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: "Please check your username and password.",
            });
        }

        console.error("Customer registration error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Customer registration failed.",
        });
    }
};

// CUSTOMER LOGIN
const loginCustomer = async (req, res) => {
    try {
        const { username, password } = req.body || {};

        if (
            typeof username !== "string" ||
            typeof password !== "string" ||
            !username.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Username and password are required.",
            });
        }

        const customer = await User.findOne({
            username: username.trim().toLowerCase(),
            role: "customer",
        }).select("+password");

        if (!customer || !(await customer.comparePassword(password))) {
            return res.status(401).json({
                success: false,
                message: "Invalid username or password.",
            });
        }

        if (customer.accountStatus !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your account is suspended.",
            });
        }

        // updateOne instead of save(): no re-validation, no password re-hash.
        await User.updateOne(
            { _id: customer._id },
            { $set: { lastLogin: new Date() } }
        );

        const token = generateCustomerToken(customer);
        setAuthCookies(res, token, "customer");

        return res.status(200).json({
            success: true,
            message: "Customer login successful.",
            customer: {
                id: customer._id,
                name: customer.name,
                username: customer.username,
                phone: customer.phone,
                role: customer.role,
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

// CUSTOMER PROFILE
const getCustomerProfile = async (req, res) => {
    const customer = req.customer;

    return res.status(200).json({
        success: true,
        customer: {
            id: customer._id,
            name: customer.name,
            username: customer.username,
            phone: customer.phone,
            role: customer.role,
            lastLogin: customer.lastLogin,
            createdAt: customer.createdAt,
        },
    });
};

module.exports = {
    registerCustomer,
    loginCustomer,
    logoutCustomer,
    getCustomerProfile,
};

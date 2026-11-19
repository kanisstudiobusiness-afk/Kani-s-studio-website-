const jwt = require("jsonwebtoken");

const generateCustomerToken = (customer) => {
    if (!process.env.JWT_SECRET) {
        throw new Error("JWT_SECRET is not configured.");
    }

    return jwt.sign(
        {
            id: customer._id.toString(),
            role: "customer",
            sv: customer.sessionVersion || 0,
        },
        process.env.JWT_SECRET,
        {
            algorithm: "HS256",
            expiresIn: process.env.JWT_EXPIRES_IN || "1d",
        }
    );
};

module.exports = generateCustomerToken;


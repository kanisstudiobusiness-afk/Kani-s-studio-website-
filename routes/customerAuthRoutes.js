const express = require("express");

const {
    registerCustomer,
    verifyCustomerEmail,
    loginCustomer,
    logoutCustomer,
    forgotCustomerPassword,
    resetCustomerPassword,
    getCustomerProfile,
} = require("../controllers/customerAuthController");

const { protectCustomer } = require("../middleware/customerAuthMiddleware");

const {
    customerLoginLimiter,
    registrationLimiter,
    passwordResetLimiter,
    verificationLimiter,
} = require("../middleware/authRateLimit");

const router = express.Router();

router.post("/register", registrationLimiter, registerCustomer);

router.get("/verify-email", verificationLimiter, verifyCustomerEmail);

router.post("/login", customerLoginLimiter, loginCustomer);

// CHANGED: no protectCustomer here. Logout must always clear the cookies, even when
// the session already expired or the CSRF cookie is missing (otherwise it returns
// 401/403 and the user stays "logged in" in the browser).
router.post("/logout", logoutCustomer);

router.post("/forgot-password", passwordResetLimiter, forgotCustomerPassword);

router.post("/reset-password", passwordResetLimiter, resetCustomerPassword);

router.get("/profile", protectCustomer, getCustomerProfile);

module.exports = router;
const express = require("express");

const {
    registerCustomer,
    loginCustomer,
    logoutCustomer,
    getCustomerProfile,
} = require("../controllers/customerAuthController");

const { protectCustomer } = require("../middleware/customerAuthMiddleware");

const {
    customerLoginLimiter,
    registrationLimiter,
} = require("../middleware/authRateLimit");

const router = express.Router();

router.post("/register", registrationLimiter, registerCustomer);

router.post("/login", customerLoginLimiter, loginCustomer);

// No protectCustomer here. Logout must always clear the cookies, even when
// the session already expired or the CSRF cookie is missing.
router.post("/logout", logoutCustomer);

router.get("/profile", protectCustomer, getCustomerProfile);

module.exports = router;

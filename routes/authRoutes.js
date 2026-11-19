
const express = require("express");

const {
    loginAdmin,
    logoutAdmin,
    getAdminProfile,
    changeAdminPassword,
} = require("../controllers/authController");

const { protect, authorize } = require("../middleware/authMiddleware");

const {
    adminLoginLimiter,
} = require("../middleware/authRateLimit");

const router = express.Router();

router.post("/admin/login", adminLoginLimiter, loginAdmin);

router.post(
    "/admin/logout",
    protect,
    authorize("admin", "admin"),
    logoutAdmin
);

router.get(
    "/admin/me",
    protect,
    authorize("admin", "admin"),
    getAdminProfile
);

router.patch(
    "/admin/change-password",
    protect,
    authorize("admin", "admin"),
    changeAdminPassword
);

module.exports = router;


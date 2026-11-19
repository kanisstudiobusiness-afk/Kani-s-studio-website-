
const express = require("express");

const {
    checkout,
    getMyOrders,
    getMyOrderById,
    cancelMyOrder,
    getAllOrders,
    getOrderById,
    updateOrderStatus,
    markCodPaymentCollected,
    deleteOrder,
} = require("../controllers/orderController");

const { protect, authorize } = require("../middleware/authMiddleware");
const { protectCustomer } = require("../middleware/customerAuthMiddleware");

const router = express.Router();

// Customer routes
router.post("/checkout", protectCustomer, checkout);
router.get("/my-orders", protectCustomer, getMyOrders);
router.get("/my-orders/:orderId", protectCustomer, getMyOrderById);
router.patch("/my-orders/:orderId/cancel", protectCustomer, cancelMyOrder);

// Admin routes
router.use("/admin", protect, authorize("admin", "admin"));

router.get("/admin", getAllOrders);
router.get("/admin/:orderId", getOrderById);
router.patch("/admin/:orderId/status", updateOrderStatus);
router.patch("/admin/:orderId/payment/collect-cod", markCodPaymentCollected);
router.delete("/admin/:orderId", deleteOrder);

module.exports = router;

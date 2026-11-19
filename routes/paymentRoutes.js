const express = require("express");

const {
    createPaymentOrder,
    verifyPayment,
} = require("../controllers/paymentController");

const { protectCustomer } = require("../middleware/customerAuthMiddleware");

const router = express.Router();

router.use(protectCustomer);

router.post("/create-order", createPaymentOrder);
router.post("/verify", verifyPayment);

module.exports = router;


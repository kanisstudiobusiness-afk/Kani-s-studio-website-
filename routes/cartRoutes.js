
const express = require("express");

const {
    getCart,
    addToCart,
    updateCartItem,
    removeCartItem,
    clearCart,
} = require("../controllers/cartController");

const {
    protectCustomer,
} = require("../middleware/customerAuthMiddleware");

const router = express.Router();

// All cart routes require an authenticated, verified customer.
router.use(protectCustomer);

router.get("/", getCart);

router.post("/items", addToCart);

router.patch(
    "/items/:productId/:variantId",
    updateCartItem
);

router.delete(
    "/items/:productId/:variantId",
    removeCartItem
);

router.delete("/", clearCart);

module.exports = router;


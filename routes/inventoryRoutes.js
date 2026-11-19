
const express = require("express");

const {
    getInventory,
    getLowStock,
    adjustStock,
    getInventoryHistory,
} = require("../controllers/inventoryController");

const {
    protect,
    authorize,
} = require("../middleware/authMiddleware");

const router = express.Router();

// ADMIN ACCESS ONLY
router.use(protect, authorize("admin"));

// INVENTORY OVERVIEW
router.get("/", getInventory);

// LOW STOCK REPORT
router.get("/low-stock", getLowStock);

// INVENTORY HISTORY
router.get("/:productId/history", getInventoryHistory);

// ADD OR REMOVE STOCK
router.patch(
    "/:productId/variants/:variantId/adjust",
    adjustStock
);

module.exports = router;


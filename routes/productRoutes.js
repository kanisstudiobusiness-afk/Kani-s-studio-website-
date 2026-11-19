const express = require("express");

const {
    createProduct,
    getProducts,
    getPublicProducts,
    getPublicProductBySlug,
    getProductById,
    updateProduct,
    updateVariantStock,
    addVariant,
    archiveProduct,
    deleteProduct,
} = require("../controllers/productController");

const { addProductImages } = require("../controllers/productImageController");
const uploadProductImages = require("../middleware/productImageUpload");

const {
    protect,
    authorize,
} = require("../middleware/authMiddleware");

const router = express.Router();

// PUBLIC STOREFRONT ROUTES
router.get("/store", getPublicProducts);
router.get("/store/:slug", getPublicProductBySlug);

// ADMIN ROUTES
router.use(protect, authorize("admin"));

// PRODUCT IMAGES
router.post(
    "/:id/images",
    uploadProductImages.array("images", 5),
    addProductImages
);

// CREATE PRODUCT
router.post("/", createProduct);

// GET ALL PRODUCTS
router.get("/", getProducts);

// GET SINGLE PRODUCT
router.get("/:id", getProductById);

// UPDATE PRODUCT
router.patch("/:id", updateProduct);

// ADD PRODUCT VARIANT
router.post("/:id/variants", addVariant);

// UPDATE VARIANT STOCK
router.patch(
    "/:id/variants/:variantId/stock",
    updateVariantStock
);

// ARCHIVE PRODUCT (SOFT DELETE)
router.patch("/:id/archive", archiveProduct);

// PERMANENTLY DELETE PRODUCT
router.delete("/:id", deleteProduct);

module.exports = router;
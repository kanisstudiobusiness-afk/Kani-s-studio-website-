
const express = require("express");

const {
    createCollection,
    getCollections,
    getPublicCollections,
    getCollectionById,
    updateCollection,
    deactivateCollection,
    deleteCollection,
} = require("../controllers/collectionController");

const {
    protect,
    authorize,
} = require("../middleware/authMiddleware");

const router = express.Router();


// PUBLIC STOREFRONT
router.get("/store", getPublicCollections);


// PROTECTED ADMIN ROUTES
router.use(protect, authorize("admin"));


// CREATE COLLECTION
router.post("/", createCollection);


// GET ALL COLLECTIONS
router.get("/", getCollections);


// GET COLLECTION BY ID
router.get("/:id", getCollectionById);


// UPDATE COLLECTION
router.patch("/:id", updateCollection);


// HIDE COLLECTION (SOFT ACTION)
router.patch("/:id/deactivate", deactivateCollection);


// PERMANENTLY DELETE COLLECTION
router.delete("/:id", deleteCollection);


module.exports = router;

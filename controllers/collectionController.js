
const Collection = require("../models/Collection");

const createSlug = (value) => {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
};


// CREATE COLLECTION
const createCollection = async (req, res) => {
    try {
        const {
            name,
            slug,
            description,
            coverImage,
            displayOrder,
            seo,
        } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Collection name is required",
            });
        }

        const collection = await Collection.create({
            name: name.trim(),
            slug: createSlug(slug || name),
            description,
            coverImage,
            displayOrder,
            seo,
        });

        return res.status(201).json({
            success: true,
            message: "Collection created successfully",
            collection,
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A collection with this slug already exists",
            });
        }

        console.error("Create collection:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to create collection",
        });
    }
};


// GET ALL COLLECTIONS (ADMIN)
const getCollections = async (req, res) => {
    try {
        const collections = await Collection.find()
            .sort({ displayOrder: 1, createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: collections.length,
            collections,
        });

    } catch (error) {
        console.error("Get collections:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch collections",
        });
    }
};


// GET ACTIVE COLLECTIONS (PUBLIC STOREFRONT)
const getPublicCollections = async (req, res) => {
    try {
        const collections = await Collection.find({
            status: "active",
        }).sort({ displayOrder: 1, createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: collections.length,
            collections,
        });

    } catch (error) {
        console.error("Get public collections:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch collections",
        });
    }
};


// GET COLLECTION BY ID
const getCollectionById = async (req, res) => {
    try {
        const collection = await Collection.findById(req.params.id);

        if (!collection) {
            return res.status(404).json({
                success: false,
                message: "Collection not found",
            });
        }

        return res.status(200).json({
            success: true,
            collection,
        });

    } catch (error) {
        return res.status(400).json({
            success: false,
            message: "Invalid collection ID",
        });
    }
};


// UPDATE COLLECTION
const updateCollection = async (req, res) => {
    try {
        const collection = await Collection.findById(req.params.id);

        if (!collection) {
            return res.status(404).json({
                success: false,
                message: "Collection not found",
            });
        }

        const allowedFields = [
            "name",
            "slug",
            "description",
            "coverImage",
            "displayOrder",
            "seo",
            "status",
        ];

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                collection[field] = req.body[field];
            }
        }

        if (
            req.body.name !== undefined &&
            !req.body.name.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Collection name cannot be empty",
            });
        }

        if (req.body.slug !== undefined) {
            collection.slug = createSlug(req.body.slug);
        } else if (req.body.name !== undefined) {
            collection.slug = createSlug(req.body.name);
        }

        await collection.save();

        return res.status(200).json({
            success: true,
            message: "Collection updated successfully",
            collection,
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "This collection slug already exists",
            });
        }

        console.error("Update collection:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to update collection",
        });
    }
};


// DEACTIVATE COLLECTION (HIDE FROM STOREFRONT)
const deactivateCollection = async (req, res) => {
    try {
        const collection = await Collection.findById(req.params.id);

        if (!collection) {
            return res.status(404).json({
                success: false,
                message: "Collection not found",
            });
        }

        collection.status = "inactive";
        await collection.save();

        return res.status(200).json({
            success: true,
            message: "Collection deactivated successfully",
            collection,
        });

    } catch (error) {
        console.error("Deactivate collection:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to deactivate collection",
        });
    }
};


// PERMANENTLY DELETE COLLECTION FROM MONGODB
const deleteCollection = async (req, res) => {
    try {
        const collection = await Collection.findByIdAndDelete(
            req.params.id
        );

        if (!collection) {
            return res.status(404).json({
                success: false,
                message: "Collection not found",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Collection deleted permanently",
        });

    } catch (error) {
        console.error("Delete collection:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to delete collection",
        });
    }
};


module.exports = {
    createCollection,
    getCollections,
    getPublicCollections,
    getCollectionById,
    updateCollection,
    deactivateCollection,
    deleteCollection,
};

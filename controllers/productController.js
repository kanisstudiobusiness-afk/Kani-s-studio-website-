const mongoose = require("mongoose");
const Product = require("../models/Product");
const Collection = require("../models/Collection");

const createSlug = (value) => {
    return value
        .toString()
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
};

const escapeRegex = (value) => {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const buildVariants = (variants, productSku) => {
    if (!Array.isArray(variants) || variants.length === 0) {
        throw new Error("Add at least one product variant.");
    }

    const usedSkus = new Set();

    return variants.map((variant, index) => {
        if (
            !variant ||
            typeof variant.size !== "string" ||
            typeof variant.color !== "string"
        ) {
            throw new Error("Every variant needs a size and color.");
        }

        const size = variant.size.trim();
        const color = variant.color.trim();

        if (!size || !color) {
            throw new Error("Variant size and color cannot be empty.");
        }

        const sku = (
            variant.sku ||
            `${productSku}-${createSlug(size)}-${createSlug(color)}-${index + 1}`
        ).trim().toUpperCase();

        if (usedSkus.has(sku)) {
            throw new Error(`Duplicate variant SKU: ${sku}`);
        }

        usedSkus.add(sku);

        const stock = Number(variant.stock ?? 0);

        if (!Number.isInteger(stock) || stock < 0) {
            throw new Error("Variant stock must be a non-negative whole number.");
        }

        return {
            sku,
            size,
            color,
            colorCode: variant.colorCode || "",
            stock,
        };
    });
};

const validateImages = (images) => {
    if (images === undefined) return undefined;

    if (!Array.isArray(images)) {
        throw new Error("Images must be provided as an array.");
    }

    return images.map((image, index) => {
        if (!image || typeof image.url !== "string" || !image.url.trim()) {
            throw new Error(`Image ${index + 1} must have a URL.`);
        }

        return {
            url: image.url.trim(),
            publicId: image.publicId || "",
            altText: image.altText || "",
            isPrimary: Boolean(image.isPrimary),
            sortOrder: Number(image.sortOrder ?? index),
        };
    });
};

const getPagination = (query) => {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(
        50,
        Math.max(1, parseInt(query.limit, 10) || 12)
    );

    return {
        page,
        limit,
        skip: (page - 1) * limit,
    };
};

// CREATE PRODUCT
const createProduct = async (req, res) => {
    try {
        const {
            name,
            slug,
            sku,
            shortDescription,
            description,
            collection,
            price,
            compareAtPrice,
            images,
            variants,
            featured,
            tags,
            material,
            fabric,
            status,
            seo,
        } = req.body;

        if (
            typeof name !== "string" ||
            !name.trim() ||
            typeof sku !== "string" ||
            !sku.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Product name and SKU are required.",
            });
        }

        if (!isValidId(collection)) {
            return res.status(400).json({
                success: false,
                message: "A valid collection ID is required.",
            });
        }

        const collectionExists = await Collection.findById(collection);

        if (!collectionExists) {
            return res.status(404).json({
                success: false,
                message: "Selected collection was not found.",
            });
        }

        const sellingPrice = Number(price);

        if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid selling price.",
            });
        }

        const originalPrice =
            compareAtPrice === undefined ||
                compareAtPrice === null ||
                compareAtPrice === ""
                ? null
                : Number(compareAtPrice);

        if (
            originalPrice !== null &&
            (!Number.isFinite(originalPrice) ||
                originalPrice < sellingPrice)
        ) {
            return res.status(400).json({
                success: false,
                message: "Original price must be greater than or equal to selling price.",
            });
        }

        const productSku = sku.trim().toUpperCase();
        const productSlug = createSlug(slug || name);

        if (!productSlug) {
            return res.status(400).json({
                success: false,
                message: "A valid product slug could not be generated.",
            });
        }

        const normalizedVariants = buildVariants(variants, productSku);
        const normalizedImages = validateImages(images);

        const product = await Product.create({
            name: name.trim(),
            slug: productSlug,
            sku: productSku,
            shortDescription,
            description,
            collection,
            price: sellingPrice,
            compareAtPrice: originalPrice,
            images: normalizedImages || [],
            variants: normalizedVariants,
            featured: Boolean(featured),
            tags: Array.isArray(tags) ? tags : [],
            material,
            fabric,
            status: status || "draft",
            seo,
        });

        await product.populate("collection", "name slug");

        return res.status(201).json({
            success: true,
            message: "Product created successfully.",
            product,
        });
    } catch (error) {
        if (error.code === 11000) {
            const field = Object.keys(error.keyPattern || {})[0];

            return res.status(409).json({
                success: false,
                message: `A product with this ${field || "SKU or slug"} already exists.`,
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message,
        });
    }
};

// ADMIN: GET ALL PRODUCTS
const getProducts = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};

        if (req.query.status) {
            if (!["draft", "active", "archived"].includes(req.query.status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product status filter.",
                });
            }

            filter.status = req.query.status;
        }

        if (req.query.collection) {
            if (!isValidId(req.query.collection)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid collection ID.",
                });
            }

            filter.collection = req.query.collection;
        }

        if (req.query.featured !== undefined) {
            filter.featured = req.query.featured === "true";
        }

        if (req.query.search) {
            const search = escapeRegex(req.query.search.trim());

            filter.$or = [
                { name: { $regex: search, $options: "i" } },
                { sku: { $regex: search, $options: "i" } },
                { slug: { $regex: search, $options: "i" } },
            ];
        }

        const [products, total] = await Promise.all([
            Product.find(filter)
                .populate("collection", "name slug status")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),

            Product.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            products,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve products.",
        });
    }
};

// PUBLIC STOREFRONT: GET ACTIVE PRODUCTS
const getPublicProducts = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);

        const activeCollections = await Collection.find({
            status: "active",
        }).select("_id");

        const filter = {
            status: "active",
            collection: {
                $in: activeCollections.map((item) => item._id),
            },
        };

        if (req.query.collection) {
            const selectedCollection = await Collection.findOne({
                slug: req.query.collection.trim().toLowerCase(),
                status: "active",
            }).select("_id");

            if (!selectedCollection) {
                return res.status(200).json({
                    success: true,
                    total: 0,
                    page,
                    limit,
                    totalPages: 0,
                    products: [],
                });
            }

            filter.collection = selectedCollection._id;
        }

        if (req.query.featured === "true") {
            filter.featured = true;
        }

        if (req.query.search) {
            const search = escapeRegex(req.query.search.trim());

            filter.$or = [
                { name: { $regex: search, $options: "i" } },
                { shortDescription: { $regex: search, $options: "i" } },
                { tags: { $regex: search, $options: "i" } },
            ];
        }

        const sortOptions = {
            newest: { createdAt: -1 },
            price_low: { price: 1 },
            price_high: { price: -1 },
            name: { name: 1 },
        };

        const sort = sortOptions[req.query.sort] || sortOptions.newest;

        const [products, total] = await Promise.all([
            Product.find(filter)
                .populate("collection", "name slug")
                .sort(sort)
                .skip(skip)
                .limit(limit),

            Product.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            products,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve storefront products.",
        });
    }
};

// PUBLIC STOREFRONT: GET PRODUCT BY SLUG
const getPublicProductBySlug = async (req, res) => {
    try {
        const product = await Product.findOne({
            slug: req.params.slug.toLowerCase(),
            status: "active",
        }).populate({
            path: "collection",
            match: { status: "active" },
            select: "name slug",
        });

        if (!product || !product.collection) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        return res.status(200).json({
            success: true,
            product,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve product.",
        });
    }
};

// ADMIN: GET PRODUCT BY ID
const getProductById = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID.",
            });
        }

        const product = await Product.findById(req.params.id)
            .populate("collection", "name slug status");

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        return res.status(200).json({
            success: true,
            product,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve product.",
        });
    }
};

// UPDATE PRODUCT
const updateProduct = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID.",
            });
        }

        const product = await Product.findById(req.params.id);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        const allowedFields = [
            "name",
            "shortDescription",
            "description",
            "price",
            "compareAtPrice",
            "featured",
            "tags",
            "material",
            "fabric",
            "status",
            "seo",
        ];

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                product[field] = req.body[field];
            }
        }

        if (req.body.slug !== undefined) {
            if (typeof req.body.slug !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Slug must be a string.",
                });
            }

            const newSlug = createSlug(req.body.slug);

            if (!newSlug) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid product slug.",
                });
            }

            product.slug = newSlug;
        }

        if (req.body.sku !== undefined) {
            if (
                typeof req.body.sku !== "string" ||
                !req.body.sku.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid product SKU.",
                });
            }

            product.sku = req.body.sku.trim().toUpperCase();
        }

        if (req.body.collection !== undefined) {
            if (!isValidId(req.body.collection)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid collection ID.",
                });
            }

            const collectionExists = await Collection.findById(
                req.body.collection
            );

            if (!collectionExists) {
                return res.status(404).json({
                    success: false,
                    message: "Selected collection was not found.",
                });
            }

            product.collection = req.body.collection;
        }

        if (req.body.images !== undefined) {
            product.images = validateImages(req.body.images);
        }

        if (req.body.variants !== undefined) {
            product.variants = buildVariants(
                req.body.variants,
                req.body.sku || product.sku
            );
        }

        await product.save();
        await product.populate("collection", "name slug status");

        return res.status(200).json({
            success: true,
            message: "Product updated successfully.",
            product,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A product with this SKU or slug already exists.",
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message,
        });
    }
};

// UPDATE STOCK FOR A SPECIFIC VARIANT
const updateVariantStock = async (req, res) => {
    try {
        const { id, variantId } = req.params;
        const stock = Number(req.body.stock);

        if (!isValidId(id) || !isValidId(variantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product or variant ID.",
            });
        }

        if (!Number.isInteger(stock) || stock < 0) {
            return res.status(400).json({
                success: false,
                message: "Stock must be a non-negative whole number.",
            });
        }

        const product = await Product.findById(id);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        const variant = product.variants.id(variantId);

        if (!variant) {
            return res.status(404).json({
                success: false,
                message: "Product variant not found.",
            });
        }

        variant.stock = stock;

        await product.save();

        return res.status(200).json({
            success: true,
            message: "Variant stock updated successfully.",
            variant,
            totalStock: product.totalStock,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message,
        });
    }
};

// ADD A NEW VARIANT (SIZE) TO AN EXISTING PRODUCT
const addVariant = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID.",
            });
        }

        const product = await Product.findById(id);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        const size = String(req.body.size || "").trim();
        const color = String(req.body.color || "").trim();

        if (!size || !color) {
            return res.status(400).json({
                success: false,
                message: "Variant size and color are required.",
            });
        }

        const stock = Number(req.body.stock ?? 0);

        if (!Number.isInteger(stock) || stock < 0) {
            return res.status(400).json({
                success: false,
                message: "Variant stock must be a non-negative whole number.",
            });
        }

        const exists = product.variants.some(
            (v) =>
                v.size.toLowerCase() === size.toLowerCase() &&
                v.color.toLowerCase() === color.toLowerCase()
        );

        if (exists) {
            return res.status(409).json({
                success: false,
                message: `${size} / ${color} already exists. Change its stock in Inventory.`,
            });
        }

        const base = `${product.sku}-${createSlug(size)}-${createSlug(color)}`.toUpperCase();
        const usedSkus = new Set(product.variants.map((v) => v.sku));

        let sku = base;
        let n = 2;

        while (usedSkus.has(sku)) {
            sku = `${base}-${n++}`;
        }

        product.variants.push({
            sku,
            size,
            color,
            colorCode: req.body.colorCode || "",
            stock,
        });

        await product.save();
        await product.populate("collection", "name slug status");

        return res.status(201).json({
            success: true,
            message: "Size added successfully.",
            product,
        });
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message,
        });
    }
};

// SOFT DELETE: ARCHIVE PRODUCT
const archiveProduct = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID.",
            });
        }

        const product = await Product.findById(req.params.id);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        product.status = "archived";
        await product.save();

        return res.status(200).json({
            success: true,
            message: "Product archived successfully.",
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Unable to archive product.",
        });
    }
};

// PERMANENTLY DELETE PRODUCT
const deleteProduct = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID.",
            });
        }

        const product = await Product.findByIdAndDelete(req.params.id);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Product deleted permanently.",
        });
    } catch (error) {
        console.error("Delete product:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to delete product.",
        });
    }
};

module.exports = {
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
};
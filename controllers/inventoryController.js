
const mongoose = require("mongoose");

const Product = require("../models/Product");
const InventoryLog = require("../models/InventoryLog");

// ========================================
// GET INVENTORY OVERVIEW
// ========================================

const getInventory = async (req, res) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(
            100,
            Math.max(1, Number(req.query.limit) || 20)
        );

        const skip = (page - 1) * limit;

        const filter = {
            status: { $ne: "archived" },
        };

        const [products, totalProducts] = await Promise.all([
            Product.find(filter)
                .populate("collection", "name")
                .sort({ updatedAt: -1 })
                .skip(skip)
                .limit(limit),

            Product.countDocuments(filter),
        ]);

        const inventory = products.map((product) => {
            const productData = product.toObject();

            return {
                ...productData,
                totalStock: product.totalStock,
                variants: product.variants.map((variant) => ({
                    _id: variant._id,
                    sku: variant.sku,
                    size: variant.size,
                    color: variant.color,
                    colorCode: variant.colorCode,
                    stock: variant.stock,
                    stockStatus:
                        variant.stock === 0
                            ? "out_of_stock"
                            : variant.stock <= 5
                                ? "low_stock"
                                : "in_stock",
                })),
            };
        });

        return res.status(200).json({
            success: true,
            message: "Inventory retrieved successfully",
            pagination: {
                page,
                limit,
                totalProducts,
                totalPages: Math.ceil(totalProducts / limit),
            },
            data: inventory,
        });
    } catch (error) {
        console.error("Get inventory error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve inventory",
        });
    }
};

// ========================================
// GET LOW STOCK VARIANTS
// ========================================

const getLowStock = async (req, res) => {
    try {
        const threshold = Number(req.query.threshold ?? 5);

        if (
            !Number.isInteger(threshold) ||
            threshold < 0 ||
            threshold > 100000
        ) {
            return res.status(400).json({
                success: false,
                message: "Threshold must be a valid non-negative whole number",
            });
        }

        const products = await Product.find({
            status: { $ne: "archived" },
            "variants.stock": { $lte: threshold },
        }).select("name sku variants status");

        const lowStockItems = [];

        for (const product of products) {
            for (const variant of product.variants) {
                if (variant.stock <= threshold) {
                    lowStockItems.push({
                        productId: product._id,
                        productName: product.name,
                        productSku: product.sku,
                        variantId: variant._id,
                        variantSku: variant.sku,
                        size: variant.size,
                        color: variant.color,
                        stock: variant.stock,
                        stockStatus:
                            variant.stock === 0
                                ? "out_of_stock"
                                : "low_stock",
                    });
                }
            }
        }

        return res.status(200).json({
            success: true,
            message: "Low stock report retrieved successfully",
            threshold,
            totalItems: lowStockItems.length,
            data: lowStockItems,
        });
    } catch (error) {
        console.error("Low stock error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve low stock report",
        });
    }
};

// ========================================
// ADJUST INVENTORY STOCK
// ========================================

const adjustStock = async (req, res) => {
    const { productId, variantId } = req.params;
    const { operation, quantity, reason } = req.body;

    if (
        !mongoose.isValidObjectId(productId) ||
        !mongoose.isValidObjectId(variantId)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid product or variant ID",
        });
    }

    if (!["add", "remove"].includes(operation)) {
        return res.status(400).json({
            success: false,
            message: "Operation must be add or remove",
        });
    }

    if (
        !Number.isInteger(quantity) ||
        quantity <= 0 ||
        quantity > 100000
    ) {
        return res.status(400).json({
            success: false,
            message: "Quantity must be a positive whole number",
        });
    }

    if (
        typeof reason !== "string" ||
        !reason.trim() ||
        reason.trim().length > 300
    ) {
        return res.status(400).json({
            success: false,
            message: "Please provide a reason (maximum 300 characters)",
        });
    }

    if (!req.user || !req.user._id) {
        return res.status(401).json({
            success: false,
            message: "Authenticated admin not found",
        });
    }

    const session = await mongoose.startSession();

    try {
        let responseData;

        await session.withTransaction(async () => {
            const product = await Product.findById(productId).session(session);

            if (!product) {
                const error = new Error("Product not found");
                error.status = 404;
                throw error;
            }

            if (product.status === "archived") {
                const error = new Error(
                    "Cannot adjust stock for an archived product"
                );
                error.status = 400;
                throw error;
            }

            const variant = product.variants.id(variantId);

            if (!variant) {
                const error = new Error("Product variant not found");
                error.status = 404;
                throw error;
            }

            const previousStock = variant.stock;

            if (operation === "remove" && previousStock < quantity) {
                const error = new Error(
                    `Insufficient stock. Available quantity: ${previousStock}`
                );
                error.status = 400;
                throw error;
            }

            const stockChange =
                operation === "add" ? quantity : -quantity;

            const updatedProduct = await Product.findOneAndUpdate(
                {
                    _id: productId,
                    variants: {
                        $elemMatch: {
                            _id: variantId,
                            ...(operation === "remove"
                                ? { stock: { $gte: quantity } }
                                : {}),
                        },
                    },
                },
                {
                    $inc: {
                        "variants.$.stock": stockChange,
                    },
                },
                {
                    new: true,
                    runValidators: true,
                    session,
                }
            );

            if (!updatedProduct) {
                const error = new Error(
                    "Stock could not be updated. Please refresh and try again."
                );
                error.status = 409;
                throw error;
            }

            const updatedVariant = updatedProduct.variants.id(variantId);

            const newStock = updatedVariant.stock;

            await InventoryLog.create(
                [
                    {
                        product: updatedProduct._id,
                        variant: updatedVariant._id,
                        productName: updatedProduct.name,
                        variantSku: updatedVariant.sku,
                        size: updatedVariant.size,
                        color: updatedVariant.color,
                        operation,
                        quantity,
                        previousStock,
                        newStock,
                        reason: reason.trim(),
                        adjustedBy: req.user._id,
                    },
                ],
                { session }
            );

            responseData = {
                productId: updatedProduct._id,
                productName: updatedProduct.name,
                variantId: updatedVariant._id,
                variantSku: updatedVariant.sku,
                size: updatedVariant.size,
                color: updatedVariant.color,
                operation,
                quantity,
                previousStock,
                newStock,
                totalStock: updatedProduct.totalStock,
            };
        });

        return res.status(200).json({
            success: true,
            message: "Inventory stock updated successfully",
            data: responseData,
        });
    } catch (error) {
        console.error("Adjust stock error:", error);

        return res.status(error.status || 500).json({
            success: false,
            message:
                error.status
                    ? error.message
                    : "Unable to update inventory stock",
        });
    } finally {
        await session.endSession();
    }
};

// ========================================
// GET INVENTORY HISTORY
// ========================================

const getInventoryHistory = async (req, res) => {
    try {
        const { productId } = req.params;

        if (!mongoose.isValidObjectId(productId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID",
            });
        }

        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(
            100,
            Math.max(1, Number(req.query.limit) || 20)
        );

        const skip = (page - 1) * limit;

        const [history, totalRecords] = await Promise.all([
            InventoryLog.find({ product: productId })
                .populate("adjustedBy", "name email")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),

            InventoryLog.countDocuments({ product: productId }),
        ]);

        return res.status(200).json({
            success: true,
            message: "Inventory history retrieved successfully",
            pagination: {
                page,
                limit,
                totalRecords,
                totalPages: Math.ceil(totalRecords / limit),
            },
            data: history,
        });
    } catch (error) {
        console.error("Inventory history error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve inventory history",
        });
    }
};

module.exports = {
    getInventory,
    getLowStock,
    adjustStock,
    getInventoryHistory,
};


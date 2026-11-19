
const mongoose = require("mongoose");
const Cart = require("../models/Cart");
const Product = require("../models/Product");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const getProductVariant = (product, variantId) => {
    return product.variants.find(
        (variant) => String(variant._id) === String(variantId)
    );
};

const buildCartResponse = async (cart) => {
    if (!cart) {
        return {
            items: [],
            totalItems: 0,
            subtotal: 0,
        };
    }

    const productIds = [
        ...new Set(cart.items.map((item) => String(item.product))),
    ];

    const products = await Product.find({
        _id: { $in: productIds },
    }).lean();

    const productMap = new Map(
        products.map((product) => [String(product._id), product])
    );

    let subtotal = 0;
    let totalItems = 0;

    const items = cart.items.map((item) => {
        const product = productMap.get(String(item.product));

        const variant = product
            ? product.variants.find(
                (v) => String(v._id) === String(item.variant)
            )
            : null;

        const isAvailable = Boolean(
            product &&
            product.status === "active" &&
            variant &&
            variant.stock >= item.quantity
        );

        const unitPrice = product ? product.price : 0;
        const lineTotal = unitPrice * item.quantity;

        if (isAvailable) {
            subtotal += lineTotal;
        }

        totalItems += item.quantity;

        return {
            itemId: item._id,
            productId: item.product,
            variantId: item.variant,
            name: product?.name || "Unavailable product",
            slug: product?.slug || null,
            sku: variant?.sku || null,
            size: variant?.size || null,
            color: variant?.color || null,
            image: product?.images?.find((img) => img.isPrimary)?.url
                || product?.images?.[0]?.url
                || null,
            quantity: item.quantity,
            unitPrice,
            lineTotal,
            availableStock: variant?.stock ?? 0,
            isAvailable,
        };
    });

    return {
        items,
        totalItems,
        subtotal,
        currency: "INR",
        hasUnavailableItems: items.some((item) => !item.isAvailable),
    };
};

// GET CUSTOMER CART
const getCart = async (req, res) => {
    try {
        const cart = await Cart.findOne({
            customer: req.customer._id,
        });

        const response = await buildCartResponse(cart);

        return res.status(200).json({
            success: true,
            cart: response,
        });
    } catch (error) {
        console.error("Get cart error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve cart",
        });
    }
};

// ADD ITEM TO CART
const addToCart = async (req, res) => {
    try {
        const { productId, variantId, quantity = 1 } = req.body;

        if (!isValidId(productId) || !isValidId(variantId)) {
            return res.status(400).json({
                success: false,
                message: "Valid product and variant IDs are required",
            });
        }

        if (
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Quantity must be a whole number between 1 and 100",
            });
        }

        const product = await Product.findOne({
            _id: productId,
            status: "active",
        });

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product is unavailable",
            });
        }

        const variant = getProductVariant(product, variantId);

        if (!variant) {
            return res.status(404).json({
                success: false,
                message: "Product variant not found",
            });
        }

        if (variant.stock < 1) {
            return res.status(400).json({
                success: false,
                message: "This variant is out of stock",
            });
        }

        let cart = await Cart.findOne({
            customer: req.customer._id,
        });

        if (!cart) {
            cart = new Cart({
                customer: req.customer._id,
                items: [],
            });
        }

        const existingItem = cart.items.find(
            (item) =>
                String(item.product) === String(productId) &&
                String(item.variant) === String(variantId)
        );

        const newQuantity = existingItem
            ? existingItem.quantity + quantity
            : quantity;

        if (newQuantity > variant.stock) {
            return res.status(400).json({
                success: false,
                message: `Only ${variant.stock} units are available`,
                availableStock: variant.stock,
            });
        }

        if (existingItem) {
            existingItem.quantity = newQuantity;
        } else {
            cart.items.push({
                product: productId,
                variant: variantId,
                quantity,
            });
        }

        await cart.save();

        const response = await buildCartResponse(cart);

        return res.status(200).json({
            success: true,
            message: "Item added to cart successfully",
            cart: response,
        });
    } catch (error) {
        console.error("Add to cart error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to add item to cart",
        });
    }
};

// UPDATE CART ITEM QUANTITY
const updateCartItem = async (req, res) => {
    try {
        const { productId, variantId } = req.params;
        const { quantity } = req.body;

        if (!isValidId(productId) || !isValidId(variantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product or variant ID",
            });
        }

        if (
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Quantity must be a whole number between 1 and 100",
            });
        }

        const cart = await Cart.findOne({
            customer: req.customer._id,
        });

        if (!cart) {
            return res.status(404).json({
                success: false,
                message: "Cart not found",
            });
        }

        const item = cart.items.find(
            (entry) =>
                String(entry.product) === String(productId) &&
                String(entry.variant) === String(variantId)
        );

        if (!item) {
            return res.status(404).json({
                success: false,
                message: "Cart item not found",
            });
        }

        const product = await Product.findOne({
            _id: productId,
            status: "active",
        });

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product is unavailable",
            });
        }

        const variant = getProductVariant(product, variantId);

        if (!variant || quantity > variant.stock) {
            return res.status(400).json({
                success: false,
                message: `Requested quantity is unavailable. Available stock: ${variant?.stock ?? 0}`,
            });
        }

        item.quantity = quantity;

        await cart.save();

        const response = await buildCartResponse(cart);

        return res.status(200).json({
            success: true,
            message: "Cart quantity updated successfully",
            cart: response,
        });
    } catch (error) {
        console.error("Update cart error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to update cart",
        });
    }
};

// REMOVE ITEM FROM CART
const removeCartItem = async (req, res) => {
    try {
        const { productId, variantId } = req.params;

        if (!isValidId(productId) || !isValidId(variantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product or variant ID",
            });
        }

        const cart = await Cart.findOne({
            customer: req.customer._id,
        });

        if (!cart) {
            return res.status(404).json({
                success: false,
                message: "Cart not found",
            });
        }

        const initialLength = cart.items.length;

        cart.items = cart.items.filter(
            (item) =>
                !(
                    String(item.product) === String(productId) &&
                    String(item.variant) === String(variantId)
                )
        );

        if (cart.items.length === initialLength) {
            return res.status(404).json({
                success: false,
                message: "Cart item not found",
            });
        }

        await cart.save();

        const response = await buildCartResponse(cart);

        return res.status(200).json({
            success: true,
            message: "Item removed from cart",
            cart: response,
        });
    } catch (error) {
        console.error("Remove cart item error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to remove cart item",
        });
    }
};

// CLEAR ENTIRE CART
const clearCart = async (req, res) => {
    try {
        const cart = await Cart.findOne({
            customer: req.customer._id,
        });

        if (!cart) {
            return res.status(200).json({
                success: true,
                message: "Cart is already empty",
                cart: {
                    items: [],
                    totalItems: 0,
                    subtotal: 0,
                    currency: "INR",
                },
            });
        }

        cart.items = [];

        await cart.save();

        return res.status(200).json({
            success: true,
            message: "Cart cleared successfully",
            cart: {
                items: [],
                totalItems: 0,
                subtotal: 0,
                currency: "INR",
            },
        });
    } catch (error) {
        console.error("Clear cart error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to clear cart",
        });
    }
};

module.exports = {
    getCart,
    addToCart,
    updateCartItem,
    removeCartItem,
    clearCart,
};


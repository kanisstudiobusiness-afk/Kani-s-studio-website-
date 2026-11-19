const mongoose = require("mongoose");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const Cart = require("../models/Cart");
const Product = require("../models/Product");
const Order = require("../models/Order");
const InventoryLog = require("../models/InventoryLog");

const {
    sendSafely,
    sendOrderConfirmationEmail,
    sendOrderStatusEmail,
} = require("../config/mail");

let razorpayClient;
const getRazorpay = () => {
    if (!razorpayClient) {
        razorpayClient = new Razorpay({
            key_id: process.env.RAZORPAY_KEY_ID,
            key_secret: process.env.RAZORPAY_KEY_SECRET,
        });
    }
    return razorpayClient;
};

const createOrderNumber = () => {
    const date = new Date();
    const datePart = date.toISOString().slice(0, 10).replace(/-/g, "");
    return `KST-${datePart}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
};

const fail = (message, statusCode = 400) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
};

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// ========================================
// ADDRESS: whitelist, trim, limit length
// ========================================

const ADDRESS_FIELDS = {
    fullName: 100,
    phone: 20,
    addressLine1: 200,
    addressLine2: 200,
    landmark: 100,
    city: 80,
    state: 80,
    postalCode: 12,
    country: 60,
};

const REQUIRED_ADDRESS_FIELDS = [
    "fullName",
    "phone",
    "addressLine1",
    "city",
    "state",
    "postalCode",
];

// Returns { address } or { error }. Unknown keys are dropped (no mass assignment).
const cleanAddress = (input) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return { error: "Shipping address is required" };
    }

    const address = {};

    for (const [field, max] of Object.entries(ADDRESS_FIELDS)) {
        const value = input[field];
        if (value === undefined || value === null || value === "") continue;

        if (typeof value !== "string") return { error: `${field} is invalid` };

        const trimmed = value.trim();
        if (trimmed.length > max) return { error: `${field} is too long` };
        if (trimmed) address[field] = trimmed;
    }

    for (const field of REQUIRED_ADDRESS_FIELDS) {
        if (!address[field]) return { error: `${field} is required` };
    }

    if (!/^[0-9+\-\s()]{7,20}$/.test(address.phone)) {
        return { error: "Enter a valid phone number" };
    }

    if (!/^[a-zA-Z0-9\s-]{4,12}$/.test(address.postalCode)) {
        return { error: "Enter a valid postal code" };
    }

    return { address };
};

// ========================================
// EMAIL (runs after the transaction commits, never blocks or fails the request)
// ========================================

const trackingUrl = (order) => {
    const base = (process.env.CLIENT_URL || "").split(",")[0].trim().replace(/\/$/, "");
    return base ? `${base}/orders/${order._id}` : "";
};

const emailCustomer = (orderId, build) => {
    setImmediate(async () => {
        try {
            const order = await Order.findById(orderId)
                .populate("customer", "name email")
                .lean();

            if (!order?.customer?.email) {
                console.warn(`Email skipped for order ${orderId}: customer email not found`);
                return;
            }

            await sendSafely(() => build(order, order.customer, trackingUrl(order)));
        } catch (error) {
            console.error("Order email error:", error.message);
        }
    });
};

// ========================================
// STOCK RESTORE (shared by admin and customer cancellation)
// ========================================

const restoreStock = async (order, session, adjustedBy) => {
    const logs = [];

    for (const item of order.items) {
        const product = await Product.findById(item.product).session(session);

        if (!product) {
            fail(`Cannot restore stock: product ${item.productName} was not found`, 409);
        }

        const variant = product.variants.find(
            (entry) => String(entry._id) === String(item.variant)
        );

        if (!variant) {
            fail(`Cannot restore stock: variant for ${item.productName} was not found`, 409);
        }

        const previousStock = variant.stock;
        const newStock = previousStock + item.quantity;

        const result = await Product.updateOne(
            {
                _id: product._id,
                variants: { $elemMatch: { _id: variant._id } },
            },
            { $inc: { "variants.$.stock": item.quantity } },
            { session }
        );

        if (result.modifiedCount !== 1) {
            fail(`Unable to restore stock for ${item.productName}`, 409);
        }

        logs.push({
            product: product._id,
            variant: variant._id,
            productName: item.productName,
            variantSku: item.sku,
            size: item.size,
            color: item.color,
            operation: "add",
            quantity: item.quantity,
            previousStock,
            newStock,
            reason: `Order ${order.orderNumber}: cancellation stock restored`,
            adjustedBy,
        });
    }

    await InventoryLog.create(logs, { session, ordered: true });
    order.cancelledAt = new Date();
};

// ========================================
// REFUNDS (online-paid orders that get cancelled)
// ========================================

// Call INSIDE the cancel transaction. If the order was paid online, marks the
// refund as owed and returns true. COD / unpaid orders return false.
const markRefundOwed = (order) => {
    if (order.paymentMethod !== "online" || order.paymentStatus !== "paid") {
        return false;
    }

    if (!order.paymentDetails?.gatewayPaymentId) {
        fail("This order cannot be refunded automatically. Please contact support.", 409);
    }

    order.paymentStatus = "refund_pending";
    return true;
};

// Call AFTER the transaction commits (a Razorpay call can't be rolled back).
// Full refund for an order already marked "refund_pending".
// Returns "refunded", "pending" (Razorpay call failed, retry or refund from
// the dashboard) or "skipped".
const refundOnlineOrder = async (orderId) => {
    try {
        const order = await Order.findById(orderId);

        if (!order || order.paymentStatus !== "refund_pending") return "skipped";

        const refund = await getRazorpay().payments.refund(
            order.paymentDetails.gatewayPaymentId,
            {
                speed: "normal",
                notes: { orderNumber: order.orderNumber, reason: "Order cancelled" },
            }
        );

        order.paymentStatus = "refunded";
        order.paymentDetails.refundId = refund.id;
        order.paymentDetails.refundedAt = new Date();
        order.statusHistory.push({
            status: "cancelled",
            note: `Refund initiated (${refund.id})`,
            changedAt: new Date(),
        });

        await order.save();
        return "refunded";
    } catch (error) {
        console.error("Refund error:", error?.error?.description || error.message);
        return "pending";
    }
};

// ========================================
// CUSTOMER CHECKOUT - CASH ON DELIVERY
// ========================================

const checkout = async (req, res) => {
    const { address, error: addressError } = cleanAddress(req.body.shippingAddress);

    if (addressError) {
        return res.status(400).json({
            success: false,
            message: addressError,
        });
    }

    const shippingFee = 0;
    const session = await mongoose.startSession();

    let createdOrder;

    try {
        await session.withTransaction(async () => {
            const cart = await Cart.findOne({
                customer: req.customer._id,
            }).session(session);

            if (!cart || cart.items.length === 0) {
                fail("Your shopping cart is empty");
            }

            const orderItems = [];
            const inventoryLogs = [];
            let subtotal = 0;

            for (const cartItem of cart.items) {
                // A zero or negative quantity would ADD stock through $inc.
                if (
                    !Number.isInteger(cartItem.quantity) ||
                    cartItem.quantity < 1 ||
                    cartItem.quantity > 100
                ) {
                    fail("Your cart contains an invalid quantity");
                }

                const product = await Product.findOne({
                    _id: cartItem.product,
                    status: "active",
                }).session(session);

                if (!product) {
                    fail("A product in your cart is no longer available");
                }

                const variant = product.variants.find(
                    (item) => String(item._id) === String(cartItem.variant)
                );

                if (!variant) {
                    fail(`Variant unavailable for ${product.name}`);
                }

                if (variant.stock < cartItem.quantity) {
                    fail(`Insufficient stock for ${product.name}. Available: ${variant.stock}`);
                }

                const previousStock = variant.stock;
                const newStock = previousStock - cartItem.quantity;

                const stockUpdate = await Product.updateOne(
                    {
                        _id: product._id,
                        status: "active",
                        variants: {
                            $elemMatch: {
                                _id: variant._id,
                                stock: { $gte: cartItem.quantity },
                            },
                        },
                    },
                    { $inc: { "variants.$.stock": -cartItem.quantity } },
                    { session }
                );

                if (stockUpdate.modifiedCount !== 1) {
                    fail(`Stock changed while checking out ${product.name}. Please try again.`, 409);
                }

                const unitPrice = product.price;
                const lineTotal = unitPrice * cartItem.quantity;

                subtotal += lineTotal;

                orderItems.push({
                    product: product._id,
                    variant: variant._id,
                    productName: product.name,
                    sku: variant.sku,
                    size: variant.size,
                    color: variant.color,
                    image:
                        product.images?.find((img) => img.isPrimary)?.url ||
                        product.images?.[0]?.url ||
                        null,
                    quantity: cartItem.quantity,
                    unitPrice,
                    lineTotal,
                });

                inventoryLogs.push({
                    product: product._id,
                    variant: variant._id,
                    productName: product.name,
                    variantSku: variant.sku,
                    size: variant.size,
                    color: variant.color,
                    operation: "remove",
                    quantity: cartItem.quantity,
                    previousStock,
                    newStock,
                    reason: "Customer order placement",
                    adjustedBy: req.customer._id,
                });
            }

            const orderNumber = createOrderNumber();

            const orders = await Order.create([{
                orderNumber,
                customer: req.customer._id,
                items: orderItems,
                shippingAddress: address,
                subtotal,
                shippingFee,
                totalAmount: subtotal + shippingFee,
                paymentMethod: "cod",
                paymentStatus: "pending",
                status: "pending",
                statusHistory: [{
                    status: "pending",
                    note: "Order placed using Cash on Delivery",
                    changedBy: req.customer._id,
                }],
            }], { session });

            createdOrder = orders[0];

            for (const log of inventoryLogs) {
                log.reason = `Order ${orderNumber}: stock deducted`;
            }

            await InventoryLog.create(inventoryLogs, { session, ordered: true });

            cart.items = [];
            await cart.save({ session });
        });

        // Only after the transaction has committed.
        emailCustomer(createdOrder._id, (order, customer, url) =>
            sendOrderConfirmationEmail(customer.email, order, customer.name, url)
        );

        return res.status(201).json({
            success: true,
            message: "Order placed successfully",
            order: {
                orderId: createdOrder._id,
                orderNumber: createdOrder.orderNumber,
                status: createdOrder.status,
                paymentMethod: createdOrder.paymentMethod,
                paymentStatus: createdOrder.paymentStatus,
                subtotal: createdOrder.subtotal,
                shippingFee: createdOrder.shippingFee,
                totalAmount: createdOrder.totalAmount,
                currency: createdOrder.currency,
                items: createdOrder.items,
                shippingAddress: createdOrder.shippingAddress,
                createdAt: createdOrder.createdAt,
            },
        });
    } catch (error) {
        console.error("Checkout error:", error.message);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : "Unable to place your order. Please try again.",
        });
    } finally {
        await session.endSession();
    }
};

// ========================================
// CUSTOMER ORDER HISTORY
// ========================================

const getMyOrders = async (req, res) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

        const filter = { customer: req.customer._id };

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            Order.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            orders,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        console.error("Customer orders error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve your orders",
        });
    }
};

// ========================================
// CUSTOMER ORDER DETAILS (also drives the tracking timeline)
// ========================================

const getMyOrderById = async (req, res) => {
    try {
        if (!isValidId(req.params.orderId)) {
            return res.status(400).json({ success: false, message: "Invalid order ID" });
        }

        const order = await Order.findOne({
            _id: req.params.orderId,
            customer: req.customer._id,
        }).lean();

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        return res.status(200).json({ success: true, order });
    } catch (error) {
        console.error("Order details error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve order details",
        });
    }
};

// ========================================
// CUSTOMER CANCELS BEFORE PROCESSING STARTS
// ========================================

const cancelMyOrder = async (req, res) => {
    if (!isValidId(req.params.orderId)) {
        return res.status(400).json({ success: false, message: "Invalid order ID" });
    }

    const reason =
        typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 200) : "";

    const session = await mongoose.startSession();
    let needsRefund = false;

    try {
        await session.withTransaction(async () => {
            needsRefund = false; // withTransaction can retry this block

            const order = await Order.findOne({
                _id: req.params.orderId,
                customer: req.customer._id,
            }).session(session);

            if (!order) fail("Order not found", 404);

            if (!["pending", "confirmed"].includes(order.status)) {
                fail(`An order that is ${order.status} can no longer be cancelled. Please contact support.`, 409);
            }

            await restoreStock(order, session, req.customer._id);

            // Online-paid orders: mark the refund as owed inside the transaction
            needsRefund = markRefundOwed(order);

            order.status = "cancelled";
            order.statusHistory.push({
                status: "cancelled",
                note: reason ? `Cancelled by customer: ${reason}` : "Cancelled by customer; stock restored",
                changedBy: req.customer._id,
                changedAt: new Date(),
            });

            await order.save({ session });
        });

        // Only after the transaction has committed
        const refundResult = needsRefund ? await refundOnlineOrder(req.params.orderId) : null;

        emailCustomer(req.params.orderId, (order, customer, url) =>
            sendOrderStatusEmail(customer.email, order, "cancelled", customer.name, url)
        );

        const message =
            refundResult === "refunded"
                ? "Order cancelled. Your refund has been initiated and should reach you in 5-7 business days."
                : refundResult === "pending"
                    ? "Order cancelled. Your refund is being processed and will be completed shortly."
                    : "Order cancelled";

        return res.status(200).json({ success: true, message });
    } catch (error) {
        console.error("Cancel order error:", error.message);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "Unable to cancel the order",
        });
    } finally {
        await session.endSession();
    }
};

// ========================================
// ADMIN - ALL ORDERS
// ========================================

const ALL_STATUSES = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"];

const getAllOrders = async (req, res) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

        const filter = {};

        if (req.query.status) {
            if (!ALL_STATUSES.includes(req.query.status)) {
                return res.status(400).json({ success: false, message: "Invalid order status" });
            }
            filter.status = req.query.status;
        }

        // Exact order-number lookup, e.g. ?q=KST-20261115-AB12CD34
        if (typeof req.query.q === "string" && req.query.q.trim()) {
            filter.orderNumber = req.query.q.trim().toUpperCase();
        }

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .populate("customer", "name email phone")
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            Order.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            orders,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        console.error("Admin orders error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to retrieve orders" });
    }
};

// ========================================
// ADMIN - ONE ORDER
// ========================================

const getOrderById = async (req, res) => {
    try {
        if (!isValidId(req.params.orderId)) {
            return res.status(400).json({ success: false, message: "Invalid order ID" });
        }

        const order = await Order.findById(req.params.orderId)
            .populate("customer", "name email phone")
            .lean();

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        return res.status(200).json({ success: true, order });
    } catch (error) {
        console.error("Admin order details error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to retrieve order" });
    }
};

// ========================================
// ADMIN - UPDATE ORDER STATUS
// ========================================

// Optional courier details sent by the admin when marking an order "shipped".
const cleanTracking = (body) => {
    const out = {};

    for (const [key, max] of [["carrier", 60], ["trackingNumber", 60], ["trackingUrl", 300]]) {
        const value = body?.[key];
        if (value === undefined || value === null || value === "") continue;

        if (typeof value !== "string" || value.trim().length > max) {
            return { error: `${key} is invalid` };
        }
        out[key] = value.trim();
    }

    if (out.trackingUrl && !/^https?:\/\//i.test(out.trackingUrl)) {
        return { error: "trackingUrl must start with http:// or https://" };
    }

    if (body?.estimatedDelivery) {
        const date = new Date(body.estimatedDelivery);
        if (Number.isNaN(date.getTime())) {
            return { error: "estimatedDelivery is not a valid date" };
        }
        out.estimatedDelivery = date;
    }

    return { tracking: out };
};

const updateOrderStatus = async (req, res) => {
    const { status } = req.body;

    const allowedStatuses = ["confirmed", "processing", "shipped", "delivered", "cancelled"];

    if (!allowedStatuses.includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid order status" });
    }

    if (!isValidId(req.params.orderId)) {
        return res.status(400).json({ success: false, message: "Invalid order ID" });
    }

    const { tracking, error: trackingError } =
        status === "shipped" ? cleanTracking(req.body) : { tracking: {} };

    if (trackingError) {
        return res.status(400).json({ success: false, message: trackingError });
    }

    const session = await mongoose.startSession();
    let needsRefund = false;

    try {
        let updatedOrder;

        await session.withTransaction(async () => {
            needsRefund = false; // withTransaction can retry this block

            const order = await Order.findById(req.params.orderId).session(session);

            if (!order) fail("Order not found", 404);

            if (["delivered", "cancelled"].includes(order.status)) {
                fail(`A ${order.status} order cannot be changed`, 400);
            }

            const transitions = {
                pending: ["confirmed", "cancelled"],
                confirmed: ["processing", "cancelled"],
                processing: ["shipped", "cancelled"],
                shipped: ["delivered"],
            };

            if (!transitions[order.status]?.includes(status)) {
                fail(`Cannot change order from ${order.status} to ${status}`);
            }

            if (status === "cancelled") {
                await restoreStock(order, session, req.user._id);
                // Online-paid orders: mark the refund as owed inside the transaction
                needsRefund = markRefundOwed(order);
            }

            order.status = status;

            if (status === "shipped") {
                for (const [key, value] of Object.entries(tracking)) {
                    order.set(`tracking.${key}`, value);
                }
                order.set("tracking.shippedAt", new Date());
            }

            if (status === "delivered") {
                order.set("tracking.deliveredAt", new Date());
            }

            // COD payment remains pending until an admin confirms collection.

            order.statusHistory.push({
                status,
                note:
                    status === "cancelled"
                        ? "Order cancelled by admin; stock restored"
                        : `Order status changed to ${status}`,
                changedBy: req.user._id,
                changedAt: new Date(),
            });

            await order.save({ session });
            updatedOrder = order;
        });

        // Only after the transaction has committed
        if (needsRefund) {
            await refundOnlineOrder(updatedOrder._id);
        }

        emailCustomer(updatedOrder._id, (order, customer, url) =>
            sendOrderStatusEmail(customer.email, order, status, customer.name, url)
        );

        // Re-read so the response shows the refund result, not the pre-refund state
        const freshOrder = await Order.findById(updatedOrder._id);

        return res.status(200).json({
            success: true,
            message: "Order status updated successfully",
            order: freshOrder || updatedOrder,
        });
    } catch (error) {
        console.error("Update order status error:", error.message);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "Unable to update order status",
        });
    } finally {
        await session.endSession();
    }
};


const markCodPaymentCollected = async (req, res) => {
    if (!isValidId(req.params.orderId)) {
        return res.status(400).json({ success: false, message: "Invalid order ID" });
    }

    const session = await mongoose.startSession();

    try {
        let updatedOrder;

        await session.withTransaction(async () => {
            const order = await Order.findById(req.params.orderId).session(session);

            if (!order) fail("Order not found", 404);
            if (order.paymentMethod !== "cod") fail("This is not a COD order", 409);
            if (order.status !== "delivered") fail("COD payment can only be confirmed after delivery", 409);
            if (order.paymentStatus !== "pending") fail("Payment is not pending", 409);

            order.paymentStatus = "paid";
            order.paymentDetails = order.paymentDetails || {};
            order.paymentDetails.paidAt = new Date();

            order.statusHistory.push({
                status: order.status,
                note: "COD payment collected and confirmed by admin",
                changedBy: req.user._id,
                changedAt: new Date(),
            });

            await order.save({ session });
            updatedOrder = order;
        });

        return res.status(200).json({
            success: true,
            message: "COD payment collection confirmed",
            order: updatedOrder,
        });
    } catch (error) {
        console.error("COD collection error:", error.message);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : "Unable to confirm COD payment",
        });
    } finally {
        await session.endSession();
    }
};


// ========================================
// ADMIN - DELETE CANCELLED ORDER
// ========================================

const deleteOrder = async (req, res) => {
    try {
        if (!isValidId(req.params.orderId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order ID",
            });
        }

        const order = await Order.findById(req.params.orderId);

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found",
            });
        }

        // Only cancelled orders can be deleted
        if (order.status !== "cancelled") {
            return res.status(409).json({
                success: false,
                message: "Only cancelled orders can be deleted",
            });
        }

        // Protect paid and refund-related orders
        if (["paid", "refund_pending", "refunded"].includes(order.paymentStatus)) {
            return res.status(409).json({
                success: false,
                message: "Paid or refund-related orders cannot be deleted",
            });
        }

        await Order.deleteOne({ _id: order._id });

        return res.status(200).json({
            success: true,
            message: "Order deleted successfully",
        });

    } catch (error) {
        console.error("Delete order error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to delete order",
        });
    }
};


module.exports = {
    checkout,
    getMyOrders,
    getMyOrderById,
    cancelMyOrder,
    getAllOrders,
    getOrderById,
    updateOrderStatus,
    markCodPaymentCollected,
    deleteOrder,
};

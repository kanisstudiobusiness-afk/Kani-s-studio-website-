
const mongoose = require("mongoose");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const Cart = require("../models/Cart");
const Product = require("../models/Product");
const Order = require("../models/Order");
const InventoryLog = require("../models/InventoryLog");
const { sendSafely, sendOrderConfirmationEmail } = require("../config/mail");
const PaymentReservation = require("../models/PaymentReservation");

// ========================================
// RAZORPAY CONFIGURATION
// ========================================

const razorpay = () => {
    if (
        !process.env.RAZORPAY_KEY_ID ||
        !process.env.RAZORPAY_KEY_SECRET
    ) {
        throw new Error("Razorpay API keys are not configured.");
    }

    return new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
};

// ========================================
// HELPERS
// ========================================

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });

const makeReservationNumber = () =>
    `RSV-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

const cleanAddress = (address) => {
    if (!address || typeof address !== "object") {
        return null;
    }

    const fields = [
        "fullName",
        "phone",
        "addressLine1",
        "addressLine2",
        "landmark",
        "city",
        "state",
        "postalCode",
        "country",
    ];

    const result = {};

    for (const field of fields) {
        result[field] =
            typeof address[field] === "string"
                ? address[field].trim()
                : "";
    }

    if (
        !result.fullName ||
        !result.phone ||
        !result.addressLine1 ||
        !result.city ||
        !result.state ||
        !result.postalCode
    ) {
        return null;
    }

    result.country = result.country || "India";

    return result;
};

// ========================================
// RELEASE RESERVED STOCK
// ========================================

// Restores stock exactly once for a pending reservation.
// Reservation status and stock restoration are committed
// together in a MongoDB transaction.

const releaseReservationStock = async (
    reservationId,
    reason
) => {
    const session = await mongoose.startSession();

    try {
        let released = false;

        await session.withTransaction(async () => {
            // Only one request can change pending -> failed.

            const current = await PaymentReservation.findOneAndUpdate(
                {
                    _id: reservationId,
                    status: "pending",
                },
                {
                    $set: {
                        status: "failed",
                        failureReason: String(reason).slice(0, 300),
                    },
                },
                {
                    new: true,
                    session,
                }
            );

            if (!current) {
                return;
            }

            const logs = [];

            for (const item of current.items) {
                const updatedProduct = await Product.findOneAndUpdate(
                    {
                        _id: item.product,
                        variants: {
                            $elemMatch: {
                                _id: item.variant,
                            },
                        },
                    },
                    {
                        $inc: {
                            "variants.$.stock": item.quantity,
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

                if (!updatedProduct) {
                    throw new Error(
                        `Could not restore stock for ${item.productName}.`
                    );
                }

                const updatedVariant = updatedProduct.variants.id(
                    item.variant
                );

                if (!updatedVariant) {
                    throw new Error(
                        `Could not find the reserved variant for ${item.productName}.`
                    );
                }

                logs.push({
                    product: item.product,
                    variant: item.variant,
                    productName: item.productName,
                    variantSku: item.sku,
                    size: item.size,
                    color: item.color,
                    operation: "add",
                    quantity: item.quantity,
                    previousStock:
                        updatedVariant.stock - item.quantity,
                    newStock: updatedVariant.stock,
                    reason:
                        `Released failed payment reservation ${current.reservationNumber}`,
                    adjustedBy: current.customer,
                });
            }

            if (logs.length > 0) {
                await InventoryLog.create(logs, {
                    session,
                });
            }

            released = true;
        });

        return released;
    } finally {
        await session.endSession();
    }
};

// ========================================
// RECONCILE CART AFTER SUCCESSFUL PAYMENT
// ========================================

// Subtracts only the quantity reserved by this payment.
// Uses the original cart item's _id so another cart item
// with the same product/variant cannot be modified.
//
// Example:
// Cart quantity before payment: 2
// Customer increases it during payment: 5
// Reserved quantity: 2
// Quantity remaining after payment: 3

const reconcileCartAfterPayment = async (
    customerId,
    reservedItems,
    session
) => {
    const cart = await Cart.findOne({
        customer: customerId,
    }).session(session);

    if (!cart || !cart.items.length) {
        return;
    }

    let changed = false;

    for (const reservedItem of reservedItems) {
        // Never guess which cart item to update.
        // Older reservations without cartItemId are skipped.
        if (!reservedItem.cartItemId) {
            continue;
        }

        const cartItem = cart.items.id(
            reservedItem.cartItemId
        );

        // Customer may have removed this item while
        // the payment window was open.
        if (!cartItem) {
            continue;
        }

        const reservedQuantity = Number(
            reservedItem.quantity
        );

        if (
            !Number.isInteger(reservedQuantity) ||
            reservedQuantity < 1
        ) {
            throw new Error(
                "Invalid reserved cart quantity during reconciliation."
            );
        }

        const remainingQuantity =
            Number(cartItem.quantity) - reservedQuantity;

        if (remainingQuantity > 0) {
            cartItem.quantity = remainingQuantity;
        } else {
            // Remove only this exact cart item.
            cart.items.pull({
                _id: cartItem._id,
            });
        }

        changed = true;
    }

    if (changed) {
        await cart.save({
            session,
        });
    }
};

// ========================================
// CREATE RAZORPAY PAYMENT ORDER
// POST /api/v1/payments/create-order
// ========================================

const createPaymentOrder = async (req, res) => {
    const session = await mongoose.startSession();

    let reservation;

    try {
        const customerId = req.customer._id;
        const idempotencyKey = req.get("Idempotency-Key");

        if (
            !idempotencyKey ||
            !/^[a-zA-Z0-9_-]{16,128}$/.test(idempotencyKey)
        ) {
            return fail(
                res,
                400,
                "A valid Idempotency-Key header (16-128 characters) is required."
            );
        }

        const shippingAddress = cleanAddress(
            req.body.shippingAddress
        );

        if (!shippingAddress) {
            return fail(
                res,
                400,
                "Please provide a complete delivery address."
            );
        }

        // Check existing idempotent request.

        const existing = await PaymentReservation.findOne({
            customer: customerId,
            idempotencyKey,
        });

        if (existing) {
            if (
                existing.status === "pending" &&
                existing.razorpayOrderId &&
                existing.expiresAt > new Date()
            ) {
                return res.json({
                    success: true,
                    message: "Existing payment session returned.",
                    reservationId: existing._id,
                    razorpayOrderId: existing.razorpayOrderId,
                    amount: Math.round(
                        existing.totalAmount * 100
                    ),
                    currency: existing.currency,
                    keyId: process.env.RAZORPAY_KEY_ID,
                    expiresAt: existing.expiresAt,
                });
            }

            return fail(
                res,
                409,
                "This checkout request is already being processed or is no longer available. Use a new Idempotency-Key."
            );
        }

        // ========================================
        // RESERVE STOCK AND CREATE RESERVATION
        // ========================================

        await session.withTransaction(async () => {
            const cart = await Cart.findOne({
                customer: customerId,
            })
                .populate("items.product")
                .session(session);

            if (!cart || !cart.items.length) {
                throw new Error("Your cart is empty.");
            }

            const reservedItems = [];
            let subtotal = 0;

            for (const cartItem of cart.items) {
                const product = cartItem.product;
                const quantity = Number(cartItem.quantity);

                if (
                    !product ||
                    product.status !== "active" ||
                    !Number.isInteger(quantity) ||
                    quantity < 1
                ) {
                    throw new Error(
                        "A cart item is invalid or unavailable."
                    );
                }

                const variant = product.variants.id(
                    cartItem.variant
                );

                if (!variant) {
                    throw new Error(
                        `${product.name}: selected variant is unavailable.`
                    );
                }

                if (variant.stock < quantity) {
                    throw new Error(
                        `${product.name} (${variant.size || variant.color || "selected variant"}): insufficient stock.`
                    );
                }

                const previousStock = variant.stock;

                const updatedProduct =
                    await Product.findOneAndUpdate(
                        {
                            _id: product._id,
                            variants: {
                                $elemMatch: {
                                    _id: variant._id,
                                    stock: {
                                        $gte: quantity,
                                    },
                                },
                            },
                        },
                        {
                            $inc: {
                                "variants.$.stock": -quantity,
                            },
                        },
                        {
                            new: true,
                            session,
                        }
                    );

                if (!updatedProduct) {
                    throw new Error(
                        `${product.name}: stock changed. Please retry checkout.`
                    );
                }

                const updatedVariant =
                    updatedProduct.variants.id(variant._id);

                const unitPrice = Number(product.price);

                if (
                    !Number.isFinite(unitPrice) ||
                    unitPrice <= 0
                ) {
                    throw new Error(
                        `${product.name}: invalid product price.`
                    );
                }

                const lineTotal = unitPrice * quantity;

                subtotal += lineTotal;

                reservedItems.push({
                    // Store the exact original cart item ID.
                    cartItemId: cartItem._id,

                    product: product._id,
                    variant: variant._id,
                    productName: product.name,
                    sku: variant.sku || product.sku,
                    size: variant.size || "",
                    color: variant.color || "",
                    image:
                        product.images?.[0]?.url ||
                        product.images?.[0]?.secure_url ||
                        "",
                    quantity,
                    unitPrice,
                    lineTotal,
                    previousStock,
                    newStock: updatedVariant.stock,
                });
            }

            const reservationData = {
                reservationNumber: makeReservationNumber(),
                idempotencyKey,
                customer: customerId,
                items: reservedItems,
                shippingAddress,
                subtotal,
                shippingFee: 0,
                totalAmount: subtotal,
                currency: "INR",
                status: "pending",
                expiresAt: new Date(
                    Date.now() + 15 * 60 * 1000
                ),
            };

            const created = await PaymentReservation.create(
                [reservationData],
                {
                    session,
                }
            );

            reservation = created[0];

            // Inventory audit records.

            const logs = reservedItems.map((item) => ({
                product: item.product,
                variant: item.variant,
                productName: item.productName,
                variantSku: item.sku,
                size: item.size,
                color: item.color,
                operation: "remove",
                quantity: item.quantity,
                previousStock: item.previousStock,
                newStock: item.newStock,
                reason:
                    `15-minute online payment reservation ${reservation.reservationNumber}`,
                adjustedBy: customerId,
            }));

            await InventoryLog.create(logs, {
                session,
            });
        });

        // ========================================
        // CREATE RAZORPAY ORDER
        // ========================================

        const gatewayOrder = await razorpay().orders.create({
            amount: Math.round(
                reservation.totalAmount * 100
            ),
            currency: "INR",
            receipt: reservation.reservationNumber,
            notes: {
                reservationId: String(reservation._id),
                customerId: String(customerId),
            },
        });

        reservation.razorpayOrderId = gatewayOrder.id;

        await reservation.save();

        return res.status(201).json({
            success: true,
            message:
                "Payment order created. Stock is reserved for 15 minutes.",
            reservationId: reservation._id,
            reservationNumber: reservation.reservationNumber,
            razorpayOrderId: gatewayOrder.id,
            amount: gatewayOrder.amount,
            currency: gatewayOrder.currency,
            keyId: process.env.RAZORPAY_KEY_ID,
            expiresAt: reservation.expiresAt,
        });
    } catch (error) {
        console.error(
            "Create payment order error:",
            error
        );

        // Release stock if a reservation was committed
        // but Razorpay order creation or saving failed.

        if (reservation?._id) {
            try {
                const released = await releaseReservationStock(
                    reservation._id,
                    "Razorpay order creation failed."
                );

                if (released) {
                    console.log(
                        `Stock restored for reservation ${reservation.reservationNumber}`
                    );
                }
            } catch (restoreError) {
                console.error(
                    "CRITICAL: Reservation stock restoration failed:",
                    restoreError
                );
            }
        }

        if (error.code === 11000) {
            return fail(
                res,
                409,
                "This checkout request already exists. Please retry with a new Idempotency-Key."
            );
        }

        return fail(
            res,
            400,
            error.message || "Unable to create payment order."
        );
    } finally {
        await session.endSession();
    }
};

// ========================================
// VERIFY RAZORPAY PAYMENT
// POST /api/v1/payments/verify
// ========================================

const verifyPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const {
            reservationId,
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
        } = req.body;

        if (
            !mongoose.isValidObjectId(reservationId) ||
            !razorpay_order_id ||
            !razorpay_payment_id ||
            !razorpay_signature
        ) {
            return fail(
                res,
                400,
                "Payment verification details are incomplete."
            );
        }

        if (
            typeof razorpay_signature !== "string" ||
            !/^[a-fA-F0-9]{64}$/.test(razorpay_signature)
        ) {
            return fail(
                res,
                400,
                "Invalid payment signature."
            );
        }

        if (!process.env.RAZORPAY_KEY_SECRET) {
            return fail(
                res,
                503,
                "Payment verification is not configured."
            );
        }

        const reservation = await PaymentReservation.findOne({
            _id: reservationId,
            customer: req.customer._id,
        });

        if (!reservation) {
            return fail(
                res,
                404,
                "Payment reservation not found."
            );
        }

        if (
            reservation.status === "paid" &&
            reservation.order
        ) {
            return res.json({
                success: true,
                message: "Payment was already verified.",
                orderId: reservation.order,
            });
        }

        if (
            reservation.status !== "pending" ||
            reservation.razorpayOrderId !== razorpay_order_id
        ) {
            return fail(
                res,
                409,
                "This payment reservation is no longer pending."
            );
        }

        if (reservation.expiresAt <= new Date()) {
            return fail(
                res,
                409,
                "This payment reservation has expired. Please contact support if your payment was captured."
            );
        }

        // ========================================
        // VERIFY PAYMENT SIGNATURE
        // ========================================

        const expectedSignature = crypto
            .createHmac(
                "sha256",
                process.env.RAZORPAY_KEY_SECRET
            )
            .update(
                `${razorpay_order_id}|${razorpay_payment_id}`
            )
            .digest();

        const receivedSignature = Buffer.from(
            razorpay_signature,
            "hex"
        );

        if (
            receivedSignature.length !== expectedSignature.length ||
            !crypto.timingSafeEqual(
                expectedSignature,
                receivedSignature
            )
        ) {
            return fail(
                res,
                400,
                "Payment signature verification failed."
            );
        }

        // ========================================
        // VERIFY PAYMENT WITH RAZORPAY
        // ========================================

        const payment = await razorpay().payments.fetch(
            razorpay_payment_id
        );

        if (
            payment.order_id !== razorpay_order_id ||
            payment.status !== "captured" ||
            payment.currency !== "INR" ||
            payment.amount !== Math.round(
                reservation.totalAmount * 100
            )
        ) {
            return fail(
                res,
                409,
                "Payment is not captured or the payment details do not match."
            );
        }

        let createdOrder;
        let createdOrderId = null;

        // ========================================
        // CREATE ORDER TRANSACTIONALLY
        // ========================================

        await session.withTransaction(async () => {
            const current =
                await PaymentReservation.findOneAndUpdate(
                    {
                        _id: reservation._id,
                        customer: req.customer._id,
                        status: "pending",
                        expiresAt: {
                            $gt: new Date(),
                        },
                    },
                    {
                        $set: {
                            status: "paid",
                            razorpayPaymentId:
                                razorpay_payment_id,
                            paidAt: new Date(),
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

            if (!current) {
                throw new Error(
                    "Reservation expired or was already processed. If payment was captured, contact support for reconciliation."
                );
            }

            const orderNumber =
                `KS-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

            const orderItems = current.items.map((item) => ({
                product: item.product,
                variant: item.variant,
                productName: item.productName,
                sku: item.sku,
                size: item.size,
                color: item.color,
                image: item.image,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                lineTotal: item.lineTotal,
            }));

            const orders = await Order.create(
                [
                    {
                        orderNumber,
                        customer: current.customer,
                        items: orderItems,
                        shippingAddress:
                            current.shippingAddress,
                        subtotal: current.subtotal,
                        shippingFee: current.shippingFee,
                        totalAmount: current.totalAmount,
                        currency: "INR",
                        paymentMethod: "online",
                        paymentStatus: "paid",
                        paymentDetails: {
                            gateway: "razorpay",
                            gatewayOrderId:
                                razorpay_order_id,
                            gatewayPaymentId:
                                razorpay_payment_id,
                            paidAt: new Date(),
                        },
                        status: "pending",
                        statusHistory: [
                            {
                                status: "pending",
                                note:
                                    "Order created after successful Razorpay payment.",
                                changedAt: new Date(),
                            },
                        ],
                    },
                ],
                {
                    session,
                }
            );

            createdOrder = orders[0];
            createdOrderId = createdOrder._id;

            current.order = createdOrder._id;

            await current.save({
                session,
            });

            // Reconcile only the quantities reserved by
            // this payment. Extra quantities remain in cart.

            await reconcileCartAfterPayment(
                current.customer,
                current.items,
                session
            );
        });

        if (createdOrderId) {
            setImmediate(async () => {
                try {
                    const orderForEmail = await Order.findById(createdOrderId)
                        .populate("customer", "name email")
                        .lean();

                    if (orderForEmail?.customer?.email) {
                        await sendSafely(() =>
                            sendOrderConfirmationEmail(
                                orderForEmail.customer.email,
                                orderForEmail,
                                orderForEmail.customer.name
                            )
                        );
                    }
                } catch (emailError) {
                    console.error("Online order confirmation email error:", emailError.message);
                }
            });
        }
        return res.json({
            success: true,
            message:
                "Payment verified and order created successfully.",
            orderId: createdOrder._id,
            orderNumber: createdOrder.orderNumber,
        });
    } catch (error) {
        console.error(
            "Verify payment error:",
            error
        );

        return fail(
            res,
            400,
            error.message || "Unable to verify payment."
        );
    } finally {
        await session.endSession();
    }
};

// ========================================
// EXPORTS
// ========================================

module.exports = {
    createPaymentOrder,
    verifyPayment,
    releaseReservationStock,
};


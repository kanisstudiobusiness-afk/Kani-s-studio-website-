const crypto = require("crypto");
const mongoose = require("mongoose");
const Razorpay = require("razorpay");

const PaymentReservation = require("../models/PaymentReservation");
const WebhookEvent = require("../models/WebhookEvent");
const Order = require("../models/Order");
const Cart = require("../models/Cart");
const { sendSafely, sendOrderConfirmationEmail } = require("../config/mail");

const getRazorpay = () =>
    new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

const verifyWebhookSignature = (rawBody, signature) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!secret || !Buffer.isBuffer(rawBody) || !signature) {
        return false;
    }

    const expected = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest();

    let received;

    try {
        received = Buffer.from(signature, "hex");
    } catch {
        return false;
    }

    return (
        received.length === expected.length &&
        crypto.timingSafeEqual(expected, received)
    );
};

const reconcileCart = async (customerId, reservedItems, session) => {
    const cart = await Cart.findOne({ customer: customerId }).session(session);

    if (!cart) return;

    for (const reservedItem of reservedItems) {
        if (!reservedItem.cartItemId) continue;

        const cartItem = cart.items.id(reservedItem.cartItemId);

        if (!cartItem) continue;

        cartItem.quantity -= reservedItem.quantity;

        if (cartItem.quantity <= 0) {
            cart.items.pull({ _id: reservedItem.cartItemId });
        }
    }

    await cart.save({ session });
};

const findCapturedPayment = async (event, payload) => {
    let payment = payload?.payment?.entity || null;
    const gatewayOrder = payload?.order?.entity || null;

    if (payment && payment.status === "captured") {
        return payment;
    }

    const gatewayOrderId =
        payment?.order_id || gatewayOrder?.id || "";

    if (!gatewayOrderId) return null;

    const response = await getRazorpay().orders.fetchPayments(
        gatewayOrderId
    );

    const payments = Array.isArray(response?.items)
        ? response.items
        : [];

    return payments.find(
        (item) => item.status === "captured" || item.captured === true
    ) || null;
};

const paymentWebhook = async (req, res) => {
    const rawBody = req.body;
    const signature = req.get("x-razorpay-signature");

    if (!verifyWebhookSignature(rawBody, signature)) {
        return res.status(400).json({
            success: false,
            message: "Invalid Razorpay webhook signature.",
        });
    }

    let payload;

    try {
        payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
        return res.status(400).json({
            success: false,
            message: "Invalid webhook JSON payload.",
        });
    }

    const event = payload.event || "unknown";
    const eventId =
        req.get("x-razorpay-event-id") ||
        crypto.createHash("sha256").update(rawBody).digest("hex");

    const supportedEvents = ["payment.captured", "order.paid"];

    let payment = null;

    if (supportedEvents.includes(event)) {
        try {
            payment = await findCapturedPayment(event, payload);
        } catch (error) {
            console.error("Razorpay payment lookup failed:", error.message);

            return res.status(500).json({
                success: false,
                message: "Payment lookup failed. Razorpay may retry this event.",
            });
        }
    }

    const session = await mongoose.startSession();

    try {
        let result = {
            status: "ignored",
            note: "Event received but no captured payment required processing.",
        };

        // Declared here so the email check below never throws a ReferenceError
        let emailOrderId = null;

        await session.withTransaction(async () => {
            await WebhookEvent.create(
                [{
                    eventId,
                    event,
                    status: "ignored",
                    paymentId: payment?.id || "",
                    gatewayOrderId: payment?.order_id || "",
                }],
                { session }
            );

            if (!supportedEvents.includes(event) || !payment) {
                await WebhookEvent.updateOne(
                    { eventId },
                    {
                        $set: {
                            status: "ignored",
                            note: result.note,
                        },
                    },
                    { session }
                );

                return;
            }

            const reservation = await PaymentReservation.findOne({
                razorpayOrderId: payment.order_id,
            }).session(session);

            if (!reservation) {
                throw new Error(
                    "No payment reservation found for captured Razorpay order."
                );
            }

            if (
                payment.status !== "captured" &&
                payment.captured !== true
            ) {
                throw new Error("Razorpay payment is not captured.");
            }

            if (
                payment.currency !== "INR" ||
                payment.amount !== Math.round(reservation.totalAmount * 100)
            ) {
                throw new Error(
                    "Captured payment amount or currency does not match the reservation."
                );
            }

            // A previous verification or webhook already created the order.
            if (reservation.status === "paid" && reservation.order) {
                result = {
                    status: "processed",
                    note: "Payment and order were already processed.",
                };
            } else if (reservation.status === "failed") {
                // Stock was already released. Never automatically fulfill this payment.
                await PaymentReservation.updateOne(
                    { _id: reservation._id, status: "failed" },
                    {
                        $set: {
                            razorpayPaymentId: payment.id,
                            failureReason:
                                "Payment was captured after stock reservation was released. Manual reconciliation required.",
                        },
                    },
                    { session }
                );

                result = {
                    status: "manual_review",
                    note: "Payment captured after stock release. Manual reconciliation required.",
                };
            } else if (
                reservation.status === "pending" ||
                reservation.status === "expired"
            ) {
                // "expired" is allowed here only because the expiry worker
                // records captured payments as expired without releasing stock.
                const orderNumber =
                    `KS-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

                const orderItems = reservation.items.map((item) => ({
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

                const paidAt = payment.created_at
                    ? new Date(payment.created_at * 1000)
                    : new Date();

                const [createdOrder] = await Order.create(
                    [{
                        orderNumber,
                        customer: reservation.customer,
                        items: orderItems,
                        shippingAddress: reservation.shippingAddress,
                        subtotal: reservation.subtotal,
                        shippingFee: reservation.shippingFee,
                        totalAmount: reservation.totalAmount,
                        currency: "INR",
                        paymentMethod: "online",
                        paymentStatus: "paid",
                        paymentDetails: {
                            gateway: "razorpay",
                            gatewayOrderId: payment.order_id,
                            gatewayPaymentId: payment.id,
                            paidAt,
                        },
                        status: "pending",
                        statusHistory: [{
                            status: "pending",
                            note: "Order created after confirmed Razorpay payment.",
                            changedAt: new Date(),
                        }],
                    }],
                    { session }
                );

                emailOrderId = createdOrder._id;
                reservation.status = "paid";
                reservation.razorpayPaymentId = payment.id;
                reservation.paidAt = paidAt;
                reservation.order = createdOrder._id;
                reservation.failureReason = "";

                await reservation.save({ session });

                await reconcileCart(
                    reservation.customer,
                    reservation.items,
                    session
                );

                result = {
                    status: "processed",
                    note: `Order ${createdOrder.orderNumber} created successfully.`,
                };
            } else {
                result = {
                    status: "manual_review",
                    note: `Reservation status ${reservation.status} needs manual review.`,
                };
            }

            await WebhookEvent.updateOne(
                { eventId },
                {
                    $set: {
                        status: result.status,
                        paymentId: payment.id,
                        gatewayOrderId: payment.order_id,
                        note: result.note,
                    },
                },
                { session }
            );
        });

        if (emailOrderId) {
            setImmediate(async () => {
                try {
                    const orderForEmail = await Order.findById(emailOrderId)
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
                    console.error("Webhook order confirmation email error:", emailError.message);
                }
            });
        }
        return res.status(200).json({
            success: true,
            message: result.note,
        });
    } catch (error) {
        // Duplicate webhook delivery: the original transaction already handled it.
        if (error.code === 11000) {
            return res.status(200).json({
                success: true,
                message: "Webhook event was already received.",
            });
        }

        console.error("Razorpay webhook processing error:", error);

        return res.status(500).json({
            success: false,
            message: "Webhook processing failed. Razorpay may retry this event.",
        });
    } finally {
        await session.endSession();
    }
};

module.exports = { paymentWebhook };
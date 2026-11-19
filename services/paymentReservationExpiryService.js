const Razorpay = require("razorpay");
const PaymentReservation = require("../models/PaymentReservation");
const {
    releaseReservationStock,
} = require("../controllers/paymentController");

const INTERVAL_MS = 60 * 1000;
const BATCH_SIZE = 50;

let expiryInterval = null;
let isProcessing = false;

const getRazorpay = () => {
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

const inspectExpiredReservation = async (reservation) => {
    // If no Razorpay order was created, no checkout session
    // was returned to the customer. Stock can be released.
    if (!reservation.razorpayOrderId) {
        await releaseReservationStock(
            reservation._id,
            "Payment reservation expired without a Razorpay order."
        );
        return;
    }

    // Never assume a payment failed because the customer
    // did not return to the checkout page.
    const response = await getRazorpay().orders.fetchPayments(
        reservation.razorpayOrderId
    );

    const payments = Array.isArray(response.items)
        ? response.items
        : [];

    const capturedPayment = payments.find(
        (payment) =>
            payment.status === "captured" ||
            payment.captured === true
    );

    if (capturedPayment) {
        // Do NOT release stock for a captured payment.
        // Keep an audit record for the reconciliation step.
        await PaymentReservation.findOneAndUpdate(
            {
                _id: reservation._id,
                status: "pending",
            },
            {
                $set: {
                    status: "expired",
                    razorpayPaymentId: capturedPayment.id,
                    paidAt: capturedPayment.created_at
                        ? new Date(capturedPayment.created_at * 1000)
                        : new Date(),
                    failureReason:
                        "Captured Razorpay payment detected after reservation expiry. Order reconciliation required.",
                },
            }
        );

        console.error(
            `[Payment Expiry] CAPTURED PAYMENT NEEDS RECONCILIATION: ${reservation.reservationNumber}`
        );
        return;
    }

    // Authorized payments may still be captured later.
    // Unknown/non-terminal states must not release stock.
    const allAttemptsFailed =
        payments.length > 0 &&
        payments.every((payment) => payment.status === "failed");

    if (payments.length > 0 && !allAttemptsFailed) {
        console.warn(
            `[Payment Expiry] Payment unresolved; stock retained: ${reservation.reservationNumber}`
        );
        return;
    }

    // No payment attempts, or all attempts failed.
    const released = await releaseReservationStock(
        reservation._id,
        payments.length === 0
            ? "Payment reservation expired without payment attempts."
            : "All Razorpay payment attempts failed."
    );

    if (released) {
        console.log(
            `[Payment Expiry] Stock safely restored: ${reservation.reservationNumber}`
        );
    }
};

const processExpiredReservations = async () => {
    if (isProcessing) return;

    isProcessing = true;

    try {
        const reservations = await PaymentReservation.find({
            status: "pending",
            expiresAt: { $lte: new Date() },
        })
            .select("_id reservationNumber razorpayOrderId totalAmount currency")
            .sort({ expiresAt: 1 })
            .limit(BATCH_SIZE)
            .lean();

        for (const reservation of reservations) {
            try {
                await inspectExpiredReservation(reservation);
            } catch (error) {
                // API/network errors are unresolved states.
                // Leave the reservation pending for a retry.
                console.error(
                    `[Payment Expiry] Could not safely process ${reservation.reservationNumber}:`,
                    error.message
                );
            }
        }
    } catch (error) {
        console.error(
            "[Payment Expiry] Worker error:",
            error.message
        );
    } finally {
        isProcessing = false;
    }
};

const startPaymentReservationExpiryService = () => {
    if (expiryInterval) return;

    console.log("[Payment Expiry] Worker started.");

    processExpiredReservations();

    expiryInterval = setInterval(
        processExpiredReservations,
        INTERVAL_MS
    );

    if (typeof expiryInterval.unref === "function") {
        expiryInterval.unref();
    }
};

const stopPaymentReservationExpiryService = () => {
    if (expiryInterval) {
        clearInterval(expiryInterval);
        expiryInterval = null;
    }
};

module.exports = {
    startPaymentReservationExpiryService,
    stopPaymentReservationExpiryService,
    processExpiredReservations,
};



const mongoose = require("mongoose");

// ========================================
// RESERVATION ITEM SCHEMA
// ========================================

const reservationItemSchema = new mongoose.Schema(
    {
        // Original Cart item ID. Used to reconcile only
        // the quantity reserved for this payment.
        cartItemId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
        },

        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            required: true,
        },

        variant: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
        },

        productName: {
            type: String,
            required: true,
            trim: true,
        },

        sku: {
            type: String,
            required: true,
            trim: true,
        },

        size: {
            type: String,
            default: "",
            trim: true,
        },

        color: {
            type: String,
            default: "",
            trim: true,
        },

        image: {
            type: String,
            default: null,
        },

        quantity: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: Number.isInteger,
                message: "Quantity must be a whole number.",
            },
        },

        unitPrice: {
            type: Number,
            required: true,
            min: 0,
        },

        lineTotal: {
            type: Number,
            required: true,
            min: 0,
        },
    },
    {
        _id: false,
    }
);

// ========================================
// PAYMENT RESERVATION SCHEMA
// ========================================

const paymentReservationSchema = new mongoose.Schema(
    {
        reservationNumber: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        // Unique per customer, not globally.
        idempotencyKey: {
            type: String,
            required: true,
            trim: true,
        },

        customer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        items: {
            type: [reservationItemSchema],
            required: true,
            validate: {
                validator: (items) =>
                    Array.isArray(items) && items.length > 0,
                message: "A reservation must contain at least one item.",
            },
        },

        shippingAddress: {
            type: mongoose.Schema.Types.Mixed,
            required: true,
        },

        subtotal: {
            type: Number,
            required: true,
            min: 0,
        },

        shippingFee: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
        },

        totalAmount: {
            type: Number,
            required: true,
            min: 0,
        },

        currency: {
            type: String,
            required: true,
            default: "INR",
            uppercase: true,
        },

        // ========================================
        // RAZORPAY REFERENCES
        // ========================================

        razorpayOrderId: {
            type: String,
            unique: true,
            sparse: true,
            default: undefined,
        },

        razorpayPaymentId: {
            type: String,
            unique: true,
            sparse: true,
            default: undefined,
        },

        // ========================================
        // RESERVATION STATUS
        // ========================================

        status: {
            type: String,
            enum: [
                "pending",
                "paid",
                "failed",
                "expired",
            ],
            default: "pending",
            required: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null,
        },

        failureReason: {
            type: String,
            maxlength: 300,
            default: "",
        },

        paidAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// ========================================
// INDEXES
// ========================================

// One idempotency key per customer.
paymentReservationSchema.index(
    {
        customer: 1,
        idempotencyKey: 1,
    },
    {
        unique: true,
        name: "customer_idempotency_unique",
    }
);

// Find expired pending reservations efficiently.
paymentReservationSchema.index(
    {
        status: 1,
        expiresAt: 1,
    },
    {
        name: "reservation_expiry_lookup",
    }
);

// Customer reservation history.
paymentReservationSchema.index(
    {
        customer: 1,
        createdAt: -1,
    },
    {
        name: "customer_reservation_history",
    }
);

// No TTL index: reservation records must remain available
// for payment reconciliation and audit purposes.

// ========================================
// EXPORT MODEL
// ========================================

module.exports =
    mongoose.models.PaymentReservation ||
    mongoose.model("PaymentReservation", paymentReservationSchema);


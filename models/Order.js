const mongoose = require("mongoose");

const ORDER_STATUSES = [
    "pending",
    "confirmed",
    "processing",
    "shipped",
    "delivered",
    "cancelled",
];

const orderItemSchema = new mongoose.Schema({
    product: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Product",
        required: true,
    },
    variant: {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
    },
    productName: { type: String, required: true },
    sku: { type: String, required: true },
    size: { type: String, required: true },
    color: { type: String, required: true },
    image: { type: String, default: null },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
}, { _id: false });

// maxlength values match ADDRESS_FIELDS in orderController
const shippingAddressSchema = new mongoose.Schema({
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    addressLine1: { type: String, required: true, trim: true, maxlength: 200 },
    addressLine2: { type: String, default: "", trim: true, maxlength: 200 },
    landmark: { type: String, default: "", trim: true, maxlength: 100 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    postalCode: { type: String, required: true, trim: true, maxlength: 12 },
    country: { type: String, default: "India", trim: true, maxlength: 60 },
}, { _id: false });

const orderSchema = new mongoose.Schema({
    orderNumber: {
        type: String,
        required: true,
        unique: true,
    },
    customer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    items: {
        type: [orderItemSchema],
        required: true,
        validate: {
            validator: items => items.length > 0,
            message: "An order must contain at least one item",
        },
    },
    shippingAddress: {
        type: shippingAddressSchema,
        required: true,
    },
    subtotal: { type: Number, required: true, min: 0 },
    shippingFee: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "INR" },

    // "online" = paid through the payment gateway (UPI, card, netbanking, wallet)
    paymentMethod: {
        type: String,
        enum: ["cod", "online"],
        default: "cod",
    },
    paymentStatus: {
        type: String,
        enum: ["pending", "paid", "failed", "refund_pending", "refunded"],
        default: "pending",
    },
    // Gateway references only. Never store card or UPI details.
    paymentDetails: {
        gateway: { type: String, trim: true },
        gatewayOrderId: { type: String, trim: true },
        gatewayPaymentId: { type: String, trim: true },
        paidAt: { type: Date },
        refundId: { type: String, trim: true },
        refundedAt: { type: Date },
    },

    status: {
        type: String,
        enum: ORDER_STATUSES,
        default: "pending",
    },
    statusHistory: [{
        status: { type: String, enum: ORDER_STATUSES },
        note: { type: String, default: "" },
        changedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
        changedAt: { type: Date, default: Date.now },
    }],

    // Shown on the customer's order tracking page and in the shipping email
    tracking: {
        carrier: { type: String, default: "", trim: true, maxlength: 60 },
        trackingNumber: { type: String, default: "", trim: true, maxlength: 60 },
        trackingUrl: { type: String, default: "", trim: true, maxlength: 300 },
        estimatedDelivery: { type: Date, default: null },
        shippedAt: { type: Date, default: null },
        deliveredAt: { type: Date, default: null },
    },

    cancelledAt: { type: Date, default: null },
}, { timestamps: true });

// The compound indexes already serve queries on customer and on status alone.
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });

// Payment webhooks look orders up by the gateway order id.
orderSchema.index(
    { "paymentDetails.gatewayOrderId": 1 },
    {
        unique: true,
        partialFilterExpression: { "paymentDetails.gatewayOrderId": { $exists: true } },
    }
);

module.exports = mongoose.model("Order", orderSchema);
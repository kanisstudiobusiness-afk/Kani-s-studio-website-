const mongoose = require("mongoose");

const webhookEventSchema = new mongoose.Schema(
    {
        eventId: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        event: {
            type: String,
            required: true,
            trim: true,
        },
        status: {
            type: String,
            enum: ["processed", "manual_review", "ignored"],
            required: true,
        },
        paymentId: {
            type: String,
            default: "",
        },
        gatewayOrderId: {
            type: String,
            default: "",
        },
        note: {
            type: String,
            default: "",
            maxlength: 500,
        },
    },
    { timestamps: true }
);

webhookEventSchema.index(
    { eventId: 1 },
    { unique: true, name: "razorpay_webhook_event_unique" }
);

module.exports =
    mongoose.models.WebhookEvent ||
    mongoose.model("WebhookEvent", webhookEventSchema);


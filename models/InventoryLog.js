
const mongoose = require("mongoose");

const inventoryLogSchema = new mongoose.Schema(
    {
        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            required: true,
            index: true,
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

        variantSku: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
        },

        size: {
            type: String,
            required: true,
            trim: true,
        },

        color: {
            type: String,
            required: true,
            trim: true,
        },

        operation: {
            type: String,
            enum: ["add", "remove"],
            required: true,
        },

        quantity: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: Number.isInteger,
                message: "Quantity must be a whole number",
            },
        },

        previousStock: {
            type: Number,
            required: true,
            min: 0,
        },

        newStock: {
            type: Number,
            required: true,
            min: 0,
        },

        reason: {
            type: String,
            required: true,
            trim: true,
            maxlength: 300,
        },

        adjustedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
    },
    {
        timestamps: true,
    }
);

inventoryLogSchema.index({ createdAt: -1 });
inventoryLogSchema.index({ product: 1, createdAt: -1 });

module.exports = mongoose.model("InventoryLog", inventoryLogSchema);


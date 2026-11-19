const mongoose = require("mongoose");

const productImageSchema = new mongoose.Schema(
    {
        url: {
            type: String,
            required: true,
            trim: true,
        },
        publicId: {
            type: String,
            default: "",
            trim: true,
        },
        altText: {
            type: String,
            default: "",
            trim: true,
        },
        isPrimary: {
            type: Boolean,
            default: false,
        },
        sortOrder: {
            type: Number,
            default: 0,
            min: 0,
        },
    },
    { _id: true }
);

const productVariantSchema = new mongoose.Schema(
    {
        sku: {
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
        colorCode: {
            type: String,
            default: "",
            trim: true,
        },
        stock: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
            validate: {
                validator: Number.isInteger,
                message: "Stock must be a whole number",
            },
        },
    },
    { _id: true }
);

const productSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Product name is required"],
            trim: true,
            maxlength: 150,
        },

        slug: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        sku: {
            type: String,
            required: [true, "Product SKU is required"],
            unique: true,
            uppercase: true,
            trim: true,
        },

        shortDescription: {
            type: String,
            trim: true,
            maxlength: 300,
            default: "",
        },

        description: {
            type: String,
            trim: true,
            maxlength: 10000,
            default: "",
        },

        collection: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Collection",
            required: true,
        },

        price: {
            type: Number,
            required: [true, "Selling price is required"],
            min: 0,
        },

        compareAtPrice: {
            type: Number,
            default: null,
            min: 0,
            validate: {
                validator: function (value) {
                    return value === null || value >= this.price;
                },
                message: "Original price must be greater than or equal to selling price",
            },
        },

        images: {
            type: [productImageSchema],
            default: [],
        },

        variants: {
            type: [productVariantSchema],
            default: [],
        },

        featured: {
            type: Boolean,
            default: false,
        },

        tags: {
            type: [String],
            default: [],
        },

        material: {
            type: String,
            trim: true,
            default: "",
        },

        fabric: {
            type: String,
            trim: true,
            default: "",
        },

        status: {
            type: String,
            enum: ["draft", "active", "archived"],
            default: "draft",
        },

        seo: {
            title: {
                type: String,
                trim: true,
                default: "",
            },
            description: {
                type: String,
                trim: true,
                default: "",
            },
        },
    },
    {
        timestamps: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true },
    }
);

// Safe when a query loads only some fields (e.g. .populate("product", "name slug")),
// in which case `variants` is undefined. Returns undefined instead of crashing.
productSchema.virtual("totalStock").get(function () {
    if (!Array.isArray(this.variants)) return undefined;

    return this.variants.reduce(
        (total, variant) => total + (variant.stock || 0),
        0
    );
});

// Safe when price / compareAtPrice were not loaded.
productSchema.virtual("discountPercentage").get(function () {
    if (
        typeof this.price !== "number" ||
        typeof this.compareAtPrice !== "number" ||
        !this.compareAtPrice ||
        this.compareAtPrice <= this.price
    ) {
        return 0;
    }

    return Math.round(
        ((this.compareAtPrice - this.price) / this.compareAtPrice) * 100
    );
});

module.exports = mongoose.model("Product", productSchema);
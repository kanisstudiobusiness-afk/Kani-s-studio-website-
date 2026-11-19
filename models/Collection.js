
const mongoose = require("mongoose");

const collectionSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Collection name is required"],
            trim: true,
            maxlength: 100,
        },

        slug: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        description: {
            type: String,
            trim: true,
            maxlength: 1500,
            default: "",
        },

        coverImage: {
            url: {
                type: String,
                default: "",
            },
            publicId: {
                type: String,
                default: "",
            },
            altText: {
                type: String,
                default: "",
            },
        },

        status: {
            type: String,
            enum: ["active", "inactive"],
            default: "active",
        },

        displayOrder: {
            type: Number,
            default: 0,
            min: 0,
        },

        seo: {
            title: {
                type: String,
                default: "",
            },
            description: {
                type: String,
                default: "",
            },
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("Collection", collectionSchema);


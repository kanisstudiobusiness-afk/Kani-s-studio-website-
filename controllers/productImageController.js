
const mongoose = require("mongoose");
const Product = require("../models/Product");
const cloudinary = require("../config/cloudinary");

const uploadToCloudinary = (file, folder) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder,
                resource_type: "image",
                transformation: [
                    { quality: "auto", fetch_format: "auto" },
                ],
            },
            (error, result) => {
                if (error) return reject(error);
                resolve(result);
            }
        );

        stream.end(file.buffer);
    });
};

const addProductImages = async (req, res) => {
    const uploadedImages = [];

    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID.",
            });
        }

        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Select at least one image to upload.",
            });
        }

        const product = await Product.findById(id);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found.",
            });
        }

        const folder = `kanis-studio/products/${product._id}`;

        for (const file of req.files) {
            const result = await uploadToCloudinary(file, folder);

            uploadedImages.push({
                url: result.secure_url,
                publicId: result.public_id,
                altText: `${product.name} - ${file.originalname}`,
                isPrimary: product.images.length === 0 &&
                    uploadedImages.length === 0,
                sortOrder: product.images.length + uploadedImages.length,
            });
        }

        product.images.push(...uploadedImages);

        await product.save();

        return res.status(201).json({
            success: true,
            message: "Product images uploaded successfully.",
            productId: product._id,
            totalImages: product.images.length,
            images: uploadedImages,
        });
    } catch (error) {
        // Remove newly uploaded Cloudinary images if saving fails.
        for (const image of uploadedImages) {
            try {
                await cloudinary.uploader.destroy(image.publicId);
            } catch (cleanupError) {
                console.error(
                    "Cloudinary cleanup failed:",
                    cleanupError.message
                );
            }
        }

        console.error("Product image upload error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to upload product images.",
        });
    }
};

module.exports = { addProductImages };


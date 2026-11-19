
const multer = require("multer");

const storage = multer.memoryStorage();

const fileFilter = (req, file, callback) => {
    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/avif",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
        return callback(
            new Error("Only JPEG, PNG, WEBP and AVIF images are allowed.")
        );
    }

    callback(null, true);
};

const uploadProductImages = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 8 * 1024 * 1024,
        files: 5,
    },
});

module.exports = uploadProductImages;


require("dotenv").config();

const mongoose = require("mongoose");
const connectDB = require("../config/db");
const User = require("../models/User");

(async () => {
    try {
        await connectDB();

        const result = await User.collection.updateMany(
            { role: "super_admin" },
            { $set: { role: "admin" } }
        );

        console.log("Existing accounts converted:", result.modifiedCount);

        const indexes = await User.collection.indexes();

        for (const index of indexes) {
            if (
                index.unique &&
                index.key?.role === 1 &&
                index.partialFilterExpression?.role === "super_admin"
            ) {
                await User.collection.dropIndex(index.name);
                console.log("Removed old Super Admin index:", index.name);
            }
        }

        console.log("Admin-only migration completed.");
    } catch (error) {
        console.error("Migration failed:", error.message);
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
})();

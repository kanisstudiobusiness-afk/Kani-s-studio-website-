const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true,
            maxlength: 100,
        },

        // Customers sign in with a username (no email needed).
        username: {
            type: String,
            required: [
                function () {
                    return this.role === "customer";
                },
                "Username is required",
            ],
            lowercase: true,
            trim: true,
            minlength: 3,
            maxlength: 30,
            match: [
                /^[a-z0-9_.]+$/,
                "Username may contain only letters, numbers, dots and underscores",
            ],
        },

        // Only admin accounts need an email. Customers do not have one.
        email: {
            type: String,
            required: [
                function () {
                    return this.role === "admin";
                },
                "Email is required for admin accounts",
            ],
            lowercase: true,
            trim: true,
            maxlength: 254,
        },

        password: {
            type: String,
            required: [true, "Password is required"],
            minlength: 8,
            select: false,
        },

        phone: {
            type: String,
            trim: true,
            default: null,
        },

        role: {
            type: String,
            enum: ["customer", "admin"],
            default: "customer",
        },

        // Legacy flag. There is no email verification any more, so it is always true.
        // Kept so any middleware that still reads it keeps working.
        isEmailVerified: {
            type: Boolean,
            default: true,
        },

        sessionVersion: {
            type: Number,
            default: 0,
            min: 0,
        },

        accountStatus: {
            type: String,
            enum: ["active", "suspended"],
            default: "active",
        },

        lastLogin: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// Unique only when the field actually exists. Customers have no email and admins
// have no username, so a plain unique index would treat the missing values as
// duplicates of each other.
userSchema.index(
    { email: 1 },
    {
        name: "email_unique_partial",
        unique: true,
        partialFilterExpression: { email: { $type: "string" } },
    }
);

userSchema.index(
    { username: 1 },
    {
        name: "username_unique_partial",
        unique: true,
        partialFilterExpression: { username: { $type: "string" } },
    }
);

// Hash password before saving
userSchema.pre("save", async function () {
    if (!this.isModified("password")) return;

    this.password = await bcrypt.hash(this.password, 12);
});

// Compare entered password with stored password hash
userSchema.methods.comparePassword = async function (enteredPassword) {
    return bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", userSchema);

module.exports = User;

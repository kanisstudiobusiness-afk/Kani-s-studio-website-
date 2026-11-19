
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

        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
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

        isEmailVerified: {
            type: Boolean,
            default: false,
        },

        // Email verification token
        emailVerificationTokenHash: {
            type: String,
            select: false,
            default: undefined,
        },

        emailVerificationExpires: {
            type: Date,
            select: false,
            default: undefined,
        },

        // Password reset token
        passwordResetTokenHash: {
            type: String,
            select: false,
            default: undefined,
        },

        passwordResetExpires: {
            type: Date,
            select: false,
            default: undefined,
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


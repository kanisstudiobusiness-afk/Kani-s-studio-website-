require("dotenv").config();

const mongoose = require("mongoose");
const readline = require("readline");
const connectDB = require("../config/db");
const User = require("../models/User");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

const ask = (q) => new Promise(resolve => rl.question(q, resolve));

const hidden = (q) => new Promise(resolve => {
    process.stdout.write(q);
    let value = "";
    const handler = (key) => {
        const char = key.toString();
        if (char === "\r" || char === "\n") {
            process.stdin.setRawMode(false);
            process.stdin.removeListener("data", handler);
            process.stdout.write("\n");
            resolve(value);
        } else if (char === "\u007f" || char === "\b") {
            value = value.slice(0, -1);
        } else {
            value += char;
        }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", handler);
});

(async () => {
    try {
        await connectDB();

        const email = (await ask("Admin email: ")).trim().toLowerCase();
        const user = await User.findOne({ email, role: "admin" }).select("+password");

        if (!user) throw new Error("Admin account not found.");

        const password = await hidden("Enter NEW password (hidden): ");
        const confirm = await hidden("Confirm NEW password (hidden): ");

        if (password.length < 12) throw new Error("Use at least 12 characters.");
        if (password !== confirm) throw new Error("Passwords do not match.");

        user.password = password;
        user.sessionVersion += 1;
        await user.save();

        console.log("\nAdmin password reset successfully.");
    } catch (error) {
        console.error("\nReset failed:", error.message);
    } finally {
        rl.close();
        await mongoose.disconnect();
    }
})();


require("dotenv").config();

const readline = require("readline");
const { stdin, stdout } = require("process");

const rl = readline.createInterface({
    input: stdin,
    output: stdout,
});

function ask(question) {
    return new Promise((resolve) => {
        rl.question(question, resolve);
    });
}

// Secure password input (characters are not displayed)
function askHidden(question) {
    return new Promise((resolve) => {
        stdout.write(question);

        let password = "";

        const onData = (char) => {
            char = char.toString();

            if (char === "\u0003") {
                stdout.write("\n");
                process.exit(1);
            }

            if (char === "\r" || char === "\n") {
                stdin.setRawMode(false);
                stdin.pause();
                stdin.removeListener("data", onData);
                stdout.write("\n");
                resolve(password);
                return;
            }

            if (char === "\u007f" || char === "\b") {
                password = password.slice(0, -1);
                return;
            }

            password += char;
        };

        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding("utf8");
        stdin.on("data", onData);
    });
}

async function changePassword() {
    try {
        console.log("\n================================");
        console.log("KANI'S STUDIO - PASSWORD CHANGE");
        console.log("================================\n");

        const email = (await ask("Admin email: "))
            .trim()
            .toLowerCase();

        const currentPassword = await askHidden(
            "Current password: "
        );

        const newPassword = await askHidden(
            "New password: "
        );

        const confirmPassword = await askHidden(
            "Confirm new password: "
        );

        if (!email || !currentPassword || !newPassword) {
            throw new Error("All fields are required.");
        }

        if (newPassword.length < 12) {
            throw new Error(
                "New password must contain at least 12 characters."
            );
        }

        if (newPassword !== confirmPassword) {
            throw new Error("New passwords do not match.");
        }

        if (newPassword === currentPassword) {
            throw new Error(
                "New password must be different from current password."
            );
        }

        const baseURL =
            process.env.API_BASE_URL || "http://127.0.0.1:5000";

        // Step 1: Admin login
        console.log("\nAuthenticating admin...");

        const loginResponse = await fetch(
            `${baseURL}/api/v1/auth/admin/login`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email,
                    password: currentPassword,
                }),
            }
        );

        const loginData = await loginResponse.json();

        if (!loginResponse.ok || !loginData.success) {
            throw new Error(
                loginData.message || "Admin login failed."
            );
        }

        const setCookies = loginResponse.headers.getSetCookie();

        if (!setCookies || setCookies.length === 0) {
            throw new Error("Admin authentication cookie was not received.");
        }

        const cookieHeader = setCookies
            .map((cookie) => cookie.split(";")[0])
            .join("; ");

        const csrfCookie = setCookies.find((cookie) =>
            cookie.startsWith("adminCsrfToken=")
        );

        if (!csrfCookie) {
            throw new Error("CSRF cookie was not received.");
        }

        const csrfToken = csrfCookie.split(";")[0].split("=")[1];

        console.log("Admin authentication successful.");

        // Step 2: Change password
        console.log("Updating password...");

        const passwordResponse = await fetch(
            `${baseURL}/api/v1/auth/admin/change-password`,
            {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Cookie: cookieHeader,
                    "X-CSRF-Token": csrfToken,
                },
                body: JSON.stringify({
                    currentPassword,
                    newPassword,
                }),
            }
        );

        const passwordData = await passwordResponse.json();

        if (!passwordResponse.ok || !passwordData.success) {
            throw new Error(
                passwordData.message || "Password update failed."
            );
        }

        console.log("\n================================");
        console.log("PASSWORD CHANGED SUCCESSFULLY");
        console.log("================================");
        console.log("Your Admin password is updated.");
        console.log("Please use your new password next time.");

    } catch (error) {
        console.error("\nPassword change failed:", error.message);
    } finally {
        rl.close();
    }
}

changePassword();


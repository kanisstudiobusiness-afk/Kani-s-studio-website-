const readline = require("readline");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

const ask = (q) => new Promise(resolve => rl.question(q, resolve));

const askPassword = () => new Promise(resolve => {
    process.stdout.write("Admin password (hidden): ");

    if (!process.stdin.isTTY) {
        rl.question("", resolve);
        return;
    }

    process.stdin.setRawMode(true);
    let password = "";

    const onData = data => {
        const char = data.toString();

        if (char === "\u0003") process.exit(1);

        if (char === "\r" || char === "\n") {
            process.stdin.setRawMode(false);
            process.stdin.removeListener("data", onData);
            process.stdout.write("\n");
            resolve(password);
        } else if (char === "\u007f" || char === "\b") {
            password = password.slice(0, -1);
        } else {
            password += char;
        }
    };

    process.stdin.on("data", onData);
});

async function testProfile() {
    try {
        const base = "http://127.0.0.1:5000/api/v1/auth/admin";

        const email = (await ask("Admin email: ")).trim().toLowerCase();
        const password = await askPassword();

        const loginResponse = await fetch(base + "/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
        });

        const login = await loginResponse.json();

        if (!loginResponse.ok) {
            console.log("Login failed:", login.message);
            return;
        }

        const cookies = loginResponse.headers.getSetCookie();
        const cookieHeader = cookies
            .map(cookie => cookie.split(";")[0])
            .join("; ");

        if (!cookies.some(c => c.startsWith("adminToken="))) {
            console.log("Admin authentication cookie missing.");
            return;
        }

        const csrfCookie = cookies.find(c => c.startsWith("adminCsrfToken="));
        const csrfToken = csrfCookie
            ? decodeURIComponent(csrfCookie.split(";")[0].split("=").slice(1).join("="))
            : "";

        const response = await fetch(base + "/me", {
            method: "GET",
            headers: { Cookie: cookieHeader },
        });

        const result = await response.json();

        if (!response.ok) {
            console.log("Profile request failed:", result.message);
            return;
        }

        console.log("\n====================================");
        console.log("ADMIN PROFILE VERIFIED!");
        console.log("====================================");
        console.log("Name:", result.admin.name);
        console.log("Email:", result.admin.email);
        console.log("Phone:", result.admin.phone || "Not added");
        console.log("Role:", result.admin.role);
        console.log("Email verified:", result.admin.isEmailVerified);
        console.log("Last login:", result.admin.lastLogin);
        console.log("Account created:", result.admin.createdAt);
        console.log("Admin cookie:", "VALID");
        console.log("CSRF cookie:", csrfToken ? "SET" : "MISSING");

    } catch (error) {
        console.error("Profile test error:", error.message);
    } finally {
        rl.close();
    }
}

testProfile();

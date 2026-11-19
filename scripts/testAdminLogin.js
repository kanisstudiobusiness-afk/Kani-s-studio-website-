const readline = require("readline");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

const ask = (question) =>
    new Promise((resolve) => rl.question(question, resolve));

const askPassword = () =>
    new Promise((resolve) => {
        process.stdout.write("Password (hidden): ");

        if (!process.stdin.isTTY) {
            rl.question("", resolve);
            return;
        }

        process.stdin.setRawMode(true);
        let password = "";

        const onData = (data) => {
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

async function testLogin() {
    try {
        const email = (await ask("Admin email: ")).trim().toLowerCase();
        const password = await askPassword();

        const response = await fetch(
            "http://127.0.0.1:5000/api/v1/auth/admin/login",
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
            }
        );

        const result = await response.json();

        if (!response.ok) {
            console.log("Login failed:", result.message);
            return;
        }

        const cookies = response.headers.getSetCookie();
        const names = cookies.map(cookie => cookie.split("=")[0]);

        console.log("\nADMIN LOGIN SUCCESSFUL");
        console.log("Name:", result.admin?.name);
        console.log("Email:", result.admin?.email);
        console.log("Role:", result.admin?.role);
        console.log("Admin cookie:", names.includes("adminToken") ? "SET" : "MISSING");
        console.log("CSRF cookie:", names.includes("adminCsrfToken") ? "SET" : "MISSING");
    } catch (error) {
        console.error("Login test error:", error.message);
    } finally {
        rl.close();
    }
}

testLogin();

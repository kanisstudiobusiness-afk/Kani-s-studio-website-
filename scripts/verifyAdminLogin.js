
const readline = require("readline");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

function ask(question) {
    return new Promise((resolve) => rl.question(question, resolve));
}

function askHidden(question) {
    return new Promise((resolve) => {
        process.stdout.write(question);
        let value = "";

        const onData = (char) => {
            if (char === "\u0003") process.exit(1);

            if (char === "\r" || char === "\n") {
                process.stdin.setRawMode(false);
                process.stdin.pause();
                process.stdin.removeListener("data", onData);
                process.stdout.write("\n");
                resolve(value);
                return;
            }

            if (char === "\u007f" || char === "\b") {
                value = value.slice(0, -1);
            } else {
                value += char;
            }
        };

        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", onData);
    });
}

async function verifyLogin() {
    try {
        console.log("\nKANI'S STUDIO - LOGIN VERIFICATION\n");

        const email = (await ask("Admin email: ")).trim();
        const password = await askHidden("New password: ");

        const response = await fetch(
            "http://127.0.0.1:5000/api/v1/auth/admin/login",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ email, password }),
            }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
            console.log("Login verification failed.");
            console.log(data.message || "Invalid login.");
            return;
        }

        console.log("\nLOGIN VERIFIED SUCCESSFULLY");
        console.log("Admin:", data.admin.name);
        console.log("Role:", data.admin.role);
        console.log("JWT received securely. Token not displayed.");

    } catch (error) {
        console.log("Verification error:", error.message);
    } finally {
        rl.close();
    }
}

verifyLogin();


require("dotenv").config();

const readline = require("readline");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

const cookieJar = new Map();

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
            } else if (char === "\u007f" || char === "\b") {
                value = value.slice(0, -1);
            } else {
                value += char;
            }
        };

        if (!process.stdin.isTTY) {
            rl.question("", resolve);
            return;
        }

        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", onData);
    });
}

async function apiRequest(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();

    const cookieHeader = [...cookieJar.entries()]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");

    const headers = {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    };

    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
        const csrfToken = cookieJar.get("adminCsrfToken");
        if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
    }

    const response = await fetch(`${options.baseURL}/api/v1${path}`, {
        method,
        headers,
        ...(options.body ? { body: options.body } : {}),
    });

    const setCookies = response.headers.getSetCookie
        ? response.headers.getSetCookie()
        : [];

    for (const cookie of setCookies) {
        const firstPart = cookie.split(";")[0];
        const separator = firstPart.indexOf("=");

        if (separator > 0) {
            const name = firstPart.slice(0, separator).trim();
            const value = firstPart.slice(separator + 1).trim();
            if (value) cookieJar.set(name, value);
            else cookieJar.delete(name);
        }
    }

    const data = await response.json();

    if (!response.ok || data.success === false) {
        throw new Error(data.message || `HTTP ${response.status}`);
    }

    return data;
}

async function testCollections() {
    try {
        const baseURL =
            process.env.API_BASE_URL || "http://127.0.0.1:5000";

        console.log("\nKANI'S STUDIO - COLLECTION TEST\n");

        const email = (await ask("Admin email: "))
            .trim()
            .toLowerCase();

        const password = await askHidden("Admin password: ");

        await apiRequest("/auth/admin/login", {
            baseURL,
            method: "POST",
            body: JSON.stringify({ email, password }),
        });

        if (!cookieJar.has("adminToken") || !cookieJar.has("adminCsrfToken")) {
            throw new Error("Admin authentication cookies were not set.");
        }

        console.log("\nAdmin authenticated.");

        const uniqueSlug = `test-collection-${Date.now()}`;

        const collectionData = await apiRequest("/collections", {
            baseURL,
            method: "POST",
            body: JSON.stringify({
                name: "Test Collection",
                slug: uniqueSlug,
                description: "Temporary collection API test",
                status: "active",
                displayOrder: 1,
            }),
        });

        const collection = collectionData.collection;

        if (!collection || !collection._id) {
            throw new Error("Collection creation response did not contain an ID.");
        }

        console.log("\nCOLLECTION CREATED SUCCESSFULLY");
        console.log("Name:", collection.name);
        console.log("Slug:", collection.slug);
        console.log("ID:", collection._id);

        const listData = await apiRequest("/collections", { baseURL });

        console.log("\nCOLLECTION DATABASE TEST SUCCESSFUL");
        console.log("Total collections:", listData.count);

        const publicData = await apiRequest("/collections/store", { baseURL });

        console.log("Public active collections:", publicData.count);
        console.log("\nAll collection tests passed.");
    } catch (error) {
        console.error("\nCollection test failed:", error.message);
        process.exitCode = 1;
    } finally {
        rl.close();
    }
}

testCollections();

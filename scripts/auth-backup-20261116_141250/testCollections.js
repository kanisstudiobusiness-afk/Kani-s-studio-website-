
require("dotenv").config();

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
            if (char === "\u0003") {
                process.stdout.write("\n");
                process.exit(1);
            }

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

async function testCollections() {
    try {
        const baseURL =
            process.env.API_BASE_URL || "http://127.0.0.1:5000";

        console.log("\nKANI'S STUDIO - COLLECTION TEST\n");

        const email = (await ask("Admin email: "))
            .trim()
            .toLowerCase();

        const password = await askHidden("Admin password: ");

        // 1. Authenticate Admin
        const loginResponse = await fetch(
            `${baseURL}/api/v1/auth/admin/login`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ email, password }),
            }
        );

        const loginData = await loginResponse.json();

        if (!loginResponse.ok || !loginData.success) {
            throw new Error(loginData.message || "Login failed");
        }

        const token = loginData.token;

        console.log("\nAdmin authenticated.");

        // 2. Create sample collection
        const uniqueSlug = `test-collection-${Date.now()}`;

        const collectionResponse = await fetch(
            `${baseURL}/api/v1/collections`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    name: "Test Collection",
                    slug: uniqueSlug,
                    description: "Temporary collection API test",
                    status: "active",
                    displayOrder: 1,
                }),
            }
        );

        const collectionData = await collectionResponse.json();

        if (!collectionResponse.ok || !collectionData.success) {
            throw new Error(
                collectionData.message || "Collection creation failed"
            );
        }

        const collectionId = collectionData.collection._id;

        console.log("\nCOLLECTION CREATED SUCCESSFULLY");
        console.log("Name:", collectionData.collection.name);
        console.log("Slug:", collectionData.collection.slug);
        console.log("ID:", collectionId);

        // 3. Retrieve all admin collections
        const listResponse = await fetch(
            `${baseURL}/api/v1/collections`,
            {
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            }
        );

        const listData = await listResponse.json();

        if (!listResponse.ok || !listData.success) {
            throw new Error(
                listData.message || "Collection retrieval failed"
            );
        }

        console.log("\nCOLLECTION DATABASE TEST SUCCESSFUL");
        console.log("Total collections:", listData.count);

        // 4. Check public collection endpoint
        const publicResponse = await fetch(
            `${baseURL}/api/v1/collections/store`
        );

        const publicData = await publicResponse.json();

        if (!publicResponse.ok || !publicData.success) {
            throw new Error(
                publicData.message || "Public collection retrieval failed"
            );
        }

        console.log(
            "Public active collections:",
            publicData.count
        );

        console.log("\nAll collection tests passed.");

    } catch (error) {
        console.error("\nCollection test failed:", error.message);
    } finally {
        rl.close();
    }
}

testCollections();


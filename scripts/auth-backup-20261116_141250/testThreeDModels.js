
const readline = require("readline");

const BASE_URL = "http://127.0.0.1:5000/api/v1";
const DEFAULT_PRODUCT_ID = "6af976c981c74c7a6f56b7b6";

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
});

function ask(question) {
    return new Promise((resolve) => {
        rl.question(question, (answer) => resolve(answer.trim()));
    });
}

async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
        method: options.method || "GET",
        headers: {
            "Content-Type": "application/json",
            ...(options.token
                ? { Authorization: `Bearer ${options.token}` }
                : {}),
        },
        ...(options.body ? { body: options.body } : {}),
    });

    const result = await response.json();

    if (!response.ok || result.success === false) {
        throw new Error(
            result.message || `HTTP ${response.status}`
        );
    }

    return result;
}

function findToken(data) {
    if (!data || typeof data !== "object") return null;

    if (typeof data.token === "string") return data.token;
    if (typeof data.accessToken === "string") return data.accessToken;

    for (const value of Object.values(data)) {
        if (value && typeof value === "object") {
            const found = findToken(value);
            if (found) return found;
        }
    }

    return null;
}

function findProduct(data, productId) {
    if (!data || typeof data !== "object") return null;

    if (
        String(data._id) === productId &&
        Array.isArray(data.images)
    ) {
        return data;
    }

    for (const value of Object.values(data)) {
        if (value && typeof value === "object") {
            const found = findProduct(value, productId);
            if (found) return found;
        }
    }

    return null;
}

async function main() {
    try {
        console.log("\n======================================");
        console.log("       3D MODEL MANAGEMENT TEST");
        console.log("======================================");

        // STEP 1: LOGIN
        const email = await ask("\nAdmin email: ");
        const password = await ask("Admin password: ");

        if (!email || !password) {
            throw new Error("Email and password are required");
        }

        console.log("\n[1] Logging in Admin...");

        const login = await apiRequest("/auth/admin/login", {
            method: "POST",
            body: JSON.stringify({ email, password }),
        });

        const token = findToken(login);

        if (!token) {
            throw new Error("Authentication token missing in login response");
        }

        console.log("ADMIN LOGIN SUCCESSFUL");

        // STEP 2: PRODUCT
        const enteredId = await ask(
            `\nProduct ID (press Enter for ${DEFAULT_PRODUCT_ID}): `
        );

        const productId = enteredId || DEFAULT_PRODUCT_ID;

        console.log("\n[2] Retrieving product...");

        const productResponse = await apiRequest(
            `/products/${productId}`,
            { token }
        );

        const product = findProduct(productResponse, productId);

        if (!product) {
            throw new Error("Product not found or image data missing");
        }

        console.log("\nPRODUCT FOUND");
        console.log(`Name: ${product.name}`);
        console.log(`SKU: ${product.sku}`);
        console.log(`Available images: ${product.images.length}`);

        if (!product.images.length) {
            console.log("Add product images before creating a 3D request.");
            return;
        }

        // STEP 3: IMAGE SELECTION
        console.log("\n[3] Available images:");

        product.images.forEach((image, index) => {
            console.log(
                `${index + 1}. ${image.altText || "Product image"}`
            );
            console.log(`   ID: ${image._id}`);
        });

        const selection = await ask(
            "\nEnter image numbers (example: 1,2): "
        );

        const indexes = [
            ...new Set(
                selection.split(",").map((value) => Number(value.trim()))
            ),
        ];

        if (
            indexes.length < 1 ||
            indexes.length > 5 ||
            indexes.some(
                (number) =>
                    !Number.isInteger(number) ||
                    number < 1 ||
                    number > product.images.length
            )
        ) {
            throw new Error("Invalid image selection");
        }

        const sourceImageIds = indexes.map(
            (number) => product.images[number - 1]._id
        );

        // STEP 4: CREATE REQUEST
        console.log("\n[4] Creating 3D generation request...");

        const result = await apiRequest(
            `/3d-models/admin/products/${productId}`,
            {
                method: "POST",
                token,
                body: JSON.stringify({ sourceImageIds }),
            }
        );

        const record = result.data;

        if (!record || !record._id) {
            throw new Error("3D request record was not returned");
        }

        console.log("\n======================================");
        console.log("       3D REQUEST CREATED");
        console.log("======================================");

        console.log(`Product: ${product.name}`);
        console.log(`Request ID: ${record._id}`);
        console.log(`Selected images: ${sourceImageIds.length}`);
        console.log(`Status: ${record.status}`);

        console.log("\n3D MODEL DATABASE TEST SUCCESSFUL");
        console.log("No AI model generation was triggered.");

        console.log("\n======================================");
        console.log("       ALL TESTS PASSED");
        console.log("======================================");

    } catch (error) {
        console.error("\n3D MODEL TEST FAILED:", error.message);
    } finally {
        rl.close();
    }
}

main();


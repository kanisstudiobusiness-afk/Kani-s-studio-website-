
const readline = require("readline");
const http = require("http");
const https = require("https");

const BASE_URL = "http://127.0.0.1:5000/api/v1";

function ask(question, hidden = false) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });

        if (!hidden || !process.stdin.isTTY) {
            rl.question(question, (answer) => {
                rl.close();
                resolve(answer);
            });
            return;
        }

        process.stdout.write(question);
        process.stdin.setRawMode(true);
        process.stdin.resume();

        let answer = "";

        const onData = (char) => {
            char = char.toString();

            if (char === "\r" || char === "\n") {
                process.stdin.setRawMode(false);
                process.stdin.pause();
                process.stdin.removeListener("data", onData);
                rl.close();
                process.stdout.write("\n");
                resolve(answer);
            } else if (char === "\u0003") {
                process.exit();
            } else if (char === "\u007f") {
                answer = answer.slice(0, -1);
            } else {
                answer += char;
            }
        };

        process.stdin.on("data", onData);
    });
}

const cookieJar = new Map();

async function request(endpoint, method = "GET", body = null, _legacyToken = null) {
    const url = `${BASE_URL}${endpoint}`;
    const upperMethod = method.toUpperCase();

    const cookieHeader = [...cookieJar.entries()]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");

    const headers = {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    };

    const isAdminRequest =
        endpoint.startsWith("/auth/admin") ||
        endpoint.startsWith("/products") ||
        endpoint.startsWith("/collections") ||
        endpoint.startsWith("/inventory") ||
        endpoint.startsWith("/orders/admin");

    if (!["GET", "HEAD", "OPTIONS"].includes(upperMethod)) {
        const csrfName = isAdminRequest
            ? "adminCsrfToken"
            : "customerCsrfToken";

        const csrfToken = cookieJar.get(csrfName);

        if (csrfToken) {
            headers["X-CSRF-Token"] = csrfToken;
        }
    }

    const response = await fetch(url, {
        method: upperMethod,
        headers,
        ...(body !== null ? { body: JSON.stringify(body) } : {}),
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

    const responseText = await response.text();
    let data = {};

    try {
        data = responseText ? JSON.parse(responseText) : {};
    } catch {
        data = { message: responseText };
    }

    return {
        status: response.status,
        data,
    };
}
async function main() {
    try {
        console.log("\nKANI'S STUDIO PRODUCT API TEST\n");

        const email = await ask("Admin Email: ");
        const password = await ask("Admin Password: ", true);

        // LOGIN
        const login = await request("/auth/admin/login", "POST", {
            email,
            password,
        });

        if (login.status < 200 || login.status >= 300) {
            throw new Error(
                login.data.message || "Admin login failed"
            );
        }

        if (!cookieJar.has("adminToken") || !cookieJar.has("adminCsrfToken")) {
            throw new Error("Admin authentication cookies were not set.");
        }

        const token = true; // Legacy argument; authentication uses cookies.
        console.log("\nADMIN LOGIN SUCCESSFUL");

        // GET COLLECTIONS
        const collections = await request(
            "/collections",
            "GET",
            null,
            token
        );

        if (
            collections.status < 200 ||
            collections.status >= 300
        ) {
            throw new Error(
                collections.data.message || "Unable to retrieve collections"
            );
        }

        const collectionList =
            collections.data.collections ||
            collections.data.data?.collections ||
            collections.data.data ||
            [];

        if (!Array.isArray(collectionList) || collectionList.length === 0) {
            throw new Error("Create a collection before testing products.");
        }

        const collection = collectionList[0];

        // CREATE PRODUCT
        const timestamp = Date.now();

        const productData = {
            name: "Test Boutique Dress",
            slug: `test-boutique-dress-${timestamp}`,
            sku: `KST-${timestamp}`,
            shortDescription: "Temporary product API test",
            description: "Test product created through the Product API.",
            collection: collection._id || collection.id,
            images: [],
            price: 1499,
            compareAtPrice: 1999,
            variants: [
                {
                    sku: `KST-S-${timestamp}`,
                    size: "S",
                    color: "Black",
                    stock: 5,
                },
                {
                    sku: `KST-M-${timestamp}`,
                    size: "M",
                    color: "Black",
                    stock: 8,
                },
            ],
            featured: true,
            tags: ["test", "boutique"],
            material: "Cotton",
            status: "active",
        };

        const created = await request(
            "/products",
            "POST",
            productData,
            token
        );

        if (created.status < 200 || created.status >= 300) {
            throw new Error(
                created.data.message ||
                JSON.stringify(created.data)
            );
        }

        const product =
            created.data.product ||
            created.data.data?.product ||
            created.data.data ||
            created.data;

        console.log("\nPRODUCT CREATED SUCCESSFULLY");
        console.log("Name:", product.name || productData.name);
        console.log("SKU:", product.sku || productData.sku);
        console.log("ID:", product._id || product.id || "Check API response");
        console.log("Price:", product.price ?? productData.price);
        console.log("Collection:", collection.name);
        console.log("Variants:", productData.variants.length);

        // GET ADMIN PRODUCTS
        const allProducts = await request(
            "/products",
            "GET",
            null,
            token
        );

        if (
            allProducts.status < 200 ||
            allProducts.status >= 300
        ) {
            throw new Error("Admin product listing failed");
        }

        const productList =
            allProducts.data.products ||
            allProducts.data.data?.products ||
            allProducts.data.data ||
            [];

        // GET PUBLIC PRODUCTS
        const publicProducts = await request("/products/store");

        if (
            publicProducts.status < 200 ||
            publicProducts.status >= 300
        ) {
            throw new Error("Public product listing failed");
        }

        console.log("\nPRODUCT DATABASE TEST SUCCESSFUL");
        console.log("Admin product count:", productList.length);
        console.log(
            "Public API response:",
            publicProducts.data.message || "Successful"
        );

        console.log("\nALL PRODUCT TESTS PASSED");

    } catch (error) {
        console.error("\nPRODUCT TEST FAILED:", error.message);
        process.exitCode = 1;
    }
}

main();




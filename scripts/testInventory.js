
const readline = require("readline");
const http = require("http");
const https = require("https");

const BASE_URL = "http://127.0.0.1:5000/api/v1";
const TEST_PRODUCT_ID = "6af976c981c74c7a6f56b7b6";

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
} catch {
    reject(new Error("Server returned invalid JSON"));
}
                });
            }
        );

req.on("timeout", () => {
    req.destroy(new Error("Request timed out"));
});

req.on("error", reject);

if (body) {
    req.write(JSON.stringify(body));
}

req.end();
    });
}

function unwrap(value) {
    let result = value;

    for (let i = 0; i < 4; i++) {
        if (!result || typeof result !== "object" || Array.isArray(result)) {
            break;
        }

        if (result.product) {
            result = result.product;
        } else if (result.data && !Array.isArray(result.data)) {
            result = result.data;
        } else {
            break;
        }
    }

    return result;
}

function extractList(response, keys) {
    const candidates = [
        response,
        response?.data,
        response?.data?.data,
    ];

    for (const candidate of candidates) {
        if (Array.isArray(candidate)) return candidate;

        if (candidate && typeof candidate === "object") {
            for (const key of keys) {
                if (Array.isArray(candidate[key])) {
                    return candidate[key];
                }
            }
        }
    }

    return [];
}

function ensureSuccess(response, message) {
    if (response.status < 200 || response.status >= 300) {
        throw new Error(
            response.data?.message ||
            response.data?.error ||
            message
        );
    }
}

async function main() {
    try {
        console.log("\nKANI'S STUDIO INVENTORY API TEST\n");

        const email = await ask("Super Admin Email: ");
        const password = await ask("Super Admin Password: ", true);

        // 1. SUPER ADMIN LOGIN
        const login = await request("/auth/admin/login", "POST", {
            email,
            password,
        });

        ensureSuccess(login, "Super Admin login failed");

        const token =
            login.data.token ||
            login.data.accessToken ||
            login.data.data?.token ||
            login.data.data?.accessToken;

        if (!token) {
            throw new Error("Login succeeded, but JWT was not found.");
        }

        console.log("\nSUPER ADMIN LOGIN SUCCESSFUL");

        // 2. GET INVENTORY
        const inventory = await request(
            "/inventory",
            "GET",
            null,
            token
        );

        ensureSuccess(inventory, "Inventory listing failed");

        console.log("\nINVENTORY LIST SUCCESSFUL");

        const inventoryList = extractList(inventory.data, [
            "inventory",
            "products",
            "items",
            "results",
        ]);

        console.log("Inventory records returned:", inventoryList.length);

        // 3. GET LOW STOCK
        const lowStock = await request(
            "/inventory/low-stock",
            "GET",
            null,
            token
        );

        ensureSuccess(lowStock, "Low-stock listing failed");

        console.log("\nLOW-STOCK CHECK SUCCESSFUL");

        const lowStockList = extractList(lowStock.data, [
            "lowStock",
            "products",
            "variants",
            "items",
            "results",
        ]);

        console.log("Low-stock records returned:", lowStockList.length);

        // 4. FIND THE EXISTING TEST PRODUCT
        const productResponse = await request(
            `/products/${TEST_PRODUCT_ID}`,
            "GET",
            null,
            token
        );

        ensureSuccess(productResponse, "Unable to retrieve test product");

        const product = unwrap(productResponse.data);

        if (!product || !Array.isArray(product.variants)) {
            throw new Error(
                "Product was found, but its variants were not returned."
            );
        }

        if (product.status === "archived") {
            throw new Error("The test product is archived.");
        }

        if (product.variants.length === 0) {
            throw new Error("The test product has no variants.");
        }

        const variant = product.variants[0];

        const productId = product._id || product.id;
        const variantId = variant._id || variant.id;

        if (!productId || !variantId) {
            throw new Error("Product or variant ID is missing.");
        }

        const originalStock = Number(variant.stock);

        if (!Number.isInteger(originalStock) || originalStock < 0) {
            throw new Error("Variant stock value is invalid.");
        }

        console.log("\nTEST PRODUCT FOUND");
        console.log("Product:", product.name);
        console.log("SKU:", variant.sku);
        console.log("Size:", variant.size);
        console.log("Color:", variant.color);
        console.log("Initial stock:", originalStock);

        // 5. ADD ONE UNIT
        const addResponse = await request(
            `/inventory/${productId}/variants/${variantId}/adjust`,
            "PATCH",
            {
                operation: "add",
                quantity: 1,
                reason: "Automated inventory API test - stock addition",
            },
            token
        );

        ensureSuccess(addResponse, "Stock addition failed");

        console.log("\nSTOCK ADDITION SUCCESSFUL");

        // 6. REMOVE ONE UNIT TO RESTORE ORIGINAL STOCK
        const removeResponse = await request(
            `/inventory/${productId}/variants/${variantId}/adjust`,
            "PATCH",
            {
                operation: "remove",
                quantity: 1,
                reason: "Automated inventory API test - stock restoration",
            },
            token
        );

        ensureSuccess(removeResponse, "Stock removal failed");

        console.log("STOCK REMOVAL SUCCESSFUL");

        // 7. VERIFY FINAL STOCK
        const verifyResponse = await request(
            `/products/${productId}`,
            "GET",
            null,
            token
        );

        ensureSuccess(verifyResponse, "Final stock verification failed");

        const verifiedProduct = unwrap(verifyResponse.data);

        const verifiedVariant = verifiedProduct.variants?.find(
            (item) =>
                String(item._id || item.id) === String(variantId)
        );

        if (!verifiedVariant) {
            throw new Error("Unable to find the adjusted variant.");
        }

        const finalStock = Number(verifiedVariant.stock);

        console.log("\nSTOCK VERIFICATION");
        console.log("Original stock:", originalStock);
        console.log("Final stock:", finalStock);

        if (finalStock !== originalStock) {
            throw new Error(
                "Stock did not return to its original value."
            );
        }

        console.log("Stock correctly restored.");

        // 8. GET INVENTORY HISTORY
        const history = await request(
            `/inventory/${productId}/history`,
            "GET",
            null,
            token
        );

        ensureSuccess(history, "Inventory history retrieval failed");

        const historyList = extractList(history.data, [
            "history",
            "logs",
            "inventoryLogs",
            "items",
            "results",
        ]);

        console.log("\nINVENTORY HISTORY SUCCESSFUL");
        console.log("History records returned:", historyList.length);

        console.log("\n==================================");
        console.log("ALL INVENTORY TESTS PASSED");
        console.log("==================================");

    } catch (error) {
        console.error("\nINVENTORY TEST FAILED:", error.message);
        process.exitCode = 1;
    }
}

main();



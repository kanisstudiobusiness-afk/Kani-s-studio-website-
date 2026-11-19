
const readline = require("readline");
const http = require("http");
const https = require("https");

const BASE_URL = "http://127.0.0.1:5000/api/v1";
const TEST_PRODUCT_SLUG = "test-boutique-dress-1794733769679";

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
function ensureSuccess(response, message) {
    if (response.status < 200 || response.status >= 300) {
        throw new Error(
            response.data?.message ||
            response.data?.error ||
            message
        );
    }
}

function unwrap(value) {
    let result = value;

    for (let i = 0; i < 5; i++) {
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

function getCart(response) {
    let result = response?.cart || response?.data?.cart;

    if (!result && response?.data?.data) {
        result = response.data.data.cart || response.data.data;
    }

    return result || { items: [] };
}

async function main() {
    try {
        console.log("\nKANI'S STUDIO SHOPPING CART API TEST\n");

        const email = await ask("Customer Email: ");
        const password = await ask("Customer Password: ", true);

        // 1. CUSTOMER LOGIN
        const login = await request(
            "/auth/customer/login",
            "POST",
            { email, password }
        );

        ensureSuccess(login, "Customer login failed");

        if (!cookieJar.has("customerToken") || !cookieJar.has("customerCsrfToken")) {
            throw new Error("Customer authentication cookies were not set.");
        }

        const token = true; // Legacy argument; authentication uses cookies.
        console.log("\nCUSTOMER LOGIN SUCCESSFUL");

        // 2. GET TEST PRODUCT
        const productResponse = await request(
            `/products/store/${TEST_PRODUCT_SLUG}`
        );

        ensureSuccess(productResponse, "Unable to retrieve test product");

        const product = unwrap(productResponse.data);

        if (!product || !Array.isArray(product.variants)) {
            throw new Error("Product or product variants were not returned.");
        }

        const variant = product.variants.find(
            (item) =>
                item.size === "S" &&
                item.color === "Black"
        );

        if (!variant) {
            throw new Error("Black, size S variant was not found.");
        }

        const productId = product._id || product.id;
        const variantId = variant._id || variant.id;

        if (!productId || !variantId) {
            throw new Error("Product or variant ID is missing.");
        }

        console.log("\nTEST PRODUCT FOUND");
        console.log("Product:", product.name);
        console.log("Size:", variant.size);
        console.log("Color:", variant.color);
        console.log("Price:", product.price);
        console.log("Available stock:", variant.stock);

        if (variant.stock < 2) {
            throw new Error("At least 2 units are required for this test.");
        }

        const itemEndpoint =
            `/cart/items/${productId}/${variantId}`;

        // 3. CLEAR OLD TEST CART ITEMS
        const initialClear = await request(
            "/cart",
            "DELETE",
            null,
            token
        );

        ensureSuccess(initialClear, "Unable to prepare the test cart");

        console.log("\nTEST CART PREPARED");

        // 4. ADD ITEM
        const add = await request(
            "/cart/items",
            "POST",
            {
                productId,
                variantId,
                quantity: 1,
            },
            token
        );

        ensureSuccess(add, "Adding product to cart failed");

        console.log("\nADD TO CART SUCCESSFUL");

        // 5. VIEW CART
        const view = await request(
            "/cart",
            "GET",
            null,
            token
        );

        ensureSuccess(view, "Viewing cart failed");

        const viewCart = getCart(view.data);

        if (!Array.isArray(viewCart.items) || viewCart.items.length !== 1) {
            throw new Error("Expected exactly one item in the cart.");
        }

        console.log("VIEW CART SUCCESSFUL");
        console.log("Cart items:", viewCart.items.length);

        // 6. UPDATE QUANTITY TO 2
        const update = await request(
            itemEndpoint,
            "PATCH",
            { quantity: 2 },
            token
        );

        ensureSuccess(update, "Updating cart quantity failed");

        console.log("\nUPDATE QUANTITY SUCCESSFUL");

        // 7. VERIFY QUANTITY AND SUBTOTAL
        const verify = await request(
            "/cart",
            "GET",
            null,
            token
        );

        ensureSuccess(verify, "Cart verification failed");

        const verifiedCart = getCart(verify.data);
        const verifiedItem = verifiedCart.items?.find(
            (item) =>
                String(item.productId) === String(productId) &&
                String(item.variantId) === String(variantId)
        );

        if (!verifiedItem || verifiedItem.quantity !== 2) {
            throw new Error("Cart quantity verification failed.");
        }

        const expectedSubtotal = Number(product.price) * 2;

        if (Number(verifiedCart.subtotal) !== expectedSubtotal) {
            throw new Error(
                `Subtotal mismatch. Expected ${expectedSubtotal}, received ${verifiedCart.subtotal}`
            );
        }

        console.log("QUANTITY VERIFIED:", verifiedItem.quantity);
        console.log("SUBTOTAL VERIFIED: â‚¹" + verifiedCart.subtotal);

        // 8. REMOVE ITEM
        const remove = await request(
            itemEndpoint,
            "DELETE",
            null,
            token
        );

        ensureSuccess(remove, "Removing cart item failed");

        console.log("\nREMOVE ITEM SUCCESSFUL");

        // 9. VERIFY EMPTY CART
        const emptyCheck = await request(
            "/cart",
            "GET",
            null,
            token
        );

        ensureSuccess(emptyCheck, "Empty cart verification failed");

        const emptyCart = getCart(emptyCheck.data);

        if (emptyCart.items?.length !== 0) {
            throw new Error("Cart should be empty after item removal.");
        }

        console.log("EMPTY CART VERIFIED");

        // 10. TEST CLEAR CART
        const addAgain = await request(
            "/cart/items",
            "POST",
            {
                productId,
                variantId,
                quantity: 1,
            },
            token
        );

        ensureSuccess(addAgain, "Unable to add item for clear-cart test");

        const clear = await request(
            "/cart",
            "DELETE",
            null,
            token
        );

        ensureSuccess(clear, "Clear cart operation failed");

        const finalCheck = await request(
            "/cart",
            "GET",
            null,
            token
        );

        ensureSuccess(finalCheck, "Final cart verification failed");

        const finalCart = getCart(finalCheck.data);

        if (finalCart.items?.length !== 0) {
            throw new Error("Clear cart verification failed.");
        }

        console.log("CLEAR CART SUCCESSFUL");

        console.log("\n==================================");
        console.log("ALL SHOPPING CART TESTS PASSED");
        console.log("==================================");

    } catch (error) {
        console.error("\nCART TEST FAILED:", error.message);
        process.exitCode = 1;
    }
}

main();




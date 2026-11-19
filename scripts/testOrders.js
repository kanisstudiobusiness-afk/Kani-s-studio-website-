
const readline = require("readline");

const BASE_URL = "http://127.0.0.1:5000/api/v1";
const TEST_PRODUCT_ID = "6af976c981c74c7a6f56b7b6";

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

function ask(question) {
    return new Promise((resolve) => {
        rl.question(question, (answer) => {
            resolve(answer.trim());
        });
    });
}

const cookieJar = new Map();

async function request(path, options = {}) {
    const { headers = {}, token: _legacyToken, ...fetchOptions } = options;
    const method = fetchOptions.method || "GET";

    console.log(`\n[API] ${method} ${path}`);

    const cookieHeader = [...cookieJar.entries()]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");

    const requestHeaders = {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        ...headers,
    };

    if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) {
        const isAdminRequest =
            path.startsWith("/orders/admin") ||
            path.startsWith("/auth/admin");

        const csrfName = isAdminRequest
            ? "adminCsrfToken"
            : "customerCsrfToken";

        const csrfToken = cookieJar.get(csrfName);

        if (csrfToken) {
            requestHeaders["X-CSRF-Token"] = csrfToken;
        }
    }

    let response;

    try {
        response = await fetch(`${BASE_URL}${path}`, {
            ...fetchOptions,
            headers: requestHeaders,
        });
    } catch (error) {
        throw new Error(
            `Cannot connect to backend at ${BASE_URL}: ${error.message}`
        );
    }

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

    if (!response.ok) {
        throw new Error(
            `API FAILED: ${method} ${path} | HTTP ${response.status} | ${
                data.message || data.error || responseText || "Unknown error"
            }`
        );
    }

    console.log(`[SUCCESS] HTTP ${response.status}`);
    return data;
}
function findToken(data) {
    if (!data || typeof data !== "object") return null;

    if (typeof data.token === "string") {
        return data.token;
    }

    for (const value of Object.values(data)) {
        if (value && typeof value === "object") {
            const result = findToken(value);
            if (result) return result;
        }
    }

    return null;
}

function findProduct(data) {
    if (!data || typeof data !== "object") return null;

    if (data._id && Array.isArray(data.variants)) {
        return data;
    }

    for (const value of Object.values(data)) {
        if (value && typeof value === "object") {
            const result = findProduct(value);
            if (result) return result;
        }
    }

    return null;
}

// Supports multiple common order response formats.
function findOrder(data) {
    if (!data || typeof data !== "object") return null;

    const id = data._id || data.id || data.orderId;

    if (
        id &&
        (
            data.orderNumber ||
            Array.isArray(data.items) ||
            data.status
        )
    ) {
        return {
            ...data,
            _id: String(id),
        };
    }

    for (const value of Object.values(data)) {
        if (value && typeof value === "object") {
            const result = findOrder(value);
            if (result) return result;
        }
    }

    return null;
}

function findOrders(data) {
    if (!data || typeof data !== "object") return [];

    if (Array.isArray(data)) {
        return data
            .map(findOrder)
            .filter(Boolean);
    }

    for (const value of Object.values(data)) {
        if (Array.isArray(value)) {
            const orders = value
                .map(findOrder)
                .filter(Boolean);

            if (orders.length) return orders;
        }
    }

    for (const value of Object.values(data)) {
        if (value && typeof value === "object") {
            const result = findOrders(value);
            if (result.length) return result;
        }
    }

    return [];
}

function success(message) {
    console.log(`\n[PASS] ${message}`);
}

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

async function main() {
    let customerToken = null;
    let adminToken = null;
    let orderId = null;
    let orderCancelled = false;
    let originalStock = null;
    let variantId = null;

    try {
        console.log("\n======================================");
        console.log("       KANI'S STUDIO ORDER TEST");
        console.log("======================================");

        // 1. CUSTOMER LOGIN
        console.log("\n1. CUSTOMER LOGIN");

        const customerEmail = await ask("Customer email: ");
        const customerPassword = await ask("Customer password: ");

        assert(customerEmail, "Customer email is required.");
        assert(customerPassword, "Customer password is required.");

        const customerLogin = await request(
            "/auth/customer/login",
            {
                method: "POST",
                body: JSON.stringify({
                    email: customerEmail,
                    password: customerPassword,
                }),
            }
        );

        assert(
    cookieJar.has("customerToken") &&
    cookieJar.has("customerCsrfToken"),
    "Customer authentication cookies were not set."
);

customerToken = true;
success("CUSTOMER LOGIN SUCCESSFUL");

        // 2. ADMIN LOGIN
        console.log("\n2. ADMIN LOGIN");

        const adminEmail = await ask("Admin email: ");
        const adminPassword = await ask("Admin password: ");

        assert(adminEmail, "Admin email is required.");
        assert(adminPassword, "Admin password is required.");

        const adminLogin = await request(
            "/auth/admin/login",
            {
                method: "POST",
                body: JSON.stringify({
                    email: adminEmail,
                    password: adminPassword,
                }),
            }
        );

        assert(
    cookieJar.has("adminToken") &&
    cookieJar.has("adminCsrfToken"),
    "Admin authentication cookies were not set."
);

adminToken = true;
success("ADMIN LOGIN SUCCESSFUL");

        // 3. FIND TEST PRODUCT
        console.log("\n3. FINDING TEST PRODUCT");

        const productResponse = await request(
            `/products/${TEST_PRODUCT_ID}`,
            { token: adminToken }
        );

        const product = findProduct(productResponse);

        assert(product, "Test product was not found.");

        assert(
            product.status === "active",
            "Test product must have active status."
        );

        const variant = product.variants.find(
            (item) => Number(item.stock) > 0
        );

        assert(
            variant,
            "No product variant has available stock."
        );

        originalStock = Number(variant.stock);
        variantId = variant._id;

        console.log("\nPRODUCT DETAILS");
        console.log("Name:", product.name);
        console.log("SKU:", variant.sku);
        console.log("Size:", variant.size);
        console.log("Color:", variant.color);
        console.log("Price:", product.price);
        console.log("Original stock:", originalStock);

        success("TEST PRODUCT FOUND");

        // 4. CLEAR CUSTOMER CART
        console.log("\n4. CLEARING CUSTOMER CART");

        await request("/cart", {
            method: "DELETE",
            token: customerToken,
        });

        success("CUSTOMER CART CLEARED");

        // 5. ADD PRODUCT TO CART
        console.log("\n5. ADDING PRODUCT TO CART");

        await request("/cart/items", {
            method: "POST",
            token: customerToken,
            body: JSON.stringify({
                productId: TEST_PRODUCT_ID,
                variantId: variantId,
                quantity: 1,
            }),
        });

        success("PRODUCT ADDED TO CART");

        // 6. VERIFY CART
        console.log("\n6. VERIFYING CART");

        const cartResponse = await request("/cart", {
            token: customerToken,
        });

        assert(
            cartResponse.success !== false,
            "Cart verification failed."
        );

        success("SHOPPING CART VERIFIED");

        // 7. CHECKOUT
        console.log("\n7. CREATING COD ORDER");

        const shippingAddress = {
            fullName: "Kani's Studio Test Customer",
            phone: "9876543210",
            addressLine1: "Door No. 10, Test Street",
            addressLine2: "Near Test Landmark",
            city: "Hyderabad",
            state: "Telangana",
            postalCode: "500001",
            country: "India",
        };

        const checkoutResponse = await request(
            "/orders/checkout",
            {
                method: "POST",
                token: customerToken,
                body: JSON.stringify({
                    shippingAddress,
                }),
            }
        );

        console.log("\nCHECKOUT RESPONSE RECEIVED");

        // First attempt: extract order directly from checkout response.
        let order = findOrder(checkoutResponse);

        if (order) {
            console.log("Order found directly in checkout response.");
        } else {
            // Fallback: retrieve the order from customer history.
            console.log(
                "Order ID not present in checkout response."
            );

            console.log(
                "Retrieving customer order history..."
            );

            const historyResponse = await request(
                "/orders/my-orders",
                { token: customerToken }
            );

            const orders = findOrders(historyResponse);

            assert(
                orders.length > 0,
                "Checkout succeeded, but no order was found in customer order history."
            );

            // The API returns customer orders newest first.
            order = orders[0];

            console.log(
                "Order recovered from customer order history."
            );
        }

        orderId = order._id;

        assert(
            orderId,
            "Could not recover the created order ID. Do not repeat checkout until the order is checked."
        );

        console.log("\nORDER DETAILS");
        console.log("Order number:", order.orderNumber || "Not returned");
        console.log("Order ID:", orderId);
        console.log("Subtotal:", order.subtotal);
        console.log("Total amount:", order.totalAmount);
        console.log("Payment method:", order.paymentMethod);
        console.log("Payment status:", order.paymentStatus);
        console.log("Order status:", order.status);

        success("COD CHECKOUT SUCCESSFUL");

        // 8. CUSTOMER ORDER HISTORY
        console.log("\n8. VERIFYING CUSTOMER ORDER HISTORY");

        const customerOrders = await request(
            "/orders/my-orders",
            { token: customerToken }
        );

        const historyOrders = findOrders(customerOrders);

        assert(
            historyOrders.some(
                (item) => String(item._id) === String(orderId)
            ),
            "Created order was not found in customer order history."
        );

        success("CUSTOMER ORDER HISTORY SUCCESSFUL");

        // 9. ADMIN ORDER LIST
        console.log("\n9. VERIFYING ADMIN ORDER LIST");

        const adminOrders = await request(
            "/orders/admin",
            { token: adminToken }
        );

        const adminOrderList = findOrders(adminOrders);

        assert(
            adminOrderList.some(
                (item) => String(item._id) === String(orderId)
            ),
            "Created order was not found in admin order list."
        );

        success("ADMIN ORDER LIST SUCCESSFUL");
        // ADMIN APPROVAL
        console.log("\n10. TESTING ADMIN ORDER APPROVAL");

        await request(`/orders/admin/${orderId}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: "confirmed" }),
        });

        const approvedResponse = await request(
            `/orders/admin/${orderId}`
        );

        const approvedOrder = findOrder(approvedResponse);

        assert(
            approvedOrder && approvedOrder.status === "confirmed",
            "Admin approval did not update the order to confirmed."
        );

        success("ADMIN ORDER APPROVAL VERIFIED");


        // 10. CANCEL TEST ORDER
        console.log("\n10. CANCELLING TEST ORDER");

        await request(
            `/orders/admin/${orderId}/status`,
            {
                method: "PATCH",
                token: adminToken,
                body: JSON.stringify({
                    status: "cancelled",
                }),
            }
        );

        orderCancelled = true;

        success("TEST ORDER CANCELLED SUCCESSFULLY");

        // 11. VERIFY CANCELLED ORDER
        console.log("\n11. VERIFYING CANCELLED ORDER");

        const orderDetails = await request(
            `/orders/my-orders/${orderId}`,
            { token: customerToken }
        );

        const cancelledOrder = findOrder(orderDetails);

        assert(
            cancelledOrder,
            "Could not retrieve the cancelled order."
        );

        assert(
            cancelledOrder.status === "cancelled",
            "Order status was not updated to cancelled."
        );

        success("CANCELLED ORDER VERIFIED");

        // 12. VERIFY STOCK RESTORATION
        console.log("\n12. VERIFYING STOCK RESTORATION");

        const finalProductResponse = await request(
            `/products/${TEST_PRODUCT_ID}`,
            { token: adminToken }
        );

        const finalProduct = findProduct(finalProductResponse);

        assert(
            finalProduct,
            "Could not retrieve product after cancellation."
        );

        const finalVariant = finalProduct.variants.find(
            (item) =>
                String(item._id) === String(variantId)
        );

        assert(
            finalVariant,
            "Could not find the original variant after cancellation."
        );

        console.log("Original stock:", originalStock);
        console.log("Final stock:", finalVariant.stock);

        assert(
            Number(finalVariant.stock) === originalStock,
            "Stock was not restored correctly after cancellation."
        );

        success("STOCK RESTORATION VERIFIED");

        console.log("\n======================================");
        console.log("       ALL ORDER TESTS PASSED");
        console.log("======================================");

    } catch (error) {
        console.error("\n======================================");
        console.error("          ORDER TEST FAILED");
        console.error("======================================");

        console.error(error.message);

        // Attempt cancellation if the order ID is known.
        if (orderId && adminToken && !orderCancelled) {
            console.log("\nAttempting to cancel the test order...");

            try {
                await request(
                    `/orders/admin/${orderId}/status`,
                    {
                        method: "PATCH",
                        token: adminToken,
                        body: JSON.stringify({
                            status: "cancelled",
                        }),
                    }
                );

                orderCancelled = true;

                console.log(
                    "Test order cancelled successfully."
                );
            } catch (cleanupError) {
                console.error(
                    "Automatic cancellation failed:",
                    cleanupError.message
                );

                console.log(
                    "Please check this order manually:",
                    orderId
                );
            }
        } else if (!orderId) {
            console.log(
                "\nWARNING: The checkout may have created an order."
            );

            console.log(
                "Check customer order history before running checkout again."
            );
        }

        process.exitCode = 1;

    } finally {
        rl.close();
    }
}

main();




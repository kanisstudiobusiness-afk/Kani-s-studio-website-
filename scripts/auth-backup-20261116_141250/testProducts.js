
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

async function request(endpoint, method = "GET", body = null, token = null) {
    const url = new URL(`${BASE_URL}${endpoint}`);
    const client = url.protocol === "https:" ? https : http;

    const headers = {
        "Content-Type": "application/json",
    };

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return new Promise((resolve, reject) => {
        const req = client.request(
            url,
            { method, headers },
            (res) => {
                let data = "";

                res.on("data", (chunk) => {
                    data += chunk;
                });

                res.on("end", () => {
                    try {
                        const parsed = data ? JSON.parse(data) : {};
                        resolve({
                            status: res.statusCode,
                            data: parsed,
                        });
                    } catch {
                        reject(new Error("Server returned invalid JSON"));
                    }
                });
            }
        );

        req.on("error", reject);

        if (body) {
            req.write(JSON.stringify(body));
        }

        req.end();
    });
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

        const token =
            login.data.token ||
            login.data.accessToken ||
            login.data.data?.token ||
            login.data.data?.accessToken;

        if (!token) {
            throw new Error(
                "Login succeeded, but JWT was not found. Check your login response structure."
            );
        }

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


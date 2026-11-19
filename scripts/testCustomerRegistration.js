
const readline = require("readline/promises");
const { stdin, stdout } = require("process");

const rl = readline.createInterface({ input: stdin, output: stdout });

const BASE_URL = "http://localhost:5000/api/v1/auth/customer";

const runTest = async () => {
    try {
        console.log("\n--- KANI'S STUDIO CUSTOMER REGISTRATION TEST ---\n");

        const name = (await rl.question("Customer name: ")).trim();
        const email = (await rl.question("Customer email: ")).trim();
        const password = await rl.question("Test password: ");

        if (!name || !email || !password) {
            console.log("Please enter all required details.");
            return;
        }

        console.log("\nRegistering customer...\n");

        const response = await fetch(`${BASE_URL}/register`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ name, email, password }),
        });

        const result = await response.json();

        console.log("HTTP Status:", response.status);
        console.log("Response:", result.message);

        if (response.ok) {
            console.log("\nCUSTOMER REGISTRATION REQUEST SUCCESSFUL");
            console.log("Check the customer's email inbox for verification.");
            console.log("Do not share the password or any verification token.");
        } else {
            console.log("\nCUSTOMER REGISTRATION FAILED");
            console.log(result.message || "Unknown error");
        }
    } catch (error) {
        console.error("Test failed:", error.message);
    } finally {
        rl.close();
    }
};

runTest();


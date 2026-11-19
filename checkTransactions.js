require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

const mongoose = require("mongoose");

async function testTransaction() {
    let session;

    try {
        await mongoose.connect(process.env.MONGODB_URI);

        session = await mongoose.startSession();
        session.startTransaction();

        await mongoose.connection.db
            .collection("users")
            .findOne({}, { session });

        await session.commitTransaction();

        console.log("\nSUCCESS: MongoDB transaction executed!");
        console.log("Transaction committed: true");
        console.log("Database records modified: none");

    } catch (error) {
        console.error("\nTransaction test failed:", error.message);

        if (session?.inTransaction()) {
            await session.abortTransaction();
        }
    } finally {
        if (session) await session.endSession();
        await mongoose.disconnect();
    }
}

testTransaction();


const Razorpay = require("razorpay");

let razorpayInstance;

const getRazorpay = () => {
    if (razorpayInstance) return razorpayInstance;

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
        throw new Error("Razorpay credentials are missing from environment variables");
    }

    razorpayInstance = new Razorpay({
        key_id: keyId,
        key_secret: keySecret,
    });

    return razorpayInstance;
};

const createRazorpayOrder = async ({ amount, receipt, notes = {} }) => {
    if (!Number.isSafeInteger(amount) || amount < 1) {
        throw new Error("Invalid Razorpay amount in paise");
    }

    return getRazorpay().orders.create({
        amount,
        currency: "INR",
        receipt,
        notes,
    });
};

const verifyPaymentSignature = ({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
}) => {
    const secret = process.env.RAZORPAY_KEY_SECRET;

    if (!secret || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        return false;
    }

    const expected = require("crypto")
        .createHmac("sha256", secret)
        .update(razorpayOrderId + "|" + razorpayPaymentId)
        .digest();

    let received;

    try {
        received = Buffer.from(razorpaySignature, "hex");
    } catch {
        return false;
    }

    return received.length === expected.length &&
        require("crypto").timingSafeEqual(expected, received);
};

module.exports = {
    createRazorpayOrder,
    verifyPaymentSignature,
};


const nodemailer = require("nodemailer");

// ---------- Branding (defaults keep your current look) ----------
const BRAND = {
    name: process.env.BRAND_NAME || "Kani's Studio",
    primary: process.env.BRAND_PRIMARY || "#9b5de5",
    text: "#333333",
};

// ---------- Transport ----------
const port = Number(process.env.SMTP_PORT) || 465;
const secure =
    process.env.SMTP_SECURE !== undefined ? process.env.SMTP_SECURE === "true" : port === 465;

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    pool: true,
    maxConnections: 3,
    // Without timeouts a stalled SMTP server can hang a request for minutes.
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
});

// Returns true/false so server.js can log the real status.
const verifyMailConnection = async () => {
    try {
        await transporter.verify();
        console.log("Email service connected successfully");
        return true;
    } catch (error) {
        console.error("Email service connection failed:", error.message);
        return false;
    }
};

// ---------- Helpers ----------
const esc = (v) =>
    String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

// Only http(s) links are allowed in buttons.
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? esc(u) : "#");

const inr = (n) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(
        Number(n) || 0
    );

const from = () => `"${BRAND.name}" <${process.env.SMTP_USER}>`;

const button = (href, label) =>
    `<a href="${safeUrl(href)}" style="display:inline-block;padding:13px 25px;background:${BRAND.primary};color:#ffffff;text-decoration:none;border-radius:6px;">${esc(label)}</a>`;

const layout = (title, body) => `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:25px;color:${BRAND.text};">
    <h2 style="color:${BRAND.primary};">${esc(title)}</h2>
    ${body}
    <p>Regards,<br>${esc(BRAND.name)} Team</p>
  </div>`;

const send = ({ to, subject, html, text }) => {
    if (!to) throw new Error("Email recipient is missing");
    return transporter.sendMail({ from: from(), to, subject, html, text });
};

/**
 * Use for emails that must never fail the main request (order placed, status changed).
 * Returns { ok, error } instead of throwing.
 */
const sendSafely = async (fn, ...args) => {
    try {
        await fn(...args);
        return { ok: true };
    } catch (error) {
        console.error("Email send failed:", error.message);
        return { ok: false, error: error.message };
    }
};

// ---------- Account emails (same signatures as before) ----------
const sendVerificationEmail = (email, verificationUrl, name = "Customer") =>
    send({
        to: email,
        subject: `Verify Your ${BRAND.name} Account`,
        html: layout(
            `Welcome to ${BRAND.name}!`,
            `<p>Hello ${esc(name)},</p>
       <p>Thank you for registering. Please verify your email address to activate your account.</p>
       <p>${button(verificationUrl, "Verify Email")}</p>
       <p>This verification link is valid for a limited time.</p>
       <p>If you did not create this account, please ignore this email.</p>`
        ),
        text: `Hello ${name},\n\nVerify your email: ${verificationUrl}\n\nIf you did not create this account, ignore this email.`,
    });

const sendPasswordResetEmail = (email, resetUrl, name = "Customer") =>
    send({
        to: email,
        subject: `Reset Your ${BRAND.name} Password`,
        html: layout(
            "Password Reset Request",
            `<p>Hello ${esc(name)},</p>
       <p>We received a request to reset your ${esc(BRAND.name)} password.</p>
       <p>${button(resetUrl, "Reset Password")}</p>
       <p>This link is valid for a limited time and can only be used once.</p>
       <p>If you did not request this, please ignore this email.</p>`
        ),
        text: `Hello ${name},\n\nReset your password: ${resetUrl}\n\nIf you did not request this, ignore this email.`,
    });

// ---------- Order emails ----------
// Field names follow the Order model used by orderController (productName, quantity, unitPrice,
// shippingFee, totalAmount, shippingAddress). Amounts are in rupees.
const orderRef = (o) => o.orderNumber || String(o._id || "").slice(-8).toUpperCase();

const addressLines = (a = {}) =>
    [a.fullName || a.name, a.phone, a.addressLine1 || a.address, a.addressLine2, a.landmark,
    [a.city, a.state].filter(Boolean).join(", "), a.pincode || a.postalCode]
        .filter(Boolean)
        .map(esc)
        .join("<br>");

const sendOrderConfirmationEmail = (email, order, name = "Customer", trackingUrl = "") => {
    const rows = (order.items || [])
        .map(
            (i) => `<tr>
        <td style="padding:8px;border-bottom:1px solid #eee;">${esc(i.productName || i.title || i.name)}${i.size ? ` (${esc(i.size)})` : ""}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;text-align:center;">${esc(i.quantity ?? i.qty ?? 1)}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;text-align:right;">${inr(i.unitPrice ?? i.price)}</td>
      </tr>`
        )
        .join("");

    const method = order.paymentMethod === "cod" || order.paymentMethod === "COD" ? "Cash on Delivery" : order.paymentMethod;

    return send({
        to: email,
        subject: `Order confirmed #${orderRef(order)} | ${BRAND.name}`,
        html: layout(
            "Your order is confirmed",
            `<p>Hello ${esc(name)},</p>
       <p>Thank you for your order <strong>#${esc(orderRef(order))}</strong>.</p>
       <table style="width:100%;border-collapse:collapse;font-size:14px;">
         <tr><th style="text-align:left;padding:8px;">Item</th><th>Qty</th><th style="text-align:right;padding:8px;">Price</th></tr>
         ${rows}
         <tr><td colspan="2" style="padding:8px;text-align:right;">Subtotal</td><td style="padding:8px;text-align:right;">${inr(order.subtotal)}</td></tr>
         <tr><td colspan="2" style="padding:8px;text-align:right;">Shipping</td><td style="padding:8px;text-align:right;">${inr(order.shippingFee ?? order.shipping)}</td></tr>
         <tr><td colspan="2" style="padding:8px;text-align:right;"><strong>Total</strong></td><td style="padding:8px;text-align:right;"><strong>${inr(order.totalAmount ?? order.total)}</strong></td></tr>
       </table>
       <p><strong>Payment:</strong> ${esc(method)}</p>
       <p><strong>Delivering to:</strong><br>${addressLines(order.shippingAddress || order.address)}</p>
       ${trackingUrl ? `<p>${button(trackingUrl, "Track your order")}</p>` : ""}`
        ),
        text: `Hello ${name},\n\nYour order #${orderRef(order)} is confirmed. Total: ${inr(order.totalAmount ?? order.total)}.${trackingUrl ? `\nTrack: ${trackingUrl}` : ""}`,
    });
};

const STATUS_TEXT = {
    confirmed: "has been confirmed",
    processing: "is being prepared",
    shipped: "has been shipped",
    delivered: "has been delivered",
    cancelled: "has been cancelled",
};

const sendOrderStatusEmail = (email, order, status, name = "Customer", trackingUrl = "") => {
    const phrase = STATUS_TEXT[status] || `is now ${String(status).replace(/_/g, " ")}`;
    const t = order.tracking || {};
    const courier =
        status === "shipped" && (t.carrier || t.trackingNumber)
            ? [t.carrier && `Courier: ${t.carrier}`, t.trackingNumber && `Tracking no: ${t.trackingNumber}`]
                .filter(Boolean)
            : [];
    const courierUrl = status === "shipped" ? t.trackingUrl : "";

    return send({
        to: email,
        subject: `Order #${orderRef(order)} ${phrase} | ${BRAND.name}`,
        html: layout(
            "Order update",
            `<p>Hello ${esc(name)},</p>
       <p>Your order <strong>#${esc(orderRef(order))}</strong> ${esc(phrase)}.</p>
       ${courier.length ? `<p>${courier.map(esc).join("<br>")}</p>` : ""}
       ${courierUrl ? `<p>${button(courierUrl, "Track with courier")}</p>` : ""}
       ${trackingUrl ? `<p>${button(trackingUrl, "View your order")}</p>` : ""}`
        ),
        text: `Hello ${name},\n\nYour order #${orderRef(order)} ${phrase}.${courier.length ? `\n${courier.join("\n")}` : ""}${courierUrl ? `\nCourier tracking: ${courierUrl}` : ""}${trackingUrl ? `\nView: ${trackingUrl}` : ""}`,
    });
};

module.exports = {
    transporter,
    verifyMailConnection,
    sendSafely,
    sendVerificationEmail,
    sendPasswordResetEmail,
    sendOrderConfirmationEmail,
    sendOrderStatusEmail,
};

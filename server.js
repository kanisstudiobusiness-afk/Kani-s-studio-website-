
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");

const connectDB = require("./config/db");
const { verifyMailConnection } = require("./config/mail");

const {
  startPaymentReservationExpiryService,
} = require("./services/paymentReservationExpiryService");

// ========================================
// ROUTES
// ========================================

const authRoutes = require("./routes/authRoutes");
const customerAuthRoutes = require("./routes/customerAuthRoutes");
const collectionRoutes = require("./routes/collectionRoutes");
const productRoutes = require("./routes/productRoutes");
const inventoryRoutes = require("./routes/inventoryRoutes");
const cartRoutes = require("./routes/cartRoutes");
const orderRoutes = require("./routes/orderRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const { paymentWebhook } = require("./controllers/paymentWebhookController");
// ========================================
// EXPRESS APPLICATION
// ========================================

const app = express();

// ========================================
// SECURITY MIDDLEWARE
// ========================================

app.use(helmet());

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  })
);

// ========================================
// BODY PARSING
// ========================================

app.post("/api/v1/payments/webhook", express.raw({ type: "application/json" }), paymentWebhook);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ========================================
// ROOT API
// ========================================

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Kani's Studio API is running",
    environment: process.env.NODE_ENV || "development",
  });
});

// ========================================
// HEALTH CHECK
// ========================================

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Kani's Studio backend is healthy",

    database:
      mongoose.connection.readyState === 1
        ? "Connected"
        : "Disconnected",

    services: {
      backend: "Running",
    },
  });
});

// ========================================
// ADMIN AUTHENTICATION
// ========================================

app.use("/api/v1/auth", authRoutes);

// ========================================
// CUSTOMER AUTHENTICATION
// ========================================

app.use("/api/v1/auth/customer", customerAuthRoutes);

// ========================================
// COLLECTION MANAGEMENT
// ========================================

app.use("/api/v1/collections", collectionRoutes);

// ========================================
// PRODUCT MANAGEMENT
// ========================================

app.use("/api/v1/products", productRoutes);

// ========================================
// ========================================
// ========================================
// ========================================

// ========================================
// INVENTORY MANAGEMENT
// ========================================

app.use("/api/v1/inventory", inventoryRoutes);

// ========================================
// SHOPPING CART MANAGEMENT
// ========================================

app.use("/api/v1/cart", cartRoutes);

// ========================================
// CHECKOUT & ORDER MANAGEMENT
// ========================================

app.use("/api/v1/orders", orderRoutes);
app.use("/api/v1/payments", paymentRoutes);

// ========================================
// 404 HANDLER
// ========================================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found",
    path: req.originalUrl,
  });
});

// ========================================
// GLOBAL ERROR HANDLER
// ========================================

app.use((err, req, res, next) => {
  console.error("Server error:", err.message);

  // MULTER FILE SIZE ERROR

  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      success: false,
      message: "Uploaded image exceeds the 10 MB limit.",
    });
  }

  // MULTER FILE COUNT ERROR

  if (
    err.code === "LIMIT_FILE_COUNT" ||
    err.code === "LIMIT_UNEXPECTED_FILE"
  ) {
    return res.status(400).json({
      success: false,
      message: "Please upload only one dress image.",
    });
  }

  // MULTER FIELD ERROR

  if (err.code === "LIMIT_FIELD_COUNT") {
    return res.status(400).json({
      success: false,
      message: "Too many form fields.",
    });
  }

  // OTHER ERRORS

  const statusCode = err.status || err.statusCode || 500;

  return res.status(statusCode).json({
    success: false,

    message:
      process.env.NODE_ENV === "production"
        ? "Internal server error"
        : err.message,
  });
});

// ========================================
// START SERVER
// ========================================

const startServer = async () => {
  try {
    // VERIFY ENVIRONMENT VARIABLES

    if (!process.env.MONGODB_URI) {
      throw new Error(
        "MONGODB_URI is missing. Add it to your .env file."
      );
    }

    if (!process.env.JWT_SECRET) {
      throw new Error(
        "JWT_SECRET is missing. Add it to your .env file."
      );
    }

    // CONNECT DATABASE

    await connectDB();

    // START PAYMENT RESERVATION EXPIRY WORKER
    startPaymentReservationExpiryService();

    // VERIFY EMAIL SERVICE

    const mailConnected = await verifyMailConnection();

    const PORT = process.env.PORT || 5000;

    // START SERVER

    const server = app.listen(PORT, "0.0.0.0", () => {
      console.log("------------------------------------");
      console.log("KANI'S STUDIO BACKEND");
      console.log("------------------------------------");

      console.log(`Server running on port ${PORT}`);
      console.log("Network access: Enabled (0.0.0.0)");

      console.log(
        `Environment: ${process.env.NODE_ENV || "development"}`
      );

      console.log("MongoDB: Connected");
      console.log(`Email service: ${mailConnected ? "Connected" : "Unavailable"}`);

      console.log("------------------------------------");
      console.log("REGISTERED API MODULES");
      console.log("------------------------------------");

      console.log("Admin Authentication: Registered");
      console.log("Customer Authentication: Registered");
      console.log("Collection Management: Registered");
      console.log("Product Management: Registered");
      console.log("Inventory Management: Registered");
      console.log("Shopping Cart Management: Registered");
      console.log("Checkout & Order Management: Registered");
      console.log("Online Payment Management: Registered");

      console.log("------------------------------------");
      console.log("AVAILABLE API ROUTES");
      console.log("------------------------------------");

      console.log("Authentication: /api/v1/auth");
      console.log("Customer Authentication: /api/v1/auth/customer");
      console.log("Collections: /api/v1/collections");
      console.log("Products: /api/v1/products");
      console.log("Inventory: /api/v1/inventory");
      console.log("Cart: /api/v1/cart");
      console.log("Orders: /api/v1/orders");
      console.log("Payments: /api/v1/payments");

      console.log("------------------------------------");
      console.log("KANI'S STUDIO API READY");
      console.log("------------------------------------");
    });

    server.on("error", (error) => {
      console.error("HTTP server error:", error.message);
    });

  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

// ========================================
// START APPLICATION
// ========================================

startServer();

// ========================================
// EXPORT APP FOR TESTING
// ========================================

module.exports = app;







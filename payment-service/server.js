const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
require("dotenv").config({ path: "../config.env" });

const { connectDB } = require("../shared/database");
const paymentRoutes = require("./routes/paymentRoutes");
const errorHandler = require("../shared/middleware/errorHandler");

const app = express();

// Connect to database
connectDB("ecommerce_payments");

// Security middleware
app.use(helmet());
app.use(cors());

// Rate limiting - more restrictive for payment service
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50, // limit each IP to 50 requests per windowMs for payment service
  message: {
    success: false,
    message: "Too many payment requests, please try again later.",
  },
});

app.use("/api/", limiter);

// Special rate limiting for webhook endpoints (more permissive)
const webhookLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 100, // allow more webhook requests
  skip: (req) => !req.path.includes("/webhook"),
});

app.use("/api/payments/webhook", webhookLimiter);

// Logging
if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

// Body parsing
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "Payment Service is running",
    service: "payment-service",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Routes
app.use("/api/payments", paymentRoutes);

// 404 handler
app.use("*", (req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found in payment service",
  });
});

// Error handler
app.use(errorHandler);

const PORT = process.env.PAYMENT_SERVICE_PORT || 3004;

app.listen(PORT, () => {
  console.log(`💳 Payment Service running on port ${PORT}`);
  console.log(`📊 Health check available at http://localhost:${PORT}/health`);
});

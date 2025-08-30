const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
require("dotenv").config({ path: "../config.env" });

const { connectDB } = require("../shared/database");
const orderRoutes = require("./routes/orderRoutes");
const errorHandler = require("../shared/middleware/errorHandler");

const app = express();

// Connect to database
connectDB("ecommerce_orders");

// Security middleware
app.use(helmet());
app.use(cors());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: {
    success: false,
    message: "Too many requests, please try again later.",
  },
});

app.use("/api/", limiter);

// Logging
if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

// Body parsing
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "Order Service is running",
    service: "order-service",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Routes
app.use("/api/orders", orderRoutes);

// 404 handler
app.use("*", (req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found in order service",
  });
});

// Error handler
app.use(errorHandler);

const PORT = process.env.ORDER_SERVICE_PORT || 3003;

app.listen(PORT, () => {
  console.log(`📋 Order Service running on port ${PORT}`);
  console.log(`📊 Health check available at http://localhost:${PORT}/health`);
});

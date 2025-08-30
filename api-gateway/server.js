const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const compression = require("compression");
const rateLimit = require("express-rate-limit");
const { createProxyMiddleware } = require("http-proxy-middleware");
require("dotenv").config({ path: "./config.env" });

const app = express();

// Security middleware
app.use(helmet());
app.use(
  cors({
    origin:
      process.env.NODE_ENV === "production" ? ["https://yourdomain.com"] : true,
    credentials: true,
  })
);

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // limit each IP to 100 requests per windowMs
  message: {
    success: false,
    message: "Too many requests from this IP, please try again later.",
  },
});

app.use("/api/", limiter);

// Logging
app.use(morgan("combined"));

// Compression
app.use(compression());

// Body parsing
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "API Gateway is running",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Service URLs
const services = {
  auth: process.env.AUTH_SERVICE_URL || "http://localhost:3001",
  product: process.env.PRODUCT_SERVICE_URL || "http://localhost:3002",
  order: process.env.ORDER_SERVICE_URL || "http://localhost:3003",
  payment: process.env.PAYMENT_SERVICE_URL || "http://localhost:3004",
};

// Proxy configuration
const proxyOptions = {
  changeOrigin: true,
  logLevel: "debug",
  onError: (err, req, res) => {
    console.error("Proxy error:", err.message);
    res.status(500).json({
      success: false,
      message: "Service temporarily unavailable",
    });
  },
  onProxyReq: (proxyReq, req, res) => {
    console.log(
      `Proxying ${req.method} ${req.url} to ${proxyReq.getHeader("host")}`
    );
  },
};

// Route proxies
app.use(
  "/api/auth",
  createProxyMiddleware({
    target: services.auth,
    ...proxyOptions,
  })
);

app.use(
  "/api/products",
  createProxyMiddleware({
    target: services.product,
    pathRewrite: {
      "^/api/products": "/api/products",
    },
    ...proxyOptions,
  })
);

app.use(
  "/api/orders",
  createProxyMiddleware({
    target: services.order,
    pathRewrite: {
      "^/api/orders": "/api/orders",
    },
    ...proxyOptions,
  })
);

app.use(
  "/api/payments",
  createProxyMiddleware({
    target: services.payment,
    pathRewrite: {
      "^/api/payments": "/api/payments",
    },
    ...proxyOptions,
  })
);

// 404 handler
app.use("*", (req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("Gateway error:", err);
  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

const PORT = process.env.API_GATEWAY_PORT || 3000;

app.listen(PORT, () => {
  console.log(`🚀 API Gateway running on port ${PORT}`);
  console.log(`📊 Health check available at http://localhost:${PORT}/health`);
  console.log(`🔗 Proxying to services:`, services);
});

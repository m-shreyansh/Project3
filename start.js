#!/usr/bin/env node

const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

console.log("🚀 E-Commerce Microservices Startup Script");
console.log("==========================================");

// Check if config.env exists
const configPath = path.join(__dirname, "config.env");
if (!fs.existsSync(configPath)) {
  console.error("❌ config.env file not found!");
  console.log(
    "📝 Please copy config.env.example to config.env and update the configuration"
  );
  process.exit(1);
}

// Check if node_modules exists
const nodeModulesPath = path.join(__dirname, "node_modules");
if (!fs.existsSync(nodeModulesPath)) {
  console.log("📦 Installing dependencies...");
  const npmInstall = spawn("npm", ["install"], { stdio: "inherit" });

  npmInstall.on("close", (code) => {
    if (code === 0) {
      console.log("✅ Dependencies installed successfully");
      startServices();
    } else {
      console.error("❌ Failed to install dependencies");
      process.exit(1);
    }
  });
} else {
  startServices();
}

function startServices() {
  console.log("🔧 Starting all microservices...");
  console.log("");

  const services = [
    {
      name: "API Gateway",
      port: 3000,
      script: "api-gateway/server.js",
      emoji: "🌐",
    },
    {
      name: "Auth Service",
      port: 3001,
      script: "auth-service/server.js",
      emoji: "🔐",
    },
    {
      name: "Product Service",
      port: 3002,
      script: "product-service/server.js",
      emoji: "📦",
    },
    {
      name: "Order Service",
      port: 3003,
      script: "order-service/server.js",
      emoji: "📋",
    },
    {
      name: "Payment Service",
      port: 3004,
      script: "payment-service/server.js",
      emoji: "💳",
    },
  ];

  // Start all services
  const processes = [];

  services.forEach((service, index) => {
    setTimeout(() => {
      console.log(
        `${service.emoji} Starting ${service.name} on port ${service.port}...`
      );

      const child = spawn("node", [service.script], {
        stdio: ["inherit", "pipe", "pipe"],
        cwd: __dirname,
      });

      child.stdout.on("data", (data) => {
        console.log(`[${service.name}] ${data.toString().trim()}`);
      });

      child.stderr.on("data", (data) => {
        console.error(`[${service.name}] ERROR: ${data.toString().trim()}`);
      });

      child.on("close", (code) => {
        console.log(`[${service.name}] Process exited with code ${code}`);
      });

      processes.push({ name: service.name, process: child });
    }, index * 2000); // Stagger startup by 2 seconds
  });

  // Handle graceful shutdown
  process.on("SIGINT", () => {
    console.log("\\n🛑 Shutting down all services...");
    processes.forEach(({ name, process }) => {
      console.log(`Stopping ${name}...`);
      process.kill("SIGTERM");
    });

    setTimeout(() => {
      console.log("✅ All services stopped");
      process.exit(0);
    }, 2000);
  });

  // Display startup information
  setTimeout(() => {
    console.log("\\n🎉 All services are starting up!");
    console.log("📊 Service URLs:");
    console.log("   • API Gateway:     http://localhost:3000");
    console.log("   • Auth Service:    http://localhost:3001");
    console.log("   • Product Service: http://localhost:3002");
    console.log("   • Order Service:   http://localhost:3003");
    console.log("   • Payment Service: http://localhost:3004");
    console.log("");
    console.log("🔍 Health Checks:");
    services.forEach((service) => {
      console.log(
        `   • ${service.name}: http://localhost:${service.port}/health`
      );
    });
    console.log("");
    console.log("📚 API Documentation: Check README.md for endpoint details");
    console.log('🧪 Load Testing: Run "npm run test:load" to test performance');
    console.log("");
    console.log("Press Ctrl+C to stop all services");
  }, 10000);
}

// Add sample data creation option
if (process.argv.includes("--with-sample-data")) {
  console.log("🌱 Creating sample data...");
  const sampleDataScript = spawn("node", ["scripts/sample-data.js"], {
    stdio: "inherit",
  });

  sampleDataScript.on("close", (code) => {
    if (code === 0) {
      console.log("✅ Sample data created successfully");
    } else {
      console.error("❌ Failed to create sample data");
    }
  });
}

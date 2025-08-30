const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
require("dotenv").config({ path: "../config.env" });

// Import models
const User = require("../auth-service/models/User");
const Product = require("../product-service/models/Product");

// Sample data
const sampleUsers = [
  {
    name: "Admin User",
    email: "admin@example.com",
    password: "AdminPass123",
    role: "admin",
    isActive: true,
  },
  {
    name: "John Seller",
    email: "seller@example.com",
    password: "SellerPass123",
    role: "seller",
    isActive: true,
    profile: {
      phone: "+1234567890",
      address: {
        street: "123 Business St",
        city: "Commerce City",
        state: "CA",
        zipCode: "90210",
        country: "USA",
      },
    },
  },
  {
    name: "Jane Customer",
    email: "customer@example.com",
    password: "CustomerPass123",
    role: "customer",
    isActive: true,
    profile: {
      phone: "+0987654321",
      address: {
        street: "456 Consumer Ave",
        city: "Shopping Town",
        state: "NY",
        zipCode: "10001",
        country: "USA",
      },
    },
  },
];

const sampleProducts = [
  {
    name: "iPhone 14 Pro",
    description:
      "Latest iPhone with advanced camera system and A16 Bionic chip. Perfect for photography enthusiasts and power users.",
    price: 999.99,
    originalPrice: 1099.99,
    category: "Electronics",
    subcategory: "Smartphones",
    brand: "Apple",
    sku: "IPHONE14PRO-001",
    images: [
      {
        url: "https://example.com/iphone14pro-1.jpg",
        alt: "iPhone 14 Pro Front View",
        isPrimary: true,
      },
      {
        url: "https://example.com/iphone14pro-2.jpg",
        alt: "iPhone 14 Pro Back View",
      },
    ],
    inventory: {
      quantity: 50,
      lowStockThreshold: 10,
    },
    specifications: {
      weight: 206,
      dimensions: {
        length: 147.5,
        width: 71.5,
        height: 7.85,
        unit: "mm",
      },
      color: "Deep Purple",
      warranty: "1 Year Limited Warranty",
    },
    tags: ["smartphone", "apple", "ios", "camera", "premium"],
    isFeatured: true,
    discount: {
      percentage: 9,
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
    },
  },
  {
    name: 'MacBook Pro 16"',
    description:
      "Powerful laptop with M2 Pro chip, perfect for developers and creative professionals.",
    price: 2499.99,
    category: "Electronics",
    subcategory: "Laptops",
    brand: "Apple",
    sku: "MACBOOK16-001",
    images: [
      {
        url: "https://example.com/macbook16-1.jpg",
        alt: "MacBook Pro 16 inch",
        isPrimary: true,
      },
    ],
    inventory: {
      quantity: 25,
      lowStockThreshold: 5,
    },
    specifications: {
      weight: 2100,
      color: "Space Gray",
      warranty: "1 Year Limited Warranty",
    },
    tags: ["laptop", "apple", "macbook", "professional", "m2"],
    isFeatured: true,
  },
  {
    name: "Sony WH-1000XM4 Headphones",
    description:
      "Industry-leading noise canceling headphones with exceptional sound quality.",
    price: 349.99,
    category: "Electronics",
    subcategory: "Audio",
    brand: "Sony",
    sku: "SONY-WH1000XM4-001",
    images: [
      {
        url: "https://example.com/sony-headphones-1.jpg",
        alt: "Sony WH-1000XM4 Headphones",
        isPrimary: true,
      },
    ],
    inventory: {
      quantity: 100,
      lowStockThreshold: 20,
    },
    specifications: {
      weight: 254,
      color: "Black",
      warranty: "1 Year Manufacturer Warranty",
    },
    tags: ["headphones", "sony", "noise-canceling", "wireless", "bluetooth"],
  },
  {
    name: "Nike Air Max 270",
    description:
      "Comfortable running shoes with Max Air unit for all-day comfort.",
    price: 150.0,
    category: "Clothing",
    subcategory: "Shoes",
    brand: "Nike",
    sku: "NIKE-AIRMAX270-001",
    images: [
      {
        url: "https://example.com/nike-airmax-1.jpg",
        alt: "Nike Air Max 270",
        isPrimary: true,
      },
    ],
    inventory: {
      quantity: 200,
      lowStockThreshold: 30,
    },
    specifications: {
      color: "White/Black",
      size: "US 10",
      material: "Synthetic/Textile",
    },
    tags: ["shoes", "nike", "running", "sneakers", "airmax"],
  },
  {
    name: "The Great Gatsby",
    description:
      "Classic American novel by F. Scott Fitzgerald. A masterpiece of literature.",
    price: 12.99,
    category: "Books",
    subcategory: "Fiction",
    brand: "Scribner",
    sku: "BOOK-GATSBY-001",
    images: [
      {
        url: "https://example.com/gatsby-book-1.jpg",
        alt: "The Great Gatsby Book Cover",
        isPrimary: true,
      },
    ],
    inventory: {
      quantity: 500,
      lowStockThreshold: 50,
    },
    specifications: {
      weight: 200,
      material: "Paperback",
    },
    tags: ["book", "fiction", "classic", "american-literature", "fitzgerald"],
  },
];

async function createSampleData() {
  try {
    // Connect to databases
    console.log("Connecting to databases...");

    // Auth database
    await mongoose.connect(
      process.env.MONGODB_URI.replace(
        "ecommerce_microservices",
        "ecommerce_auth"
      )
    );
    console.log("Connected to auth database");

    // Clear existing users
    await User.deleteMany({});
    console.log("Cleared existing users");

    // Create sample users
    const users = [];
    for (const userData of sampleUsers) {
      const user = new User(userData);
      await user.save();
      users.push(user);
      console.log(`Created user: ${user.email}`);
    }

    await mongoose.disconnect();

    // Product database
    await mongoose.connect(
      process.env.MONGODB_URI.replace(
        "ecommerce_microservices",
        "ecommerce_products"
      )
    );
    console.log("Connected to product database");

    // Clear existing products
    await Product.deleteMany({});
    console.log("Cleared existing products");

    // Create sample products with seller references
    const seller = users.find((u) => u.role === "seller");
    for (const productData of sampleProducts) {
      const product = new Product({
        ...productData,
        seller: seller._id,
        sellerInfo: {
          name: seller.name,
          email: seller.email,
        },
      });
      await product.save();
      console.log(`Created product: ${product.name}`);
    }

    console.log("Sample data created successfully!");
    console.log("\\nLogin credentials:");
    console.log("Admin: admin@example.com / AdminPass123");
    console.log("Seller: seller@example.com / SellerPass123");
    console.log("Customer: customer@example.com / CustomerPass123");
  } catch (error) {
    console.error("Error creating sample data:", error);
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
}

// Run the script
if (require.main === module) {
  createSampleData();
}

module.exports = { createSampleData };

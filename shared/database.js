const mongoose = require("mongoose");

const connectDB = async (dbName = "") => {
  try {
    const mongoURI =
      process.env.MONGODB_URI ||
      "mongodb://localhost:27017/ecommerce_microservices";
    const fullURI = dbName
      ? mongoURI.replace("ecommerce_microservices", dbName)
      : mongoURI;

    const conn = await mongoose.connect(fullURI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });

    console.log(
      `MongoDB Connected: ${conn.connection.host} - Database: ${conn.connection.name}`
    );
    return conn;
  } catch (error) {
    console.error("Database connection error:", error.message);
    process.exit(1);
  }
};

module.exports = { connectDB };

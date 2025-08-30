const express = require("express");
const { body } = require("express-validator");
const {
  getProducts,
  getProduct,
  getProductBySlug,
  createProduct,
  updateProduct,
  deleteProduct,
  addReview,
  getReviews,
  getSellerProducts,
  updateInventory,
  getCategories,
} = require("../controllers/productController");
const {
  validateUserWithAuthService,
  authorize,
} = require("../../shared/middleware/auth");

const router = express.Router();

// Validation middleware
const productValidation = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Product name must be between 2 and 100 characters"),
  body("description")
    .trim()
    .isLength({ min: 10, max: 2000 })
    .withMessage("Description must be between 10 and 2000 characters"),
  body("price")
    .isFloat({ min: 0 })
    .withMessage("Price must be a positive number"),
  body("category")
    .isIn([
      "Electronics",
      "Clothing",
      "Books",
      "Home & Garden",
      "Sports",
      "Toys",
      "Health & Beauty",
      "Automotive",
      "Food & Beverages",
      "Other",
    ])
    .withMessage("Please select a valid category"),
  body("sku")
    .trim()
    .isLength({ min: 3, max: 20 })
    .withMessage("SKU must be between 3 and 20 characters")
    .matches(/^[A-Z0-9-]+$/)
    .withMessage(
      "SKU can only contain uppercase letters, numbers, and hyphens"
    ),
  body("inventory.quantity")
    .isInt({ min: 0 })
    .withMessage("Inventory quantity must be a non-negative integer"),
];

const reviewValidation = [
  body("rating")
    .isInt({ min: 1, max: 5 })
    .withMessage("Rating must be between 1 and 5"),
  body("comment")
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Comment must be between 5 and 500 characters"),
];

const inventoryValidation = [
  body("quantity")
    .optional()
    .isInt({ min: 0 })
    .withMessage("Quantity must be a non-negative integer"),
  body("lowStockThreshold")
    .optional()
    .isInt({ min: 0 })
    .withMessage("Low stock threshold must be a non-negative integer"),
];

// Public routes
router.get("/", getProducts);
router.get("/categories", getCategories);
router.get("/slug/:slug", getProductBySlug);
router.get("/:id", getProduct);
router.get("/:id/reviews", getReviews);

// Protected routes
router.post(
  "/:id/reviews",
  validateUserWithAuthService,
  reviewValidation,
  addReview
);

// Seller/Admin routes
router.post(
  "/",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  productValidation,
  createProduct
);
router.put(
  "/:id",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  productValidation,
  updateProduct
);
router.delete(
  "/:id",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  deleteProduct
);
router.put(
  "/:id/inventory",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  inventoryValidation,
  updateInventory
);
router.get(
  "/seller/my-products",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  getSellerProducts
);

module.exports = router;

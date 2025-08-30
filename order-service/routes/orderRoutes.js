const express = require("express");
const { body } = require("express-validator");
const {
  createOrder,
  getUserOrders,
  getOrder,
  updateOrderStatus,
  cancelOrder,
  requestReturn,
  getSellerOrders,
  getAllOrders,
  getOrderStats,
} = require("../controllers/orderController");
const {
  validateUserWithAuthService,
  authorize,
} = require("../../shared/middleware/auth");

const router = express.Router();

// Validation middleware
const createOrderValidation = [
  body("items")
    .isArray({ min: 1 })
    .withMessage("Order must contain at least one item"),
  body("items.*.product").isMongoId().withMessage("Invalid product ID"),
  body("items.*.quantity")
    .isInt({ min: 1 })
    .withMessage("Quantity must be at least 1"),
  body("shippingAddress.fullName")
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Full name must be between 2 and 100 characters"),
  body("shippingAddress.phone")
    .isMobilePhone()
    .withMessage("Please provide a valid phone number"),
  body("shippingAddress.street")
    .trim()
    .isLength({ min: 5, max: 200 })
    .withMessage("Street address must be between 5 and 200 characters"),
  body("shippingAddress.city")
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage("City must be between 2 and 50 characters"),
  body("shippingAddress.state")
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage("State must be between 2 and 50 characters"),
  body("shippingAddress.zipCode")
    .isPostalCode("US")
    .withMessage("Please provide a valid ZIP code"),
  body("paymentMethod")
    .isIn(["credit_card", "debit_card", "paypal", "stripe", "cash_on_delivery"])
    .withMessage("Invalid payment method"),
  body("customerNotes")
    .optional()
    .isLength({ max: 500 })
    .withMessage("Customer notes cannot exceed 500 characters"),
];

const updateStatusValidation = [
  body("status")
    .isIn([
      "pending",
      "confirmed",
      "processing",
      "shipped",
      "delivered",
      "cancelled",
      "returned",
    ])
    .withMessage("Invalid order status"),
  body("message")
    .optional()
    .isLength({ max: 500 })
    .withMessage("Message cannot exceed 500 characters"),
  body("trackingNumber")
    .optional()
    .isLength({ min: 5, max: 50 })
    .withMessage("Tracking number must be between 5 and 50 characters"),
  body("carrier")
    .optional()
    .isLength({ min: 2, max: 50 })
    .withMessage("Carrier name must be between 2 and 50 characters"),
];

const cancelOrderValidation = [
  body("reason")
    .optional()
    .isLength({ max: 500 })
    .withMessage("Cancellation reason cannot exceed 500 characters"),
];

const returnRequestValidation = [
  body("reason")
    .trim()
    .isLength({ min: 10, max: 500 })
    .withMessage("Return reason must be between 10 and 500 characters"),
];

// Customer routes
router.post(
  "/",
  validateUserWithAuthService,
  createOrderValidation,
  createOrder
);
router.get("/", validateUserWithAuthService, getUserOrders);
router.get(
  "/stats",
  validateUserWithAuthService,
  authorize("admin", "seller"),
  getOrderStats
);
router.get("/:id", validateUserWithAuthService, getOrder);
router.put(
  "/:id/cancel",
  validateUserWithAuthService,
  cancelOrderValidation,
  cancelOrder
);
router.post(
  "/:id/return",
  validateUserWithAuthService,
  returnRequestValidation,
  requestReturn
);

// Seller routes
router.get(
  "/seller/orders",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  getSellerOrders
);
router.put(
  "/:id/status",
  validateUserWithAuthService,
  authorize("seller", "admin"),
  updateStatusValidation,
  updateOrderStatus
);

// Admin routes
router.get(
  "/admin/all",
  validateUserWithAuthService,
  authorize("admin"),
  getAllOrders
);

module.exports = router;

const express = require("express");
const { body } = require("express-validator");
const {
  createPayment,
  processPayment,
  getPayment,
  getUserPayments,
  cancelPayment,
  processRefund,
  getAllPayments,
  getPaymentStats,
  handleWebhook,
} = require("../controllers/paymentController");
const {
  validateUserWithAuthService,
  authorize,
} = require("../../shared/middleware/auth");

const router = express.Router();

// Validation middleware
const createPaymentValidation = [
  body("orderId").isMongoId().withMessage("Invalid order ID"),
  body("orderNumber")
    .trim()
    .isLength({ min: 5, max: 20 })
    .withMessage("Order number must be between 5 and 20 characters"),
  body("amount.total")
    .isFloat({ min: 0.01 })
    .withMessage("Total amount must be at least $0.01"),
  body("paymentMethod.type")
    .isIn(["credit_card", "debit_card", "paypal", "stripe", "bank_transfer"])
    .withMessage("Invalid payment method type"),
  body("paymentMethod.gateway")
    .optional()
    .isIn(["stripe", "paypal", "mock", "bank_transfer"])
    .withMessage("Invalid payment gateway"),
];

const cancelPaymentValidation = [
  body("reason")
    .optional()
    .isLength({ max: 500 })
    .withMessage("Cancellation reason cannot exceed 500 characters"),
];

const refundValidation = [
  body("amount")
    .isFloat({ min: 0.01 })
    .withMessage("Refund amount must be at least $0.01"),
  body("reason")
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Refund reason must be between 5 and 500 characters"),
];

// Public routes (webhooks)
router.post("/webhook/:provider", handleWebhook);

// Customer routes
router.post(
  "/",
  validateUserWithAuthService,
  createPaymentValidation,
  createPayment
);
router.get("/", validateUserWithAuthService, getUserPayments);
router.get("/:id", validateUserWithAuthService, getPayment);
router.post("/:id/process", validateUserWithAuthService, processPayment);
router.put(
  "/:id/cancel",
  validateUserWithAuthService,
  cancelPaymentValidation,
  cancelPayment
);

// Admin routes
router.get(
  "/admin/all",
  validateUserWithAuthService,
  authorize("admin"),
  getAllPayments
);
router.get(
  "/admin/stats",
  validateUserWithAuthService,
  authorize("admin"),
  getPaymentStats
);
router.post(
  "/:id/refund",
  validateUserWithAuthService,
  authorize("admin"),
  refundValidation,
  processRefund
);

module.exports = router;

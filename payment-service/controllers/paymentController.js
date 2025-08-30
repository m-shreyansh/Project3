const Payment = require("../models/Payment");
const ApiResponse = require("../../shared/utils/response");
const { validationResult } = require("express-validator");
const axios = require("axios");

// Mock payment gateways for demonstration
const mockGateways = {
  stripe: {
    processPayment: async (paymentData) => {
      // Simulate API call delay
      await new Promise((resolve) => setTimeout(resolve, 1000));

      // Mock success/failure based on amount (for testing)
      if (paymentData.amount < 1) {
        throw new Error("Amount too small");
      }

      if (paymentData.amount > 10000) {
        throw new Error("Amount exceeds limit");
      }

      // 95% success rate for demo
      if (Math.random() > 0.95) {
        throw new Error("Payment declined by bank");
      }

      return {
        success: true,
        transactionId: `stripe_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        responseCode: "00",
        responseMessage: "Payment successful",
      };
    },

    processRefund: async (transactionId, amount) => {
      await new Promise((resolve) => setTimeout(resolve, 800));

      return {
        success: true,
        refundId: `stripe_ref_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        responseCode: "00",
        responseMessage: "Refund successful",
      };
    },
  },

  paypal: {
    processPayment: async (paymentData) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));

      if (paymentData.amount < 0.5) {
        throw new Error("Minimum amount is $0.50");
      }

      if (Math.random() > 0.93) {
        throw new Error("PayPal payment failed");
      }

      return {
        success: true,
        transactionId: `paypal_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        responseCode: "COMPLETED",
        responseMessage: "Payment completed",
      };
    },

    processRefund: async (transactionId, amount) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));

      return {
        success: true,
        refundId: `paypal_ref_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        responseCode: "COMPLETED",
        responseMessage: "Refund completed",
      };
    },
  },

  mock: {
    processPayment: async (paymentData) => {
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Test scenarios based on amount
      if (paymentData.amount === 13.13) {
        throw new Error("Test failure - insufficient funds");
      }

      if (paymentData.amount === 14.14) {
        throw new Error("Test failure - card declined");
      }

      return {
        success: true,
        transactionId: `mock_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        responseCode: "SUCCESS",
        responseMessage: "Mock payment successful",
      };
    },

    processRefund: async (transactionId, amount) => {
      await new Promise((resolve) => setTimeout(resolve, 300));

      return {
        success: true,
        refundId: `mock_ref_${Date.now()}_${Math.random()
          .toString(36)
          .substr(2, 9)}`,
        responseCode: "SUCCESS",
        responseMessage: "Mock refund successful",
      };
    },
  },
};

// @desc    Create payment intent
// @route   POST /api/payments
// @access  Private
const createPayment = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const {
      orderId,
      orderNumber,
      amount,
      paymentMethod,
      metadata = {},
    } = req.body;

    // Validate order exists (would typically call order service)
    // For demo purposes, we'll skip this validation

    const payment = await Payment.create({
      order: orderId,
      orderNumber,
      customer: req.user.id,
      customerInfo: {
        name: req.user.name,
        email: req.user.email,
      },
      amount: {
        total: amount.total,
        subtotal: amount.subtotal || amount.total,
        tax: amount.tax || 0,
        shipping: amount.shipping || 0,
        discount: amount.discount || 0,
        fee: amount.fee || 0,
      },
      paymentMethod,
      gateway: {
        provider: paymentMethod.gateway || "mock",
      },
      metadata: {
        ...metadata,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      },
    });

    await payment.addTimelineEntry(
      "pending",
      "Payment created and ready for processing"
    );

    ApiResponse.success(
      res,
      "Payment created successfully",
      {
        payment: payment.getSummary(),
      },
      201
    );
  } catch (error) {
    console.error("Create payment error:", error);
    ApiResponse.error(res, error.message || "Failed to create payment", 500);
  }
};

// @desc    Process payment
// @route   POST /api/payments/:id/process
// @access  Private
const processPayment = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id);

    if (!payment) {
      return ApiResponse.notFound(res, "Payment not found");
    }

    // Check if user owns the payment or is admin
    if (
      payment.customer.toString() !== req.user.id &&
      req.user.role !== "admin"
    ) {
      return ApiResponse.forbidden(
        res,
        "Not authorized to process this payment"
      );
    }

    // Check if payment is in correct status
    if (payment.status !== "pending") {
      return ApiResponse.error(
        res,
        `Cannot process payment with status: ${payment.status}`,
        400
      );
    }

    // Check if payment is expired
    if (payment.isExpired()) {
      await payment.updateStatus("cancelled", "Payment expired");
      return ApiResponse.error(res, "Payment has expired", 400);
    }

    // Update status to processing
    await payment.updateStatus("processing", "Payment processing started");

    try {
      // Get the appropriate gateway
      const gateway = mockGateways[payment.gateway.provider];
      if (!gateway) {
        throw new Error(
          `Unsupported payment gateway: ${payment.gateway.provider}`
        );
      }

      // Process payment through gateway
      const gatewayResponse = await gateway.processPayment({
        amount: payment.amount.total,
        currency: payment.amount.currency,
        paymentMethod: payment.paymentMethod,
        customer: payment.customerInfo,
        metadata: payment.metadata,
      });

      // Update payment with gateway response
      payment.gateway.transactionId = gatewayResponse.transactionId;
      payment.gateway.responseCode = gatewayResponse.responseCode;
      payment.gateway.responseMessage = gatewayResponse.responseMessage;
      payment.gateway.rawResponse = gatewayResponse;

      await payment.addAttempt("completed", null, gatewayResponse);
      await payment.updateStatus(
        "completed",
        "Payment processed successfully",
        gatewayResponse
      );

      // TODO: Notify order service about successful payment
      // await notifyOrderService(payment.order, 'payment_completed', payment.transactionId);

      ApiResponse.success(res, "Payment processed successfully", {
        payment: payment.getSummary(),
      });
    } catch (gatewayError) {
      console.error("Gateway error:", gatewayError);

      await payment.addAttempt("failed", gatewayError.message, {
        error: gatewayError.message,
      });
      await payment.updateStatus(
        "failed",
        `Payment failed: ${gatewayError.message}`
      );

      ApiResponse.error(res, `Payment failed: ${gatewayError.message}`, 400);
    }
  } catch (error) {
    console.error("Process payment error:", error);
    ApiResponse.error(res, "Failed to process payment", 500);
  }
};

// @desc    Get payment details
// @route   GET /api/payments/:id
// @access  Private
const getPayment = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate("customer", "name email")
      .populate("order", "orderNumber status");

    if (!payment) {
      return ApiResponse.notFound(res, "Payment not found");
    }

    // Check if user owns the payment or is admin/seller
    const isOwner = payment.customer._id.toString() === req.user.id;
    const isAdmin = req.user.role === "admin";

    if (!isOwner && !isAdmin) {
      return ApiResponse.forbidden(res, "Not authorized to view this payment");
    }

    ApiResponse.success(res, "Payment retrieved successfully", {
      payment: isOwner ? payment.getSummary() : payment,
    });
  } catch (error) {
    console.error("Get payment error:", error);
    ApiResponse.error(res, "Failed to retrieve payment", 500);
  }
};

// @desc    Get user's payments
// @route   GET /api/payments
// @access  Private
const getUserPayments = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const status = req.query.status;

    const filters = {
      customer: req.user.id,
      ...(status && { status }),
      page,
      limit,
      sortBy: req.query.sortBy || "newest",
    };

    const payments = await Payment.getPaymentsWithFilters(filters);
    const total = await Payment.countDocuments({
      customer: req.user.id,
      ...(status && { status }),
    });

    ApiResponse.success(res, "Payments retrieved successfully", {
      payments: payments.map((payment) => payment.getSummary()),
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error("Get user payments error:", error);
    ApiResponse.error(res, "Failed to retrieve payments", 500);
  }
};

// @desc    Cancel payment
// @route   PUT /api/payments/:id/cancel
// @access  Private
const cancelPayment = async (req, res) => {
  try {
    const { reason } = req.body;
    const payment = await Payment.findById(req.params.id);

    if (!payment) {
      return ApiResponse.notFound(res, "Payment not found");
    }

    // Check if user owns the payment or is admin
    if (
      payment.customer.toString() !== req.user.id &&
      req.user.role !== "admin"
    ) {
      return ApiResponse.forbidden(
        res,
        "Not authorized to cancel this payment"
      );
    }

    // Check if payment can be cancelled
    if (!["pending", "processing"].includes(payment.status)) {
      return ApiResponse.error(
        res,
        `Cannot cancel payment with status: ${payment.status}`,
        400
      );
    }

    await payment.updateStatus("cancelled", reason || "Cancelled by user");

    ApiResponse.success(res, "Payment cancelled successfully", {
      payment: payment.getSummary(),
    });
  } catch (error) {
    console.error("Cancel payment error:", error);
    ApiResponse.error(res, "Failed to cancel payment", 500);
  }
};

// @desc    Process refund
// @route   POST /api/payments/:id/refund
// @access  Private (Admin/Seller)
const processRefund = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const { amount, reason } = req.body;
    const payment = await Payment.findById(req.params.id);

    if (!payment) {
      return ApiResponse.notFound(res, "Payment not found");
    }

    // Check authorization
    if (req.user.role !== "admin") {
      return ApiResponse.forbidden(
        res,
        "Only administrators can process refunds"
      );
    }

    try {
      // Process refund in payment record
      await payment.processRefund(amount, reason, req.user.id);

      // Process refund through gateway
      const gateway = mockGateways[payment.gateway.provider];
      if (!gateway) {
        throw new Error(
          `Unsupported payment gateway: ${payment.gateway.provider}`
        );
      }

      const gatewayResponse = await gateway.processRefund(
        payment.gateway.transactionId,
        amount
      );

      // Find the refund and complete it
      const refund = payment.refunds[payment.refunds.length - 1];
      await payment.completeRefund(refund._id, gatewayResponse.refundId);

      // TODO: Notify order service about refund
      // await notifyOrderService(payment.order, 'payment_refunded', { amount, refundId: gatewayResponse.refundId });

      ApiResponse.success(res, "Refund processed successfully", {
        payment: payment.getSummary(),
        refund: {
          refundId: refund.refundId,
          amount,
          status: "completed",
          gatewayRefundId: gatewayResponse.refundId,
        },
      });
    } catch (refundError) {
      console.error("Refund error:", refundError);
      ApiResponse.error(res, `Refund failed: ${refundError.message}`, 400);
    }
  } catch (error) {
    console.error("Process refund error:", error);
    ApiResponse.error(res, "Failed to process refund", 500);
  }
};

// @desc    Get all payments (Admin only)
// @route   GET /api/payments/admin/all
// @access  Private (Admin)
const getAllPayments = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;

    const filters = {
      status: req.query.status,
      gateway: req.query.gateway,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      minAmount: req.query.minAmount
        ? parseFloat(req.query.minAmount)
        : undefined,
      maxAmount: req.query.maxAmount
        ? parseFloat(req.query.maxAmount)
        : undefined,
      page,
      limit,
      sortBy: req.query.sortBy || "newest",
    };

    const payments = await Payment.getPaymentsWithFilters(filters);
    const total = await Payment.countDocuments();

    ApiResponse.success(res, "All payments retrieved successfully", {
      payments,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
      filters: req.query,
    });
  } catch (error) {
    console.error("Get all payments error:", error);
    ApiResponse.error(res, "Failed to retrieve payments", 500);
  }
};

// @desc    Get payment statistics
// @route   GET /api/payments/stats
// @access  Private (Admin)
const getPaymentStats = async (req, res) => {
  try {
    const stats = await Payment.aggregate([
      {
        $group: {
          _id: null,
          totalPayments: { $sum: 1 },
          totalRevenue: { $sum: "$amount.total" },
          averagePayment: { $avg: "$amount.total" },
          completedPayments: {
            $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
          },
          failedPayments: {
            $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
          },
          pendingPayments: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          refundedPayments: {
            $sum: {
              $cond: [
                { $in: ["$status", ["refunded", "partially_refunded"]] },
                1,
                0,
              ],
            },
          },
          totalRefunded: { $sum: "$totalRefunded" },
        },
      },
    ]);

    const gatewayStats = await Payment.aggregate([
      {
        $group: {
          _id: "$gateway.provider",
          count: { $sum: 1 },
          revenue: { $sum: "$amount.total" },
          successRate: {
            $avg: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
          },
        },
      },
    ]);

    const result = stats[0] || {
      totalPayments: 0,
      totalRevenue: 0,
      averagePayment: 0,
      completedPayments: 0,
      failedPayments: 0,
      pendingPayments: 0,
      refundedPayments: 0,
      totalRefunded: 0,
    };

    ApiResponse.success(res, "Payment statistics retrieved successfully", {
      stats: result,
      gatewayStats,
    });
  } catch (error) {
    console.error("Get payment stats error:", error);
    ApiResponse.error(res, "Failed to retrieve payment statistics", 500);
  }
};

// @desc    Webhook handler for payment gateways
// @route   POST /api/payments/webhook/:provider
// @access  Public (but should be secured with webhook signatures)
const handleWebhook = async (req, res) => {
  try {
    const provider = req.params.provider;
    const webhookData = req.body;

    console.log(`Received webhook from ${provider}:`, webhookData);

    // TODO: Implement webhook signature verification
    // TODO: Process webhook based on provider and event type

    // For now, just acknowledge receipt
    res.status(200).json({ received: true });
  } catch (error) {
    console.error("Webhook error:", error);
    res.status(500).json({ error: "Webhook processing failed" });
  }
};

module.exports = {
  createPayment,
  processPayment,
  getPayment,
  getUserPayments,
  cancelPayment,
  processRefund,
  getAllPayments,
  getPaymentStats,
  handleWebhook,
};

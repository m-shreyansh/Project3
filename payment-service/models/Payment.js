const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");

const paymentMethodSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ["credit_card", "debit_card", "paypal", "stripe", "bank_transfer"],
    required: true,
  },
  cardInfo: {
    last4: String,
    brand: String, // visa, mastercard, amex, etc.
    expiryMonth: Number,
    expiryYear: Number,
    holderName: String,
  },
  paypalInfo: {
    email: String,
    paypalId: String,
  },
  stripeInfo: {
    paymentMethodId: String,
    customerId: String,
  },
  bankInfo: {
    accountNumber: String,
    routingNumber: String,
    bankName: String,
  },
  isDefault: {
    type: Boolean,
    default: false,
  },
});

const paymentSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      required: true,
      unique: true,
      default: () =>
        `PAY_${uuidv4().replace(/-/g, "").substring(0, 16).toUpperCase()}`,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "Order",
    },
    orderNumber: {
      type: String,
      required: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "User",
    },
    customerInfo: {
      name: String,
      email: String,
    },
    amount: {
      currency: {
        type: String,
        default: "USD",
        uppercase: true,
      },
      total: {
        type: Number,
        required: true,
        min: [0, "Payment amount cannot be negative"],
      },
      subtotal: Number,
      tax: Number,
      shipping: Number,
      discount: Number,
      fee: {
        type: Number,
        default: 0,
      },
    },
    paymentMethod: paymentMethodSchema,
    status: {
      type: String,
      enum: [
        "pending",
        "processing",
        "completed",
        "failed",
        "cancelled",
        "refunded",
        "partially_refunded",
      ],
      default: "pending",
    },
    gateway: {
      provider: {
        type: String,
        enum: ["stripe", "paypal", "mock", "bank_transfer"],
        required: true,
      },
      transactionId: String,
      responseCode: String,
      responseMessage: String,
      rawResponse: mongoose.Schema.Types.Mixed,
    },
    attempts: [
      {
        attemptedAt: {
          type: Date,
          default: Date.now,
        },
        status: String,
        errorMessage: String,
        gatewayResponse: mongoose.Schema.Types.Mixed,
      },
    ],
    refunds: [
      {
        refundId: {
          type: String,
          required: true,
          default: () =>
            `REF_${uuidv4().replace(/-/g, "").substring(0, 12).toUpperCase()}`,
        },
        amount: {
          type: Number,
          required: true,
          min: [0, "Refund amount cannot be negative"],
        },
        reason: String,
        status: {
          type: String,
          enum: ["pending", "processing", "completed", "failed"],
          default: "pending",
        },
        gatewayRefundId: String,
        processedAt: Date,
        requestedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    metadata: {
      ipAddress: String,
      userAgent: String,
      deviceFingerprint: String,
      riskScore: Number,
      fraudFlags: [String],
    },
    timeline: [
      {
        status: String,
        message: String,
        timestamp: {
          type: Date,
          default: Date.now,
        },
        details: mongoose.Schema.Types.Mixed,
      },
    ],
    webhookEvents: [
      {
        eventType: String,
        eventId: String,
        receivedAt: {
          type: Date,
          default: Date.now,
        },
        processed: {
          type: Boolean,
          default: false,
        },
        data: mongoose.Schema.Types.Mixed,
      },
    ],
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
    },
    completedAt: Date,
    failedAt: Date,
    cancelledAt: Date,
  },
  {
    timestamps: true,
  }
);

// Indexes for better query performance
paymentSchema.index({ transactionId: 1 });
paymentSchema.index({ order: 1 });
paymentSchema.index({ customer: 1, createdAt: -1 });
paymentSchema.index({ status: 1 });
paymentSchema.index({ "gateway.provider": 1 });
paymentSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
paymentSchema.index({ createdAt: -1 });

// Virtual for total refunded amount
paymentSchema.virtual("totalRefunded").get(function () {
  return this.refunds
    .filter((refund) => refund.status === "completed")
    .reduce((total, refund) => total + refund.amount, 0);
});

// Virtual for remaining refundable amount
paymentSchema.virtual("refundableAmount").get(function () {
  return Math.max(0, this.amount.total - this.totalRefunded);
});

// Virtual for payment age in minutes
paymentSchema.virtual("ageInMinutes").get(function () {
  return Math.floor((new Date() - this.createdAt) / (1000 * 60));
});

// Method to add timeline entry
paymentSchema.methods.addTimelineEntry = function (
  status,
  message,
  details = {}
) {
  this.timeline.push({
    status,
    message,
    details,
    timestamp: new Date(),
  });
  return this.save();
};

// Method to update payment status
paymentSchema.methods.updateStatus = function (
  newStatus,
  message,
  gatewayResponse = {}
) {
  const oldStatus = this.status;
  this.status = newStatus;

  // Set completion timestamps
  if (newStatus === "completed" && !this.completedAt) {
    this.completedAt = new Date();
  } else if (newStatus === "failed" && !this.failedAt) {
    this.failedAt = new Date();
  } else if (newStatus === "cancelled" && !this.cancelledAt) {
    this.cancelledAt = new Date();
  }

  // Add timeline entry
  this.addTimelineEntry(
    newStatus,
    message || `Payment status changed from ${oldStatus} to ${newStatus}`,
    { gatewayResponse, previousStatus: oldStatus }
  );

  return this.save();
};

// Method to add payment attempt
paymentSchema.methods.addAttempt = function (
  status,
  errorMessage = null,
  gatewayResponse = {}
) {
  this.attempts.push({
    attemptedAt: new Date(),
    status,
    errorMessage,
    gatewayResponse,
  });

  return this.save();
};

// Method to process refund
paymentSchema.methods.processRefund = function (amount, reason, requestedBy) {
  if (this.status !== "completed") {
    throw new Error("Can only refund completed payments");
  }

  if (amount > this.refundableAmount) {
    throw new Error(
      `Refund amount exceeds refundable amount: ${this.refundableAmount}`
    );
  }

  const refund = {
    amount,
    reason,
    requestedBy,
    status: "pending",
  };

  this.refunds.push(refund);

  // Update payment status if full refund
  if (amount === this.refundableAmount) {
    this.status = "refunded";
  } else if (this.totalRefunded > 0) {
    this.status = "partially_refunded";
  }

  this.addTimelineEntry(
    "refund_requested",
    `Refund of ${amount} requested: ${reason}`,
    { refund }
  );

  return this.save();
};

// Method to complete refund
paymentSchema.methods.completeRefund = function (refundId, gatewayRefundId) {
  const refund = this.refunds.id(refundId);
  if (!refund) {
    throw new Error("Refund not found");
  }

  refund.status = "completed";
  refund.processedAt = new Date();
  refund.gatewayRefundId = gatewayRefundId;

  // Update payment status
  const totalRefunded = this.totalRefunded + refund.amount;
  if (totalRefunded >= this.amount.total) {
    this.status = "refunded";
  } else {
    this.status = "partially_refunded";
  }

  this.addTimelineEntry(
    "refund_completed",
    `Refund of ${refund.amount} completed`,
    { refund }
  );

  return this.save();
};

// Method to check if payment is expired
paymentSchema.methods.isExpired = function () {
  return (
    this.expiresAt && new Date() > this.expiresAt && this.status === "pending"
  );
};

// Method to get payment summary
paymentSchema.methods.getSummary = function () {
  return {
    transactionId: this.transactionId,
    orderNumber: this.orderNumber,
    amount: this.amount,
    status: this.status,
    paymentMethod: {
      type: this.paymentMethod.type,
      ...(this.paymentMethod.cardInfo && {
        cardInfo: {
          last4: this.paymentMethod.cardInfo.last4,
          brand: this.paymentMethod.cardInfo.brand,
        },
      }),
    },
    gateway: {
      provider: this.gateway.provider,
      transactionId: this.gateway.transactionId,
    },
    totalRefunded: this.totalRefunded,
    refundableAmount: this.refundableAmount,
    createdAt: this.createdAt,
    completedAt: this.completedAt,
    timeline: this.timeline.map((entry) => ({
      status: entry.status,
      message: entry.message,
      timestamp: entry.timestamp,
    })),
  };
};

// Static method to get payments with filters
paymentSchema.statics.getPaymentsWithFilters = function (filters = {}) {
  const {
    customer,
    status,
    gateway,
    dateFrom,
    dateTo,
    minAmount,
    maxAmount,
    sortBy,
    page = 1,
    limit = 10,
  } = filters;

  const query = {};

  // Customer filter
  if (customer) query.customer = customer;

  // Status filter
  if (status) query.status = status;

  // Gateway filter
  if (gateway) query["gateway.provider"] = gateway;

  // Date range filter
  if (dateFrom || dateTo) {
    query.createdAt = {};
    if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
    if (dateTo) query.createdAt.$lte = new Date(dateTo);
  }

  // Amount range filter
  if (minAmount !== undefined || maxAmount !== undefined) {
    query["amount.total"] = {};
    if (minAmount !== undefined) query["amount.total"].$gte = minAmount;
    if (maxAmount !== undefined) query["amount.total"].$lte = maxAmount;
  }

  // Sorting
  let sortOptions = {};
  switch (sortBy) {
    case "amount_asc":
      sortOptions["amount.total"] = 1;
      break;
    case "amount_desc":
      sortOptions["amount.total"] = -1;
      break;
    case "status":
      sortOptions.status = 1;
      break;
    case "oldest":
      sortOptions.createdAt = 1;
      break;
    default:
      sortOptions.createdAt = -1;
  }

  const skip = (page - 1) * limit;

  return this.find(query)
    .sort(sortOptions)
    .skip(skip)
    .limit(limit)
    .populate("customer", "name email")
    .populate("order", "orderNumber status");
};

// Static method to cleanup expired payments
paymentSchema.statics.cleanupExpiredPayments = async function () {
  const expiredPayments = await this.find({
    status: "pending",
    expiresAt: { $lt: new Date() },
  });

  for (const payment of expiredPayments) {
    await payment.updateStatus("cancelled", "Payment expired");
  }

  return expiredPayments.length;
};

module.exports = mongoose.model("Payment", paymentSchema);

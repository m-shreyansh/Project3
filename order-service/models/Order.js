const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    ref: "Product",
  },
  productInfo: {
    name: { type: String, required: true },
    price: { type: Number, required: true },
    image: String,
    sku: String,
  },
  quantity: {
    type: Number,
    required: true,
    min: [1, "Quantity must be at least 1"],
  },
  price: {
    type: Number,
    required: true,
    min: [0, "Price cannot be negative"],
  },
  total: {
    type: Number,
    required: true,
    min: [0, "Total cannot be negative"],
  },
  seller: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    ref: "User",
  },
  sellerInfo: {
    name: String,
    email: String,
  },
  status: {
    type: String,
    enum: [
      "pending",
      "confirmed",
      "shipped",
      "delivered",
      "cancelled",
      "returned",
    ],
    default: "pending",
  },
  trackingNumber: String,
  shippedAt: Date,
  deliveredAt: Date,
});

const shippingAddressSchema = new mongoose.Schema({
  fullName: { type: String, required: true },
  phone: { type: String, required: true },
  street: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  zipCode: { type: String, required: true },
  country: { type: String, required: true, default: "USA" },
  isDefault: { type: Boolean, default: false },
});

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "User",
    },
    customerInfo: {
      name: String,
      email: String,
      phone: String,
    },
    items: [orderItemSchema],
    pricing: {
      subtotal: {
        type: Number,
        required: true,
        min: [0, "Subtotal cannot be negative"],
      },
      tax: {
        type: Number,
        default: 0,
        min: [0, "Tax cannot be negative"],
      },
      shipping: {
        type: Number,
        default: 0,
        min: [0, "Shipping cost cannot be negative"],
      },
      discount: {
        type: Number,
        default: 0,
        min: [0, "Discount cannot be negative"],
      },
      total: {
        type: Number,
        required: true,
        min: [0, "Total cannot be negative"],
      },
    },
    shippingAddress: shippingAddressSchema,
    billingAddress: shippingAddressSchema,
    paymentInfo: {
      method: {
        type: String,
        enum: [
          "credit_card",
          "debit_card",
          "paypal",
          "stripe",
          "cash_on_delivery",
        ],
        required: true,
      },
      status: {
        type: String,
        enum: ["pending", "processing", "completed", "failed", "refunded"],
        default: "pending",
      },
      transactionId: String,
      paymentDate: Date,
      refundId: String,
      refundDate: Date,
      refundAmount: Number,
    },
    status: {
      type: String,
      enum: [
        "pending",
        "confirmed",
        "processing",
        "shipped",
        "delivered",
        "cancelled",
        "returned",
      ],
      default: "pending",
    },
    orderNotes: String,
    customerNotes: String,
    tracking: {
      carrier: String,
      trackingNumber: String,
      trackingUrl: String,
      estimatedDelivery: Date,
    },
    timeline: [
      {
        status: String,
        message: String,
        timestamp: { type: Date, default: Date.now },
        updatedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      },
    ],
    cancellation: {
      reason: String,
      cancelledBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
      cancelledAt: Date,
      refundStatus: {
        type: String,
        enum: ["pending", "processing", "completed", "failed"],
        default: "pending",
      },
    },
    return: {
      reason: String,
      requestedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
      requestedAt: Date,
      status: {
        type: String,
        enum: ["requested", "approved", "rejected", "completed"],
        default: "requested",
      },
      refundAmount: Number,
      returnTrackingNumber: String,
    },
    couponCode: String,
    isGift: {
      type: Boolean,
      default: false,
    },
    giftMessage: String,
    priority: {
      type: String,
      enum: ["low", "normal", "high", "urgent"],
      default: "normal",
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for better query performance
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ orderNumber: 1 });
orderSchema.index({ status: 1 });
orderSchema.index({ "items.seller": 1 });
orderSchema.index({ "paymentInfo.status": 1 });
orderSchema.index({ createdAt: -1 });

// Pre-save middleware to generate order number
orderSchema.pre("save", async function (next) {
  if (this.isNew && !this.orderNumber) {
    const count = await this.constructor.countDocuments();
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const orderNum = (count + 1).toString().padStart(6, "0");
    this.orderNumber = `ORD${year}${month}${orderNum}`;
  }
  next();
});

// Pre-save middleware to calculate totals
orderSchema.pre("save", function (next) {
  if (this.items && this.items.length > 0) {
    // Calculate subtotal from items
    this.pricing.subtotal = this.items.reduce(
      (sum, item) => sum + item.total,
      0
    );

    // Calculate total
    this.pricing.total =
      this.pricing.subtotal +
      this.pricing.tax +
      this.pricing.shipping -
      this.pricing.discount;

    // Calculate individual item totals
    this.items.forEach((item) => {
      item.total = item.price * item.quantity;
    });
  }
  next();
});

// Method to add timeline entry
orderSchema.methods.addTimelineEntry = function (status, message, updatedBy) {
  this.timeline.push({
    status,
    message,
    updatedBy,
    timestamp: new Date(),
  });
  return this.save();
};

// Method to update order status
orderSchema.methods.updateStatus = function (newStatus, message, updatedBy) {
  const oldStatus = this.status;
  this.status = newStatus;

  // Add timeline entry
  this.addTimelineEntry(
    newStatus,
    message || `Order status changed from ${oldStatus} to ${newStatus}`,
    updatedBy
  );

  // Update item statuses for certain order statuses
  if (["confirmed", "shipped", "delivered", "cancelled"].includes(newStatus)) {
    this.items.forEach((item) => {
      if (
        item.status === "pending" ||
        (newStatus === "cancelled" && item.status !== "shipped")
      ) {
        item.status = newStatus;

        if (newStatus === "shipped") {
          item.shippedAt = new Date();
        } else if (newStatus === "delivered") {
          item.deliveredAt = new Date();
        }
      }
    });
  }

  return this.save();
};

// Method to cancel order
orderSchema.methods.cancelOrder = function (reason, cancelledBy) {
  this.status = "cancelled";
  this.cancellation = {
    reason,
    cancelledBy,
    cancelledAt: new Date(),
    refundStatus:
      this.paymentInfo.status === "completed" ? "pending" : "completed",
  };

  // Cancel all pending items
  this.items.forEach((item) => {
    if (["pending", "confirmed"].includes(item.status)) {
      item.status = "cancelled";
    }
  });

  this.addTimelineEntry("cancelled", `Order cancelled: ${reason}`, cancelledBy);
  return this.save();
};

// Method to process return
orderSchema.methods.processReturn = function (reason, requestedBy) {
  this.return = {
    reason,
    requestedBy,
    requestedAt: new Date(),
    status: "requested",
  };

  this.addTimelineEntry(
    "return_requested",
    `Return requested: ${reason}`,
    requestedBy
  );
  return this.save();
};

// Method to get order summary for customer
orderSchema.methods.getCustomerSummary = function () {
  return {
    orderNumber: this.orderNumber,
    status: this.status,
    items: this.items.map((item) => ({
      productInfo: item.productInfo,
      quantity: item.quantity,
      price: item.price,
      total: item.total,
      status: item.status,
    })),
    pricing: this.pricing,
    shippingAddress: this.shippingAddress,
    paymentInfo: {
      method: this.paymentInfo.method,
      status: this.paymentInfo.status,
    },
    tracking: this.tracking,
    createdAt: this.createdAt,
    timeline: this.timeline.map((entry) => ({
      status: entry.status,
      message: entry.message,
      timestamp: entry.timestamp,
    })),
  };
};

// Static method to get orders with filters
orderSchema.statics.getOrdersWithFilters = function (filters = {}) {
  const {
    customer,
    seller,
    status,
    paymentStatus,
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

  // Seller filter
  if (seller) query["items.seller"] = seller;

  // Status filter
  if (status) query.status = status;

  // Payment status filter
  if (paymentStatus) query["paymentInfo.status"] = paymentStatus;

  // Date range filter
  if (dateFrom || dateTo) {
    query.createdAt = {};
    if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
    if (dateTo) query.createdAt.$lte = new Date(dateTo);
  }

  // Amount range filter
  if (minAmount !== undefined || maxAmount !== undefined) {
    query["pricing.total"] = {};
    if (minAmount !== undefined) query["pricing.total"].$gte = minAmount;
    if (maxAmount !== undefined) query["pricing.total"].$lte = maxAmount;
  }

  // Sorting
  let sortOptions = {};
  switch (sortBy) {
    case "amount_asc":
      sortOptions["pricing.total"] = 1;
      break;
    case "amount_desc":
      sortOptions["pricing.total"] = -1;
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
    .populate("items.seller", "name email");
};

module.exports = mongoose.model("Order", orderSchema);

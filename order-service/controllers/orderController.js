const Order = require("../models/Order");
const ApiResponse = require("../../shared/utils/response");
const { validationResult } = require("express-validator");
const axios = require("axios");

// Helper function to validate products and get product info
const validateAndGetProductInfo = async (items) => {
  const productServiceUrl =
    process.env.PRODUCT_SERVICE_URL || "http://localhost:3002";
  const validatedItems = [];

  for (const item of items) {
    try {
      // Get product info from product service
      const response = await axios.get(
        `${productServiceUrl}/api/products/${item.product}`
      );
      const product = response.data.data.product;

      // Check if product is active and has sufficient inventory
      if (!product.isActive) {
        throw new Error(`Product ${product.name} is not available`);
      }

      const availableQuantity =
        product.inventory.quantity - product.inventory.reserved;
      if (availableQuantity < item.quantity) {
        throw new Error(
          `Insufficient inventory for ${product.name}. Available: ${availableQuantity}, Requested: ${item.quantity}`
        );
      }

      validatedItems.push({
        product: product._id,
        productInfo: {
          name: product.name,
          price: product.price,
          image: product.images?.[0]?.url || "",
          sku: product.sku,
        },
        quantity: item.quantity,
        price: product.price,
        total: product.price * item.quantity,
        seller: product.seller._id || product.seller,
        sellerInfo: {
          name: product.sellerInfo?.name || product.seller.name,
          email: product.sellerInfo?.email || product.seller.email,
        },
      });
    } catch (error) {
      throw new Error(`Product validation failed: ${error.message}`);
    }
  }

  return validatedItems;
};

// Helper function to reserve inventory
const reserveInventory = async (items) => {
  const productServiceUrl =
    process.env.PRODUCT_SERVICE_URL || "http://localhost:3002";

  for (const item of items) {
    try {
      await axios.post(
        `${productServiceUrl}/api/products/${item.product}/reserve`,
        {
          quantity: item.quantity,
        }
      );
    } catch (error) {
      // If reservation fails, we should rollback previous reservations
      console.error(
        `Failed to reserve inventory for product ${item.product}:`,
        error.message
      );
      throw new Error("Failed to reserve inventory");
    }
  }
};

// @desc    Create new order
// @route   POST /api/orders
// @access  Private
const createOrder = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const {
      items,
      shippingAddress,
      billingAddress,
      paymentMethod,
      customerNotes,
      couponCode,
      isGift,
      giftMessage,
    } = req.body;

    // Validate and get product information
    const validatedItems = await validateAndGetProductInfo(items);

    // Calculate pricing
    const subtotal = validatedItems.reduce((sum, item) => sum + item.total, 0);
    const tax = subtotal * 0.08; // 8% tax rate
    const shipping = subtotal > 100 ? 0 : 10; // Free shipping over $100
    const discount = 0; // TODO: Apply coupon discount
    const total = subtotal + tax + shipping - discount;

    // Create order
    const order = await Order.create({
      customer: req.user.id,
      customerInfo: {
        name: req.user.name,
        email: req.user.email,
        phone: req.user.profile?.phone || "",
      },
      items: validatedItems,
      pricing: {
        subtotal,
        tax: Math.round(tax * 100) / 100,
        shipping,
        discount,
        total: Math.round(total * 100) / 100,
      },
      shippingAddress,
      billingAddress: billingAddress || shippingAddress,
      paymentInfo: {
        method: paymentMethod,
        status: "pending",
      },
      customerNotes,
      couponCode,
      isGift,
      giftMessage,
    });

    // Add initial timeline entry
    await order.addTimelineEntry(
      "pending",
      "Order created successfully",
      req.user.id
    );

    // TODO: Reserve inventory (commented out for now to avoid external dependencies)
    // await reserveInventory(validatedItems);

    ApiResponse.success(
      res,
      "Order created successfully",
      {
        order: order.getCustomerSummary(),
      },
      201
    );
  } catch (error) {
    console.error("Create order error:", error);
    ApiResponse.error(res, error.message || "Failed to create order", 500);
  }
};

// @desc    Get user's orders
// @route   GET /api/orders
// @access  Private
const getUserOrders = async (req, res) => {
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

    const orders = await Order.getOrdersWithFilters(filters);
    const total = await Order.countDocuments({
      customer: req.user.id,
      ...(status && { status }),
    });

    ApiResponse.success(res, "Orders retrieved successfully", {
      orders: orders.map((order) => order.getCustomerSummary()),
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error("Get user orders error:", error);
    ApiResponse.error(res, "Failed to retrieve orders", 500);
  }
};

// @desc    Get single order
// @route   GET /api/orders/:id
// @access  Private
const getOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate("customer", "name email")
      .populate("items.seller", "name email");

    if (!order) {
      return ApiResponse.notFound(res, "Order not found");
    }

    // Check if user owns the order or is admin/seller
    const isOwner = order.customer._id.toString() === req.user.id;
    const isAdmin = req.user.role === "admin";
    const isSeller = order.items.some(
      (item) => item.seller._id.toString() === req.user.id
    );

    if (!isOwner && !isAdmin && !isSeller) {
      return ApiResponse.forbidden(res, "Not authorized to view this order");
    }

    ApiResponse.success(res, "Order retrieved successfully", {
      order: isOwner ? order.getCustomerSummary() : order,
    });
  } catch (error) {
    console.error("Get order error:", error);
    ApiResponse.error(res, "Failed to retrieve order", 500);
  }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Private (Admin/Seller)
const updateOrderStatus = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const { status, message, trackingNumber, carrier } = req.body;
    const order = await Order.findById(req.params.id);

    if (!order) {
      return ApiResponse.notFound(res, "Order not found");
    }

    // Check authorization
    const isAdmin = req.user.role === "admin";
    const isSeller = order.items.some(
      (item) => item.seller.toString() === req.user.id
    );

    if (!isAdmin && !isSeller) {
      return ApiResponse.forbidden(res, "Not authorized to update this order");
    }

    // Update tracking info if provided
    if (trackingNumber) {
      order.tracking.trackingNumber = trackingNumber;
      order.tracking.carrier = carrier;
      if (carrier) {
        order.tracking.trackingUrl = `https://track.${carrier.toLowerCase()}.com/${trackingNumber}`;
      }
    }

    // Update status
    await order.updateStatus(status, message, req.user.id);

    ApiResponse.success(res, "Order status updated successfully", {
      order: order.getCustomerSummary(),
    });
  } catch (error) {
    console.error("Update order status error:", error);
    ApiResponse.error(res, "Failed to update order status", 500);
  }
};

// @desc    Cancel order
// @route   PUT /api/orders/:id/cancel
// @access  Private
const cancelOrder = async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await Order.findById(req.params.id);

    if (!order) {
      return ApiResponse.notFound(res, "Order not found");
    }

    // Check if user owns the order or is admin
    const isOwner = order.customer.toString() === req.user.id;
    const isAdmin = req.user.role === "admin";

    if (!isOwner && !isAdmin) {
      return ApiResponse.forbidden(res, "Not authorized to cancel this order");
    }

    // Check if order can be cancelled
    if (
      ["shipped", "delivered", "cancelled", "returned"].includes(order.status)
    ) {
      return ApiResponse.error(
        res,
        `Cannot cancel order with status: ${order.status}`,
        400
      );
    }

    await order.cancelOrder(reason || "Cancelled by customer", req.user.id);

    ApiResponse.success(res, "Order cancelled successfully", {
      order: order.getCustomerSummary(),
    });
  } catch (error) {
    console.error("Cancel order error:", error);
    ApiResponse.error(res, "Failed to cancel order", 500);
  }
};

// @desc    Request order return
// @route   POST /api/orders/:id/return
// @access  Private
const requestReturn = async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await Order.findById(req.params.id);

    if (!order) {
      return ApiResponse.notFound(res, "Order not found");
    }

    // Check if user owns the order
    if (order.customer.toString() !== req.user.id) {
      return ApiResponse.forbidden(res, "Not authorized to return this order");
    }

    // Check if order can be returned
    if (order.status !== "delivered") {
      return ApiResponse.error(
        res,
        "Only delivered orders can be returned",
        400
      );
    }

    // Check if return window is still open (30 days)
    const deliveryDate = order.timeline.find(
      (entry) => entry.status === "delivered"
    )?.timestamp;
    if (deliveryDate) {
      const daysSinceDelivery =
        (new Date() - deliveryDate) / (1000 * 60 * 60 * 24);
      if (daysSinceDelivery > 30) {
        return ApiResponse.error(
          res,
          "Return window has expired (30 days)",
          400
        );
      }
    }

    await order.processReturn(reason, req.user.id);

    ApiResponse.success(res, "Return request submitted successfully", {
      order: order.getCustomerSummary(),
    });
  } catch (error) {
    console.error("Request return error:", error);
    ApiResponse.error(res, "Failed to request return", 500);
  }
};

// @desc    Get seller orders
// @route   GET /api/orders/seller/orders
// @access  Private (Seller/Admin)
const getSellerOrders = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const status = req.query.status;

    const filters = {
      seller: req.user.id,
      ...(status && { status }),
      page,
      limit,
      sortBy: req.query.sortBy || "newest",
    };

    const orders = await Order.getOrdersWithFilters(filters);
    const total = await Order.countDocuments({
      "items.seller": req.user.id,
      ...(status && { status }),
    });

    ApiResponse.success(res, "Seller orders retrieved successfully", {
      orders,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error("Get seller orders error:", error);
    ApiResponse.error(res, "Failed to retrieve seller orders", 500);
  }
};

// @desc    Get all orders (Admin only)
// @route   GET /api/orders/admin/all
// @access  Private (Admin)
const getAllOrders = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;

    const filters = {
      status: req.query.status,
      paymentStatus: req.query.paymentStatus,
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

    const orders = await Order.getOrdersWithFilters(filters);
    const total = await Order.countDocuments();

    ApiResponse.success(res, "All orders retrieved successfully", {
      orders,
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
    console.error("Get all orders error:", error);
    ApiResponse.error(res, "Failed to retrieve orders", 500);
  }
};

// @desc    Get order statistics
// @route   GET /api/orders/stats
// @access  Private (Admin/Seller)
const getOrderStats = async (req, res) => {
  try {
    const userId = req.user.id;
    const isAdmin = req.user.role === "admin";

    // Base match condition
    const matchCondition = isAdmin ? {} : { "items.seller": userId };

    const stats = await Order.aggregate([
      { $match: matchCondition },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: "$pricing.total" },
          averageOrderValue: { $avg: "$pricing.total" },
          pendingOrders: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          confirmedOrders: {
            $sum: { $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0] },
          },
          shippedOrders: {
            $sum: { $cond: [{ $eq: ["$status", "shipped"] }, 1, 0] },
          },
          deliveredOrders: {
            $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
          },
          cancelledOrders: {
            $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] },
          },
        },
      },
    ]);

    const result = stats[0] || {
      totalOrders: 0,
      totalRevenue: 0,
      averageOrderValue: 0,
      pendingOrders: 0,
      confirmedOrders: 0,
      shippedOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
    };

    ApiResponse.success(res, "Order statistics retrieved successfully", {
      stats: result,
    });
  } catch (error) {
    console.error("Get order stats error:", error);
    ApiResponse.error(res, "Failed to retrieve order statistics", 500);
  }
};

module.exports = {
  createOrder,
  getUserOrders,
  getOrder,
  updateOrderStatus,
  cancelOrder,
  requestReturn,
  getSellerOrders,
  getAllOrders,
  getOrderStats,
};

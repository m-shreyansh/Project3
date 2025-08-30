const Product = require("../models/Product");
const ApiResponse = require("../../shared/utils/response");
const { validationResult } = require("express-validator");

// @desc    Get all products with search and filters
// @route   GET /api/products
// @access  Public
const getProducts = async (req, res) => {
  try {
    const filters = {
      keyword: req.query.keyword,
      category: req.query.category,
      subcategory: req.query.subcategory,
      minPrice: req.query.minPrice ? parseFloat(req.query.minPrice) : undefined,
      maxPrice: req.query.maxPrice ? parseFloat(req.query.maxPrice) : undefined,
      brand: req.query.brand,
      minRating: req.query.minRating
        ? parseFloat(req.query.minRating)
        : undefined,
      inStock: req.query.inStock === "true",
      featured: req.query.featured === "true",
      sortBy: req.query.sortBy || "newest",
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 10,
    };

    const products = await Product.searchProducts(filters);
    const total = await Product.countDocuments({
      isActive: true,
      ...(filters.category && { category: filters.category }),
      ...(filters.keyword && { $text: { $search: filters.keyword } }),
    });

    ApiResponse.success(res, "Products retrieved successfully", {
      products,
      pagination: {
        current: filters.page,
        pages: Math.ceil(total / filters.limit),
        total,
        hasNext: filters.page < Math.ceil(total / filters.limit),
        hasPrev: filters.page > 1,
      },
      filters: req.query,
    });
  } catch (error) {
    console.error("Get products error:", error);
    ApiResponse.error(res, "Failed to retrieve products", 500);
  }
};

// @desc    Get single product by ID
// @route   GET /api/products/:id
// @access  Public
const getProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .populate("seller", "name email profile")
      .populate("reviews.user", "name");

    if (!product || !product.isActive) {
      return ApiResponse.notFound(res, "Product not found");
    }

    ApiResponse.success(res, "Product retrieved successfully", { product });
  } catch (error) {
    console.error("Get product error:", error);
    ApiResponse.error(res, "Failed to retrieve product", 500);
  }
};

// @desc    Get product by slug
// @route   GET /api/products/slug/:slug
// @access  Public
const getProductBySlug = async (req, res) => {
  try {
    const product = await Product.findOne({
      "seo.slug": req.params.slug,
      isActive: true,
    })
      .populate("seller", "name email profile")
      .populate("reviews.user", "name");

    if (!product) {
      return ApiResponse.notFound(res, "Product not found");
    }

    ApiResponse.success(res, "Product retrieved successfully", { product });
  } catch (error) {
    console.error("Get product by slug error:", error);
    ApiResponse.error(res, "Failed to retrieve product", 500);
  }
};

// @desc    Create new product
// @route   POST /api/products
// @access  Private (Seller/Admin)
const createProduct = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const productData = {
      ...req.body,
      seller: req.user.id,
      sellerInfo: {
        name: req.user.name,
        email: req.user.email,
      },
    };

    const product = await Product.create(productData);

    ApiResponse.success(res, "Product created successfully", { product }, 201);
  } catch (error) {
    console.error("Create product error:", error);

    if (error.code === 11000) {
      if (error.keyPattern.sku) {
        return ApiResponse.error(res, "Product SKU already exists", 400);
      }
      if (error.keyPattern["seo.slug"]) {
        return ApiResponse.error(res, "Product slug already exists", 400);
      }
    }

    ApiResponse.error(res, "Failed to create product", 500);
  }
};

// @desc    Update product
// @route   PUT /api/products/:id
// @access  Private (Owner/Admin)
const updateProduct = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    let product = await Product.findById(req.params.id);

    if (!product) {
      return ApiResponse.notFound(res, "Product not found");
    }

    // Check ownership or admin role
    if (
      product.seller.toString() !== req.user.id &&
      req.user.role !== "admin"
    ) {
      return ApiResponse.forbidden(
        res,
        "Not authorized to update this product"
      );
    }

    // Update product
    Object.keys(req.body).forEach((key) => {
      if (req.body[key] !== undefined) {
        product[key] = req.body[key];
      }
    });

    await product.save();

    ApiResponse.success(res, "Product updated successfully", { product });
  } catch (error) {
    console.error("Update product error:", error);

    if (error.code === 11000) {
      if (error.keyPattern.sku) {
        return ApiResponse.error(res, "Product SKU already exists", 400);
      }
      if (error.keyPattern["seo.slug"]) {
        return ApiResponse.error(res, "Product slug already exists", 400);
      }
    }

    ApiResponse.error(res, "Failed to update product", 500);
  }
};

// @desc    Delete product
// @route   DELETE /api/products/:id
// @access  Private (Owner/Admin)
const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return ApiResponse.notFound(res, "Product not found");
    }

    // Check ownership or admin role
    if (
      product.seller.toString() !== req.user.id &&
      req.user.role !== "admin"
    ) {
      return ApiResponse.forbidden(
        res,
        "Not authorized to delete this product"
      );
    }

    // Soft delete - mark as inactive
    product.isActive = false;
    await product.save();

    ApiResponse.success(res, "Product deleted successfully");
  } catch (error) {
    console.error("Delete product error:", error);
    ApiResponse.error(res, "Failed to delete product", 500);
  }
};

// @desc    Add product review
// @route   POST /api/products/:id/reviews
// @access  Private
const addReview = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const { rating, comment } = req.body;
    const product = await Product.findById(req.params.id);

    if (!product || !product.isActive) {
      return ApiResponse.notFound(res, "Product not found");
    }

    // Check if user is trying to review their own product
    if (product.seller.toString() === req.user.id) {
      return ApiResponse.error(res, "Cannot review your own product", 400);
    }

    await product.addReview(req.user.id, req.user.name, rating, comment);

    ApiResponse.success(res, "Review added successfully", {
      ratings: product.ratings,
      reviewsCount: product.reviews.length,
    });
  } catch (error) {
    console.error("Add review error:", error);
    ApiResponse.error(res, "Failed to add review", 500);
  }
};

// @desc    Get product reviews
// @route   GET /api/products/:id/reviews
// @access  Public
const getReviews = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;

    const product = await Product.findById(req.params.id)
      .populate("reviews.user", "name")
      .select("reviews ratings");

    if (!product) {
      return ApiResponse.notFound(res, "Product not found");
    }

    // Paginate reviews
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const reviews = product.reviews
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(startIndex, endIndex);

    ApiResponse.success(res, "Reviews retrieved successfully", {
      reviews,
      ratings: product.ratings,
      pagination: {
        current: page,
        pages: Math.ceil(product.reviews.length / limit),
        total: product.reviews.length,
        hasNext: endIndex < product.reviews.length,
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error("Get reviews error:", error);
    ApiResponse.error(res, "Failed to retrieve reviews", 500);
  }
};

// @desc    Get seller's products
// @route   GET /api/products/seller/my-products
// @access  Private (Seller/Admin)
const getSellerProducts = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const products = await Product.find({ seller: req.user.id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select("-reviews");

    const total = await Product.countDocuments({ seller: req.user.id });

    ApiResponse.success(res, "Seller products retrieved successfully", {
      products,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error("Get seller products error:", error);
    ApiResponse.error(res, "Failed to retrieve seller products", 500);
  }
};

// @desc    Update inventory
// @route   PUT /api/products/:id/inventory
// @access  Private (Owner/Admin)
const updateInventory = async (req, res) => {
  try {
    const { quantity, lowStockThreshold } = req.body;
    const product = await Product.findById(req.params.id);

    if (!product) {
      return ApiResponse.notFound(res, "Product not found");
    }

    // Check ownership or admin role
    if (
      product.seller.toString() !== req.user.id &&
      req.user.role !== "admin"
    ) {
      return ApiResponse.forbidden(
        res,
        "Not authorized to update this product inventory"
      );
    }

    if (quantity !== undefined) {
      product.inventory.quantity = quantity;
    }

    if (lowStockThreshold !== undefined) {
      product.inventory.lowStockThreshold = lowStockThreshold;
    }

    await product.save();

    ApiResponse.success(res, "Inventory updated successfully", {
      inventory: product.inventory,
      availableQuantity: product.availableQuantity,
      isLowStock: product.isLowStock,
    });
  } catch (error) {
    console.error("Update inventory error:", error);
    ApiResponse.error(res, "Failed to update inventory", 500);
  }
};

// @desc    Get categories
// @route   GET /api/products/categories
// @access  Public
const getCategories = async (req, res) => {
  try {
    const categories = await Product.distinct("category", { isActive: true });
    const categoriesWithCounts = await Promise.all(
      categories.map(async (category) => {
        const count = await Product.countDocuments({
          category,
          isActive: true,
        });
        const subcategories = await Product.distinct("subcategory", {
          category,
          isActive: true,
          subcategory: { $ne: null, $ne: "" },
        });
        return { name: category, count, subcategories };
      })
    );

    ApiResponse.success(res, "Categories retrieved successfully", {
      categories: categoriesWithCounts,
    });
  } catch (error) {
    console.error("Get categories error:", error);
    ApiResponse.error(res, "Failed to retrieve categories", 500);
  }
};

module.exports = {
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
};

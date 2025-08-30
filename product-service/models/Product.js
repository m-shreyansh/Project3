const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    ref: "User",
  },
  userName: {
    type: String,
    required: true,
  },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5,
  },
  comment: {
    type: String,
    required: true,
    maxlength: 500,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Please provide product name"],
      trim: true,
      maxlength: [100, "Product name cannot exceed 100 characters"],
    },
    description: {
      type: String,
      required: [true, "Please provide product description"],
      maxlength: [2000, "Description cannot exceed 2000 characters"],
    },
    price: {
      type: Number,
      required: [true, "Please provide product price"],
      min: [0, "Price cannot be negative"],
    },
    originalPrice: {
      type: Number,
      min: [0, "Original price cannot be negative"],
    },
    category: {
      type: String,
      required: [true, "Please provide product category"],
      enum: {
        values: [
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
        ],
        message: "Please select a valid category",
      },
    },
    subcategory: {
      type: String,
      trim: true,
    },
    brand: {
      type: String,
      trim: true,
    },
    sku: {
      type: String,
      required: [true, "Please provide product SKU"],
      unique: true,
      uppercase: true,
    },
    images: [
      {
        url: {
          type: String,
          required: true,
        },
        alt: String,
        isPrimary: {
          type: Boolean,
          default: false,
        },
      },
    ],
    inventory: {
      quantity: {
        type: Number,
        required: [true, "Please provide inventory quantity"],
        min: [0, "Quantity cannot be negative"],
        default: 0,
      },
      reserved: {
        type: Number,
        default: 0,
        min: [0, "Reserved quantity cannot be negative"],
      },
      lowStockThreshold: {
        type: Number,
        default: 10,
        min: [0, "Low stock threshold cannot be negative"],
      },
    },
    specifications: {
      weight: Number,
      dimensions: {
        length: Number,
        width: Number,
        height: Number,
        unit: {
          type: String,
          enum: ["cm", "inch"],
          default: "cm",
        },
      },
      color: String,
      size: String,
      material: String,
      warranty: String,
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
    reviews: [reviewSchema],
    ratings: {
      average: {
        type: Number,
        default: 0,
        min: 0,
        max: 5,
      },
      count: {
        type: Number,
        default: 0,
      },
    },
    tags: [String],
    isActive: {
      type: Boolean,
      default: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    discount: {
      percentage: {
        type: Number,
        min: 0,
        max: 100,
        default: 0,
      },
      startDate: Date,
      endDate: Date,
    },
    seo: {
      metaTitle: String,
      metaDescription: String,
      slug: {
        type: String,
        unique: true,
        lowercase: true,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for better query performance
productSchema.index({ name: "text", description: "text", tags: "text" });
productSchema.index({ category: 1, subcategory: 1 });
productSchema.index({ seller: 1 });
productSchema.index({ "ratings.average": -1 });
productSchema.index({ price: 1 });
productSchema.index({ createdAt: -1 });
productSchema.index({ isActive: 1, isFeatured: -1 });

// Virtual for available quantity
productSchema.virtual("availableQuantity").get(function () {
  return this.inventory.quantity - this.inventory.reserved;
});

// Virtual for discount price
productSchema.virtual("discountPrice").get(function () {
  if (this.discount.percentage > 0) {
    const now = new Date();
    if (
      (!this.discount.startDate || now >= this.discount.startDate) &&
      (!this.discount.endDate || now <= this.discount.endDate)
    ) {
      return this.price * (1 - this.discount.percentage / 100);
    }
  }
  return this.price;
});

// Virtual for low stock status
productSchema.virtual("isLowStock").get(function () {
  return this.availableQuantity <= this.inventory.lowStockThreshold;
});

// Pre-save middleware to generate slug
productSchema.pre("save", function (next) {
  if (this.isModified("name") && !this.seo.slug) {
    this.seo.slug =
      this.name
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .trim("-") +
      "-" +
      this._id.toString().slice(-6);
  }
  next();
});

// Method to add review
productSchema.methods.addReview = function (userId, userName, rating, comment) {
  // Check if user already reviewed
  const existingReview = this.reviews.find(
    (review) => review.user.toString() === userId.toString()
  );

  if (existingReview) {
    // Update existing review
    existingReview.rating = rating;
    existingReview.comment = comment;
  } else {
    // Add new review
    this.reviews.push({
      user: userId,
      userName,
      rating,
      comment,
    });
  }

  // Recalculate ratings
  this.calculateRatings();
  return this.save();
};

// Method to calculate average ratings
productSchema.methods.calculateRatings = function () {
  if (this.reviews.length === 0) {
    this.ratings.average = 0;
    this.ratings.count = 0;
  } else {
    const totalRating = this.reviews.reduce(
      (sum, review) => sum + review.rating,
      0
    );
    this.ratings.average =
      Math.round((totalRating / this.reviews.length) * 10) / 10;
    this.ratings.count = this.reviews.length;
  }
};

// Method to reserve inventory
productSchema.methods.reserveInventory = function (quantity) {
  if (this.availableQuantity >= quantity) {
    this.inventory.reserved += quantity;
    return this.save();
  }
  throw new Error("Insufficient inventory");
};

// Method to release reserved inventory
productSchema.methods.releaseReservedInventory = function (quantity) {
  this.inventory.reserved = Math.max(0, this.inventory.reserved - quantity);
  return this.save();
};

// Method to confirm sale (reduce actual inventory)
productSchema.methods.confirmSale = function (quantity) {
  if (this.inventory.quantity >= quantity) {
    this.inventory.quantity -= quantity;
    this.inventory.reserved = Math.max(0, this.inventory.reserved - quantity);
    return this.save();
  }
  throw new Error("Insufficient inventory for sale");
};

// Static method for search with filters
productSchema.statics.searchProducts = function (filters = {}) {
  const {
    keyword,
    category,
    subcategory,
    minPrice,
    maxPrice,
    brand,
    minRating,
    inStock,
    featured,
    sortBy,
    page = 1,
    limit = 10,
  } = filters;

  const query = { isActive: true };

  // Text search
  if (keyword) {
    query.$text = { $search: keyword };
  }

  // Category filter
  if (category) query.category = category;
  if (subcategory) query.subcategory = subcategory;

  // Price range
  if (minPrice !== undefined || maxPrice !== undefined) {
    query.price = {};
    if (minPrice !== undefined) query.price.$gte = minPrice;
    if (maxPrice !== undefined) query.price.$lte = maxPrice;
  }

  // Brand filter
  if (brand) query.brand = brand;

  // Rating filter
  if (minRating) query["ratings.average"] = { $gte: minRating };

  // Stock filter
  if (inStock) {
    query.$expr = {
      $gt: [{ $subtract: ["$inventory.quantity", "$inventory.reserved"] }, 0],
    };
  }

  // Featured filter
  if (featured) query.isFeatured = true;

  // Sorting
  let sortOptions = {};
  switch (sortBy) {
    case "price_asc":
      sortOptions.price = 1;
      break;
    case "price_desc":
      sortOptions.price = -1;
      break;
    case "rating":
      sortOptions["ratings.average"] = -1;
      break;
    case "newest":
      sortOptions.createdAt = -1;
      break;
    case "popular":
      sortOptions["ratings.count"] = -1;
      break;
    default:
      sortOptions.createdAt = -1;
  }

  const skip = (page - 1) * limit;

  return this.find(query)
    .sort(sortOptions)
    .skip(skip)
    .limit(limit)
    .populate("seller", "name email")
    .select("-reviews"); // Exclude reviews for performance
};

module.exports = mongoose.model("Product", productSchema);

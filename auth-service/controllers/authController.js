const User = require("../models/User");
const ApiResponse = require("../../shared/utils/response");
const { validationResult } = require("express-validator");

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
const register = async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const { name, email, password, role } = req.body;

    // Check if user already exists
    let user = await User.findOne({ email });
    if (user) {
      return ApiResponse.error(res, "User already exists with this email", 400);
    }

    // Create user
    user = await User.create({
      name,
      email,
      password,
      role: role || "customer",
    });

    // Generate token
    const token = user.getSignedJwtToken();

    // Remove password from response
    user.password = undefined;

    ApiResponse.success(
      res,
      "User registered successfully",
      {
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
          createdAt: user.createdAt,
        },
      },
      201
    );
  } catch (error) {
    console.error("Registration error:", error);
    ApiResponse.error(res, "Registration failed", 500);
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
const login = async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const { email, password } = req.body;

    // Find user by credentials
    const user = await User.findByCredentials(email, password);

    if (!user) {
      return ApiResponse.error(res, "Invalid credentials", 401);
    }

    // Generate token
    const token = user.getSignedJwtToken();

    ApiResponse.success(res, "Login successful", {
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        lastLogin: user.lastLogin,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    ApiResponse.error(res, "Login failed", 500);
  }
};

// @desc    Get current user profile
// @route   GET /api/auth/profile
// @access  Private
const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return ApiResponse.notFound(res, "User not found");
    }

    ApiResponse.success(res, "Profile retrieved successfully", {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profile: user.profile,
        isActive: user.isActive,
        lastLogin: user.lastLogin,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);
    ApiResponse.error(res, "Failed to retrieve profile", 500);
  }
};

// @desc    Update user profile
// @route   PUT /api/auth/profile
// @access  Private
const updateProfile = async (req, res) => {
  try {
    const { name, profile } = req.body;

    const user = await User.findById(req.user.id);

    if (!user) {
      return ApiResponse.notFound(res, "User not found");
    }

    // Update allowed fields
    if (name) user.name = name;
    if (profile) {
      user.profile = { ...user.profile, ...profile };
    }

    await user.save();

    ApiResponse.success(res, "Profile updated successfully", {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profile: user.profile,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    console.error("Update profile error:", error);
    ApiResponse.error(res, "Failed to update profile", 500);
  }
};

// @desc    Change password
// @route   PUT /api/auth/change-password
// @access  Private
const changePassword = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.validationError(res, errors.array());
    }

    const { currentPassword, newPassword } = req.body;

    const user = await User.findById(req.user.id).select("+password");

    if (!user) {
      return ApiResponse.notFound(res, "User not found");
    }

    // Check current password
    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      return ApiResponse.error(res, "Current password is incorrect", 400);
    }

    // Update password
    user.password = newPassword;
    await user.save();

    ApiResponse.success(res, "Password changed successfully");
  } catch (error) {
    console.error("Change password error:", error);
    ApiResponse.error(res, "Failed to change password", 500);
  }
};

// @desc    Validate token (for inter-service communication)
// @route   GET /api/auth/validate
// @access  Private
const validateToken = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user || !user.isActive) {
      return ApiResponse.unauthorized(res, "Invalid or inactive user");
    }

    ApiResponse.success(res, "Token is valid", {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
      },
    });
  } catch (error) {
    console.error("Token validation error:", error);
    ApiResponse.error(res, "Token validation failed", 500);
  }
};

// @desc    Get all users (Admin only)
// @route   GET /api/auth/users
// @access  Private/Admin
const getAllUsers = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const users = await User.find()
      .select("-password")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await User.countDocuments();

    ApiResponse.success(res, "Users retrieved successfully", {
      users,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error("Get all users error:", error);
    ApiResponse.error(res, "Failed to retrieve users", 500);
  }
};

// @desc    Update user role (Admin only)
// @route   PUT /api/auth/users/:id/role
// @access  Private/Admin
const updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    const { id } = req.params;

    if (!["customer", "admin", "seller"].includes(role)) {
      return ApiResponse.error(res, "Invalid role", 400);
    }

    const user = await User.findById(id);

    if (!user) {
      return ApiResponse.notFound(res, "User not found");
    }

    user.role = role;
    await user.save();

    ApiResponse.success(res, "User role updated successfully", {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    console.error("Update user role error:", error);
    ApiResponse.error(res, "Failed to update user role", 500);
  }
};

module.exports = {
  register,
  login,
  getProfile,
  updateProfile,
  changePassword,
  validateToken,
  getAllUsers,
  updateUserRole,
};

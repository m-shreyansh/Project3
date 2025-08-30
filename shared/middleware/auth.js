const jwt = require("jsonwebtoken");
const axios = require("axios");

// JWT Token verification middleware
const verifyToken = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. No token provided.",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(400).json({
      success: false,
      message: "Invalid token.",
    });
  }
};

// Role-based access control middleware
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Access denied. User not authenticated.",
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Insufficient permissions.",
      });
    }

    next();
  };
};

// Validate user with auth service (for inter-service communication)
const validateUserWithAuthService = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. No token provided.",
      });
    }

    // Call auth service to validate token
    const authServiceUrl =
      process.env.AUTH_SERVICE_URL || "http://localhost:3001";
    const response = await axios.get(`${authServiceUrl}/api/auth/validate`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    req.user = response.data.user;
    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      message: "Invalid token or auth service unavailable.",
    });
  }
};

module.exports = {
  verifyToken,
  authorize,
  validateUserWithAuthService,
};

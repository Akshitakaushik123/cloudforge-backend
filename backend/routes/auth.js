const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const authenticate = require("../middleware/auth");
const { encrypt } = require("../models/User.js");

const router = express.Router();

// POST /api/auth/register — Create account
router.post("/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: "name, email, and password are required" });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: "Email already registered" });
    }

    const user = await User.create({
      name,
      email,
      password
    });

    res.status(201).json({ message: "Account created", userId: user._id });
  } catch (err) {
    res.status(500).json({ error: "Registration failed", details: err.message });
  }
});

// POST /api/auth/login — Login, get JWT cookie
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "email and password are required" });
    }

    const user = await User.findOne({ email }).select("+password");
 console.log("USER FROM DB:", user);
    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || "7d",
    });

    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    res.json({
      message: "Login successful",
      user: { id: user._id, name: user.name, email: user.email },
    });
  } catch (err) {
    res.status(500).json({ error: "Login failed", details: err.message });
  }
});

// PUT /api/auth/credentials — Save AWS keys (encrypted) to profile
router.put("/credentials", authenticate, async (req, res) => {
  try {
    const { awsAccessKeyId, awsSecretAccessKey, awsRegion } = req.body;

    if (!awsAccessKeyId || !awsSecretAccessKey) {
      return res.status(400).json({ error: "awsAccessKeyId and awsSecretAccessKey are required" });
    }

    req.user.awsAccessKeyId = encrypt(awsAccessKeyId);
    req.user.awsSecretAccessKey = encrypt(awsSecretAccessKey);
    if (awsRegion) req.user.awsRegion = awsRegion;
    await req.user.save();

    res.json({ message: "AWS credentials saved" });
  } catch (err) {
    res.status(500).json({ error: "Failed to save credentials", details: err.message });
  }
});

module.exports = router;

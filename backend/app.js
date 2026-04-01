const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const statusRoutes = require("./routes/status");
const authRoutes = require("./routes/auth");
const resourceRoutes = require("./routes/resources");

const app = express();

// Middleware
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:4200",
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/resources", resourceRoutes);
app.use("/api/status", statusRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

module.exports = app;

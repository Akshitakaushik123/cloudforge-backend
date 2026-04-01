const express = require("express");
const router = express.Router();

const Instance = require("../models/Instance");

router.get("/", async (req, res) => {
  try {
    const instances = await Instance.findNeedingStatusCheck();

    res.json({
      message: "Instances needing status check",
      count: instances.length,
      data: instances
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
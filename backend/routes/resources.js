const express = require("express");
const authenticate = require("../middleware/auth");
const Instance = require("../models/Instance");
const Bucket = require("../models/Bucket");
const aws = require("../utils/aws");

const router = express.Router();

// All resource routes require authentication
router.use(authenticate);

// Helper: check if user has saved AWS credentials
function requireCreds(user, res) {
  // if (!user.awsAccessKeyId || !user.awsSecretAccessKey) 
  if (!user.awsCredentials?.accessKeyId || !user.awsCredentials?.secretAccessKey){
    res.status(400).json({ error: "AWS credentials not configured. Use PUT /api/auth/credentials first." });
    return false;
  }
  return true;
}

// ─── Dashboard ────────────────────────────────────────────────────
// GET /api/resources/dashboard — Instance + bucket counts
router.get("/dashboard", async (req, res) => {
  try {
    const [instanceCount, bucketCount] = await Promise.all([
      Instance.countDocuments({ userId: req.user._id }),
      Bucket.countDocuments({ userId: req.user._id }),
    ]);
    res.json({ instances: instanceCount, buckets: bucketCount });
  } catch (err) {
    res.status(500).json({ error: "Failed to load dashboard", details: err.message });
  }
});

// ─── EC2 Instances ────────────────────────────────────────────────
// POST /api/resources/instances — Launch a new EC2 instance
router.post("/instances", async (req, res) => {
  try {
    if (!requireCreds(req.user, res)) return;

    const { name, amiId, instanceType, region, keyName } = req.body;
    if (!amiId) {
      return res.status(400).json({ error: "amiId is required" });
    }

    const awsInstance = await aws.launchEC2(req.user, {
      name,
      amiId,
      instanceType,
      region: region || req.user.awsRegion,
      keyName,
    });

    const instance = await Instance.create({
      userId: req.user._id,
      instanceId: awsInstance.InstanceId,
      name: name || "Unnamed",
      region: region || req.user.awsRegion,
      instanceType: instanceType || "t2.micro",
      amiId,
      status: awsInstance.State?.Name || "pending",
      logs: [{ status: "pending", message: "Instance launch requested" }],
    });

    res.status(201).json(instance);
  } catch (err) {
    res.status(500).json({ error: "Failed to launch instance", details: err.message });
  }
});

// GET /api/resources/instances — List all instances (paginated)
router.get("/instances", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const [instances, total] = await Promise.all([
      Instance.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Instance.countDocuments({ userId: req.user._id }),
    ]);

    res.json({
      instances,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to list instances", details: err.message });
  }
});

// GET /api/resources/instances/:id/status — Force live AWS status refresh
router.get("/instances/:id/status", async (req, res) => {
  try {
    if (!requireCreds(req.user, res)) return;

    const instance = await Instance.findOne({ _id: req.params.id, userId: req.user._id });
    if (!instance) {
      return res.status(404).json({ error: "Instance not found" });
    }

    const awsData = await aws.describeInstance(req.user, instance.awsInstanceId, instance.config.region);
    const newStatus = awsData.State?.Name || "unknown";

    if (instance.status !== newStatus) {
      instance.provisionlog.push({ status: newStatus, message: `Status changed from ${instance.status}` });
      instance.status = newStatus;
    }
    instance.publicIp = awsData.PublicIpAddress || null;
    await instance.save();

    res.json({
      instanceId: instance.awsInstanceId,
      status: instance.status,
      publicIp: instance.publicIp,
      awsState: awsData.State,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to refresh status", details: err.message });
  }
});

// GET /api/resources/instances/:id/logs — Provisioning log + status history
router.get("/instances/:id/logs", async (req, res) => {
  try {
    const instance = await Instance.findOne({ _id: req.params.id, userId: req.user._id });
    if (!instance) {
      return res.status(404).json({ error: "Instance not found" });
    }

    res.json({
      instanceId: instance.awsInstanceId,
      name: instance.label,
      currentStatus: instance.status,
      logs: instance.provisionlog,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch logs", details: err.message });
  }
});

// ─── S3 Buckets ───────────────────────────────────────────────────
// POST /api/resources/buckets — Create a new S3 bucket
router.post("/buckets", async (req, res) => {
  try {
    if (!requireCreds(req.user, res)) return;

    const { bucketName, region } = req.body;
    if (!bucketName) {
      return res.status(400).json({ error: "bucketName is required" });
    }

    await aws.createS3Bucket(req.user, {
      bucketName,
      region: region || req.user.awsRegion,
    });

    const bucket = await Bucket.create({
      userId: req.user._id,
      bucketName,
      region: region || req.user.awsRegion,
      status: "active",
    });

    res.status(201).json(bucket);
  } catch (err) {
    res.status(500).json({ error: "Failed to create bucket", details: err.message });
  }
});

// GET /api/resources/buckets — List all buckets
router.get("/buckets", async (req, res) => {
  try {
    const buckets = await Bucket.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
    res.json({ buckets });
  } catch (err) {
    res.status(500).json({ error: "Failed to list buckets", details: err.message });
  }
});

// GET /api/resources/buckets/:id/status — Force live S3 status check
router.get("/buckets/:id/status", async (req, res) => {
  try {
    if (!requireCreds(req.user, res)) return;

    const bucket = await Bucket.findOne({ _id: req.params.id, userId: req.user._id });
    if (!bucket) {
      return res.status(404).json({ error: "Bucket not found" });
    }

    const status = await aws.checkBucketStatus(req.user, bucket.bucketName, bucket.region);
    // bucket.status = status;

  bucket.setStatus(status);
    await bucket.save();

    res.json({ bucketName: bucket.bucketName, status });
  } catch (err) {
    res.status(500).json({ error: "Failed to check bucket status", details: err.message });
  }
});

module.exports = router;

// const mongoose = require("mongoose");

// const bucketSchema = new mongoose.Schema(
//   {
//     userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
//     bucketName: { type: String, required: true },
//     region: { type: String, default: "us-east-1" },
//     status: { type: String, default: "active" },
//   },
//   { timestamps: true }
// );

// bucketSchema.index({ userId: 1 });

// module.exports = mongoose.model("Bucket", bucketSchema);


// Adding new code 

const mongoose = require('mongoose');

const bucketSchema = new mongoose.Schema(
  {
    // ── Ownership ──────────────────────────────────────────────────
    userId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'User',
      required: true,
      index:    true,
    },

    // ── AWS details ────────────────────────────────────────────────
    bucketName: { type: String, required: true, unique: true },
    region:     { type: String, required: true },
    bucketUrl:  { type: String, default: null }, // https://name.s3.region.amazonaws.com
    arn:        { type: String, default: null }, // arn:aws:s3:::bucket-name

    // ── Configuration ──────────────────────────────────────────────
    access: {
      type:    String,
      enum:    ['private', 'public-read'],
      default: 'private',
    },

    // Optional human-readable name
    label: { type: String, trim: true, default: null },

    // ── Status ────────────────────────────────────────────────────
    // creating → active → deleting → deleted
    // error     — something went wrong during creation
    status: {
      type:    String,
      enum:    ['creating', 'active', 'deleting', 'deleted', 'error'],
      default: 'creating',
      index:   true,
    },

    lifecycle: {
      createdAt:         { type: Date, default: null },
      deletedAt:         { type: Date, default: null },
      lastStatusCheckAt: { type: Date, default: null },
    },

    // Provisioning log — same pattern as Instance
    provisionLog: [
      {
        level:     { type: String, default: 'info' },
        message:   { type: String, required: true },
        timestamp: { type: Date,   default: Date.now },
        _id: false,
      },
    ],

    error: {
      message: { type: String, default: null },
      at:      { type: Date,   default: null },
    },

    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// ─── Virtuals ──────────────────────────────────────────────────────────────

// Deep link into the AWS console
bucketSchema.virtual('consoleUrl').get(function () {
  return `https://s3.console.aws.amazon.com/s3/buckets/${this.bucketName}`;
});

bucketSchema.set('toJSON',   { virtuals: true });
bucketSchema.set('toObject', { virtuals: true });

// ─── Methods ───────────────────────────────────────────────────────────────

bucketSchema.methods.addLog = function (message, level = 'info') {
  this.provisionLog.push({ message, level, timestamp: new Date() });
};

bucketSchema.methods.setStatus = function (newStatus) {
  this.status = newStatus;
  this.lifecycle.lastStatusCheckAt = new Date();
  if (newStatus === 'active' && !this.lifecycle.createdAt)
    this.lifecycle.createdAt = new Date();
  if (newStatus === 'deleted')
    this.lifecycle.deletedAt = new Date();
};

bucketSchema.methods.setError = function (message) {
  this.error  = { message, at: new Date() };
  this.status = 'error';
};

// ─── Statics ───────────────────────────────────────────────────────────────

// Find buckets whose status needs a refresh (used by the status poller)
bucketSchema.statics.findNeedingStatusCheck = function (staleAfterMs = 60_000) {
  const threshold = new Date(Date.now() - staleAfterMs);
  return this.find({
    isDeleted: false,
    status: { $in: ['creating', 'active'] },
    $or: [
      { 'lifecycle.lastStatusCheckAt': { $lt: threshold } },
      { 'lifecycle.lastStatusCheckAt': null },
    ],
  }).populate('userId', 'awsCredentials');
};

// ─── Indexes ───────────────────────────────────────────────────────────────
bucketSchema.index({ userId: 1, createdAt: -1 });
bucketSchema.index({ bucketName: 1 }, { unique: true });

module.exports = mongoose.model('Bucket', bucketSchema);
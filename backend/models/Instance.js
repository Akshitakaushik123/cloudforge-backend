// const mongoose = require("mongoose");

// const logEntrySchema = new mongoose.Schema(
//   {
//     status: { type: String, required: true },
//     message: { type: String, default: "" },
//     timestamp: { type: Date, default: Date.now },
//   },
//   { _id: false }
// );

// const instanceSchema = new mongoose.Schema(
//   {
//     userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
//     instanceId: { type: String, required: true },
//     name: { type: String, default: "Unnamed" },
//     region: { type: String, default: "us-east-1" },
//     instanceType: { type: String, default: "t2.micro" },
//     amiId: { type: String },
//     status: { type: String, default: "pending" },
//     publicIp: { type: String, default: null },
//     logs: [logEntrySchema],
//   },
//   { timestamps: true }
// );

// instanceSchema.index({ userId: 1, createdAt: -1 });

// module.exports = mongoose.model("Instance", instanceSchema);


// Adding new code 
const mongoose = require('mongoose');

// ─── Sub-schemas ───────────────────────────────────────────────────────────

// One entry per status transition — gives a full audit trail
const statusHistorySchema = new mongoose.Schema(
  {
    status:    { type: String, required: true },
    message:   { type: String, default: '' },
    checkedAt: { type: Date,   default: Date.now },
    // 'aws'    — came from DescribeInstances poll
    // 'system' — set by CloudForge internally (error, timeout)
    // 'user'   — triggered by a manual refresh request
    source:    { type: String, enum: ['aws', 'system', 'user'], default: 'aws' },
  },
  { _id: false }
);

// Provisioning terminal log — streamed to the user during launch and saved
const provisionLogSchema = new mongoose.Schema(
  {
    level:     { type: String, enum: ['info', 'success', 'warning', 'error'], default: 'info' },
    message:   { type: String, required: true },
    timestamp: { type: Date,   default: Date.now },
  },
  { _id: false }
);

// ─── Main schema ───────────────────────────────────────────────────────────
const instanceSchema = new mongoose.Schema(
  {
    // ── Ownership ──────────────────────────────────────────────────
    userId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'User',
      required: true,
      index:    true,
    },

    // ── AWS identifiers (populated after launch) ───────────────────
    awsInstanceId:      { type: String, default: null, index: true },
    awsKeyName:         { type: String, default: null },
    awsSecurityGroupId: { type: String, default: null },
    publicIp:           { type: String, default: null },
    privateIp:          { type: String, default: null },
    publicDns:          { type: String, default: null },

    // ── Configuration chosen by the user ───────────────────────────
    config: {
      instanceType: { type: String, required: true },   // e.g. "t2.micro"
      os:           { type: String, required: true },   // e.g. "ubuntu-22-04"
      region:       { type: String, required: true },   // e.g. "ap-south-1"
      amiId:        { type: String, default: null },
      ports:        [{ type: Number }],                 // [22, 80, 443]
    },

    // Optional human-readable name
    label: {
      type:      String,
      trim:      true,
      maxlength: [100, 'Label too long'],
      default: function () {
        return `Server-${Date.now().toString(36).toUpperCase()}`;
      },
    },

    // ── Lifecycle status ───────────────────────────────────────────
    // Mirrors AWS states + CloudForge-specific ones:
    //   provisioning  → CloudForge is calling AWS APIs
    //   pending       → AWS has the instance, it is booting
    //   running       → instance is up
    //   stopping      → stop was requested
    //   stopped       → stopped, EBS preserved
    //   shutting-down → termination in progress
    //   terminated    → instance is gone
    //   error         → something went wrong on our side
    status: {
      type:    String,
      enum:    ['provisioning', 'pending', 'running', 'stopping', 'stopped', 'shutting-down', 'terminated', 'error'],
      default: 'provisioning',
      index:   true,
    },

    statusHistory: [statusHistorySchema],

    // Key timestamps in the instance lifecycle
    lifecycle: {
      provisioningStartedAt: { type: Date, default: Date.now },
      launchedAt:            { type: Date, default: null },
      runningAt:             { type: Date, default: null },
      terminatedAt:          { type: Date, default: null },
      lastStatusCheckAt:     { type: Date, default: null },
    },

    // Real-time log saved during provisioning
    provisionLog: [provisionLogSchema],

    // Populated when status === 'error'
    error: {
      message: { type: String, default: null },
      code:    { type: String, default: null },
      at:      { type: Date,   default: null },
    },

    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// ─── Virtuals ──────────────────────────────────────────────────────────────

// Human-readable running time
instanceSchema.virtual('uptime').get(function () {
  if (!this.lifecycle.runningAt || this.status !== 'running') return null;
  const ms = Date.now() - this.lifecycle.runningAt.getTime();
  const h  = Math.floor(ms / 3_600_000);
  const m  = Math.floor((ms % 3_600_000) / 60_000);
  return `${h}h ${m}m`;
});

// Deep link to this instance in the AWS console
instanceSchema.virtual('consoleUrl').get(function () {
  if (!this.awsInstanceId) return null;
  const r = this.config.region;
  return `https://${r}.console.aws.amazon.com/ec2/v2/home?region=${r}#Instances:instanceId=${this.awsInstanceId}`;
});

instanceSchema.set('toJSON',   { virtuals: true });
instanceSchema.set('toObject', { virtuals: true });

// ─── Methods ───────────────────────────────────────────────────────────────

// Append a line to the provisioning log
instanceSchema.methods.addLog = function (message, level = 'info') {
  this.provisionLog.push({ message, level, timestamp: new Date() });
};

// Record a status transition and push it to statusHistory
instanceSchema.methods.setStatus = function (newStatus, message = '', source = 'aws') {
  this.status = newStatus;
  this.statusHistory.push({ status: newStatus, message, checkedAt: new Date(), source });
  this.lifecycle.lastStatusCheckAt = new Date();

  if (newStatus === 'running' && !this.lifecycle.runningAt)
    this.lifecycle.runningAt = new Date();

  if (newStatus === 'terminated')
    this.lifecycle.terminatedAt = new Date();
};

// Set the instance into an error state
instanceSchema.methods.setError = function (message, code = null) {
  this.error = { message, code, at: new Date() };
  this.setStatus('error', message, 'system');
};

// ─── Statics ───────────────────────────────────────────────────────────────

// Find instances whose status needs a refresh from AWS.
// Called by the background status poller every 60s.
instanceSchema.statics.findNeedingStatusCheck = function (staleAfterMs = 60_000) {
  const threshold = new Date(Date.now() - staleAfterMs);
  return this.find({
    isDeleted: false,
    status: { $in: ['pending', 'running', 'stopping', 'shutting-down'] },
    $or: [
      { 'lifecycle.lastStatusCheckAt': { $lt: threshold } },
      { 'lifecycle.lastStatusCheckAt': null },
    ],
  }).populate('userId', 'awsCredentials'); // need credentials for DescribeInstances
};

// ─── Indexes ───────────────────────────────────────────────────────────────
instanceSchema.index({ userId: 1, status: 1 });
instanceSchema.index({ userId: 1, createdAt: -1 });
instanceSchema.index({ awsInstanceId: 1 }, { sparse: true });

module.exports = mongoose.model('Instance', instanceSchema);
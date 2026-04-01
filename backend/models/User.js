// const mongoose = require("mongoose");

// const userSchema = new mongoose.Schema(
//   {
//     name: { type: String, required: true, trim: true },
//     email: { type: String, required: true, unique: true, lowercase: true, trim: true },
//     password: { type: String, required: true },
//     awsAccessKeyId: { type: String, default: null },
//     awsSecretAccessKey: { type: String, default: null },
//     awsRegion: { type: String, default: "us-east-1" },
//   },
//   { timestamps: true }
// );

// module.exports = mongoose.model("User", userSchema);


// Adding new code
const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');
const crypto   = require('crypto');

// ─── Helpers: AES-256-GCM encryption for AWS credentials ──────────────────
// AWS keys are never stored in plaintext. They are encrypted using a
// server-side secret (CREDENTIAL_SECRET env var) before being saved to MongoDB.

const ALGO = 'aes-256-gcm';

function encrypt(text) {
  const secret = process.env.CREDENTIAL_SECRET;
  if (!secret || secret.length < 32)
    throw new Error('CREDENTIAL_SECRET env var must be at least 32 characters');

  const key    = crypto.scryptSync(secret, 'cf-salt', 32);
  const iv     = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGO, key, iv);

  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag       = cipher.getAuthTag();

  // Format: iv_hex:tag_hex:ciphertext_hex
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decrypt(payload) {
  const secret = process.env.CREDENTIAL_SECRET;
  const key    = crypto.scryptSync(secret, 'cf-salt', 32);

  const [ivHex, tagHex, encHex] = payload.split(':');
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

// ─── Schema ────────────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema(
  {
    name: {
      type:      String,
      trim:      true,
      maxlength: [80, 'Name too long'],
    },

    email: {
      type:     String,
      required: [true, 'Email is required'],
      unique:   true,
      lowercase: true,
      trim:     true,
      match:    [/^\S+@\S+\.\S+$/, 'Invalid email format'],
      index:    true,
    },

    // Hashed via bcrypt in pre-save hook. Never returned in queries (select: false).
    password: {
      type:      String,
      required:  [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select:    false,
    },

    // AWS credentials — stored AES-256-GCM encrypted
    awsCredentials: {
      accessKeyId:     { type: String, default: null }, // encrypted
      secretAccessKey: { type: String, default: null }, // encrypted
      defaultRegion:   { type: String, default: 'us-east-1' },
    },

    // Denormalised counters — kept in sync by provision/delete operations
    stats: {
      totalInstances:   { type: Number, default: 0 },
      totalBuckets:     { type: Number, default: 0 },
      runningInstances: { type: Number, default: 0 },
    },

    isActive:  { type: Boolean, default: true },
    lastLogin: { type: Date,    default: null },
  },
  { timestamps: true } // adds createdAt, updatedAt
);

// ─── Hooks ─────────────────────────────────────────────────────────────────

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// ─── Methods ───────────────────────────────────────────────────────────────

// Compare a plaintext password against the stored hash
userSchema.methods.comparePassword = function (candidate) {
  return bcrypt.compare(candidate, this.password);
};

// Encrypt and save AWS credentials
userSchema.methods.setAwsCredentials = function (accessKeyId, secretAccessKey) {
  this.awsCredentials.accessKeyId     = encrypt(accessKeyId);
  this.awsCredentials.secretAccessKey = encrypt(secretAccessKey);
};

// Decrypt and return AWS credentials (returns null if not set)
userSchema.methods.getAwsCredentials = function () {
  if (!this.awsCredentials.accessKeyId) return null;
  return {
    accessKeyId:     decrypt(this.awsCredentials.accessKeyId),
    secretAccessKey: decrypt(this.awsCredentials.secretAccessKey),
  };
};

// Safe public profile — strips password and raw credential fields
userSchema.methods.toPublicJSON = function () {
  return {
    id:                this._id,
    name:              this.name,
    email:             this.email,
    stats:             this.stats,
    hasAwsCredentials: !!this.awsCredentials.accessKeyId,
    defaultRegion:     this.awsCredentials.defaultRegion,
    createdAt:         this.createdAt,
    lastLogin:         this.lastLogin,
  };
};

module.exports = mongoose.model('User', userSchema);

module.exports.encrypt = encrypt;
module.exports.decrypt = decrypt;
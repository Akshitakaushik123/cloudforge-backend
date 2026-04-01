// const crypto = require("crypto");

// const ALGORITHM = "aes-256-gcm";
// const IV_LENGTH = 16;
// const TAG_LENGTH = 16;

// function getKey() {
//   const key = process.env.ENCRYPTION_KEY;
//   if (!key || Buffer.from(key, "hex").length !== 32) {
//     throw new Error("ENCRYPTION_KEY must be a 64-char hex string (32 bytes)");
//   }
//   return Buffer.from(key, "hex");
// }

// function encrypt(text) {
//   const iv = crypto.randomBytes(IV_LENGTH);
//   const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
//   let encrypted = cipher.update(text, "utf8", "hex");
//   encrypted += cipher.final("hex");
//   const tag = cipher.getAuthTag();
//   return iv.toString("hex") + ":" + tag.toString("hex") + ":" + encrypted;
// }

// function decrypt(data) {
//   const [ivHex, tagHex, encrypted] = data.split(":");
//   const iv = Buffer.from(ivHex, "hex");
//   const tag = Buffer.from(tagHex, "hex");
//   const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv);
//   decipher.setAuthTag(tag);
//   let decrypted = decipher.update(encrypted, "hex", "utf8");
//   decrypted += decipher.final("utf8");
//   return decrypted;
// }

// module.exports = { encrypt, decrypt };

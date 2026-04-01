const fs = require("fs");
const crypto = require("crypto");

const envPath = ".env";

if (fs.existsSync(envPath)) {
  console.log(".env already exists, skipping setup.");
  process.exit(0);
}

const envContent = `PORT=3000
MONGODB_URI=mongodb://localhost:27017/cloudforge
CREDENTIAL_SECRET=${crypto.randomBytes(32).toString("hex")}
JWT_SECRET=${crypto.randomBytes(32).toString("hex")}
JWT_EXPIRES_IN=7d
ENCRYPTION_KEY=${crypto.randomBytes(32).toString("hex")}
FRONTEND_URL=http://localhost:4200
NODE_ENV=development
`;

fs.writeFileSync(envPath, envContent);
console.log(".env file created successfully!");

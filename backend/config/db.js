// const mongoose = require("mongoose");

// const connectDB = async () => {
//   try {
//     const conn = await mongoose.connect(process.env.MONGO_URI);
//     console.log(`MongoDB connected: ${conn.connection.host}`);
//   } catch (err) {
//     console.error(`MongoDB connection error: ${err.message}`);
//     process.exit(1);
//   }
// };

// module.exports = connectDB;


// New code adding 

const mongoose = require('mongoose');

let isConnected = false;

async function connectDB() {
  if (isConnected) return;

  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/cloudforge';

  await mongoose.connect(uri);

  isConnected = true;
  console.log(`[MongoDB] Connected → ${uri.replace(/:\/\/.*@/, '://***@')}`);

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] Disconnected');
    isConnected = false;
  });

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Error:', err.message);
    isConnected = false;
  });
}

async function disconnectDB() {
  if (!isConnected) return;
  await mongoose.disconnect();
  isConnected = false;
  console.log('[MongoDB] Disconnected cleanly');
}

module.exports = { connectDB, disconnectDB };
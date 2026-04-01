require('dotenv').config();
const { connectDB, disconnectDB } = require('./db');
const User     = require('../models/User');
const Instance = require('../models/Instance');
const Bucket   = require('../models/Bucket');

async function initDB() {
  console.log('\nCloudForge — Database Initializer\n');

  await connectDB();

  // syncIndexes() creates the collection + all indexes from the schema.
  // Safe to run multiple times — it won't delete existing data.
  console.log('Creating collections and syncing indexes...\n');

  await User.syncIndexes();
  console.log('Users       collection ready');

  await Instance.syncIndexes();
  console.log('Instances   collection ready');

  await Bucket.syncIndexes();
  console.log('Buckets     collection ready');

  // Show what collections now exist in the DB
  const collections = await User.db.db.listCollections().toArray();
  console.log('\nCollections in your database:');
  collections.forEach(c => console.log(`     - ${c.name}`));

  console.log('\nDatabase initialized successfully!\n');
  await disconnectDB();
}

initDB().catch(err => {
  console.error('\nInit failed:', err.message);
  process.exit(1);
});
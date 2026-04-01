const {
  EC2Client,
  DescribeInstancesCommand,
} = require('@aws-sdk/client-ec2');

const {
  S3Client,
  HeadBucketCommand,
} = require('@aws-sdk/client-s3');

const Instance = require('../models/Instance');
const Bucket   = require('../models/Bucket');

const POLL_INTERVAL_MS   = 60_000; // how often to run the poll loop
const STALE_THRESHOLD_MS = 55_000; // treat a record as stale after this long

// Map raw AWS EC2 state names → CloudForge status values
const AWS_STATE_MAP = {
  'pending':       'pending',
  'running':       'running',
  'stopping':      'stopping',
  'stopped':       'stopped',
  'shutting-down': 'shutting-down',
  'terminated':    'terminated',
};

// ─── Live EC2 status fetch ─────────────────────────────────────────────────
async function checkEC2Status(instance, credentials) {
  const client = new EC2Client({ region: instance.config.region, credentials });

  const res = await client.send(
    new DescribeInstancesCommand({ InstanceIds: [instance.awsInstanceId] })
  );

  const awsInst = res.Reservations?.[0]?.Instances?.[0];
  if (!awsInst) return { status: 'terminated', publicIp: null, privateIp: null, publicDns: null };

  return {
    status:    AWS_STATE_MAP[awsInst.State?.Name] || awsInst.State?.Name,
    publicIp:  awsInst.PublicIpAddress  || null,
    privateIp: awsInst.PrivateIpAddress || null,
    publicDns: awsInst.PublicDnsName    || null,
  };
}

// ─── Live S3 bucket status fetch ──────────────────────────────────────────
async function checkS3Status(bucket, credentials) {
  const client = new S3Client({ region: bucket.region, credentials });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket.bucketName }));
    return { status: 'active' };
  } catch (err) {
    if (err.$metadata?.httpStatusCode === 404) return { status: 'deleted' };
    if (err.$metadata?.httpStatusCode === 403) return { status: 'active' }; // exists, access denied
    throw err;
  }
}

// ─── Poll all stale EC2 instances ─────────────────────────────────────────
async function pollInstances() {
  const instances = await Instance.findNeedingStatusCheck(STALE_THRESHOLD_MS);
  if (instances.length === 0) return;

  console.log(`[Poller] Checking ${instances.length} EC2 instance(s)...`);

  for (const instance of instances) {
    try {
      const credentials = instance.userId.getAwsCredentials();
      if (!credentials) {
        console.warn(`[Poller] No credentials for instance ${instance._id}, skipping`);
        continue;
      }

      const result       = await checkEC2Status(instance, credentials);
      const prevStatus   = instance.status;
      const statusChanged = prevStatus !== result.status;

      // Update IP / DNS fields
      if (result.publicIp  != null) instance.publicIp  = result.publicIp;
      if (result.privateIp != null) instance.privateIp = result.privateIp;
      if (result.publicDns != null) instance.publicDns = result.publicDns;

      instance.setStatus(
        result.status,
        statusChanged
          ? `Status changed: ${prevStatus} → ${result.status}`
          : 'Periodic status check',
        'aws'
      );

      await instance.save();

      if (statusChanged)
        console.log(`[Poller] ${instance.awsInstanceId}: ${prevStatus} → ${result.status}`);

    } catch (err) {
      // Transient network error — don't mark as failed, just update the check timestamp
      console.error(`[Poller] Error checking ${instance.awsInstanceId}:`, err.message);
      instance.lifecycle.lastStatusCheckAt = new Date();
      await instance.save().catch(() => {});
    }
  }
}

// ─── Poll all stale S3 buckets ─────────────────────────────────────────────
async function pollBuckets() {
  const buckets = await Bucket.findNeedingStatusCheck(STALE_THRESHOLD_MS);
  if (buckets.length === 0) return;

  console.log(`[Poller] Checking ${buckets.length} S3 bucket(s)...`);

  for (const bucket of buckets) {
    try {
      const credentials = bucket.userId.getAwsCredentials();
      if (!credentials) continue;

      const result = await checkS3Status(bucket, credentials);
      bucket.setStatus(result.status);
      await bucket.save();

    } catch (err) {
      console.error(`[Poller] Error checking bucket ${bucket.bucketName}:`, err.message);
      bucket.lifecycle.lastStatusCheckAt = new Date();
      await bucket.save().catch(() => {});
    }
  }
}

// ─── Start / stop the background loop ────────────────────────────────────
let timer = null;

function startPoller() {
  if (timer) return;
  console.log(`[Poller] Started — polling every ${POLL_INTERVAL_MS / 1000}s`);

  const tick = async () => {
    try {
      await pollInstances();
      await pollBuckets();
    } catch (err) {
      console.error('[Poller] Unexpected error:', err.message);
    }
  };

  tick(); // run immediately on start
  timer = setInterval(tick, POLL_INTERVAL_MS);

  process.on('SIGTERM', stopPoller);
  process.on('SIGINT',  stopPoller);
}

function stopPoller() {
  if (timer) { clearInterval(timer); timer = null; }
  console.log('[Poller] Stopped');
}

module.exports = { startPoller, stopPoller, checkEC2Status, checkS3Status };